#!/usr/bin/env node
/*
  music-player CLI

  Web mode (default) — play a folder of music in the browser:
    music-player [folder|file]  [--port 7331] [--no-open]
                                [--lan] [--host addr]
                                [--allow-host name] [--qr|--no-qr]
                                [--img bg.png] [--cover art.jpg]
                                [--palette 0..3] [--shade 0..1]
                                [--config-dir dir]
    music-player web [folder]   explicit form of the same thing

  Build — write a self-contained record-player HTML file:
    music-player build --name "Song" --artist "Artist" --audio song.mp3 \
                       [--img background.png] [--cover cover.jpg] \
                       [--shade 0.6] [--out player.html]

  Auto — build from the media in the current folder:
    music-player auto           audio + backdrop + title, all discovered
    music-player build -c auto  discovered audio/title, discovered cover art
    music-player build -i auto  discovered audio/title, discovered backdrop

  Auto mode scans the current folder only (no recursion). It takes the one
  audio file it finds and one image: images named bg_* fill the backdrop,
  images named cover_* fill the disc. With no prefixed image, a single
  image in the folder is used; several images need a bg_/cover_ prefix or
  an explicit --img/--cover. The title comes from the audio filename and
  the output lands next to that audio file.

  Build options:
    --name    Track title (required unless audio is auto)
    --artist  Artist name            (default: "Unknown Artist")
    -a,--audio   Audio file, m4a|mp3|wav|ogg, or `auto`
    -i,--img     Full-page background image, or `auto`; a dimming gradient
              veil is laid over it so it doesn't distract (optional)
    -c,--cover   Album art for the spinning disc, or `auto` (optional)
    -s,--shade   Backdrop dimming, 0..1 (default 0.72)
    -p,--palette Palette index 0..3 (default 0):
                0 brass & mahogany · 1 blue hour
                2 emerald lounge  · 3 burgundy booth
    -o,--out     Output HTML path (default: <music-player folder>/<slug>.html,
              or <audio folder>/<slug>.html in auto mode)
    --open    Open the generated file in the default browser

  Install as a global command:  npm link   (run inside the music-player folder)
*/

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { PALETTES, PALETTE_NAMES } = require('./palettes');

const TEMPLATE_PATH = path.join(__dirname, 'template.html');
const DEFAULT_SHADE = 0.72;

const MIME = {
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.aac': 'audio/aac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
};

const AUDIOS = Object.keys(MIME).filter(k => MIME[k].startsWith('audio/'));
const IMAGES = Object.keys(MIME).filter(k => MIME[k].startsWith('image/'));

// Short flags, matching music-player.py's Python CLI.
const SHORT = {
  a: 'audio', n: 'name', A: 'artist',
  i: 'img', c: 'cover', s: 'shade', p: 'palette', o: 'out',
  h: 'help', v: 'version'
};

// `auto` as a flag value means "discover this media in the current folder".
function isAuto(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'auto';
}

function die(msg) {
  console.error('music-player: ' + msg);
  process.exit(1);
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  let endFlags = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];

    if (endFlags || !a.startsWith('-') || a === '-') {
      positional.push(a);
      continue;
    }
    if (a === '--') { endFlags = true; continue; }

    const isLong = a.startsWith('--');
    const eq = a.indexOf('=');
    let key, val;

    if (eq !== -1) {
      key = a.slice(isLong ? 2 : 1, eq);
      val = a.slice(eq + 1);
    } else {
      key = a.slice(isLong ? 2 : 1);
      const next = argv[i + 1];
      // A following token is this flag's value unless it is another flag.
      if (next !== undefined && (!next.startsWith('-') || /^-\d/.test(next))) {
        val = next;
        i++;
      } else {
        val = true;
      }
    }

    if (!isLong) {
      if (key.length !== 1 || !(key in SHORT)) die(`unknown option "-${key}"`);
      key = SHORT[key];
    }

    flags[key] = val;
  }

  return { flags, positional };
}

function readB64(file, label) {
  if (!file || file === true) die(`${label} requires a file path`);
  const p = path.resolve(file);
  if (!fs.existsSync(p)) die(`${label} file not found: ${p}`);
  const ext = path.extname(p).toLowerCase();
  const mime = MIME[ext];
  if (!mime) die(`unsupported ${label} extension "${ext}" for ${p}`);
  const data = fs.readFileSync(p).toString('base64');
  return `data:${mime};base64,${data}`;
}

function slugify(name) {
  return String(name).toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'track';
}

