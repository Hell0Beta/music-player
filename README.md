<p align="center">
  🎵
</p>

<h1 align="center">🎵 music-player</h1>

<p align="center">
  Turn any audio file into a self-contained vinyl record player — one HTML file, no server, no build step.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@hell0beta/music-player-cli" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/npm/v/%40hell0beta%2Fmusic-player-cli?style=for-the-badge&logo=npm&label=npm" alt="npm version" /></a>
  <a href="https://github.com/Hell0Beta/music-player" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/badge/Source-GitHub-blue?style=for-the-badge&logo=github" alt="View source on GitHub" /></a>
  <a href="LICENSE" target="_blank" rel="noopener noreferrer"><img src="https://img.shields.io/github/license/Hell0Beta/music-player?style=for-the-badge" alt="License badge" /></a>
  <img src="https://img.shields.io/badge/dependencies-zero-brightgreen?style=for-the-badge" alt="Zero dependencies" />
</p>

---

## 🎧 About

`music-player build` bakes an audio file — plus optional background and cover art — into a single HTML file: a physical-feeling **vinyl record player** with a tonearm that swings on when you press play, a disc that spins only while sound plays, and a frosted translucent plinth floating over a dimmed backdrop.

The output needs **no server, no build tools, and no runtime dependencies** beyond two Google Fonts. Email it, host it as one static file, or drop it into any CMS — it just opens in a browser.

```sh
npx @hell0beta/music-player-cli build --name "Akari" --artist "Soushi Sakiyama" \
  --audio song.m4a --img background.png --palette 1 --open
```

Already have a folder with an audio file and a picture in it? Skip the flags:

```sh
cd ~/Music/akari
music-player auto          # picture becomes the background
music-player build -c auto       # picture becomes the cover on the disc
```

---

## 📸 Screenshots

<div align="center">
  <img src=".github/assets/hero.png" alt="Animated record player with backdrop image" width="100%" />
</div>

<br />

|                          Default vinyl                           |                        Cover art on the disc                         |
| :--------------------------------------------------------------: | :------------------------------------------------------------------: |
| <img src=".github/assets/vinyl.png" alt="Default vinyl player" width="100%"> | <img src=".github\assets\vinyll.png" alt="Player with album cover" width="100%"> |

---

## ✨ Features

- 🎙️ **Tonearm drop** – pressing play visibly engages the mechanism: the arm swings in, the disc starts spinning, and only then does sound begin
- 💿 **Spin = playback state** – the disc never spins while paused, exactly like a real turntable
- 🪟 **Frosted translucent card** – the player plinth uses `backdrop-filter` blur so the room behind it bleeds through
- 🖼️ **Backdrop & cover art** – full-page background behind the player (dimmed by a gradient veil) and round album art on the disc (vignette-shaded, spinning with the record)
- 📦 **Single-file output** – audio + images embedded as base64; the whole player is one portable `.html`
- 🪄 **Auto mode** – `music-player auto` builds from whatever is already in the folder: one audio file, one picture, title from the filename
- ⌨️ **Keyboard controls** – `Space` play/pause, `←` / `→` seek ±5 seconds
- 🎨 **Four palettes** – brass & mahogany, blue hour, emerald lounge, burgundy booth (`--palette`, both CLIs)
- 🔀 **Multi-track** – two or more entries in `TRACKLIST` and prev/next controls with an `X / Y` counter appear automatically
- ♿ **Reduced motion aware** – `prefers-reduced-motion` disables the spin and tonearm animation
- 🪶 **Zero dependencies** – plain HTML/CSS/JS; the only network requests are Google Fonts

---

## ⚡ Quick Start

### One-off (no install)

```sh
npx @hell0beta/music-player-cli build --name "Akari" --artist "Soushi Sakiyama" \
  --audio "song.m4a" --img "background.png" --shade 0.72 --open
```

### Global install

```sh
npm install -g @hell0beta/music-player-cli

music-player build --name "Demo" --audio demo.mp3 --cover art.jpg --shade 0.5 --open
```

### From source

```sh
git clone https://github.com/Hell0Beta/music-player.git
cd music-player
npm link        # exposes `music-player-cli` (alias: `music-player`)
music-player --help
```

