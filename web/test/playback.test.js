'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampIndex,
  resolveIndexById,
  randomIndex,
  nextIndex,
  previousIndex,
  shuffleModes,
  isMoodMode,
  rememberPlay,
  moodExclusions,
  auditMoods,
  MOOD_COOLDOWN,
  genreNext,
  planJourney,
  journeyPhase
} = require('../playback');

const TRACKS = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('clampIndex keeps indexes inside the queue', () => {
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(2, 4), 2);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(1, 0), -1);
});

test('resolveIndexById follows a track through queue refreshes', () => {
  assert.equal(resolveIndexById(TRACKS, 'b', 0), 1);
  assert.equal(resolveIndexById(TRACKS, 'missing', 2), 2);
  assert.equal(resolveIndexById([], 'a', 0), -1);
});

test('nextIndex wraps for repeat all and stops for repeat off', () => {
  assert.equal(nextIndex(1, 3, { repeat: 'all' }), 2);
  assert.equal(nextIndex(2, 3, { repeat: 'all' }), 0);
  assert.equal(nextIndex(2, 3, { repeat: 'off' }), -1);
});

test('nextIndex can choose a different shuffled track deterministically', () => {
  assert.equal(nextIndex(0, 3, { shuffle: true, random: () => 0 }), 1);
  assert.equal(nextIndex(1, 3, { shuffle: true, random: () => 0.99 }), 2);
  assert.equal(nextIndex(1, 3, { shuffle: true, random: () => 0 }), 0);
  assert.equal(randomIndex(0, 1, () => 0.5), 0);
});

test('previousIndex uses shuffle history and wraps at the start', () => {
  assert.equal(previousIndex(0, 3, {}), 2);
  assert.equal(previousIndex(2, 3, {}), 1);
  assert.equal(previousIndex(1, 3, { shuffle: true, history: [2, 0] }), 0);
  assert.equal(previousIndex(1, 3, { shuffle: true, history: [] }), 0);
});

test('sortTracks orders by title, artist, and date added', () => {
  const { sortTracks } = require('../playback');
  const tracks = [
    { id: 'a', title: 'beta', artist: 'Zed', album: 'Two', added: 300, index: 0 },
    { id: 'b', title: 'Alpha', artist: '', album: '', added: 0, index: 1 },
    { id: 'c', title: 'track 10', artist: 'amy', album: 'One', added: 100, index: 2 },
    { id: 'd', title: 'track 2', artist: 'Amy', album: 'One', added: 200, index: 3 }
  ];
  const ids = list => list.map(t => t.id).join('');

  assert.equal(sortTracks(tracks, 'queue', 'asc'), tracks);
  assert.equal(ids(sortTracks(tracks, 'queue', 'desc')), 'dcba');
  assert.equal(ids(sortTracks(tracks, 'title', 'asc')), 'badc');
  assert.equal(ids(sortTracks(tracks, 'title', 'desc')), 'cdab');
  // Case-insensitive artist, then album, then numeric-aware title; no artist last.
  assert.equal(ids(sortTracks(tracks, 'artist', 'asc')), 'dcab');
  assert.equal(ids(sortTracks(tracks, 'artist', 'desc')), 'acdb');
  // Unknown dates stay last in both directions.
  assert.equal(ids(sortTracks(tracks, 'added', 'asc')), 'cdab');
  assert.equal(ids(sortTracks(tracks, 'added', 'desc')), 'adcb');
  // Input is never mutated.
  assert.equal(ids(tracks), 'abcd');
});

