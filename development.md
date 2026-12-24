# Development.md — Audio-to-Record Player

## Intent

Turn an audio file into something that *feels* like playing a record:
a turntable object, a tonearm that swings on, a disc that spins only
while sound plays — all in a single portable HTML file, no build step,
no server, no dependencies beyond two Google Fonts.

The target output is a **demo** you can open directly in a browser
(`index.html`), which you then adapt with your own audio and, if you
have one, cover art.

## What's in this repo

| File | Purpose |
|---|---|
| `template.html` | The engine: markup, styles, and playback/scrubbing logic, with a `__TRACKLIST__` marker where track data goes. The single source of truth for the design. |
| `cli.js` | The Node command. Starts web mode by default; `build` and `auto` are the alternative to the Python generator: base64-encodes your media, fills the marker in `template.html`, writes a finished HTML file. |
| `package.json` | Exposes `cli.js` as the `music-player-cli` bin, with `music-player` as an alias (install with `npm link`). |
| `cli-usage.txt` | Help text shown by `music-player --help`. |
| `index.html` | A generated player (built by the CLI from the template) — currently contains the demo track, viewable immediately. |
| `music-player.py` | The Python generator (mirrors storytime.py: argparse, palettes, slug-named output in the project folder). |
| `design.md` | Design rationale — palette, type, layout, gradient veils, and why. |
| `development.md` | This file. |

## How the player works

### 1. Data model
All record content lives in one JS array near the top of the `<script>`
tag:

```js
const TRACKLIST = [
  {
    title: "Midnight Drive",
    artist: "Unknown Artist",
    audioSrc: "",        // required base64 audio data URI
    coverImage: "",      // optional base64 image — album art on the disc
    backdropImage: "",   // optional base64 image — full-page background
    shade: 0.72          // optional backdrop dimming, 0..1
  },
  // ...more tracks
];
```

One entry per track. With a single entry the transport shows only
play/pause + scrubber; with two or more, prev/next buttons and an
`X / Y` counter appear, and `ended` auto-advances to the next track.

### 2. Audio embedding
A single HTML file can't reference an external audio file and stay
self-contained, so audio uses a **base64 data URI** pasted directly into
`audioSrc` — same approach storytime uses for cover photos. This keeps
audio + UI in one file you can email, host as a single static file, or
drop into any CMS text field.

Encoding from a terminal:

```bash
# macOS / Linux
base64 -w0 song.mp3 > song.b64        # -w0 disables line wrapping
base64 -i song.mp3 | pbcopy           # macOS: straight to clipboard

# Windows
certutil -encode song.mp3 song.txt    # delete the BEGIN/END lines first
```

Then paste as `audioSrc: "data:audio/mpeg;base64,<BASE64_STRING>"`.
Use the right MIME prefix for your format: `audio/mpeg` (mp3),
`audio/ogg` (ogg), `audio/wav` (wav), `audio/aac` (m4a).

**Size caveat:** base64 inflates files by ~33%, and browsers hold the
whole data URI in memory. Expect encoded file sizes over ~15–20 MB to
load slowly; for long-form audio, consider trimming or re-encoding to
mono/64–96 kbps first.

### 3. Imagery (cover art + backdrop)
Identical mechanics to storytime's `BOOK.coverImage`: base64-encode an
image and paste the data URI into `coverImage`. When set, the art is
round-cropped onto the disc and spins with it, under a **vignette
shade** (`.cover-shade`) that keeps bright photos from looking flat;
when empty, the CSS-only brass-label vinyl is shown.

`backdropImage` works the same way but renders as a full-page
background behind the player, dimmed by a **gradient veil**
(`.backdrop-veil`) whose strength is the track's `shade` value
(0 = clear, 1 = fully dark; default 0.72). This keeps any background
photo atmospheric instead of distracting.

### 4. Playback & scrubbing
- One `Audio` element created in JS; `preload="metadata"` so the
  duration is known before playback starts.
- The spinning disc, the tonearm angle, and the play/pause icon are all
  driven by a single `.is-playing` class toggled from the audio
  element's own `play` / `pause` / `ended` events — so the visuals can
  never drift out of sync with the sound, even after scrubbing or
  track changes.
- Scrubbing uses **pointer events with pointer capture**
  (`setPointerCapture`), which unifies mouse, touch, and pen and keeps
  the drag working when the cursor leaves the scrubber — replacing the
  separate mousemove/touchmove listeners of the original template.
- Keyboard: `Space` toggles play/pause, `←` / `→` seek ±5s.

## Generating a player from the terminal

Two equivalent generators exist, matching the storytime setup
(storytime has `storytime.py`; this project has both):

