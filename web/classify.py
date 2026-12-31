"""Genre classifier worker for music-player.

Reads a JSON file path or request object per line and writes one JSON result
per line on stdout. The genre comes from the audio alone: tags and filenames
are never looked at.

The model is Essentia's Discogs-EffNet (400 Discogs styles), run through ONNX
Runtime. The mel spectrogram below mirrors Essentia's TensorflowInputMusiCNN,
which the model was trained with.
"""

import argparse
import json
import os
import re
import subprocess
import sys

import numpy as np

RATE = 16000
FRAME = 512
HOP = 256
BANDS = 96
PATCH = 128          # frames per model input, about 2 s
BATCH = 64
MAX_SECONDS = 600    # enough to judge a long mix without loading all of it
TOP_STYLES = 5
FEATURE_SECONDS = 180
ANALYSIS_WINDOW_SECONDS = 24
ONSET_HOP = 160
ONSET_FRAME = 2048
CHROMA_HOP = 1024
CHROMA_FRAME = 4096
KEY_NAMES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
KEY_PROFILES = {
    "major": (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88),
    "minor": (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17),
}


def hz_to_mel(hz):
    """Slaney mel scale: linear below 1 kHz, logarithmic above."""
    hz = np.asarray(hz, dtype=np.float64)
    step = np.log(6.4) / 27
    return np.where(hz < 1000, hz * 3 / 200, 15 + np.log(np.maximum(hz, 1000) / 1000) / step)


def mel_to_hz(mel):
    mel = np.asarray(mel, dtype=np.float64)
    step = np.log(6.4) / 27
    return np.where(mel < 15, mel * 200 / 3, 1000 * np.exp(step * (mel - 15)))