test('genre shuffle respects the cycle, leaves inputs intact, and includes unknown genres', () => {
  assert.deepEqual(shuffleModes, [
    'classic', 'flow', 'chill', 'energize', 'variety',
    'late-night', 'melancholy', 'focus', 'gym', 'party', 'journey', 'sad', 'intimate'
  ]);
  const tracks = Object.freeze([
    { id: 'a', artist: 'A' }, { id: 'b', artist: 'B' },
    { id: 'c', artist: 'C' }, { id: 'd', artist: 'D' }
  ]);
  const labels = Object.freeze({
    a: { genre: 'Rock', style: 'Pop Rock' },
    b: { genre: 'Unsure', style: 'Dance-pop' }
  });
  for (const mode of shuffleModes) {
    const played = new Set(['a']);
    const recent = [];
    let current = 0;
    while (played.size < tracks.length) {
      const before = [...played];
      const next = genreNext(tracks, current, labels, { mode, played, recent, random: () => 0.5 });
      assert.ok(next >= 0);
      assert.ok(!played.has(tracks[next].id));
      assert.deepEqual([...played], before);
      assert.equal(recent.length, before.length - 1);
      recent.push(tracks[current]);
      current = next;
      played.add(tracks[current].id);
    }
    assert.equal(genreNext(tracks, current, labels, { mode, played, recent }), -1);
  }
  assert.equal(genreNext([], -1, {}, {}), -1);
  assert.equal(genreNext(tracks.slice(0, 1), 0, {}), -1);
});

test('genre shuffle avoids a consecutive artist when it can', () => {
  const tracks = [{ id: 'a', artist: 'Amy' }, { id: 'b', artist: ' amy ' }, { id: 'c', artist: 'Bob' }];
  const labels = { a: { genre: 'Rock' }, b: { genre: 'Rock' }, c: { genre: 'Jazz' } };
  assert.equal(genreNext(tracks, 0, labels, { random: () => 0 }), 2);
  assert.equal(genreNext(tracks, 0, labels, { played: new Set(['c']), random: () => 0 }), 1);
});

test('genre shuffle breaks three songs of a genre when an alternative exists', () => {
  const tracks = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
  const labels = Object.fromEntries(tracks.map(track => [
    track.id, { genre: track.id === 'e' ? 'Jazz' : 'Rock' }
  ]));
  const options = { recent: tracks.slice(0, 2), played: new Set(['a', 'b', 'c']), random: () => 0 };
  assert.equal(genreNext(tracks, 2, labels, options), 4);
  assert.equal(genreNext(tracks.slice(0, 4), 2, labels, options), 3);
});

test('Variety preserves contrasting genres for later when the remaining pool is imbalanced', () => {
  const tracks = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => ({ id }));
  const labels = Object.fromEntries(tracks.map(track => [
    track.id, { genre: track.id === 'b' || track.id === 'g' ? 'Jazz' : 'Rock' }
  ]));
  const options = { mode: 'variety', recent: [], random: () => 0.99, played: new Set(['a', 'b']) };
  assert.equal(genreNext(tracks, 0, labels, options), 5);
});

test('the run limit does not prioritize unknown labels in a mostly unclassified queue', () => {
  const tracks = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
  const labels = { a: { genre: 'Rock' }, f: { genre: 'Jazz' } };
  assert.equal(genreNext(tracks, 0, labels, { mode: 'variety', random: () => 0.99 }), 5);
});

function sampleChoices(tracks, labels, mode) {
  const counts = Array(tracks.length).fill(0);
  for (let n = 0; n < 100; n++) {
    const draws = [(n + 0.5) / 100, ((n * 37) % 100 + 0.5) / 100];
    const index = genreNext(tracks, 0, labels, { mode, random: () => draws.shift() });
    counts[index]++;
  }
  return counts;
}

test('Flow favors secondary-genre bridges and Variety favors contrasting labels', () => {
  const labels = {
    a: { genre: 'Rock', style: 'Pop Rock', related: ['Pop'] },
    b: { genre: 'Pop', style: 'Synth-pop' },
    c: { genre: 'Jazz', style: 'Bop' }
  };
  const [, flowing, contrasting] = sampleChoices(TRACKS, labels, 'flow');
  assert.ok(flowing > 2 * contrasting);
  const [, related, varied] = sampleChoices(TRACKS, labels, 'variety');
  assert.ok(varied > 2 * related);
});