### Commands

| Command | What it does |
| --- | --- |
| `music-player [folder\|file]` | Live [web player](#web-mode) — `music-player .` for the current folder |
| `music-player build ...` | Build a single-file HTML player from the files you name |
| `music-player auto` | Build one from the media in the current folder |
| `music-player web ...` | Explicit form of the default command |

`music-player-cli` is the same program under another name. Before `build` existed, its flags worked without a command; `music-player --name ...` is now `music-player build --name ...`. To open a folder called `build`, `auto` or `web`, write it as `./build`.

The generated file lands next to the project as `<song-name-slug>.html` (or wherever `--out` points). Open it in any browser — double-click works.

---

## Web mode

`music-player` turns a folder of music into a vinyl player in your browser. Nothing else to install: it reads the songs itself and plays them in the browser tab.

```sh
music-player
music-player .
music-player "C:\Music" --palette 1 --shade 0.6
music-player --img studio.jpg --cover sleeve.jpg --no-open
```

- Includes subfolders (MP3, M4A, AAC, FLAC, Ogg, Opus, WAV, WebM; what plays depends on your browser) and picks up new songs while it runs
- Reopens the last folder when you give none, then falls back to your Music folder
- Playlists, saved on this computer, with a searchable Playlists view, inline **New playlist**, and a clearly labelled overflow menu for saving filtered songs or deleting the current playlist
- Collapsible, searchable queue with lazy-loaded album thumbnails, clear queue/search state, and a **Showing** indicator with **Back to queue** when browsing a playlist or genre
- Queue / Playlists / Genres tabs with live counts, searchable choosers, current-selection highlighting, and empty or error states
- Play/pause, previous/next, scrubber, volume, shuffle, and repeat off/all/one
- Appearance drawer: four palettes, custom backdrop with dimming, local background folder slideshow, album art or brass-label vinyl, per-track cover overrides, and a fallback cover
- Background slideshow reads a local folder of images without uploading them, rotates with a crossfade (disabled under reduced motion), shows folder name and image count, and stops or restores the saved backdrop cleanly
- In Chromium browsers the background folder can be remembered on this device via IndexedDB and reconnected after reload; other browsers use a session-only folder picker and label that scope clearly
- The terminal QR opens an independent phone player that streams the PC library and owns its transport and volume
- “Connect phone” opens a QR for a phone remote that controls playback and volume on the PC
- Live updates over Server-Sent Events; settings persist in the per-user config directory
- Binds to `127.0.0.1` by default and requires a same-origin header for mutations

| Flag | Default | Purpose |
| --- | --- | --- |
| `--port <n>` | `7331` | Port; falls back to a free port if busy |
| `--no-open` | off | Do not open the browser |
| `--lan` | off | Bind all interfaces and require a token |
| `--host <addr>` | `127.0.0.1` | Bind a specific interface or hostname |
| `--allow-host <name>` | - | Extra `Host` header values; repeat or comma-separate |
| `--qr` | auto in a terminal | Print a scannable phone QR code |
| `--no-qr` | - | Suppress the terminal QR code |
| `--img <file>` | - | Backdrop image |
| `--cover <file>` | - | Fallback cover for tracks without art |
| `--palette <0..3>` | `0` | Brass & mahogany, blue hour, emerald lounge, burgundy booth |
| `--shade <0..1>` | `0.72` | Backdrop dimming |
| `--config-dir <dir>` | platform config dir | Settings, playlists, token, and uploads |

### Play on a phone

Start LAN mode and open the tokenised URL printed in the terminal:

```sh
music-player --lan
```

The token is stored beside the appearance settings and sets an `HttpOnly` cookie on first visit. Requests are limited to known LAN addresses and the configured host allowlist. The terminal prints a scannable QR code for the independent phone player; use `--no-qr` to suppress it or `--qr` to force it when output is redirected.

The terminal QR opens an independent player: the phone fetches the PC library and streams files, while its transport, seek, shuffle, repeat, mute, and volume act on the phone’s local audio. It starts on the first song, or where that phone left off; tap Play once to authorize audio. PC playback changes do not affect it.

On the desktop page, **Connect phone** opens a different QR for a remote control. Scanning that QR makes the phone control playback and volume on the PC; audio stays on the PC and the phone mirrors the PC state. Keep the player tab open on the PC, and press Play there once so the browser allows sound. Use the terminal QR when you want the phone to play independently. Keep the tokenised URL private and use this only on a trusted LAN.

If the phone cannot connect, allow Node.js through Windows Firewall:

```powershell
New-NetFirewallRule -DisplayName "music-player web 7331" -Direction Inbound -Protocol TCP -LocalPort 7331 -Action Allow -Profile Private,Public
```

Run that in an Administrator PowerShell. Campus or guest Wi-Fi often blocks device-to-device traffic even with the firewall open; use a phone hotspot or a private tunnel such as Tailscale in that case.

---

## 🎼 Genres

`music-player` can work out genres by listening to the songs, so wrong or missing tags don't matter. It runs on your own machine and needs Python, ffmpeg and Node 18+.

```sh
music-player genres --setup --dir D:\music-player-genre   # once; --dir is optional
music-player genres ~/Music                              # identify and summarise
music-player genres ~/Music --playlists                  # also save one playlist per genre
```

Open **Genres → Analyze songs** to fill in missing labels and audio measurements. Stop and resume from the same panel. The player saves the results in `genres.json` in the genre setup directory. Older labels get a one-time measurement pass without repeating genre classification. The command above uses the same cache. Use `--rescan` only to deliberately rebuild all results.

A folder move keeps the results when filename, size and modification time still match unambiguously. Edited or renamed songs may need another scan. The player leaves your music files untouched.

### Reading the track display

Select the waveform icon next to Appearance to see the current shuffle mode, Journey phase and available measurements. Select it again or press Escape to close the panel.

| Measurement | How to read it |
| --- | --- |
| Tempo | Estimated beats per minute. The detector can hear a beat at half or double the intended pace. |
| Key | Estimated tonic and major or minor mode. An uncertain result is shown as unknown. |
| Energy | A 0–100% estimate of intensity from loudness, brightness and rhythmic activity. |
| Valence | A 0–100% estimate from darker to brighter, using musical mode, tempo and sound. Lyrics are outside the analysis. |
| Loudness | Integrated LUFS across the track using [FFmpeg’s EBU R128 meter](https://ffmpeg.org/ffmpeg-filters.html#ebur128). A less negative number means a louder recording. |

Tempo and key use representative windows within the first three minutes. A missing or uncertain reading can be a valid saved result, so the player can skip that track next time.

### Shuffle modes

Use the arrow beside shuffle to select a mode and turn it on. The shuffle icon toggles it off and back on. The phone remote can also select a mode. Play a track from a playlist or genre to keep the mix within that selection.

| Mode | What it favors |
| --- | --- |
| Classic | Random picks, avoiding the current track when possible. |
| Genre flow | Short runs of related genres and compatible transitions. |
| Variety | More contrast between genres. |
| Journey | A planned sequence of up to 16 upcoming songs. Opening builds into a peak and then cools down. Open the waveform panel to see the phase. The player plans the next sequence as needed. |
| Sad | Ballads, emo and darker styles. |
| Intimate | Acoustic, soul, R&B and quiet storm. |
| Melancholy | Dream pop, shoegaze and wistful indie sounds. |
| Late night | Cloud rap, downtempo and trip hop. |
| Chill | Ambient, cloud rap, ballads, lounge and soft rock. |
| Energize | The reverse of Chill, including house, trap and techno. |
| Focus | Ambient, instrumental and minimalist styles. |
| Gym | Hard rock, drum and bass and other driving styles. |
| Party | Dance-pop, disco, funk and house. |

These nine modes use the original Chill rules. Each mode multiplies a song’s transition weight by 2.35 for a preferred subgenre, 0.62 for a discouraged one, and 1 for both or neither. Repeating the current subgenre reduces that weight by 25%. Every song remains eligible over the cycle.

Only Genre flow and Journey use audio measurements for sequencing. They can match tempo, favor neighboring or relative keys and avoid sharp jumps in loudness. The player never retunes or time-stretches the recording.

The nine mood and activity modes share a rolling cooldown in the current player session. A track can come up again after 15 subsequent songs have started playing, even if you changed moods or playlists. If every song in a small playlist is on cooldown, the least recently played song becomes available first. Previous and direct selections still work. With repeat off, automatic mood playback stops after as many tracks as the source contains. Repeat all keeps the cooldown across rounds.

The shuffle menu audits the whole library and only shows a mood or activity mode when at least 16 distinct tracks prefer it (the 15-song cooldown plus one). Visible modes show their preferred-track count. Missing or uncertain labels, neutral styles and overlapping preferences do not count. Counts refresh when the queue or genre labels change, including rescans, and the same rules apply on the phone remote. Classic, Genre flow, Variety and Journey are always available. If a saved mood falls below the threshold, the player switches to Classic without changing whether shuffle is on and without restarting playback.

Genre flow, Variety and Journey still work through unplayed tracks before repeating. Journey plans a fresh sequence after a manual track selection or a change to the playing list.

The design draws on [Schweiger et al. on consistency within playlists](https://zenodo.org/records/5624369), [Neto et al. on contrast in album sequencing](https://arxiv.org/abs/2408.04383) and [Gagnon and Peretz on tempo, musical mode and perceived emotion](https://pubmed.ncbi.nlm.nih.gov/29715736/). The mode targets and weights are design choices.

Broad genres are usually right; subgenres are much rougher. The model is Essentia's [Discogs-EffNet](https://essentia.upf.edu/models.html), licensed CC BY-NC-SA 4.0 (non-commercial use).

---

## 🪄 Auto mode

Put an audio file and a picture in the same folder, `cd` into it, and let the CLI work out the rest:

```sh
music-player auto          # picture becomes the page background
music-player build -c auto       # picture becomes the cover on the disc
music-player build -i auto       # same as `music-player auto`
```

`auto` is just a media source — it fills in the audio, the image and the title, and every other flag still layers on top:

```sh
music-player auto --palette 2 --shade 0.5 --open
```

| What happens            | How                                                                             |
| ----------------------- | ------------------------------------------------------------------------------- |
| **Audio**               | The one audio file in the folder. More than one? It stops and lists them.       |
| **Picture**             | `bg_*` fills the background, `cover_*` fills the disc. With no prefixed picture, a lone image in the folder is used. |
| **Title**               | The audio filename, cleaned up — `akari_(doxology).m4a` → `Akari (doxology)`.  |
| **Output**              | Written next to the audio as `<title-slug>.html`.                                |

Each prefix is bound to its own slot, so a folder holding both `bg_room.png` and `cover_album.jpg` fills the background from the first and the disc from the second:

```sh
cd ~/Music/akari
ls
#   akari_(doxology).m4a   bg_room.png   cover_album.jpg
```

```sh
music-player auto          # background: bg_room.png,  no cover art
music-player build -c auto       # cover art:  cover_album.jpg, no background
music-player auto -c auto  # both
```

Nothing is guessed. If the folder holds several images and none is prefixed, the command stops and prints the candidates instead of picking one. A folder with audio but no picture is fine — you get a note and a player without that image.

Only the current folder is scanned: no subfolders, and the generated `.html` players sitting next to the audio are ignored.

---

## 🎛️ Build options

For `music-player build` and `music-player auto`.

| Flag        | Description                                                            | Default                       |
| ----------- | ---------------------------------------------------------------------- | ----------------------------- |
| `--name`    | Track title — **or `-n`**; required unless the audio is `auto`        | audio filename in auto mode   |
| `--audio`   | **Required.** Audio file (`.m4a .mp3 .wav .ogg .aac`), or `-a auto`   | —                             |
| `--artist`  | Artist name — or `-A`                                                 | `Unknown Artist`              |
| `--img`     | Full-page background image (`.png .jpg .webp .gif`), or `-i auto`, gradient veil applied | none |
| `--cover`   | Album art for the spinning disc (`.jpg .png .webp`), or `-c auto`, vignette shade applied | none |
| `--shade`   | Backdrop dimming strength, `0..1` — higher = darker — or `-s`         | `0.72`                        |
| `--palette` | Palette index `0`–`3`: brass & mahogany, blue hour, emerald lounge, burgundy booth — or `-p` | `0` |
| `--out`     | Output file path — or `-o`                                            | `<music-player>/<slug>.html`, or `<audio folder>/<slug>.html` in auto mode |
| `--open`    | Open the result in your default browser                                | off                           |
| `--help`    | Show help                                                              | —                             |
| `--version` | Show version                                                           | —                             |

`--flag value` and `--flag=value` both work. Short flags (`-a -n -A -i -c -s -p -o`) mirror the Python CLI.

---

## 🐍 Python generator (optional)

A mirror of the Node CLI for Python-only environments — same template, same output:

```sh
python music-player.py \
  -a "C:/Users/You/Music/song.m4a" \
  -n "Akari" -A "Soushi Sakiyama" \
  -i "background.png" -c "cover.jpg" \
  -s 0.72 -p 0 --open
```

Auto mode works here too — the bare `auto` argument, or `auto` as the value of `-a`, `-i`, or `-c`:

```sh
cd ~/Music/akari
python /path/to/music-player.py auto        # background
python /path/to/music-player.py -c auto     # cover art
```

| Flag         | Description                                        | Default   |
| ------------ | -------------------------------------------------- | --------- |
| `auto`       | Bare argument, shorthand for `-a auto -i auto`     | —         |
| `-a`         | **Required** unless any flag is `auto`; audio file or `auto` | — |
| `-n`         | Track title                                        | filename  |
| `-A`         | Artist                                             | `Unknown Artist` |
| `-i`         | Full-page background image, or `auto` (veil applied) | none  |
| `-c`         | Cover art for the disc, or `auto` (vignette applied) | none     |
| `-s`         | Shade, `0..1`                                      | `0.72`    |
| `-p`         | Palette `0`–`3` (brass, blue hour, emerald, burgundy) | `0`     |
| `-o`         | Output path                                        | `<slug>.html` |
| `--open`     | Open in browser                                    | off       |

Only dependency: Python 3.

---

## 📁 How it works

| File                | Purpose                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `template.html`     | The engine — markup, styles, playback logic, and the `__TRACKLIST__` marker. Single source of truth for the design.  |
| `cli.js`            | The Node command. Dispatches to web mode by default; `build` base64-encodes media, fills the marker, and writes a finished HTML file. Also owns `auto` discovery. |
| `cli-usage.txt`     | Help text for `music-player --help`.                                                                            |
| `package.json`      | Exposes `cli.js` as the `music-player-cli` bin (`music-player` alias).                                              |
| `music-player.py`   | Python generator with palette support.                                                                              |
| `index.html`        | The demo player — viewable immediately.                                                                             |
| `design.md`         | Design rationale: palette, type, layout, gradient veils, and why.                                                   |
| `development.md`    | Architecture notes: data model, embedding, scrubbing, known limitations.                                            |

### Data model

All track content lives in one JS array near the top of the `<script>`:

```js
const TRACKLIST = [
  {
    title: "Midnight Drive",
    artist: "Unknown Artist",
    audioSrc: "",        // base64 audio data URI
    coverImage: "",      // optional — album art on the disc
    backdropImage: "",   // optional — full-page background
    shade: 0.72          // optional — backdrop dimming, 0..1
  },
  // ...more tracks
];
```

### Size note

Base64 embedding inflates files by **~33%**, and browsers hold the whole data URI in memory. Keep audio under **~15 MB** and images under **~3 MB** for fast-loading pages; for long-form audio, trim or re-encode to mono / 64–96 kbps first.

---

## 🛠️ Manual use

No CLI needed — open `template.html`, fill in the `TRACKLIST` entries (encode your media to base64 yourself), and save as a new `.html` file:

```bash
base64 -w0 song.mp3 > song.b64     # Linux
base64 -i song.mp3 | pbcopy         # macOS → clipboard
```

Paste as `audioSrc: "data:audio/mpeg;base64,..."`. Use the right MIME prefix for your format (`audio/mpeg`, `audio/mp4`, `audio/ogg`, `audio/wav`).

Prefer no tools at all? Double-click `index.html` — the demo plays as-is.

---

## 📜 License

[MIT](LICENSE) © Hell0Beta