// "akari_(doxology).m4a" -> "Akari (doxology)"
function titleFromFile(file) {
  const stem = path.basename(file, path.extname(file));
  const cleaned = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Untitled';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// Auto mode looks at the folder itself: no recursion, no dotfiles, and the
// generated HTML players sitting next to the audio are ignored.
function listFolder(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    die(`auto mode cannot read folder: ${dir}`);
  }
  return entries
    .filter(d => d.isFile() && !d.name.startsWith('.') && d.name.toLowerCase().slice(-5) !== '.html')
    .map(d => d.name)
    .sort((a, b) => a.localeCompare(b));
}

function filterExt(names, exts) {
  return names.filter(n => exts.includes(path.extname(n).toLowerCase()));
}

function quoteAll(names) {
  return names.map(n => `  ${n}`).join('\n');
}

function discoverAudio(dir) {
  const found = filterExt(listFolder(dir), AUDIOS);
  if (found.length === 0) die(`auto mode found no audio file in ${dir}\nsupported: ${AUDIOS.join(', ')}`);
  if (found.length > 1) {
    die(`auto mode found ${found.length} audio files in ${dir} — pass one explicitly:\n${quoteAll(found)}`);
  }
  return path.join(dir, found[0]);
}

// slot is 'backdrop' (bg_) or 'cover' (cover_). Prefixed files win, then a
// lone unprefixed image; anything ambiguous is an error the user can fix
// by renaming or by naming the file directly.
function discoverImage(dir, slot) {
  const prefix = slot === 'cover' ? 'cover_' : 'bg_';
  const images = filterExt(listFolder(dir), IMAGES);
  const prefixed = images.filter(n => n.toLowerCase().startsWith(prefix));

  const candidates = prefixed.length ? prefixed : images;
  if (candidates.length === 0) return null;

  if (candidates.length > 1) {
    if (prefixed.length > 1) {
      die(`auto mode found several ${prefix}* images in ${dir} — keep just one, or pass it with --img/--cover:\n${quoteAll(candidates)}`);
    }
    die(`auto mode found several images in ${dir} — rename one to ${prefix}* or pass it with --img/--cover:\n${quoteAll(candidates)}`);
  }

  return path.join(dir, candidates[0]);
}

function applyPalette(html, palette) {
  for (const key of Object.keys(palette)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(' + escaped + '):\\s*[^;]+;');
    html = html.replace(re, (m, k) => k + ': ' + palette[key] + ';');
  }
  return html;
}

function openInBrowser(file) {
  const p = path.resolve(file);
  const cmdLine = process.platform === 'win32' ? 'cmd.exe'
    : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', p] : [p];
  execFile(cmdLine, args, () => {});
}

// Flags only `build` understands. Before web became the default these worked
// without a command, so point old invocations at the new spelling.
function findBuildFlag(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') return null;
    if (/^(-[anAicspo]|--(name|audio|artist|out))(=|$)/.test(a)) return a.split('=')[0];
    const image = /^--(img|cover)(?:=(.*))?$/.exec(a);
    if (image && isAuto(image[2] === undefined ? argv[i + 1] : image[2])) {
      return `--${image[1]} auto`;
    }
  }
  return null;
}

function printUsage() {
  console.log(fs.readFileSync(path.join(__dirname, 'cli-usage.txt'), 'utf8'));
}

// The first argument picks the command; anything else is web mode, so
// `music-player .` plays the current folder. A folder that shares a command's
// name is still reachable as `./build`.
function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];

  if (command === 'build') return build(argv.slice(1));
  if (command === 'auto') return build(argv);
  if (command === 'web') return require('./web/server').main(argv.slice(1));
  if (command === 'genres') {
    return require('./web/genres').main(argv.slice(1)).catch(err => die(err.message));
  }
  if (command === '--help' || command === '-h') return printUsage();

  const buildFlag = findBuildFlag(argv);
  if (buildFlag) {
    die(`"${buildFlag}" belongs to the build command — run: music-player build ...`);
  }
  return require('./web/server').main(argv);
}