test('Chill and Energize distinguish finer styles within the same primary genre', () => {
  const tracks = [...TRACKS, { id: 'd' }, { id: 'e' }, { id: 'f' }, { id: 'g' }];
  const labels = {
    a: { genre: 'Jazz' },
    b: { genre: 'Pop', style: 'Ballad' },
    c: { genre: 'Pop', style: 'Dance-pop' },
    d: { genre: 'Electronic', style: 'Ambient' },
    e: { genre: 'Electronic', style: 'House' },
    f: { genre: 'Hip Hop', style: 'Cloud Rap' },
    g: { genre: 'Hip Hop', style: 'Trap' }
  };
  const [, ballad, chillDance, ambient, chillHouse, cloud, chillTrap] = sampleChoices(tracks, labels, 'chill');
  assert.ok(ballad > chillDance && ambient > chillHouse && cloud > chillTrap);
  const [, energyBallad, dance, energyAmbient, house, energyCloud, trap] = sampleChoices(tracks, labels, 'energize');
  assert.ok(dance > energyBallad && house > energyAmbient && trap > energyCloud);
});

test('Flow smooths tempo, harmonic key, and loudness when audio features are present', () => {
  const current = { bpm: 112, key: 'C major', loudness: -15 };
  const transitions = [
    ['half time', { bpm: 56 }, { bpm: 78 }],
    ['double time', { bpm: 224 }, { bpm: 78 }],
    ['relative key', { key: 'A minor' }, { key: 'F# major' }],
    ['fifth', { key: 'G major' }, { key: 'F# major' }],
    ['close loudness', { loudness: -16 }, { loudness: -29 }]
  ];
  for (const [kind, smooth, rough] of transitions) {
    const labels = {
      a: { genre: 'Rock', features: current },
      b: { genre: 'Rock', features: smooth },
      c: { genre: 'Rock', features: rough }
    };
    const [, compatible, clashing] = sampleChoices(TRACKS, labels, 'flow');
    assert.ok(compatible > clashing, kind + ' should get more weight');
  }
});

function firstCandidateShare(labels, mode) {
  let lower = 0;
  let upper = 1;
  for (let step = 0; step < 40; step++) {
    const draw = (lower + upper) / 2;
    if (genreNext(TRACKS, 0, labels, { mode, random: () => draw }) === 1) lower = draw;
    else upper = draw;
  }
  return (lower + upper) / 2;
}

test('mood selection is unchanged by audio features on the current track or candidates', () => {
  const modes = ['chill', 'energize', 'sad', 'intimate', 'melancholy', 'late-night', 'focus', 'gym', 'party'];
  const labels = {
    a: { genre: 'Pop', style: 'Art Pop' },
    b: { genre: 'Pop', style: 'Ambient' },
    c: { genre: 'Pop', style: 'Dance-pop' }
  };
  const quiet = { bpm: 78, key: 'A minor', energy: 0.22, valence: 0.08, loudness: -21 };
  const loud = { bpm: 143, key: 'F# major', energy: 0.96, valence: 0.9, loudness: -7 };
  const withFeatures = {
    a: { ...labels.a, features: quiet },
    b: { ...labels.b, features: quiet },
    c: { ...labels.c, features: loud }
  };
  const changedFeatures = {
    a: { ...labels.a, features: loud },
    b: { ...labels.b, features: loud },
    c: { ...labels.c, features: quiet }
  };
  for (const mode of modes) {
    const share = firstCandidateShare(labels, mode);
    assert.equal(firstCandidateShare(withFeatures, mode), share, mode + ' with features');
    assert.equal(firstCandidateShare(changedFeatures, mode), share, mode + ' with changed features');
  }
});

