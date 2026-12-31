'use strict';

// Genre classification from the audio itself. The model runs in a Python
// worker (classify.py); this module installs it, runs it, and keeps results.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const POINTER = path.join(os.homedir(), '.music-player-genre-dir');
const WORKER = path.join(__dirname, 'classify.py');
const MODEL_URL = 'https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1';
const MODEL_FILES = [
  ['discogs-effnet.onnx', '.onnx', 'a280825b334797cf677939db8cd5762c0392aedd0ca6415dbc1cd083f045e43c'],
  ['discogs-effnet.json', '.json', 'a2e85b2e7372d5f8e0f35bdd6aeae1139f101087d183d0b2fb60b0ea0f01a0ff']
];
// Below this the model has no real opinion, so the song is filed as Unsure.
const MIN_SCORE = 0.08;
const UNSURE = 'Unsure';
const SAVE_EVERY = 10;

// Where the Python environment, model and results live. It is large enough
// that people may want it on another drive: `genres --setup --dir D:\...`.
function genreHome() {
  if (process.env.MUSIC_PLAYER_GENRE_DIR) return path.resolve(process.env.MUSIC_PLAYER_GENRE_DIR);
  try {
    const saved = fs.readFileSync(POINTER, 'utf8').trim();
    if (saved) return saved;
  } catch (err) {}
  return path.join(os.homedir(), '.music-player-genre');
}

function pythonIn(home) {
  return process.platform === 'win32'
    ? path.join(home, 'venv', 'Scripts', 'python.exe')
    : path.join(home, 'venv', 'bin', 'python');
}

function readCache(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch (err) {
    return {};
  }
}

// Old caches store absolute paths. A parent directory move preserves these
// three fields. Retain only unambiguous successes as fallback candidates.
function moveKey(file, info) {
  const name = path.basename(file);
  return JSON.stringify([process.platform === 'win32' ? name.toLowerCase() : name,
    info.size, Math.round(info.mtime)]);
}

const FEATURE_VERSION = 1;