### Python (recommended, mirrors storytime.py)

```bash
python music-player.py \
  -a "C:/Users/User/Music/song.m4a" \
  -n "All I Want for Christmas Is You" \
  -A "Mariah Carey" \
  -i "background.png" \
  -c "cover.jpg" \
  -s 0.6 \
  -p 0 \
  --open
```

- `-a` (required): audio file, .m4a .mp3 .wav .ogg .aac
- `-n` / `-A`: title and artist; the title defaults to the filename
- `-i`: full-page background image — the gradient veil is applied
  automatically, dimmed by `-s` (0..1, default 0.72)
- `-c`: cover art for the spinning disc (vignette shade applied)
- `-p`: palette index 0–3 (brass/mahogany, blue hour, emerald lounge,
  burgundy booth)
- `--open`: opens the result in the browser

Output defaults to `<slug>.html` inside the music-player folder, same
convention as storytime.py. Only dependency: Python 3 itself.

### Node (zero-dependency alternative)

```bash
npm link   # one-time, inside the music-player folder
music-player build --name "Song" --artist "Artist" --audio song.mp3 \
             --img background.png --cover cover.jpg --shade 0.6 --out player.html
```

Both generators do exactly the same thing: base64-encode your media,
fill the `__TRACKLIST__` marker in `template.html`, and write a
finished single-file HTML player. Neither touches the engine, so the
design has exactly one source of truth.

## Adapting this for your real audio

**Via the CLI (recommended):** run the command above with your own
files — done.

**By hand:** open `template.html`, fill the `TRACKLIST` entries
(encode media to base64 yourself), and save the result as a new file.

More than one track? Add entries to `TRACKLIST` — prev/next controls
appear automatically. Open the file in a browser — no build tools
needed.

## Web mode

`music-player` is a separate, long-running Node process that serves a folder
of music as a browser player. It is deliberately dependency-free: Node's
built-in `http` server, SSE, and static assets. The server never plays audio;
the browser tab does, through one `<audio>` element.

### Lifecycle

1. `cli.js` dispatches on its first argument: `build` and `auto` run the HTML
   generator; anything else (including no argument, a path, or an explicit
   `web`) is delegated to `web/server.js`.
2. `web/library.js` lists the audio files under the source folder, named after
   their files, then fills in tags in the background (`web/tags.js`). Tags are
   cached by size and modified time, so a restart only reads changed files.
   With no source, the last explicit one is reused, then the Music folder.
3. The server binds to `127.0.0.1` by default, or to `0.0.0.0`/a chosen host
   with `--lan`/`--host`, and serves the UI. The folder is watched; when a
   rescan changes the list, its revision goes up and open pages reload it.
4. LAN mode creates a stable token in the config directory, prints a
   tokenised phone URL with `mode=local` plus a terminal QR code, and sets an
   `HttpOnly` auth cookie on first visit. `web/qr.js` is a vendored
   MIT-licensed QR encoder; `web/qr-terminal.js` renders it with ANSI half
   blocks. The desktop **Connect phone** button fetches the same tokenised
   addresses with `mode=remote` and renders the matrix as SVG, so the two QR
   flows select different phone behavior.
5. Every page plays audio itself except a phone opened with `mode=remote`
   (the website QR). `web/playback.js` holds the testable
   next/previous/repeat/shuffle/sort rules.
6. A remote steers the PC tab through the server (`web/player.js`). PC tabs
   connect to `/api/events?player=<id>` and post what they play to
   `/api/player`; remotes post to `/api/control`, which is passed to the tab
   as a `command` event. With several PC tabs open, the one that started
   playing last is in charge and the previous one is paused. Only browsers on
   the same machine count as PC tabs.

### Data flow

```
page   ── queue, art, audio ──> web/server.js ──> library.js / art.js ──> disk
remote ── /api/control ──> player.js ── SSE command ──> PC tab
remote <── SSE state ───── player.js <── /api/player ── PC tab
```

- `web/art.js` reads embedded ID3v2/FLAC/MP4 artwork or a folder cover
  (`cover.jpg`, `folder.jpg`, ...) and caches results under the web config
  directory. Art and tags read only a file's metadata, never the audio.
- The PC tab reports changes, not seconds: remotes interpolate the position.
- Browsers block sound until the page is clicked once. If a remote presses
  Play before that, the tab reports `blocked` and the remote says so.
- Queue covers load once scrolling settles; art extraction is limited to two
  concurrent cache misses.
- `GET /api/audio/:id` streams the local file with HTTP Range support. It
  resolves only library and playlist paths; the browser reuses the auth cookie.