test('Chill uses the original style weight ratios and repeated-style penalty', () => {
  const cases = [
    ['Ambient', 'Art Pop', 2.35],
    ['Baroque Pop', 'Art Pop', 1],
    ['House', 'Art Pop', 0.62],
    ['Ambient House', 'Art Pop', 1],
    ['Ambient', 'Ambient', 2.35 * 0.75],
    ['Folk', 'Art Pop', 1],
    ['Lo-fi', 'Art Pop', 1],
    ['Drum and bass', 'Art Pop', 1],
    ['Drum n Bass', 'Art Pop', 0.62]
  ];
  for (const [style, currentStyle, expectedRatio] of cases) {
    const labels = {
      a: { genre: 'Pop', style: currentStyle },
      b: { genre: 'Pop', style },
      c: { genre: 'Pop', style: 'Power Pop' }
    };
    const share = firstCandidateShare(labels, 'chill');
    const ratio = share / (1 - share);
    assert.ok(Math.abs(ratio - expectedRatio) < 1e-10, style + ' following ' + currentStyle);
  }
});

test('genre-only mood selection distinguishes wistful, sad, intimate and activity styles', () => {
  const pairs = {
    'late-night': ['Trip-hop', 'Dance-pop'],
    melancholy: ['Dream Pop', 'Emo'],
    focus: ['Minimal Piano', 'Hardcore'],
    gym: ['Hardstyle', 'Ballad'],
    party: ['Disco', 'Ambient'],
    sad: ['Piano Ballad', 'Dream Pop'],
    intimate: ['Quiet Storm', 'Sadcore']
  };
  for (const [mode, [suitable, other]] of Object.entries(pairs)) {
    const labels = {
      a: { genre: 'Pop' },
      b: { genre: 'Pop', style: suitable },
      c: { genre: 'Pop', style: other }
    };
    const [, fitting, lessFitting] = sampleChoices(TRACKS, labels, mode);
    assert.ok(fitting > lessFitting, mode + ' should prefer ' + suitable);
  }
});

test('Journey plans a full arc against the source energy range', () => {
  const tracks = Array.from({ length: 121 }, (_, n) => ({ id: 't' + n, artist: 'artist' + n % 9 }));
  const labels = Object.fromEntries(tracks.map(({ id }, n) => {
    const position = (n % 20) / 19;
    return [id, {
      genre: ['Electronic', 'Pop', 'Rock'][n % 3],
      features: { energy: 0.66 + 0.18 * position, loudness: -14 + 7 * position }
    }];
  }));
  const played = new Set(['t0', 't1']);
  const recent = [tracks[0]];
  const plan = planJourney(tracks, 1, labels, { played, recent, random: () => 0.5 });
  assert.equal(plan.length, 16);
  assert.equal(new Set(plan).size, plan.length);
  assert.ok(plan.every(id => !played.has(id)));
  assert.deepEqual([...played], ['t0', 't1']);
  assert.deepEqual(recent, [tracks[0]]);
  const phaseEnergy = new Map();
  const artistById = new Map(tracks.map(track => [track.id, track.artist]));
  for (const [index, id] of plan.entries()) {
    const phase = journeyPhase(index, plan.length);
    if (!phaseEnergy.has(phase)) phaseEnergy.set(phase, []);
    phaseEnergy.get(phase).push(labels[id].features.energy);
    assert.notEqual(artistById.get(id), artistById.get(index ? plan[index - 1] : 't1'));
    if (index >= 3) {
      const lastGenres = plan.slice(index - 3, index + 1).map(trackId => labels[trackId].genre);
      assert.ok(new Set(lastGenres).size > 1);
    }
  }
  assert.deepEqual(Array.from(phaseEnergy.keys()), ['Opening', 'Build', 'Peak', 'Cooldown']);
  const mean = phase => {
    const values = phaseEnergy.get(phase);
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };
  assert.ok(mean('Opening') < mean('Build'));
  assert.ok(mean('Build') < mean('Peak'));
  assert.ok(mean('Peak') - mean('Cooldown') > 0.045);
});