// An unknown tempo/key or a silent track is a completed measurement.
function validFeatures(f) {
  return !!f && (f.bpm === null || (Number.isFinite(f.bpm) && f.bpm > 0)) &&
    (f.key === null || (typeof f.key === 'string' && /^[A-G][b#]? (major|minor)$/.test(f.key))) &&
    Number.isFinite(f.energy) && f.energy >= 0 && f.energy <= 1 &&
    Number.isFinite(f.valence) && f.valence >= 0 && f.valence <= 1 &&
    (f.loudness === null || Number.isFinite(f.loudness));
}

function measured(entry) {
  return entry && entry.featureVersion === FEATURE_VERSION && validFeatures(entry.features);
}

function mergeMoved(a, b) {
  if (!a || a.genre !== b.genre || a.style !== b.style || a.score !== b.score ||
      JSON.stringify(a.styles) !== JSON.stringify(b.styles)) return null;
  if (measured(a) && measured(b) && JSON.stringify(a.features) !== JSON.stringify(b.features)) return null;
  return measured(b) ? b : a;
}

class GenreIndex {
  constructor(options) {
    const opts = options || {};
    this.home = opts.home || genreHome();
    this.cachePath = path.join(this.home, 'genres.json');
    this.onChange = opts.onChange || null;
    this.command = opts.command || null; // tests swap in a stand-in worker
    this.entries = new Map();
    this.cacheStamp = 0;
    this.byFile = null;
    this.fresh = new Map();
    this.child = null;
    this.state = { running: false, done: 0, total: 0, failed: 0, error: '' };
  }

  // What is still missing before songs can be classified, or ''.
  problem() {
    if (this.command) return '';
    const missing = !fs.existsSync(pythonIn(this.home)) ||
      MODEL_FILES.some(([name]) => !fs.existsSync(path.join(this.home, 'model', name)));
    return missing ? 'Genre model is not installed. Run: music-player genres --setup' : '';
  }

  // Another process (the terminal command) may have added results.
  refresh() {
    let stamp;
    try {
      stamp = fs.statSync(this.cachePath).mtimeMs;
    } catch (err) {
      return;
    }
    if (stamp === this.cacheStamp) return;
    this.cacheStamp = stamp;
    this.byFile = null;
    this.entries = new Map(Object.entries(readCache(this.cachePath)));
    for (const [file, entry] of this.fresh) this.entries.set(file, entry);
  }

  save() {
    if (!this.fresh.size) return;
    const all = Object.assign(readCache(this.cachePath), Object.fromEntries(this.fresh));
    fs.mkdirSync(this.home, { recursive: true });
    const tmp = this.cachePath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(all));
    fs.renameSync(tmp, this.cachePath);
    this.fresh.clear();
    this.byFile = null;
    this.entries = new Map(Object.entries(all));
    this.cacheStamp = fs.statSync(this.cachePath).mtimeMs;
  }

  lookup(file, info) {
    if (!info) return null;
    const exact = this.entries.get(file);
    if (exact) {
      return exact.size === info.size && exact.mtime === info.mtime ? exact : null;
    }
    if (!this.byFile) {
      this.byFile = new Map();
      for (const [original, entry] of this.entries) {
        if (!entry || entry.error || !entry.genre || !Number.isFinite(entry.mtime)) continue;
        const key = moveKey(original, entry);
        // A rescan after a previous move can leave two identical records.
        // Only conflicting results make the match ambiguous.
        const prior = this.byFile.get(key);
        if (prior === undefined) this.byFile.set(key, entry);
        else if (prior) this.byFile.set(key, mergeMoved(prior, entry));
      }
    }
    return this.byFile.get(moveKey(file, info)) || null;
  }

  // info is the library's {size, mtime}; a changed file is classified again.
  get(file, info) {
    const entry = this.lookup(file, info);
    if (!entry || entry.error) return null;
    return {
      genre: entry.score >= MIN_SCORE ? entry.genre : UNSURE,
      style: entry.style,
      score: entry.score,
      features: measured(entry) ? entry.features : undefined,
      styles: entry.styles
    };
  }

  // Songs with no result yet. Files that failed count as done until `retry`.
  pending(files, infoFor, retry) {
    this.refresh();
    return files.filter(file => {
      const info = infoFor(file);
      if (!info) return false;
      const entry = this.lookup(file, info);
      return !entry || (retry && !!entry.error);
    });
  }

  analysisPlan(files, infoFor) {
    const missing = this.pending(files, infoFor, true);
    const upgrades = [];
    for (const file of files) {
      const entry = this.lookup(file, infoFor(file));
      if (entry && !entry.error && !measured(entry)) upgrades.push(file);
    }
    return { files: upgrades.concat(missing), featurePending: upgrades.length, unclassified: missing.length };
  }

  // Merge a measurement-only result without replacing saved classification data.
  storeFeatures(file, info, features) {
    const previous = this.lookup(file, info);
    if (!previous || previous.error || !validFeatures(features)) return false;
    const entry = { ...previous, features, featureVersion: FEATURE_VERSION };
    this.byFile = null;
    this.entries.set(file, entry);
    this.fresh.set(file, entry);
    return true;
  }

  status() {
    return Object.assign({ problem: this.problem() }, this.state);
  }

  emit(result) {
    if (this.onChange) this.onChange(result);
  }

  // Classifies `files` in order; resolves with the final state.
  scan(files, infoFor, force = false) {
    if (this.state.running) return Promise.reject(new Error('genres are already being identified'));
    const problem = this.problem();
    if (problem) return Promise.reject(new Error(problem));
    this.state = { running: true, done: 0, total: files.length, failed: 0, error: '' };
    if (!files.length) {
      this.state.running = false;
      return Promise.resolve(this.status());
    }

    this.refresh();
    const upgrades = new Set();
    const requests = files.map(file => {
      const entry = !force && this.lookup(file, infoFor(file));
      if (entry && !entry.error && !measured(entry)) {
        upgrades.add(file);
        return JSON.stringify({ path: file, featuresOnly: true });
      }
      return JSON.stringify(file);
    });
    const [program, args] = this.command ||
      [pythonIn(this.home), ['-I', WORKER, '--model', path.join(this.home, 'model')]];
    return new Promise(resolve => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      this.child = child;
      const wanted = new Set(files);
      let stderr = '';
      let finished = false;
      const finish = error => {
        if (finished) return;
        finished = true;
        this.child = null;
        this.state.running = false;
        if (error) this.state.error = error;
        try { this.save(); } catch (err) { this.state.error = 'could not save genres: ' + err.message; }
        this.emit(null);
        resolve(this.status());
      };

      readline.createInterface({ input: child.stdout }).on('line', line => {
        let result;
        try { result = JSON.parse(line); } catch (err) { return; }
        if (!result || !wanted.delete(result.path)) return;
        const info = infoFor(result.path);
        const file = result.path;
        delete result.path;
        if (upgrades.has(file)) {
          const previous = this.lookup(file, info);
          if (!this.storeFeatures(file, info, result.features)) {
            result.error = result.featureError || result.error || 'Audio analysis failed';
          } else {
            result.genre = previous.genre;
            result.style = previous.style;
          }
        } else if (info) {
          const entry = Object.assign({ size: info.size, mtime: info.mtime }, result);
          if (validFeatures(entry.features)) entry.featureVersion = FEATURE_VERSION;
          else delete entry.features;
          this.byFile = null;
          this.entries.set(file, entry);
          this.fresh.set(file, entry);
        }
        this.state.done++;
        if (result.error || result.featureError) this.state.failed++;
        if (this.fresh.size >= SAVE_EVERY) {
          try { this.save(); } catch (err) {}
        }
        this.emit(Object.assign({ path: file }, result));
      });
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
      child.stdin.on('error', () => {});
      child.on('error', err => finish(err.message));
      child.on('close', code => {
        const last = stderr.trim().split('\n').pop();
        const incomplete = wanted.size ? 'Audio analysis ended early.' : '';
        finish(this.stopped ? '' : (code ? last || 'classifier stopped with code ' + code : incomplete));
        this.stopped = false;
      });
      child.stdin.end(requests.join('\n') + '\n');
    });
  }

  stop() {
    if (!this.child) return false;
    this.stopped = true;
    this.child.kill();
    return true;
  }
}

function run(program, args) {
  const result = spawnSync(program, args, { stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error(path.basename(program) + ' failed' + (result.error ? ': ' + result.error.message : ''));
  }
}

async function download(url, file, sha256) {
  if (typeof fetch !== 'function') throw new Error('setup needs Node 18 or newer');
  const response = await fetch(url);
  if (!response.ok) throw new Error('download failed (' + response.status + '): ' + url);
  const data = Buffer.from(await response.arrayBuffer());
  if (crypto.createHash('sha256').update(data).digest('hex') !== sha256) {
    throw new Error('downloaded file does not match its checksum: ' + url);
  }
  fs.writeFileSync(file, data);
}

async function setup(dir, log) {
  const home = path.resolve(dir || genreHome());
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) {
    throw new Error('ffmpeg is required: install it and make sure it is on your PATH');
  }
  const python = ['python', 'python3'].find(name => spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0);
  if (!python) throw new Error('Python 3.9 or newer is required');
  fs.mkdirSync(path.join(home, 'model'), { recursive: true });

  if (!fs.existsSync(pythonIn(home))) {
    log('creating Python environment in ' + home);
    run(python, ['-m', 'venv', path.join(home, 'venv')]);
  }
  log('installing onnxruntime and numpy');
  run(pythonIn(home), ['-m', 'pip', 'install', '--no-cache-dir', '--quiet', '--disable-pip-version-check',
    'onnxruntime', 'numpy']);
  for (const [name, ext, sha256] of MODEL_FILES) {
    const file = path.join(home, 'model', name);
    if (fs.existsSync(file)) continue;
    log('downloading ' + name);
    await download(MODEL_URL + ext, file, sha256);
  }
  if (dir) fs.writeFileSync(POINTER, home + '\n');
  log('ready. Model: Essentia Discogs-EffNet, CC BY-NC-SA 4.0 (non-commercial use)');
}

const USAGE = `music-player genres — identify genres by listening to the songs

USAGE
  music-player genres [folder] [options]
  music-player genres --setup [--dir <folder>]

OPTIONS
  --setup           Install the model and its Python packages (once)
  --dir <folder>    With --setup: where to keep them and the results
  --playlists       Save one playlist per genre (close the player first)
  --rescan          Identify every song again
  --config-dir <d>  Same as for web mode
  -h, --help        Show this help

Tags and filenames are ignored. Needs Python and ffmpeg. Results are kept, so
only new or changed songs are listened to next time.
`;

async function main(argv) {
  const flags = {};
  let source;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') flags.help = true;
    else if (a === '--setup') flags.setup = true;
    else if (a === '--playlists') flags.playlists = true;
    else if (a === '--rescan') flags.rescan = true;
    else if ((a === '--dir' || a === '--config-dir') && argv[i + 1]) flags[a.slice(2)] = argv[++i];
    else if (a.startsWith('-')) throw new Error('unknown or incomplete option "' + a + '"');
    else if (source === undefined) source = a;
    else throw new Error('genres accepts one folder');
  }
  if (flags.help) return void console.log(USAGE);
  if (flags.setup) return setup(flags.dir, message => console.log('[genres] ' + message));
  if (flags.dir) throw new Error('--dir only goes with --setup');

  const { AppStore } = require('./store');
  const { Library, LibraryError } = require('./library');
  const { pickSource } = require('./server');
  const store = new AppStore({ configDir: flags['config-dir'] });
  if (source && !fs.existsSync(source)) throw new Error('source not found: ' + path.resolve(source));
  const library = new Library({
    source: pickSource(source && path.resolve(source), store.settings.source),
    dir: store.dir
  });
  await library.scan();
  await library.tagsReady;

  const index = new GenreIndex();
  const problem = index.problem();
  if (problem) throw new Error(problem);
  const infoFor = file => library.files.get(file);
  index.refresh();
  const todo = flags.rescan ? library.order : index.analysisPlan(library.order, infoFor).files;
  console.log('[genres] ' + library.order.length + ' songs in ' + library.source + ', ' + todo.length + ' to analyze');

  index.onChange = result => {
    if (!result) return;
    const verdict = result.error ? 'failed: ' + result.error : result.genre + ' / ' + result.style;
    console.log('  [' + index.state.done + '/' + index.state.total + '] ' +
      path.basename(result.path) + '  →  ' + verdict);
  };
  process.once('SIGINT', () => index.stop());
  const state = await index.scan(todo, infoFor, !!flags.rescan);
  if (state.error) throw new Error(state.error);

  const groups = new Map();
  for (const file of library.order) {
    const found = index.get(file, infoFor(file));
    if (!found) continue;
    if (!groups.has(found.genre)) groups.set(found.genre, []);
    groups.get(found.genre).push(file);
  }
  console.log('\nGenres');
  for (const [genre, files] of Array.from(groups).sort((a, b) => b[1].length - a[1].length)) {
    console.log('  ' + String(files.length).padStart(4) + '  ' + genre);
  }

  if (flags.playlists) {
    for (const [genre, files] of groups) {
      const name = 'Genre - ' + genre.replace(/\s*\/\s*/g, ' & ');
      try {
        library.createPlaylist(name, files);
      } catch (err) {
        if (!(err instanceof LibraryError) || err.status !== 409) throw err;
        library.addToPlaylist(name, files);
      }
    }
    console.log('\nSaved ' + groups.size + ' playlists, named "Genre - ...".');
  }
  library.close();
}

module.exports = { GenreIndex, genreHome, setup, main, UNSURE };