- `GET /api/phone` returns the current tokenised LAN URL(s) with
  `mode=remote`; the in-page QR is an SVG from `GET /api/phone/qr.svg`. The
  terminal prints `mode=local` URLs. Both API routes are authenticated like
  the rest of the API and are unavailable when LAN mode is off.
- Host validation is rebuilt from the current interfaces on each request, so
  DHCP address changes do not leave the server accepting stale Wi-Fi IPs or
  rejecting the new one.
- Libraries are capped at 20,000 songs and flagged as truncated. `.mp4` files
  found in a folder are skipped as videos.

### HTTP surface

| Route | Purpose |
| --- | --- |
| `GET /api/health` | source folder, song count, whether a PC tab is open |
| `GET /api/state` | what the PC tab is playing |
| `GET /api/queue` | all songs, with the list revision |
| `GET /api/events` | SSE: `status`, `state`, `queue`, `queue-meta`, `playlists`, `appearance`, `command` |
| `POST /api/control` | allowlisted remote actions, passed to the PC tab |
| `POST /api/player` | what a PC tab is playing |
| `GET/PUT /api/appearance` | palette, shade, vinyl style |
| `GET/POST/DELETE /api/appearance/background` | backdrop upload |
| `GET/POST/DELETE /api/appearance/cover` | per-track or fallback cover |
| `GET /api/cover/:id` | embedded or folder art for a track |
| `GET/POST /api/playlists` | list playlists / create one from track ids |
| `GET/DELETE /api/playlists/:name` | playlist tracks (with ids, art, audio) / delete it |
| `POST /api/playlists/:name/tracks` | append tracks by id (ids must already be known to the server) |
| `DELETE /api/playlists/:name/tracks/:i` | remove the track at 0-based position `i` |
| `GET /api/phone` | current tokenised LAN URL(s) for pairing |
| `GET /api/phone/qr.svg` | SVG QR for the selected LAN URL |
| `GET/HEAD /api/audio/:id` | local audio stream with byte-range seeking |
| `GET /favicon.svg`, `/icon-192.png`, `/icon-512.png` | site icons |
| `GET /manifest.webmanifest` | installable web app manifest |

### Persistence

`web/store.js` keeps `settings.json`, the LAN `token`, `assets/`, and
`art-cache/`, and `web/library.js` keeps `playlists.json` and
`library-cache.json`, in `%APPDATA%\music-player\web` on Windows, or
`$XDG_CONFIG_HOME/music-player/web` / `~/.config/music-player/web` elsewhere.
`--config-dir` overrides the location. Uploaded images are re-encoded as
opaque generated names; arbitrary paths are never served.

### Security notes

- Loopback bind by default; `Host` validation, token auth in LAN mode, and
  same-origin mutation checks block DNS rebinding and cross-site POSTs
  (mutations require `X-Music-Player: 1`).
- LAN requests must match the token cookie or a valid `?token=` URL. The
  token is `HttpOnly`, `SameSite=Lax`, and valid for 30 days.
- `Host`/`Origin` allowlists include loopback, local interfaces, the machine
  name, and explicit `--allow-host` values.
- Request body limits (64 KB JSON, 8 MB images), image magic-byte checks,
  no shell interpolation, and a strict CSP.
- Local album-art and audio proxying are restricted to files in the
  library or a playlist.
- The server is single-user; use LAN mode only on a trusted network.

### Tests

`npm test` runs `node --test web/test`. Tests cover normalization, image
sniffing, settings/token persistence, art parsing, local queue navigation,
argument parsing, LAN auth, phone pairing/QR output, byte ranges, and the HTTP
API against a temporary folder. For live verification, run
`music-player <folder> --no-open`, then open the printed URL. For phone access
run `music-player --lan` and open the printed tokenised URL on the same
trusted network. The terminal QR is independent local playback; the website
QR is the PC remote. Verify both flows separately and confirm the local mode
sends no `POST /api/control`.

## Known limitations / things to improve next

- **Single-file player persistence**: the generated HTML always starts at
  track 1, position 0.
  `localStorage` could remember the last track/position, like storytime
  lists as a next step for a real deployment.
- **Data-URI size ceiling** (see above) — a future version could accept
  a plain URL in `audioSrc` as well, trading portability for size.
- **No volume control in the single-file player**: playback volume follows
  the system/browser volume; web mode has its own volume slider.
- **No loop toggle in the single-file player**: `ended` advances to the
  next track and stops after the last one; web mode has
  repeat off/all/one.
- **Phone playback still needs the PC server**: local phone playback is
  independent in transport and volume, but `/api/queue` and `/api/audio/:id`
  must be reachable; remote phone mode additionally needs the
  player tab open on the PC.
