'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MusicPlayback = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function clampIndex(index, total) {
    const count = Math.max(0, Number(total) || 0);
    if (!count) return -1;
    const value = Number(index);
    if (!Number.isFinite(value)) return 0;
    return Math.min(count - 1, Math.max(0, Math.trunc(value)));
  }

  function resolveIndexById(tracks, id, fallback) {
    const list = Array.isArray(tracks) ? tracks : [];
    if (id) {
      const found = list.findIndex(track => track && track.id === id);
      if (found >= 0) return found;
    }
    return clampIndex(fallback, list.length);
  }

  function randomIndex(current, total, random) {
    const count = Math.max(0, Number(total) || 0);
    if (!count) return -1;
    if (count === 1) return 0;
    const value = Number(current);
    const exclude = Number.isFinite(value) ? Math.trunc(value) : -1;
    const rng = typeof random === 'function' ? random : Math.random;
    const pick = Math.min(count - 2, Math.max(0, Math.floor(rng() * (count - 1))));
    return pick >= exclude ? pick + 1 : pick;
  }

  function nextIndex(current, total, options) {
    const opts = options || {};
    const count = Math.max(0, Number(total) || 0);
    if (!count) return -1;
    if (opts.shuffle) return randomIndex(current, count, opts.random);
    const index = clampIndex(current, count);
    if (index < count - 1) return index + 1;
    if (opts.repeat === 'off') return -1;
    return 0;
  }

  function previousIndex(current, total, options) {
    const opts = options || {};
    const count = Math.max(0, Number(total) || 0);
    if (!count) return -1;
    const history = Array.isArray(opts.history) ? opts.history : [];
    if (opts.shuffle && history.length) {
      const previous = Number(history[history.length - 1]);
      if (Number.isInteger(previous) && previous >= 0 && previous < count) return previous;
    }
    const index = clampIndex(current, count);
    return index <= 0 ? count - 1 : index - 1;
  }

  const shuffleModes = Object.freeze([
    'classic', 'flow', 'chill', 'energize', 'variety',
    'late-night', 'melancholy', 'focus', 'gym', 'party', 'journey', 'sad', 'intimate'
  ]);

  const calmStyle = /\b(acoustic|ambient|ballad|chillwave|cloud rap|downtempo|dream pop|drone|easy listening|folk|lo fi|lounge|neo soul|new age|smooth jazz|soft rock|trip hop)\b/;
  const energeticStyle = /\b(breakbeat|dance pop|dancehall|drum n bass|drum and bass|dubstep|electro|euro disco|eurodance|gabber|hardcore|hardstyle|house|punk|reggaeton|speed metal|techno|thrash|trance|trap)\b/;
  // Keep the original Chill vocabulary independent of Journey’s broader fallbacks.
  const chillPreferred = /\b(acoustic|ambient|ballad|chillwave|cloud rap|downtempo|dream pop|drone|easy listening|lounge|neo soul|new age|smooth jazz|soft rock|trip hop)\b/;
  const chillDiscouraged = /\b(breakbeat|dance pop|dancehall|drum n bass|dubstep|electro|euro disco|eurodance|gabber|hardcore|hardstyle|house|punk|reggaeton|speed metal|techno|thrash|trance|trap)\b/;
  const styleProfiles = {
    chill: { prefer: chillPreferred, avoid: chillDiscouraged },
    energize: { prefer: chillDiscouraged, avoid: chillPreferred },
    'late-night': {
      prefer: /\b(after hours|ambient|chillwave|cloud rap|dark jazz|deep house|downtempo|dream pop|late night|lo fi|lounge|noir|quiet storm|smooth jazz|trip hop|vaporwave|jazzy hip hop|city pop|contemporary r b)\b/,
      avoid: /\b(dance pop|eurodance|hardcore|hardstyle|speed metal|punk|thrash|jumpstyle|heavy metal|dubstep)\b/
    },
    'melancholy': {
      prefer: /\b(chamber pop|darkwave|dream pop|ethereal wave|gothic folk|melancholy|melancholic|noir|post rock|shoegaze|slowcore|coldwave|chillwave|indie folk|impressionist|neofolk)\b/,
      avoid: /\b(bubblegum|dance pop|eurodance|happy hardcore|disco|reggaeton|funk|hardstyle|salsa|trap)\b/
    },
    'focus': {
      prefer: /\b(ambient|background|baroque|classical|drone|minimalism|minimal piano|instrumental|lo fi|new age|piano solo|soundtrack|score|impressionist|downtempo)\b/,
      avoid: /\b(hardcore|hardstyle|punk|metal|trap|gangsta|vocal|dancehall|dubstep|reggaeton|spoken word|dance pop)\b/
    },
    'gym': {
      prefer: /\b(big beat|breakbeat|drum n bass|drum and bass|dubstep|electro house|gabber|hard rock|hardcore|hardstyle|heavy metal|industrial|metalcore|speed metal|thrash|trap|nu metal|jumpstyle|power metal|grime)\b/,
      avoid: /\b(ambient|ballad|downtempo|drone|lounge|new age|soft rock|smooth jazz|easy listening|acoustic|dream pop)\b/
    },
    'party': {
      prefer: /\b(afrobeats|club|dance pop|dancehall|disco|electro swing|eurodance|funk|house|reggaeton|salsa|soca|k pop|pop rap|uk garage|highlife|synth pop)\b/,
      avoid: /\b(ambient|ballad|doom metal|drone|downtempo|new age|slowcore|easy listening|spoken word|sadcore|post rock)\b/
    },
    'sad': {
      prefer: /\b(heartbreak|sad|sadcore|slowcore|depressive|emo|funeral doom|lament|torch song|piano ballad|folk ballad|ballad|dark ambient|country blues|gothic metal|goth rock)\b/,
      avoid: /\b(bubblegum|dance pop|eurodance|dancehall|happy hardcore|funk|disco|house|reggaeton|salsa|power pop|party|jumpstyle)\b/
    },
    'intimate': {
      prefer: /\b(acoustic|acoustic soul|bedroom pop|bossa nova|contemporary r b|fingerstyle|intimate|jazz vocal|neo soul|quiet storm|r b|singer songwriter|smooth soul|soft jazz|soul ballad|unplugged|soul|rnb swing|rhythm blues|lovers rock|smooth jazz)\b/,
      avoid: /\b(hardcore|hardstyle|metal|industrial|dubstep|punk|trap|thrash|techno|breakbeat|gangsta|grime|drum n bass)\b/
    }
  };

  const noteOffsets = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const emptyFeatures = Object.freeze({ bpm: null, key: null, energy: null, valence: null, loudness: null });

  function labelText(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
  }

  function knownGenre(value) {
    const genre = labelText(value);
    return genre === 'unsure' || genre === 'unclassified' ? '' : genre;
  }

  function musicalKey(value) {
    const match = /^([a-g])([#♯b♭]?)\s+(major|minor)$/.exec(labelText(value));
    if (!match) return null;
    const [, note, accidental, scale] = match;
    const offset = accidental === '#' || accidental === '♯' ? 1 : accidental ? -1 : 0;
    return { pitch: (noteOffsets[note] + offset + 12) % 12, minor: scale === 'minor' };
  }

  function measured(value, min, max) {
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  }

  function trackLabel(track, labels, useAudio = true) {
    const raw = track && labels && Object.prototype.hasOwnProperty.call(labels, track.id) && labels[track.id];
    const genre = knownGenre(raw && raw.genre);
    const style = genre ? labelText(raw.style).replace(/[^a-z0-9]+/g, ' ').trim() : '';
    const rawFeatures = useAudio && raw && raw.features;
    const features = rawFeatures ? {
      bpm: measured(rawFeatures.bpm, 1, 999),
      key: musicalKey(rawFeatures.key),
      energy: measured(rawFeatures.energy, 0, 1),
      valence: measured(rawFeatures.valence, 0, 1),
      loudness: measured(rawFeatures.loudness, -100, 20)
    } : emptyFeatures;
    return {
      genre,
      style,
      related: genre && Array.isArray(raw.related) ? raw.related.map(knownGenre).filter(Boolean) : [],
      features
    };
  }

  function genreAffinity(current, candidate) {
    if (!current.genre || !candidate.genre) return 0;
    if (current.genre === candidate.genre) return 3;
    if (current.style && current.style === candidate.style) return 2;
    if (current.related.includes(candidate.genre) || candidate.related.includes(current.genre)) return 2;
    return current.related.some(genre => candidate.related.includes(genre)) ? 1 : 0;
  }

  function closeness(distance, span) {
    return 1 - Math.min(2, distance / span);
  }

  function tempoDistance(bpm, target, octavePenalty) {
    const octaves = Math.abs(Math.log2(bpm / target));
    return Math.min(octaves, Math.abs(octaves - 1) + octavePenalty);
  }

  function harmonicFit(current, candidate) {
    const difference = (candidate.pitch - current.pitch + 12) % 12;
    if (current.minor === candidate.minor) {
      if (difference === 0) return 0.46;
      if (difference === 5 || difference === 7) return 0.34;
    } else {
      if (difference === (current.minor ? 3 : 9)) return 0.42;
      if (difference === 0) return 0.12;
    }
    return -0.25;
  }

  function transitionFit(current, candidate) {
    let score = 0;
    if (current.key && candidate.key) score += harmonicFit(current.key, candidate.key);
    if (current.bpm !== null && candidate.bpm !== null) {
      score += 0.37 * closeness(tempoDistance(candidate.bpm, current.bpm, 0.025), 0.17);
    }
    if (current.loudness !== null && candidate.loudness !== null) {
      score += 0.32 * closeness(Math.abs(candidate.loudness - current.loudness), 7);
    }
    if (current.energy !== null && candidate.energy !== null) {
      score += 0.15 * closeness(Math.abs(candidate.energy - current.energy), 0.35);
    }
    if (current.valence !== null && candidate.valence !== null) {
      score += 0.11 * closeness(Math.abs(candidate.valence - current.valence), 0.4);
    }
    return score;
  }

  const MOOD_COOLDOWN = 15;
  const moodModes = Object.freeze(Object.keys(styleProfiles));

  function isMoodMode(mode) {
    return Object.prototype.hasOwnProperty.call(styleProfiles, mode);
  }

  // A replay counts as another play. Resuming the same song does not.
  function rememberPlay(recent, id) {
    if (!id || recent[recent.length - 1] === id) return;
    recent.push(id);
    if (recent.length > MOOD_COOLDOWN) recent.splice(0, recent.length - MOOD_COOLDOWN);
  }

  function moodExclusions(tracks, recent, currentId) {
    const source = new Set(tracks.map(track => track.id));
    const blocked = new Set();
    // Newest first so a manual replay renews that song's cooldown.
    if (source.has(currentId)) blocked.add(currentId);
    for (let i = recent.length - 1; i >= Math.max(0, recent.length - MOOD_COOLDOWN); i--) {
      if (source.has(recent[i])) blocked.add(recent[i]);
    }
    // When the whole source is cooling down, release its least recent song.
    if (blocked.size === source.size && blocked.size > 1) {
      const ids = Array.from(blocked);
      blocked.delete(ids[ids.length - 1]);
    }
    return blocked;
  }

  function styleWeight(profile, style) {
    const preferred = profile.prefer.test(style);
    const discouraged = profile.avoid.test(style);
    if (preferred === discouraged) return 1;
    return preferred ? 2.35 : 0.62;
  }

  function auditMoods(tracks, labels) {
    const counts = {};
    for (const mode of moodModes) counts[mode] = 0;
    if (!Array.isArray(tracks)) return counts;
    const seen = new Set();
    for (const track of tracks) {
      if (!track || track.id == null || track.id === '' || seen.has(track.id)) continue;
      seen.add(track.id);
      const label = trackLabel(track, labels, false);
      if (!label.genre || !label.style) continue;
      for (const mode of moodModes) {
        if (styleWeight(styleProfiles[mode], label.style) > 1) counts[mode]++;
      }
    }
    return counts;
  }

  function trackWeight(mode, affinity, run, current, candidate) {
    if (mode === 'classic') return 1;
    if (mode === 'variety') return [2.5, 1.5, 0.7, 0.2][affinity];
    const transition = affinity === 3 ? (run === 1 ? 1.9 : 0.78) : [0.8, 1.25, 1.8][affinity];
    const repeatsStyle = candidate.style && candidate.style === current.style;
    const weight = isMoodMode(mode)
      ? styleWeight(styleProfiles[mode], candidate.style)
      : Math.exp(transitionFit(current.features, candidate.features));
    return transition * weight * (repeatsStyle ? 0.75 : 1);
  }

  function weightedPick(items, weight, random) {
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    let remaining = random() * total;
    for (const item of items) {
      remaining -= weight(item);
      if (remaining < 0) return item;
    }
    return items[items.length - 1];
  }

  // The caller owns cycle renewal and history. Pick a genre first, then a
  // song in it. Square-root counts let small genres compete early while
  // leaving enough room for larger genres to keep appearing across a cycle.
  function genreNext(tracks, currentIndex, labels, options) {
    const list = Array.isArray(tracks) ? tracks : [];
    const { mode = 'flow', played = new Set(), recent = [], random = Math.random } = options || {};
    const useAudio = mode === 'flow' || mode === 'journey';
    const current = list[currentIndex];
    const currentLabel = trackLabel(current, labels, useAudio);
    const currentArtist = labelText(current && current.artist);
    let run = 1;
    for (let i = recent.length - 1; i >= 0 && run < 3 && currentLabel.genre; i--) {
      if (trackLabel(recent[i], labels, useAudio).genre !== currentLabel.genre) break;
      run++;
    }

    const remaining = [];
    for (let index = 0; index < list.length; index++) {
      const track = list[index];
      if (!track || index === currentIndex || (current && current.id != null && current.id === track.id)
        || (track.id != null && played.has(track.id))) continue;
      remaining.push({
        index,
        label: trackLabel(track, labels, useAudio),
        repeatsArtist: Boolean(currentArtist && currentArtist === labelText(track.artist))
      });
    }
    if (!remaining.length) return -1;

    const differentArtist = remaining.filter(candidate => !candidate.repeatsArtist);
    const candidates = differentArtist.length ? differentArtist : remaining;
    const breaksRun = mode !== 'classic' && run >= 3
      && candidates.some(candidate => candidate.label.genre !== currentLabel.genre);
    const buckets = new Map();
    for (const candidate of candidates) {
      const { genre } = candidate.label;
      const sameGenre = genre && genre === currentLabel.genre;
      if (breaksRun && sameGenre) continue;
      let bucket = buckets.get(genre);
      if (!bucket) {
        bucket = { genre, songs: [], total: 0 };
        buckets.set(genre, bucket);
      }
      const affinity = genreAffinity(currentLabel, candidate.label);
      // An unknown label is a neutral transition because there is no known
      // overlap or distance to score.
      const weight = (!genre || !currentLabel.genre) && mode === 'variety'
        ? 1
        : trackWeight(mode, affinity, run, currentLabel, candidate.label);
      bucket.songs.push({ index: candidate.index, weight });
      bucket.total += weight;
    }

    const choices = Array.from(buckets.values());
    // If spending another break now would leave too few to separate a large
    // known genre into groups of three, use that genre while the run allows it.
    const needsBreaks = mode !== 'classic' && choices.find(item => (
      item.genre && item.songs.length > 3 * (candidates.length - item.songs.length)
    ));
    const bucket = needsBreaks || weightedPick(choices, item => (
      mode === 'classic' ? item.total : item.total / Math.sqrt(item.songs.length)
    ), random);
    return weightedPick(bucket.songs, song => song.weight, random).index;
  }

  const journeyLength = 16;

  function journeyPhase(index, length) {
    const progress = index / Math.max(1, length - 1);
    if (progress < 0.2) return 'Opening';
    if (progress < 0.55) return 'Build';
    if (progress < 0.72) return 'Peak';
    return 'Cooldown';
  }

  function journeyTarget(index, length) {
    const progress = index / Math.max(1, length - 1);
    if (progress < 0.55) return 0.33 + progress;
    if (progress < 0.72) return 0.9;
    return 0.72 - (progress - 0.72) * 1.45;
  }

  function journeyEnergy(label) {
    const style = label.style || label.genre;
    if (calmStyle.test(style)) return 0.3;
    if (energeticStyle.test(style)) return 0.8;
    return null;
  }

  // Mastering can compress an entire library into a narrow range. Calibrate
  // the arc to this source while using absolute values for sparse or flat data.
  function journeyScale(candidates, feature, minimumSpread, fallbackLow, fallbackHigh) {
    const values = candidates.map(candidate => candidate.label.features[feature])
      .filter(value => value !== null)
      .sort((a, b) => a - b);
    let low = values[Math.floor((values.length - 1) * 0.08)];
    let high = values[Math.ceil((values.length - 1) * 0.92)];
    if (values.length < 5 || high - low < minimumSpread) {
      low = fallbackLow;
      high = fallbackHigh;
    }
    return value => value === null ? null : Math.min(1, Math.max(0, (value - low) / (high - low)));
  }

  function journeyFit(current, candidate, targetEnergy) {
    const { bpm, valence } = candidate.label.features;
    const targetBpm = 70 + 75 * targetEnergy;
    const targetValence = 0.35 + 0.4 * targetEnergy;
    let fit = candidate.energy === null ? 0 : 2.4 * closeness(Math.abs(candidate.energy - targetEnergy), 0.32);
    if (bpm !== null) fit += 0.55 * closeness(tempoDistance(bpm, targetBpm, 0.08), 0.38);
    if (candidate.loudness !== null) fit += 0.45 * closeness(Math.abs(candidate.loudness - targetEnergy), 0.38);
    if (valence !== null) fit += 0.28 * closeness(Math.abs(valence - targetValence), 0.38);
    const affinity = genreAffinity(current, candidate.label);
    const genreFit = [0, 0.13, 0.27, 0.3][affinity];
    return fit + genreFit + 0.75 * transitionFit(current.features, candidate.label.features);
  }

  function planJourney(tracks, currentIndex, labels, options) {
    const list = Array.isArray(tracks) ? tracks : [];
    const { played = new Set(), recent = [], random = Math.random } = options || {};
    const current = list[currentIndex];
    let currentLabel = trackLabel(current, labels);
    let currentArtist = labelText(current && current.artist);
    let run = 1;
    for (let i = recent.length - 1; i >= 0 && run < 3 && currentLabel.genre; i--) {
      if (trackLabel(recent[i], labels).genre !== currentLabel.genre) break;
      run++;
    }

    const seen = new Set(played);
    if (current) seen.add(current.id);
    const remaining = [];
    const pools = new Map();
    const artistCounts = new Map();
    for (const track of list) {
      if (!track || track.id == null || seen.has(track.id)) continue;
      const label = trackLabel(track, labels);
      const artist = labelText(track.artist);
      const song = { id: track.id, artist, label };
      let pool = pools.get(label.genre);
      if (!pool) {
        pool = { genre: label.genre, songs: [], artists: new Map() };
        pools.set(label.genre, pool);
      }
      pool.songs.push(song);
      pool.artists.set(artist, (pool.artists.get(artist) || 0) + 1);
      artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      remaining.push(song);
      seen.add(track.id);
    }

    const energyScale = journeyScale(remaining, 'energy', 0.025, 0, 1);
    const loudnessScale = journeyScale(remaining, 'loudness', 1, -25, -7);
    for (const song of remaining) {
      const { energy, loudness } = song.label.features;
      song.energy = energy === null ? journeyEnergy(song.label) : energyScale(energy);
      song.loudness = loudnessScale(loudness);
    }

    const length = Math.min(journeyLength, remaining.length);
    const plan = [];
    for (let index = 0; index < length; index++) {
      const available = remaining.length - index;
      const artistCount = currentArtist ? artistCounts.get(currentArtist) || 0 : 0;
      const avoidArtist = artistCount > 0 && artistCount < available;
      const availableCount = available - (avoidArtist ? artistCount : 0);
      const countForPool = pool => pool ? pool.songs.length - (avoidArtist ? pool.artists.get(currentArtist) || 0 : 0) : 0;
      const currentGenreCount = countForPool(pools.get(currentLabel.genre));
      const breaksRun = run >= 3 && availableCount > currentGenreCount;
      const groups = [];
      for (const pool of pools.values()) {
        if (breaksRun && pool.genre === currentLabel.genre) continue;
        const count = countForPool(pool);
        if (!count) continue;
        // Keep enough genre changes in reserve to separate large groups.
        if (pool.genre && count > 3 * (availableCount - count)) {
          groups.length = 0;
          groups.push(pool);
          break;
        }
        groups.push(pool);
      }

      const target = journeyTarget(index, length);
      let bestScore = -Infinity;
      let chosenPool;
      let next;
      // Keep the guard counts exact while bounding the transition scoring.
      const sampleSize = groups.reduce((total, pool) => total + pool.songs.length, 0);
      const step = Math.max(1, sampleSize / 512);
      let position = step === 1 ? 0 : random() * step;
      for (const pool of groups) {
        const repeatsGenre = run > 1 && pool.genre && pool.genre === currentLabel.genre;
        for (; position < pool.songs.length; position += step) {
          const candidate = pool.songs[Math.floor(position)];
          if (avoidArtist && candidate.artist === currentArtist) continue;
          const score = journeyFit(currentLabel, candidate, target) - (repeatsGenre ? 0.2 : 0) + 0.55 * random();
          if (score > bestScore) {
            bestScore = score;
            chosenPool = pool;
            next = candidate;
          }
        }
        position -= pool.songs.length;
      }
      if (!next) {
        chosenPool = groups[0];
        next = chosenPool.songs.find(song => !avoidArtist || song.artist !== currentArtist);
      }
      plan.push(next.id);
      chosenPool.songs.splice(chosenPool.songs.indexOf(next), 1);
      chosenPool.artists.set(next.artist, chosenPool.artists.get(next.artist) - 1);
      artistCounts.set(next.artist, artistCounts.get(next.artist) - 1);
      run = next.label.genre && next.label.genre === currentLabel.genre ? run + 1 : 1;
      currentLabel = next.label;
      currentArtist = next.artist;
    }
    return plan;
  }

  const defaultCollator = typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    : null;

  // Sorts a copy of a track list for display/playback order. Stable: ties keep
  // their original order. Tracks missing the key (no artist, unknown date)
  // stay at the end in both directions. "queue" keeps the original order.
  function sortTracks(list, sort, dir, collator) {
    const tracks = Array.isArray(list) ? list : [];
    const desc = dir === 'desc';
    if (!sort || sort === 'queue') return desc ? tracks.slice().reverse() : tracks;
    const coll = collator || defaultCollator;
    const text = (a, b) => {
      const x = String(a || '');
      const y = String(b || '');
      if (coll) return coll.compare(x, y);
      return x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0;
    };
    let missing;
    let compare;
    if (sort === 'title') {
      missing = () => false;
      compare = (a, b) => text(a.title, b.title) || text(a.artist, b.artist);
    } else if (sort === 'artist') {
      missing = t => !t.artist;
      compare = (a, b) => text(a.artist, b.artist) || text(a.album, b.album) || text(a.title, b.title);
    } else if (sort === 'added') {
      missing = t => !(Number(t.added) > 0);
      compare = (a, b) => (Number(a.added) - Number(b.added)) || text(a.title, b.title);
    } else {
      return tracks;
    }
    const sign = desc ? -1 : 1;
    const keyed = tracks.map((track, i) => ({ track: track || {}, i }));
    keyed.sort((x, y) => {
      const mx = missing(x.track);
      const my = missing(y.track);
      if (mx !== my) return mx ? 1 : -1;
      return (compare(x.track, y.track) * sign) || (x.i - y.i);
    });
    return keyed.map(entry => tracks[entry.i]);
  }

  return { clampIndex, resolveIndexById, randomIndex, nextIndex, previousIndex, sortTracks, shuffleModes, genreNext, planJourney, journeyPhase,
    isMoodMode, rememberPlay, moodExclusions, auditMoods, MOOD_COOLDOWN };
}));
