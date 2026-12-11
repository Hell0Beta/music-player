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

  return { clampIndex, resolveIndexById, randomIndex, nextIndex, previousIndex, sortTracks };
}));