test('Journey uses recent history for genre and artist guards and ends at cycle exhaustion', () => {
  const tracks = [
    { id: 'r1', artist: 'A' }, { id: 'r2', artist: 'B' }, { id: 'r3', artist: 'C' },
    { id: 'r4', artist: 'D' }, { id: 'j1', artist: 'C' }, { id: 'j2', artist: 'E' }
  ];
  const labels = Object.fromEntries(tracks.map(({ id }) => [id, { genre: id.startsWith('r') ? 'Rock' : 'Jazz' }]));
  const options = { played: new Set(['r1', 'r2', 'r3']), recent: tracks.slice(0, 2), random: () => 0 };
  const plan = planJourney(tracks, 2, labels, options);
  assert.equal(plan[0], 'j2');
  assert.equal(plan.length, 3);
  assert.deepEqual(new Set(plan), new Set(['r4', 'j1', 'j2']));
  assert.deepEqual(planJourney(tracks, 2, labels, { played: new Set(tracks.map(track => track.id)) }), []);
  assert.deepEqual(planJourney([], -1, labels), []);
});

test('Journey finds an eligible artist even when bounded sampling misses it', () => {
  const tracks = Array.from({ length: 1026 }, (_, index) => ({
    id: String(index),
    artist: index === 2 ? 'Rare Artist' : 'Frequent Artist'
  }));
  const plan = planJourney(tracks, 0, {}, { random: () => 0 });
  assert.equal(plan[0], '2');
  assert.equal(plan.length, 16);
  assert.equal(new Set(plan).size, plan.length);
});

test('mood shuffle keeps a song excluded through fourteen subsequent plays', () => {
  const tracks = Array.from({ length: 17 }, (_, index) => ({ id: 't' + index }));
  const recent = [];
  for (const track of tracks.slice(0, 15)) rememberPlay(recent, track.id);

  let played = moodExclusions(tracks, recent, 't14');
  assert.equal(played.has('t0'), true);
  assert.equal(genreNext(tracks, 14, {}, { mode: 'chill', played, random: () => 0 }), 15);

  rememberPlay(recent, 't15');
  played = moodExclusions(tracks, recent, 't15');
  assert.equal(played.has('t0'), false);
  assert.equal(genreNext(tracks, 15, {}, { mode: 'chill', played, random: () => 0 }), 0);
});

test('the same recent plays constrain all nine moods', () => {
  const moods = shuffleModes.filter(isMoodMode);
  assert.deepEqual(moods, [
    'chill', 'energize', 'late-night', 'melancholy', 'focus', 'gym', 'party', 'sad', 'intimate'
  ]);

  const recent = [];
  rememberPlay(recent, 'a');
  rememberPlay(recent, 'c');
  for (const mode of moods) {
    const played = moodExclusions(TRACKS, recent, 'c');
    assert.equal(genreNext(TRACKS, 2, {}, { mode, played, random: () => 0 }), 1, mode);
  }
});

test('mood shuffle releases the least recently played song when a short source is exhausted', () => {
  const recent = [];
  for (const id of ['a', 'b', 'a', 'c']) rememberPlay(recent, id);

  const played = moodExclusions(TRACKS, recent, 'c');
  assert.deepEqual(played, new Set(['a', 'c']));
  assert.equal(genreNext(TRACKS, 2, {}, { mode: 'focus', played, random: () => 0 }), 1);
  assert.deepEqual(moodExclusions(TRACKS.slice(2), recent, 'c'), new Set(['c']));
});

test('recent plays ignore empty IDs and consecutive duplicate activations', () => {
  const recent = [];
  for (const id of ['a', 'a', '', null, 'b', 'b', 'a']) rememberPlay(recent, id);
  assert.deepEqual(recent, ['a', 'b', 'a']);
});

test('mood history survives a source change and ages with plays from other sources', () => {
  const recent = [];
  rememberPlay(recent, 'a');
  for (let index = 1; index <= 14; index++) rememberPlay(recent, 'outside-' + index);

  assert.deepEqual(moodExclusions(TRACKS, recent, 'c'), new Set(['a', 'c']));
  rememberPlay(recent, 'outside-15');
  assert.deepEqual(moodExclusions(TRACKS, recent, 'c'), new Set(['c']));
  assert.equal(recent.length, 15);
});