function build(argv) {
  const { flags, positional } = parseArgs(argv);

  if (flags.help || flags.h) {
    printUsage();
    return;
  }

  if (flags.version || flags.v) {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    console.log('music-player-cli ' + pkg.version);
    return;
  }

  // `music-player auto` is the shorthand for --audio auto --img auto;
  // every other flag still layers on top. Any single `auto` also implies
  // --audio auto, so `music-player build -c auto` needs no --audio at all.
  const bareAuto = positional.some(isAuto);
  for (const token of positional) {
    if (!isAuto(token)) die(`unexpected argument "${token}" — did you mean "auto"?`);
  }
  if (bareAuto) {
    if (flags.audio === undefined) flags.audio = 'auto';
    if (flags.img === undefined) flags.img = 'auto';
  } else if (flags.audio === undefined
    && (isAuto(flags.img) || isAuto(flags.cover))) {
    flags.audio = 'auto';
  }

  const autoAudio = isAuto(flags.audio);
  const autoImg = isAuto(flags.img);
  const autoCover = isAuto(flags.cover);

  const dir = process.cwd();
  let audioFile = autoAudio ? discoverAudio(dir) : (typeof flags.audio === 'string' ? flags.audio : '');
  if (!autoAudio && !audioFile) die('missing required --audio <file> (or "auto" to scan this folder)');

  // Auto also supplies the title when --name is absent.
  let name = typeof flags.name === 'string' ? flags.name.trim() : '';
  if (!name && autoAudio) name = titleFromFile(audioFile);
  if (!name) die('missing required --name "Track title"');

  const artist = typeof flags.artist === 'string' ? flags.artist : 'Unknown Artist';
  const shadeRaw = flags.shade;
  let shade = DEFAULT_SHADE;
  if (typeof shadeRaw === 'string' && shadeRaw !== '') {
    shade = Number(shadeRaw);
    if (!isFinite(shade) || shade < 0 || shade > 1) {
      die('--shade must be a number between 0 and 1');
    }
  } else if (shadeRaw === true) {
    die('--shade requires a number between 0 and 1');
  }

  const paletteRaw = flags.palette;
  let paletteIndex = 0;
  if (paletteRaw !== undefined && paletteRaw !== true && paletteRaw !== '') {
    paletteIndex = Number(paletteRaw);
    if (!Number.isInteger(paletteIndex) || paletteIndex < 0 || paletteIndex >= PALETTES.length) {
      die(`--palette must be an integer between 0 and ${PALETTES.length - 1}`);
    }
  } else if (paletteRaw === true || paletteRaw === '') {
    die(`--palette requires a number between 0 and ${PALETTES.length - 1}`);
  }
  const palette = PALETTES[paletteIndex];

  if (flags.img === true) die('--img requires a file path or "auto"');
  if (flags.cover === true) die('--cover requires a file path or "auto"');

  // Each image slot resolves independently: `auto` finds bg_* for the
  // backdrop and cover_* for the disc, and leaves the other alone.
  const notes = [];
  let imgFile = '';
  if (autoImg) {
    imgFile = discoverImage(dir, 'backdrop') || '';
    if (!imgFile) notes.push('no image in this folder — building without a backdrop');
  } else if (typeof flags.img === 'string') {
    imgFile = flags.img;
  }

  let coverFile = '';
  if (autoCover) {
    coverFile = discoverImage(dir, 'cover') || '';
    if (!coverFile) notes.push('no image in this folder — building without cover art');
  } else if (typeof flags.cover === 'string') {
    coverFile = flags.cover;
  }

  const audioSrc = readB64(audioFile, '--audio');
  const coverImage = coverFile ? readB64(coverFile, '--cover') : '';

  // --img is the full-page backdrop (dimmed by a gradient veil)
  const backdropImage = imgFile ? readB64(imgFile, '--img') : '';

  const tracks = [{
    title: name,
    artist,
    audioSrc,
    coverImage,
    backdropImage,
    shade
  }];

  const marker = '/* __TRACKLIST__ */';
  let template;
  try {
    template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  } catch (e) {
    die(`template.html not found next to cli.js (${TEMPLATE_PATH})`);
  }
  if (!template.includes(marker)) die('template.html is missing the __TRACKLIST__ marker');

  const json = JSON.stringify(tracks, null, 2)
    .split('\n')
    .map((line, idx) => (idx === 0 ? line : '  ' + line))
    .join('\n');

  const out = applyPalette(template.replace(marker, 'const TRACKLIST = ' + json + ';'), palette);
  // Auto mode writes next to the audio it discovered; explicit flags keep
  // the historic behaviour of writing into the music-player folder.
  const defaultDir = autoAudio ? path.dirname(path.resolve(audioFile)) : __dirname;
  const outPath = path.resolve(typeof flags.out === 'string' && flags.out
    ? flags.out : path.join(defaultDir, slugify(name) + '.html'));
  fs.writeFileSync(outPath, out);

  const mb = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2);
  const note = (auto, file) => (auto ? `${path.basename(file)} (auto)` : path.basename(file));
  console.log(`✔ Created ${outPath} (${mb} MB)`);
  for (const n of notes) console.log(`  Note: ${n}`);
  console.log(`  Track:   "${name}" — ${artist}`);
  console.log(`  Audio:   ${note(autoAudio, audioFile)}`);
  if (backdropImage) console.log(`  Backdrop: ${note(autoImg, imgFile)} (gradient veil applied)`);
  if (coverImage) console.log(`  Cover art: ${note(autoCover, coverFile)} (vignette shade applied)`);
  console.log(`  Palette:  ${paletteIndex} (${PALETTE_NAMES[paletteIndex]})`);
  console.log('  Open it in any browser — no server needed.');

  if (flags.open) openInBrowser(outPath);
}

main();