def mel_filters():
    edges = mel_to_hz(np.linspace(0, hz_to_mel(RATE / 2), BANDS + 2))
    freqs = np.arange(FRAME // 2 + 1) * RATE / FRAME
    low, mid, high = edges[:-2, None], edges[1:-1, None], edges[2:, None]
    triangles = np.maximum(0, np.minimum((freqs - low) / (mid - low), (high - freqs) / (high - mid)))
    return (triangles * 2 / (high - low)).astype(np.float32)  # unit area


FILTERS = mel_filters()
WINDOW = np.hanning(FRAME).astype(np.float32)


def decode(path, ffmpeg, features_only=False, measure_loudness=True):
    seconds = FEATURE_SECONDS if features_only else MAX_SECONDS
    command = [ffmpeg, "-hide_banner", "-nostdin", "-v", "info" if measure_loudness else "error",
               "-nostats", "-i", path]
    if measure_loudness:
        # The meter sees the source channels for the full track. Only the PCM
        # output used for rhythm, harmony and genre has a duration limit.
        command += ["-map", "0:a:0", "-af", "ebur128=framelog=verbose", "-f", "null", "-"]
    command += ["-map", "0:a:0", "-t", str(seconds),
                "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"]
    done = subprocess.run(command, capture_output=True, timeout=300)
    audio = np.frombuffer(done.stdout, dtype="<f4")
    diagnostic = done.stderr.decode("utf-8", "replace")
    if audio.size < FRAME:
        messages = diagnostic.strip().splitlines()
        raise ValueError(messages[-1] if messages else "no audio found")

    loudness = None
    if measure_loudness:
        # ebur128 prints -70 when every block falls below its absolute gate.
        match = re.search(r"Integrated loudness:\s+I:\s*(-?\d+(?:\.\d+)?) LUFS", diagnostic)
        if not match:
            raise ValueError("FFmpeg did not report integrated loudness")
        if float(match[1]) > -70:
            loudness = float(match[1])
    return audio, loudness


def analysis_windows(audio):
    window_size = RATE * ANALYSIS_WINDOW_SECONDS
    if audio.size <= window_size:
        return [audio]
    count = min(3, (audio.size + window_size - 1) // window_size)
    return [audio[start:start + window_size]
            for start in np.linspace(0, audio.size - window_size, count, dtype=int)]


def spectrum(audio, window, hop):
    frames = np.lib.stride_tricks.sliding_window_view(audio, window.size)[::hop]
    transformed = np.fft.rfft(frames * window, axis=1)
    return np.abs(transformed).astype(np.float32)


ONSET_WINDOW = np.hanning(ONSET_FRAME).astype(np.float32)
CHROMA_WINDOW = np.hanning(CHROMA_FRAME).astype(np.float32)
ONSET_BAND_STARTS = np.searchsorted(
    np.fft.rfftfreq(ONSET_FRAME, 1 / RATE), [0, 100, 250, 650, 1600, 4000]
)
CHROMA_FREQS = np.fft.rfftfreq(CHROMA_FRAME, 1 / RATE)
CHROMA_BINS = np.flatnonzero((CHROMA_FREQS >= 50) & (CHROMA_FREQS <= 2500))
KEY_TEMPLATES = np.array([
    np.roll(np.asarray(profile) - np.mean(profile), root)
    for profile in KEY_PROFILES.values()
    for root in range(12)
])
KEY_TEMPLATES /= np.linalg.norm(KEY_TEMPLATES, axis=1, keepdims=True)


def onset_envelope(audio):
    magnitude = spectrum(audio, ONSET_WINDOW, ONSET_HOP)
    bands = np.add.reduceat(magnitude, ONSET_BAND_STARTS, axis=1)
    reference = np.percentile(bands, 90, axis=0)
    scale = np.maximum(reference, max(reference.max() * 0.06, 0.035))
    log_bands = np.log1p(12 * bands / scale)
    increases = np.maximum(0, np.diff(log_bands, axis=0))
    return np.average(increases, axis=1, weights=[1.5, 1.3, 1, 1, 1, 0.8])


def estimate_bpm(envelopes):
    frames_per_minute = 60 * RATE / ONSET_HOP
    first_lag = int(np.ceil(frames_per_minute / 205))
    last_lag = int(np.floor(frames_per_minute / 55))
    lags = np.arange(last_lag + 2)
    correlations = []
    for envelope in envelopes:
        if envelope.size < 4 * last_lag or np.max(envelope) < 0.06:
            continue
        centered = envelope - envelope.mean()
        transform = np.fft.rfft(centered, n=2 * centered.size)
        autocorrelation = np.fft.irfft(np.abs(transform) ** 2)[:lags.size]
        if autocorrelation[0] > 0:
            correlations.append(autocorrelation / autocorrelation[0] /
                                (1 - lags / centered.size))
    if not correlations:
        return None

    correlation = np.mean(correlations, axis=0)
    peaks = np.flatnonzero(
        (correlation[1:-1] >= correlation[:-2]) & (correlation[1:-1] > correlation[2:])
    ) + 1
    peaks = peaks[(peaks >= first_lag) & (peaks <= last_lag)]
    if not peaks.size:
        return None

    # A broad tempo prior breaks ties between periodic subdivisions.
    tempos = frames_per_minute / peaks
    weights = np.exp(-0.5 * (np.log2(tempos / 120) / 0.85) ** 2)
    lag = peaks[np.argmax(correlation[peaks] * weights)]
    # When a strong shorter period explains the same correlation peak, keep
    # the shorter pulse. This avoids half-time estimates for fast tracks.
    subdivisions = peaks[
        (np.minimum(abs(peaks * 2 - lag), abs(peaks * 3 - lag)) <= 2) &
        (correlation[peaks] >= max(0.65, correlation[lag] * 0.84))
    ]
    if subdivisions.size:
        lag = subdivisions[0]
    # The peak needs to stand above the background periodicity of the clip.
    if correlation[lag] < max(0.20, np.median(correlation[first_lag:last_lag + 1]) + 0.15):
        return None

    left, center, right = correlation[lag - 1:lag + 2]
    curvature = left - 2 * center + right
    offset = (left - right) / (2 * curvature) if curvature < 0 else 0
    return round(float(frames_per_minute / (lag + offset)), 1)


def harmonic_features(magnitude):
    total = magnitude.sum(axis=1)
    active_frames = total > max(float(np.max(total)) * 0.025, 0.05)
    if not np.any(active_frames):
        return np.zeros(12), 0.0

    active = magnitude[active_frames]
    centroid = np.mean((active @ CHROMA_FREQS) / total[active_frames])

    center = active[:, CHROMA_BINS]
    left = active[:, CHROMA_BINS - 1]
    right = active[:, CHROMA_BINS + 1]
    rows, columns = np.nonzero((center > left) & (center >= right) &
                               (center > np.max(active, axis=1, keepdims=True) * 0.025))
    if not rows.size:
        return np.zeros(12), float(centroid)

    peak = center[rows, columns]
    log_left = np.log(np.maximum(left[rows, columns], 1e-8))
    log_center = np.log(peak)
    log_right = np.log(np.maximum(right[rows, columns], 1e-8))
    offset = (log_left - log_right) / (2 * (log_left - 2 * log_center + log_right))
    frequency = (CHROMA_BINS[columns] + offset) * RATE / CHROMA_FRAME
    pitches = 69 + 12 * np.log2(frequency / 440)
    notes = np.rint(pitches).astype(int)
    # Prefer spectrally strong, well-tuned peaks and limit the influence of
    # upper harmonics while retaining notes from the full usable register.
    weights = (peak ** 1.1 * np.exp(-5 * (pitches - notes) ** 2) /
               np.maximum(frequency / 400, 1) ** 0.35)
    chroma = np.bincount(notes % 12, weights=weights, minlength=12)
    return chroma / chroma.sum(), float(centroid)


def estimate_key(chroma):
    if np.count_nonzero(chroma >= chroma.max() * 0.17) < 3 or not chroma.sum():
        return None
    centered = chroma - chroma.mean()
    norm = np.linalg.norm(centered)
    if norm == 0:
        return None
    scores = KEY_TEMPLATES @ (centered / norm)
    top_two = np.argsort(scores)[-2:]
    runner_up, best = top_two
    if scores[best] < 0.50 or scores[best] - scores[runner_up] < 0.035:
        return None

    return f"{KEY_NAMES[best % 12]} {('major', 'minor')[best // 12]}"


def measure_features(audio, loudness):
    if not np.isfinite(audio).all():
        raise ValueError("decoded audio contains invalid samples")

    windows = analysis_windows(audio)
    envelopes = [onset_envelope(window) for window in windows if window.size > ONSET_FRAME]
    harmonics = [
        harmonic_features(spectrum(window, CHROMA_WINDOW, CHROMA_HOP))
        for window in windows if window.size >= CHROMA_FRAME
    ]
    bpm = estimate_bpm(envelopes)
    chroma = sum((entry[0] for entry in harmonics), np.zeros(12))
    key = estimate_key(chroma)
    rms = np.mean([np.mean(window ** 2) for window in windows]) ** 0.5
    rms_db = float(20 * np.log10(max(rms, 1e-8)))
    if rms_db < -72 and loudness is None:
        return {"bpm": None, "key": None, "energy": 0.0, "valence": 0.5, "loudness": None}

    brightness = np.mean([np.clip((entry[1] - 250) / 2800, 0, 1)
                          for entry in harmonics]) if harmonics else 0
    drive = np.mean([np.clip(np.percentile(envelope, 92) / 0.55, 0, 1)
                     for envelope in envelopes]) if envelopes else 0
    level = np.clip(((loudness if loudness is not None else rms_db) + 55) / 48, 0, 1)
    energy = 0.65 * level + 0.2 * brightness + 0.15 * drive

    # Valence is a musical mood heuristic based on mode, pace and timbre.
    mode = (0.18 if key.endswith(" major") else -0.18) if key else 0
    pace = np.clip((bpm - 110) / 75, -0.8, 0.8) if bpm is not None else 0
    valence = 0.5 + mode + 0.14 * pace + 0.12 * (energy - 0.5) + 0.08 * (brightness - 0.5)
    return {"bpm": bpm, "key": key, "energy": round(float(energy), 3),
            "valence": round(float(np.clip(valence, 0, 1)), 3), "loudness": loudness}


def patches(audio):
    frames = np.lib.stride_tricks.sliding_window_view(audio, FRAME)[::HOP]
    power = np.abs(np.fft.rfft(frames * WINDOW, axis=1)).astype(np.float32) ** 2
    mel = np.log10(1 + 10000 * (power @ FILTERS.T))
    if len(mel) < PATCH:  # a clip shorter than one patch is repeated to fill it
        mel = np.tile(mel, (PATCH // len(mel) + 1, 1))
    count = len(mel) // PATCH
    return mel[:count * PATCH].reshape(count, PATCH, BANDS).astype(np.float32)


def classify(session, labels, audio):
    if not np.isfinite(audio).all():
        raise ValueError("decoded audio contains invalid samples")
    batch = patches(audio)
    name = session.get_inputs()[0].name
    output = session.get_outputs()[0].name
    scores = np.concatenate([
        session.run([output], {name: batch[i:i + BATCH]})[0]
        for i in range(0, len(batch), BATCH)
    ]).mean(axis=0)
    if not np.isfinite(scores).all():
        raise ValueError("genre model returned invalid scores")
    styles = []
    for index in np.argsort(scores)[::-1][:TOP_STYLES]:
        genre, _, style = labels[index].partition("---")
        styles.append({"genre": genre, "style": style, "score": round(float(scores[index]), 4)})
    # A genre scores the sum of its styles, so one split across several close
    # subgenres is not beaten by a single style elsewhere.
    totals = {}
    for entry in styles:
        totals[entry["genre"]] = totals.get(entry["genre"], 0) + entry["score"]
    genre = max(totals, key=totals.get)
    best = next(entry for entry in styles if entry["genre"] == genre)
    share = totals[genre] / (sum(totals.values()) or 1)
    return {"genre": genre, "style": best["style"], "score": best["score"],
            "share": round(share, 3), "styles": styles}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, help="folder holding the model files")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")

    session = None
    labels = None
    for line in sys.stdin:
        if not line.strip():
            continue
        audio = None
        path = None
        result = {}
        try:
            request = json.loads(line)
            requested_path = request["path"] if isinstance(request, dict) else request
            if not isinstance(requested_path, str):
                raise ValueError("request must include a file path string")
            path = requested_path
            features_only = isinstance(request, dict) and request.get("featuresOnly") is True
            try:
                audio, loudness = decode(path, args.ffmpeg, features_only)
                result["features"] = measure_features(audio[:FEATURE_SECONDS * RATE], loudness)
            except Exception as error:
                result["featureError"] = str(error)[:300]
                if not features_only and audio is None:
                    audio, _ = decode(path, args.ffmpeg, measure_loudness=False)
            if not features_only:
                if session is None:
                    session, labels = load_model(args.model)
                result.update(classify(session, labels, audio))
        except Exception as error:  # one bad request must not stop the worker
            result["error"] = str(error)[:300]
        result["path"] = path
        print(json.dumps(result, allow_nan=False), flush=True)


def load_model(model):
    import onnxruntime as ort

    with open(os.path.join(model, "discogs-effnet.json"), encoding="utf-8") as handle:
        labels = json.load(handle)["classes"]
    session = ort.InferenceSession(os.path.join(model, "discogs-effnet.onnx"),
                                   providers=["CPUExecutionProvider"])

    return session, labels


if __name__ == "__main__":
    main()
