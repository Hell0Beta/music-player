"""Synthetic signal checks for the music analyzer worker."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import wave

import numpy as np

WEB = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WEB))

import classify


def time_axis(seconds):
    return np.arange(int(seconds * classify.RATE)) / classify.RATE


def pulse_train(bpm):
    time = time_axis(12)
    phase = np.mod(time + 0.10, 60 / bpm)
    return (0.5 * (phase < 0.065) * np.exp(-45 * phase) *
            (np.sin(2 * np.pi * 90 * phase) + 0.2 * np.sin(2 * np.pi * 1260 * phase)))


def chord(notes):
    time = time_axis(6)
    frequencies = 440 * 2 ** ((np.asarray(notes) - 69) / 12)
    return 0.15 * np.sin(2 * np.pi * frequencies[:, None] * time).sum(axis=0)


def write_wave(path, audio):
    samples = np.rint(32767 * audio).astype("<i2")
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, classify.RATE, samples.size, "NONE", "not compressed"))
        stream.writeframes(samples.tobytes())


class AudioFeaturesTest(unittest.TestCase):
    def test_pulse_train_tempos(self):
        for bpm in (73, 95, 120, 153, 179):
            with self.subTest(bpm=bpm):
                result = classify.measure_features(pulse_train(bpm), None)
                self.assertIsNotNone(result["bpm"])
                self.assertAlmostEqual(result["bpm"], bpm, delta=1.0)

    def test_tonal_modes_and_valence(self):
        major = classify.measure_features(chord([60, 64, 67]), None)
        minor = classify.measure_features(chord([57, 60, 64]), None)
        self.assertEqual(major["key"], "C major")
        self.assertEqual(minor["key"], "A minor")
        self.assertGreater(major["valence"], minor["valence"])
        self.assertIsNone(major["bpm"])
        self.assertIsNone(minor["bpm"])

    def test_silent_music_features_are_neutral(self):
        result = classify.measure_features(np.zeros(3 * classify.RATE), None)
        self.assertEqual(result, {
            "bpm": None, "key": None, "energy": 0.0, "valence": 0.5, "loudness": None,
        })

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg is required")
    def test_loudness_relative_level_and_pcm_limit(self):
        time = time_axis(4)
        tone = np.sin(2 * np.pi * 997 * time)
        quiet = tone * 0.1
        loud = tone * 0.5
        with tempfile.TemporaryDirectory() as directory:
            quiet_path = Path(directory, "quiet.wav")
            loud_path = Path(directory, "loud.wav")
            layered_path = Path(directory, "level-change.wav")
            write_wave(quiet_path, quiet)
            write_wave(loud_path, loud)
            write_wave(layered_path, np.concatenate([quiet[:2 * classify.RATE], loud]))

            with patch.object(classify, "FEATURE_SECONDS", 1):
                quiet_pcm, quiet_lufs = classify.decode(str(quiet_path), "ffmpeg", True)
                loud_pcm, loud_lufs = classify.decode(str(loud_path), "ffmpeg", True)
                layered_pcm, layered_lufs = classify.decode(str(layered_path), "ffmpeg", True)

        self.assertEqual(quiet_pcm.size, classify.RATE)
        np.testing.assert_allclose(layered_pcm, quiet_pcm)
        self.assertAlmostEqual(loud_lufs - quiet_lufs, 20 * np.log10(5), delta=0.2)
        self.assertGreater(layered_lufs, quiet_lufs + 10)
        self.assertLess(layered_lufs, loud_lufs)
        self.assertGreater(classify.measure_features(loud_pcm, loud_lufs)["energy"],
                           classify.measure_features(quiet_pcm, quiet_lufs)["energy"])

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg is required")
    def test_features_only_protocol_without_model(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "chord.wav")
            write_wave(path, chord([60, 64, 67]))
            requests = [
                {"path": str(path.with_suffix(".missing")), "featuresOnly": True},
                {"path": str(path), "featuresOnly": True},
            ]
            result = subprocess.run(
                [sys.executable, "-B", str(WEB / "classify.py"), "--model",
                 str(Path(directory, "missing-model"))],
                input="\n".join(map(json.dumps, requests)),
                capture_output=True, text=True, check=True, timeout=15,
            )

        failed, succeeded = map(json.loads, result.stdout.splitlines())
        self.assertIn("featureError", failed)
        self.assertEqual(succeeded["path"], str(path))
        self.assertEqual(succeeded["features"]["key"], "C major")
        self.assertIsInstance(succeeded["features"]["loudness"], float)


if __name__ == "__main__":
    unittest.main()