function ambientTracks(count) {
  return Array.from({ length: count }, (_, index) => ({ id: 't' + index }));
}

function ambientLabels(tracks) {
  return Object.fromEntries(tracks.map(track => [track.id, { genre: 'Electronic', style: 'Ambient' }]));
}

test('auditMoods reaches the visibility threshold at sixteen preferred tracks', () => {
  assert.equal(MOOD_COOLDOWN + 1, 16);
  const fifteen = ambientTracks(15);
  const short = auditMoods(fifteen, ambientLabels(fifteen));
  assert.deepEqual(Object.keys(short).sort(), [
    'chill', 'energize', 'focus', 'gym', 'intimate',
    'late-night', 'melancholy', 'party', 'sad'
  ]);
  assert.equal(short.chill, 15);
  assert.equal(short['late-night'], 15);
  assert.equal(short.focus, 15);
  assert.equal(short.energize, 0);

  const sixteen = ambientTracks(16);
  const full = auditMoods(sixteen, ambientLabels(sixteen));
  assert.equal(full.chill, 16);
  assert.equal(full['late-night'], 16);
  assert.equal(full.focus, 16);
  assert.equal(full.energize, 0);
});

test('auditMoods ignores uncertain, missing, neutral, overlapping and duplicate tracks', () => {
  const tracks = Array.from({ length: 20 }, (_, index) => ({ id: 'u' + index }));
  const labels = {};
  for (let index = 0; index < 12; index++) {
    labels['u' + index] = { genre: 'Pop', style: 'Ambient' };
  }
  labels.u12 = { genre: 'Unsure', style: 'Ambient' };
  labels.u14 = { genre: 'Unclassified', style: 'Ambient' };
  labels.u15 = { genre: 'Pop', style: 'Ambient House' };
  labels.u16 = { genre: 'Pop', style: 'Art Pop' };
  labels.u17 = { style: 'Ambient' };
  labels.u18 = { genre: 'Pop' };
  tracks.push({ id: 'u0' }, { id: 'u0' }, null, {});
  assert.equal(auditMoods(tracks, labels).chill, 12);
});

test('auditMoods reflects refreshed labels and queue contents', () => {
  const tracks = ambientTracks(15);
  const labels = ambientLabels(tracks);
  assert.equal(auditMoods(tracks, labels).focus, 15);

  const sixteen = ambientTracks(16);
  labels.t15 = { genre: 'Pop', style: 'Ambient' };
  assert.equal(auditMoods(sixteen, labels).focus, 16);

  labels.t0 = { genre: 'Pop', style: 'Art Pop' };
  assert.equal(auditMoods(sixteen, labels).focus, 15);
  assert.equal(auditMoods(tracks, labels).focus, 14);
});

test('auditMoods is read-only and leaves sequencing and Journey planning unchanged', () => {
  const tracks = Array.from({ length: 24 }, (_, index) => ({
    id: 's' + index,
    artist: 'Artist ' + (index % 5)
  }));
  const styles = ['Ambient', 'House', 'Dream Pop', 'Disco', 'Piano Ballad', 'Art Pop'];
  const labels = Object.fromEntries(tracks.map((track, index) => [track.id, {
    genre: index % 2 ? 'Electronic' : 'Pop',
    style: styles[index % styles.length]
  }]));
  for (const track of tracks) Object.freeze(track);
  for (const label of Object.values(labels)) Object.freeze(label);
  Object.freeze(labels);
  Object.freeze(tracks);

  const snapshot = () => ({
    choices: shuffleModes.map(mode => genreNext(tracks, 0, labels, {
      mode,
      recent: [tracks[0]],
      played: new Set(['s1']),
      random: () => 0.37
    })),
    journey: planJourney(tracks, 0, labels, {
      recent: [tracks[0]],
      played: new Set(['s1']),
      random: () => 0.42
    })
  });
  const before = snapshot();
  const counts = auditMoods(tracks, labels);
  assert.ok(Object.values(counts).some(count => count > 0));
  assert.deepEqual(snapshot(), before);
});
