'use strict';

const MAX_UPLOAD = 8 * 1024 * 1024;

const $ = id => document.getElementById(id);

const ui = {
  shell: $('appShell'),
  sidebar: $('sidebar'),
  sidebarToggle: $('sidebarToggle'),
  sidebarOpen: $('sidebarOpen'),
  search: $('search'),
  queueCount: $('queueCount'),
  connection: $('connection'),
  connectionText: $('connectionText'),
  tracklist: $('tracklist'),
  engineLabel: $('engineLabel'),
  queueHint: $('queueHint'),
  playerCard: $('playerCard'),
  discWrap: $('discWrap'),
  coverImg: $('coverImg'),
  labelInitial: $('labelInitial'),
  trackAlbum: $('trackAlbum'),
  trackTitle: $('trackTitle'),
  trackArtist: $('trackArtist'),
  scrubber: $('scrubber'),
  elapsed: $('elapsed'),
  remaining: $('remaining'),
  shuffleBtn: $('shuffleBtn'),
  shuffleModeBtn: $('shuffleModeBtn'),
  shuffleModeMenu: $('shuffleModeMenu'),
  shuffleModeNote: $('shuffleModeNote'),
  activeMix: $('activeMix'),
  soundLine: $('soundLine'),
  soundToggle: $('soundToggle'),
  soundEmpty: $('soundEmpty'),
  soundSummary: $('soundSummary'),
  soundDetails: $('soundDetails'),
  trackEnergy: $('trackEnergy'),
  trackValence: $('trackValence'),
  trackLoudness: $('trackLoudness'),
  prevBtn: $('prevBtn'),
  playBtn: $('playBtn'),
  nextBtn: $('nextBtn'),
  repeatBtn: $('repeatBtn'),
  repeatBadge: $('repeatBadge'),
  muteBtn: $('muteBtn'),
  volume: $('volume'),
  volumeLabel: $('volumeLabel'),
  phoneAudio: $('phoneAudio'),
  phoneRow: $('phoneRow'),
  phoneListen: $('phoneListen'),
  phoneListenLabel: $('phoneListenLabel'),
  phoneHint: $('phoneHint'),
  localHint: $('localHint'),
  phoneDialog: $('phoneDialog'),
  phoneDialogBackdrop: $('phoneDialogBackdrop'),
  phoneDialogClose: $('phoneDialogClose'),
  phoneDialogStatus: $('phoneDialogStatus'),
  phoneQrFrame: $('phoneQrFrame'),
  phoneQr: $('phoneQr'),
  phoneUrl: $('phoneUrl'),
  phoneCopy: $('phoneCopy'),
  phoneAlt: $('phoneAlt'),
  queuePosition: $('queuePosition'),
  engineStatus: $('engineStatus'),
  backdrop: $('backdrop'),
  backdropImg: $('backdropImg'),
  backdropNext: $('backdropNext'),
  appearanceToggle: $('appearanceToggle'),
  appearanceDrawer: $('appearanceDrawer'),
  appearanceClose: $('appearanceClose'),
  drawerBackdrop: $('drawerBackdrop'),
  paletteGrid: $('paletteGrid'),
  shadeRange: $('shadeRange'),
  shadeValue: $('shadeValue'),
  bgUpload: $('bgUpload'),
  bgClear: $('bgClear'),
  bgInput: $('bgInput'),
  bgFolder: $('bgFolder'),
  bgFolderReconnect: $('bgFolderReconnect'),
  bgFolderClear: $('bgFolderClear'),
  bgFolderInput: $('bgFolderInput'),
  bgFilesInput: $('bgFilesInput'),
  slideshowScope: $('slideshowScope'),
  slideshowStatus: $('slideshowStatus'),
  slideshowInterval: $('slideshowInterval'),
  slideshowIntervalValue: $('slideshowIntervalValue'),
  coverUpload: $('coverUpload'),
  coverClear: $('coverClear'),
  coverInput: $('coverInput'),
  fallbackUpload: $('fallbackUpload'),
  fallbackClear: $('fallbackClear'),
  fallbackInput: $('fallbackInput'),
  vinylSegmented: $('vinylSegmented'),
  toast: $('toast'),
  liveDot: $('liveDot'),
  sourceTabs: $('sourceTabs'),
  tabQueue: $('tabQueue'),
  tabPlaylists: $('tabPlaylists'),
  tabGenres: $('tabGenres'),
  playlistTabCount: $('playlistTabCount'),
  genreTabCount: $('genreTabCount'),
  sourceCurrentName: $('sourceCurrentName'),
  sourceBack: $('sourceBack'),
  playlistPanel: $('playlistPanel'),
  genrePanel: $('genrePanel'),
  playlistSearch: $('playlistSearch'),
  genreSearch: $('genreSearch'),
  playlistNewBtn: $('playlistNewBtn'),
  playlistNewForm: $('playlistNewForm'),
  playlistNewName: $('playlistNewName'),
  playlistNewCancel: $('playlistNewCancel'),
  playlistChooser: $('playlistChooser'),
  genreChooser: $('genreChooser'),
  playlistNote: $('playlistNote'),
  genreNote: $('genreNote'),
  genreRefresh: $('genreRefresh'),
  genreProgress: $('genreProgress'),
  genreProgressBar: $('genreProgressBar'),
  sortSelect: $('sortSelect'),
  sortDir: $('sortDir'),
  playlistActions: $('playlistActions'),
  popover: $('playlistPopover'),
  popoverTitle: $('popoverTitle'),
  popoverList: $('popoverList'),
  popoverForm: $('popoverForm'),
  popoverName: $('popoverName'),
  genreBar: $('genreBar'),
  genreStatus: $('genreStatus'),
  genreBtn: $('genreBtn')
};

const Slideshow = window.MusicSlideshow;

// The track list is virtualized: rows are a fixed 60px apart and only the
// ones near the viewport exist in the DOM, so 20k-song queues stay cheap.
const ROW_HEIGHT = 60;
const ROW_OVERSCAN = 8;
const SORT_KEYS = ['queue', 'title', 'artist', 'added'];
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

let snapshot = null;
let appearance = null;
let queue = { tracks: [], total: 0, index: 0, playlistRevision: 0, truncated: false };
let filteredTracks = [];
let collapsed = false;
let source = null;
let queueLoading = false;
let lastQueueRequest = 0;
let positionBase = 0;
let positionAt = 0;
let scrubbing = false;
let scrubValue = 0;
let volumeDragging = false;
let volumeQuietUntil = 0;
let volumeTimer = null;
let lastVolumePercent = 75;
let shadeTimer = null;
let toastTimer = null;
let drawerCloseTimer = null;
let slides = [];
let searchTimer = null;
let phoneErrorAt = 0;

let view = loadView();
let playlists = [];
let playlistsLoaded = false;
let playlistView = null;
let playlistLoadError = '';
let playlistCreating = false;
let sourcePanel = 'queue';
let queueLoaded = false;
// Genres identified by the server, by track id. "genre:Rock" is a source like
// a playlist name (names cannot contain ":", so the two never collide).
const GENRE_PREFIX = 'genre:';
let genres = { loaded: false, running: false, tracks: {} };
let genreRequest = null;
let genreStale = false;
let genreKey = '{}';
let genreMeta = '';
let genreLoadError = '';
let genreActionError = '';
let genreActionPending = false;
let genreRefreshing = false;

const staticBackdrop = { src: '' };
const slideshow = {
  generation: 0,
  active: false,
  files: [],
  urls: [],
  broken: new Set(),
  index: -1,
  timer: null,
  loading: false,
  scope: 'session',
  folderName: '',
  handle: null,
  remembered: null,
  pendingReconnect: false,
  interval: Slideshow.INTERVAL_DEFAULT,
  statusMessage: ''
};
let slideshowInit = false;
let viewTracks = [];
let dataVersion = 0;
let sortedCache = { key: '', list: [] };
let spacer = null;
const renderedRows = new Map();
let scrollFrame = 0;
let thumbTimer = null;
const popoverState = { mode: '', track: null, anchor: null };

function loadView() {
  const fallback = { source: '', sort: 'queue', dir: 'asc' };
  try {
    const raw = JSON.parse(localStorage.getItem('mp-view') || 'null');
    if (!raw || typeof raw !== 'object') return fallback;
    return {
      source: typeof raw.source === 'string' ? raw.source : '',
      sort: SORT_KEYS.includes(raw.sort) ? raw.sort : 'queue',
      dir: raw.dir === 'desc' ? 'desc' : 'asc'
    };
  } catch (err) {
    return fallback;
  }
}

function saveView() {
  try { localStorage.setItem('mp-view', JSON.stringify(view)); } catch (err) {}
}

const touchDevice = (navigator.maxTouchPoints || 0) > 0 &&
  !!window.matchMedia &&
  window.matchMedia('(pointer: coarse)').matches;
const requestedPhoneMode = new URLSearchParams(window.location.search).get('mode');
const remotePhone = touchDevice && requestedPhoneMode === 'remote';
// Everything except the phone remote plays audio itself. Desktop tabs on the
// PC also report what they play, so a phone remote can follow and steer them.
const localMode = !remotePhone;
const playerId = touchDevice ? '' : Math.random().toString(36).slice(2) + Date.now().toString(36);
const deviceName = touchDevice ? 'this phone' : 'this computer';

const initialSession = loadSession();
const local = {
  track: null,
  trackId: '',
  index: -1,
  position: -1,
  wantPlay: false,
  pendingSeek: null,
  duration: 0,
  repeat: ['all', 'one'].includes(initialSession.repeat) ? initialSession.repeat : 'off',
  shuffle: initialSession.shuffle === true,
  shuffleMode: validShuffleMode(initialSession.shuffleMode),
  journey: null,
  played: new Set(),
  recentPlays: [],
  moodCount: 0,
  volume: 100,
  lastVolume: 100,
  history: [],
  started: false,
  blocked: false,
  failures: 0,
  // Playback follows the list the track was picked from (queue or a
  // playlist), in the sort order it was shown in.
  source: '',
  sort: view.sort,
  dir: view.dir,
  list: null
};

let canReport = false;
let reportBusy = false;
let reportQueued = false;
let lastReportKey = '';
let playerOpen = false;

function localList() {
  return local.list || queue.tracks || [];
}

const phonePairing = {
  urls: [],
  index: 0
};

function clamp(value, min, max) {
  const n = Number(value);
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function formatTime(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60);
  const secs = Math.floor(value % 60);
  return minutes + ':' + String(secs).padStart(2, '0');
}

function setRangeFill(input, percent) {
  input.style.setProperty('--fill', clamp(percent, 0, 100) + '%');
}

function initialOf(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '♪';
  return words.slice(0, 2).map(word => word.charAt(0)).join('').toUpperCase();
}

function currentIndex() {
  if (localMode) return Number.isInteger(local.index) && local.index >= 0 ? local.index : 0;
  if (snapshot && Number.isInteger(snapshot.index)) return snapshot.index;
  return Number(queue.index) || 0;
}

function currentTrack() {
  if (localMode) return local.track;
  return snapshot && snapshot.track ? snapshot.track : null;
}

function trackKey(track) {
  return track && track.id ? track.id : '';
}

function localPlaying() {
  return !!(local.track && !ui.phoneAudio.paused && !ui.phoneAudio.ended);
}

function localDuration() {
  const duration = Number(ui.phoneAudio.duration);
  if (Number.isFinite(duration) && duration > 0) return duration;
  return local.duration || 0;
}

function localPosition() {
  if (local.pendingSeek && ui.phoneAudio.readyState < 1) return local.pendingSeek;
  const position = Number(ui.phoneAudio.currentTime);
  return Number.isFinite(position) ? Math.max(0, position) : 0;
}

function playbackPosition() {
  if (localMode) return localPosition();
  let position = positionBase;
  if (snapshot && snapshot.state === 'playing') {
    position += (performance.now() - positionAt) / 1000;
  }
  const duration = snippetDuration();
  if (duration) position = Math.min(position, duration);
  return Math.max(0, position);
}

function storedLocalVolume() {
  let value = 100;
  try {
    const raw = localStorage.getItem('mp-phone-volume');
    if (raw !== null) value = Number(raw);
  } catch (err) {}
  return isFinite(value) ? clamp(value, 0, 100) : 100;
}

function showVolume(percent) {
  ui.volume.value = String(percent);
  ui.volumeLabel.textContent = percent === 0 ? 'Muted' : percent + '%';
  ui.muteBtn.classList.toggle('is-muted', percent === 0);
  setRangeFill(ui.volume, percent);
}

function setLocalVolume(value, persist) {
  const percent = Math.round(clamp(value, 0, 100));
  local.volume = percent;
  if (percent > 0) local.lastVolume = percent;
  ui.phoneAudio.volume = percent / 100;
  showVolume(percent);
  if (persist) {
    try { localStorage.setItem('mp-phone-volume', String(percent)); } catch (err) {}
  }
  reportPlayer();
}

/* ---------- reporting to the phone remote ---------- */

function validShuffleMode(value) {
  return MusicPlayback.shuffleModes.includes(value) ? value : 'classic';
}

let moodAuditCache = { tracks: null, labels: null, counts: null };

function moodCounts() {
  if (!queueLoaded || !genres.loaded) return null;
  const tracks = queue.tracks || [];
  const labels = genres.tracks || {};
  if (moodAuditCache.tracks === tracks && moodAuditCache.labels === labels && moodAuditCache.counts) {
    return moodAuditCache.counts;
  }
  const counts = MusicPlayback.auditMoods(tracks, labels);
  moodAuditCache = { tracks, labels, counts };
  return counts;
}

function canUseShuffleMode(mode) {
  if (!MusicPlayback.shuffleModes.includes(mode)) return false;
  if (!MusicPlayback.isMoodMode(mode)) return true;
  const counts = moodCounts();
  return !counts || counts[mode] >= MusicPlayback.MOOD_COOLDOWN + 1;
}

function refreshMoodVisibility() {
  if (!localMode || !queueLoaded || !genres.loaded) return;
  if (!MusicPlayback.isMoodMode(local.shuffleMode)) return;
  if (canUseShuffleMode(local.shuffleMode)) return;
  setShuffle(local.shuffle, 'classic');
}

let labelCoverage = null;
function shuffleUnlabeledCount() {
  if (!genres.loaded) return null;
  const list = localList();
  const labels = genres.tracks;
  if (labelCoverage && labelCoverage.list === list && labelCoverage.labels === labels) {
    return labelCoverage.count;
  }
  const count = list.reduce((total, track) => {
    const label = labels[track.id];
    return total + (!label || !label.genre || label.genre === 'Unsure' ? 1 : 0);
  }, 0);
  labelCoverage = { list, labels, count };
  return count;
}

function playerReport() {
  return {
    player: playerId,
    state: localPlaying() ? 'playing' : (local.track ? 'paused' : 'stopped'),
    track: local.trackId,
    duration: localDuration(),
    volume: local.volume,
    shuffle: local.shuffle,
    shuffleMode: local.shuffleMode,
    shuffleUnlabeled: shuffleUnlabeledCount(),
    journeyPhase: currentJourneyPhase(),
    repeat: local.repeat,
    index: Math.max(0, local.position),
    total: localList().length,
    blocked: local.blocked
  };
}

// Sends the player state when something other than the position changed; the
// remote counts the seconds itself. `force` is for seeks and reconnects.
async function reportPlayer(force) {
  if (!canReport) return;
  if (force) lastReportKey = '';
  if (reportBusy) {
    reportQueued = true;
    return;
  }
  const report = playerReport();
  const key = JSON.stringify(report);
  if (key === lastReportKey) return;
  lastReportKey = key;
  reportBusy = true;
  try {
    await api('/api/player', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign(report, { position: localPosition() }))
    });
  } catch (err) {
    lastReportKey = '';
  } finally {
    reportBusy = false;
  }
  if (reportQueued) {
    reportQueued = false;
    reportPlayer();
  }
}

async function runCommand(command) {
  switch (command.action) {
    case 'play': localPlay(); break;
    case 'pause': localPause(); break;
    case 'toggle': togglePlayback(); break;
    case 'next': localNext('manual'); break;
    case 'previous': localPrevious(); break;
    case 'seek': localSeek(command.value); break;
    case 'volume': setLocalVolume(command.value, true); break;
    case 'shuffle': setShuffle(command.value); break;
    case 'shuffleMode':
      if (canUseShuffleMode(command.value)) setShuffle(true, command.value);
      break;
    case 'repeat': setRepeat(command.value); break;
    case 'report': reportPlayer(true); break;
    case 'playTrack': {
      if (genreSource(command.source) && !genres.loaded) await loadGenres();
      let tracks = sourceList(command.source);
      if (!tracks) {
        const data = await api('/api/playlists/' + encodeURIComponent(command.source));
        tracks = data.tracks || [];
      }
      const track = tracks.find(item => item.id === command.id);
      if (track) localPlayFrom(track, command.source, command.sort, command.dir, tracks);
      break;
    }
    default: break;
  }
}

/* ---------- resuming after a reload ---------- */

function saveSession() {
  if (!localMode) return;
  const previous = local.track ? null : loadSession();
  try {
    localStorage.setItem('mp-session', JSON.stringify({
      id: previous ? previous.id : local.trackId,
      position: previous ? previous.position : localPosition(),
      shuffle: local.shuffle,
      shuffleMode: local.shuffleMode,
      repeat: local.repeat
    }));
  } catch (err) {}
}

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem('mp-session') || 'null') || {};
  } catch (err) {
    return {};
  }
}

function updateQueueHint(connection) {
  const state = connection || ui.connection.dataset.state || 'live';
  if (remotePhone) {
    ui.queueHint.textContent = state === 'offline'
      ? 'Remote: PC offline'
      : state === 'connecting' || state === 'reconnecting'
        ? 'Remote: connecting to PC'
        : (playerOpen ? 'Remote: controlling the PC' : 'Open music-player on the PC first');
    return;
  }
  ui.queueHint.textContent = state === 'offline'
    ? 'Library offline'
    : localPlaying()
      ? 'Playing on ' + deviceName
      : (touchDevice ? 'Tap a track to play on this phone' : 'Click a track to play');
}

function updateDeviceUi() {
  if (touchDevice) {
    ui.phoneRow.hidden = true;
    ui.localHint.hidden = remotePhone || local.started;
    ui.volume.setAttribute('aria-label', localMode ? 'Phone volume' : 'PC volume');
    updateQueueHint();
    return;
  }
  ui.phoneRow.hidden = false;
  ui.localHint.hidden = true;
  ui.phoneListen.disabled = false;
  ui.phoneListenLabel.textContent = 'Connect phone';
  ui.phoneListen.title = 'Scan a QR code to control this PC from your phone';
  ui.phoneHint.hidden = false;
  ui.phoneHint.textContent = 'Use your phone as a remote for this PC';
  ui.volume.setAttribute('aria-label', 'Volume');
}

function localPlay() {
  if (!local.track) {
    toast('The queue is empty.', true);
    return;
  }
  if (!local.track.audio) {
    toast('This track is not streamable.', true);
    return;
  }
  local.wantPlay = true;
  const promise = ui.phoneAudio.play();
  if (promise && promise.catch) {
    promise.catch(err => {
      if (err && err.name === 'AbortError') return;
      // Anything else also fires the audio element's error event, handled there.
      if (err && err.name === 'NotAllowedError') {
        local.wantPlay = false;
        local.blocked = true;
        if (Date.now() - phoneErrorAt > 10000) {
          phoneErrorAt = Date.now();
          toast('Press play here once to allow sound on ' + deviceName + '.', true);
        }
      }
      updateNowPlaying();
    });
  }
}

function localPause() {
  local.wantPlay = false;
  ui.phoneAudio.pause();
}

function setLocalTrack(track, autoplay) {
  local.track = track || null;
  local.trackId = trackKey(track);
  if (usesGenreShuffle() && !usesMoodShuffle() && local.trackId) local.played.add(local.trackId);
  local.position = local.track
    ? MusicPlayback.resolveIndexById(localList(), local.trackId, local.position)
    : -1;
  local.index = track && Number.isInteger(track.index)
    ? track.index
    : local.position;
  local.duration = track && Number(track.duration) ? Number(track.duration) : 0;
  local.pendingSeek = 0;
  ui.phoneAudio.pause();
  local.wantPlay = !!autoplay;
  if (!track || !track.audio) {
    ui.phoneAudio.removeAttribute('src');
    ui.phoneAudio.load();
    if (autoplay) toast('This track is not streamable.', true);
    updateNowPlaying();
    updateProgress();
    return;
  }
  ui.phoneAudio.src = track.audio;
  ui.phoneAudio.load();
  if (autoplay) localPlay();
  updateNowPlaying();
  updateProgress();
}

function localQueuePosition() {
  if (local.trackId) {
    const found = MusicPlayback.resolveIndexById(localList(), local.trackId, local.position);
    if (found >= 0) local.position = found;
  }
  return local.position;
}

function usesGenreShuffle() {
  return local.shuffle && local.shuffleMode !== 'classic';
}

function usesMoodShuffle() {
  return local.shuffle && MusicPlayback.isMoodMode(local.shuffleMode);
}

function localPushHistory(id) {
  if (!local.shuffle || !id || local.history.at(-1) === id) return;
  local.history.push(id);
  if (local.history.length > 100) local.history.shift();
}

function recentShuffleTracks(tracks) {
  const previous = new Map(tracks.map(track => [track.id, track]));
  return local.history.slice(-12)
    .filter(id => id !== local.trackId)
    .map(id => previous.get(id))
    .filter(Boolean);
}

function currentJourneyPhase() {
  const plan = local.journey;
  return plan && plan.cursor ? MusicPlayback.journeyPhase(plan.cursor - 1, plan.ids.length) : '';
}

function pickNextMixTrack(tracks, current, options) {
  if (options.mode !== 'journey') return MusicPlayback.genreNext(tracks, current, genres.tracks, options);
  let plan = local.journey;
  if (plan && plan.cursor < plan.ids.length) {
    const id = plan.ids[plan.cursor];
    const index = tracks.findIndex(track => track.id === id);
    if (index >= 0 && !local.played.has(id) && id !== local.trackId) {
      plan.cursor++;
      return index;
    }
  }
  const ids = MusicPlayback.planJourney(tracks, current, genres.tracks, options);
  if (!ids.length) return -1;
  local.journey = { ids, cursor: 1 };
  return tracks.findIndex(track => track.id === ids[0]);
}

function nextGenreTrack(tracks, reason) {
  const current = tracks.findIndex(track => track.id === local.trackId);
  if (usesMoodShuffle()) {
    // Repeat off controls duration, independently of which songs can play.
    if (local.moodCount >= tracks.length) {
      if (reason === 'ended' && local.repeat === 'off') return -1;
      local.moodCount = 0;
    }
    const pick = tracks.length === 1 ? 0 : MusicPlayback.genreNext(tracks, current, genres.tracks, {
      mode: local.shuffleMode,
      played: MusicPlayback.moodExclusions(tracks, local.recentPlays, local.trackId),
      recent: recentShuffleTracks(tracks),
      random: Math.random
    });
    if (pick >= 0) local.moodCount++;
    return pick;
  }
  const options = {
    mode: local.shuffleMode,
    played: local.played,
    recent: recentShuffleTracks(tracks),
    random: Math.random
  };
  const next = pickNextMixTrack(tracks, current, options);
  if (next >= 0 || (reason === 'ended' && local.repeat === 'off')) return next;
  // The current song is excluded from the first draw of a fresh cycle by
  // genreNext. It can return later in that cycle, after another song plays.
  local.played.clear();
  local.journey = null;
  if (tracks.length === 1) return 0;
  return pickNextMixTrack(tracks, current, options);
}

function localRestart() {
  local.pendingSeek = 0;
  if (ui.phoneAudio.readyState >= 1) {
    try { ui.phoneAudio.currentTime = 0; } catch (err) {}
    local.pendingSeek = null;
  }
  localPlay();
}

function localNext(reason) {
  const tracks = localList();
  if (!tracks.length) {
    local.wantPlay = false;
    updateNowPlaying();
    return;
  }
  if (reason === 'ended' && local.repeat === 'one') {
    localRestart();
    return;
  }
  const position = localQueuePosition();
  let next = 0;
  if (usesGenreShuffle() && local.trackId) {
    next = nextGenreTrack(tracks, reason);
  } else if (position >= 0) {
    next = MusicPlayback.nextIndex(position, tracks.length, {
      repeat: reason === 'ended' ? local.repeat : 'all',
      shuffle: local.shuffle,
      random: Math.random
    });
  }
  if (next < 0 || !tracks[next]) {
    local.wantPlay = false;
    ui.phoneAudio.pause();
    updateNowPlaying();
    return;
  }
  localPushHistory(local.trackId);
  setLocalTrack(tracks[next], true);
}

function localPrevious() {
  if (localPosition() > 3) {
    local.pendingSeek = 0;
    if (ui.phoneAudio.readyState >= 1) {
      try { ui.phoneAudio.currentTime = 0; } catch (err) {}
      local.pendingSeek = null;
    }
    updateProgress();
    reportPlayer(true);
    return;
  }
  const tracks = localList();
  if (!tracks.length) return;
  local.journey = null;
  if (local.shuffle) {
    while (local.history.length) {
      const id = local.history.pop();
      if (id === local.trackId) continue;
      const previous = tracks.find(track => track.id === id);
      if (previous) {
        setLocalTrack(previous, true);
        return;
      }
    }
  }
  const previous = MusicPlayback.previousIndex(localQueuePosition(), tracks.length);
  if (previous >= 0) setLocalTrack(tracks[previous], true);
}

function localPlayFrom(track, source, sort, dir, tracks) {
  if (!track) return;
  local.journey = null;
  if (local.source !== source) {
    local.history = [];
    local.played.clear();
  } else if (track.id !== local.trackId) {
    localPushHistory(local.trackId);
  }
  local.moodCount = usesMoodShuffle() ? 1 : 0;
  local.source = source;
  local.sort = sort;
  local.dir = dir;
  local.list = sortTracks(tracks, sort, dir);
  setLocalTrack(track, true);
}

function genreSource(name) {
  return String(name || '').startsWith(GENRE_PREFIX) ? name.slice(GENRE_PREFIX.length) : '';
}

function sourceLabel(name) {
  return genreSource(name) || name;
}

function sourceList(name) {
  if (!name) return queue.tracks || [];
  const genre = genreSource(name);
  if (genre) {
    if (!genres.loaded) return null;
    return (queue.tracks || []).filter(track => genres.tracks[track.id] && genres.tracks[track.id].genre === genre);
  }
  return playlistView && playlistView.name === name ? playlistView.tracks : null;
}

// Keeps the list being played in step with new songs, edits, and sorting.
function rebuildLocalList() {
  if (!localMode) return;
  const tracks = sourceList(local.source);
  if (!tracks) return;
  const old = local.list;
  local.list = sortTracks(tracks, local.sort, local.dir);
  if (local.journey && (!old || old.length !== local.list.length ||
      old.some((track, i) => track.id !== local.list[i].id))) local.journey = null;
  localQueuePosition();
}

function adoptShownSort() {
  if (!localMode || local.source !== view.source) return;
  local.sort = view.sort;
  local.dir = view.dir;
  rebuildLocalList();
}

function syncLocalTrack() {
  if (!localMode || !queue.tracks.length) return;
  rebuildLocalList();
  const tracks = localList();
  if (!local.track) {
    const session = loadSession();
    const last = tracks.find(track => track.id === session.id);
    setLocalTrack(last || tracks[0], false);
    if (usesMoodShuffle()) local.moodCount = 1;
    if (last && session.position > 0) local.pendingSeek = Number(session.position);
    return;
  }
  const position = tracks.findIndex(track => track && track.id === local.trackId);
  if (position < 0) return;
  local.position = position;
  local.track = tracks[position];
  if (Number.isInteger(tracks[position].index)) {
    local.index = tracks[position].index;
  }
}

function localSeek(seconds) {
  const duration = localDuration();
  const target = duration ? clamp(seconds, 0, duration) : Math.max(0, seconds);
  local.pendingSeek = target;
  if (ui.phoneAudio.readyState >= 1) {
    try { ui.phoneAudio.currentTime = target; } catch (err) {}
    local.pendingSeek = null;
  }
  updateProgress();
  reportPlayer(true);
}

function setPhoneDialogOpen(open) {
  const isOpen = !!open;
  ui.phoneDialog.hidden = !isOpen;
  ui.phoneDialogBackdrop.hidden = !isOpen;
  ui.phoneDialog.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
  if (isOpen) ui.phoneDialogClose.focus();
}

function phoneAddressLabel(value, index) {
  try {
    return new URL(value).host;
  } catch (err) {
    return 'Address ' + (index + 1);
  }
}

function renderPhonePairing() {
  const urls = phonePairing.urls;
  const url = urls[phonePairing.index] || '';
  ui.phoneUrl.textContent = url;
  ui.phoneCopy.disabled = !url;
  ui.phoneQrFrame.hidden = true;
  ui.phoneAlt.replaceChildren();
  ui.phoneAlt.hidden = urls.length < 2;
  if (url) {
    ui.phoneDialogStatus.textContent = 'Rendering QR code…';
    ui.phoneQr.src = '/api/phone/qr.svg?index=' + phonePairing.index;
  } else {
    ui.phoneDialogStatus.textContent = 'No phone address is available.';
  }
  urls.forEach((value, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = phoneAddressLabel(value, index);
    button.classList.toggle('is-active', index === phonePairing.index);
    button.setAttribute('aria-pressed', index === phonePairing.index ? 'true' : 'false');
    button.addEventListener('click', () => {
      phonePairing.index = index;
      renderPhonePairing();
    });
    ui.phoneAlt.append(button);
  });
}

async function openPhoneDialog() {
  setPhoneDialogOpen(true);
  phonePairing.urls = [];
  phonePairing.index = 0;
  ui.phoneQr.removeAttribute('src');
  ui.phoneQrFrame.hidden = true;
  ui.phoneUrl.textContent = '';
  ui.phoneCopy.disabled = true;
  ui.phoneAlt.replaceChildren();
  ui.phoneAlt.hidden = true;
  ui.phoneDialogStatus.textContent = 'Preparing QR code…';
  try {
    const data = await api('/api/phone');
    phonePairing.urls = Array.isArray(data.urls) ? data.urls.filter(Boolean) : [];
    if (!phonePairing.urls.length) throw new Error('No phone address is available.');
    renderPhonePairing();
  } catch (err) {
    ui.phoneDialogStatus.textContent = err.message || 'Could not prepare the QR code.';
  }
}

function closePhoneDialog() {
  setPhoneDialogOpen(false);
}

async function copyPhoneUrl() {
  const url = ui.phoneUrl.textContent;
  if (!url) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      toast('Phone URL copied.');
      return;
    } catch (err) {}
  }
  const input = document.createElement('textarea');
  input.value = url;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.append(input);
  input.select();
  try {
    if (document.execCommand('copy')) toast('Phone URL copied.');
  } catch (err) {
    toast('Could not copy the phone URL.', true);
  }
  input.remove();
}

function scheduleQueueRender() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderQueue, 120);
}

// Shows or hides the sidebar. The layout changes once, then everything slides
// from where it was to where it now is. Only transforms are animated, so the
// browser does not lay out the page again on every frame.
function slideLayout(change) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const parts = Array.from(document.querySelectorAll(
    '.now-label, .appearance-toggle, .disc-stage, .track-info, .status-strip > span, .hint'));
  const info = parts.find(part => part.classList.contains('track-info'));
  const box = element => element.getBoundingClientRect();
  const measure = () => ({
    parts: parts.map(box),
    info: box(info),
    sidebar: box(ui.sidebar),
    scrubber: box(ui.scrubber),
    remaining: box(ui.remaining),
    surface: surfaceBox()
  });

  // Measured mid-slide too, so a quick second click carries on from there.
  const from = still ? null : measure();
  slides.forEach(slide => slide.cancel());
  slides = [];
  change();
  if (still) return;
  const to = measure();

  const slide = (element, start, end, pseudoElement) => {
    slides.push(element.animate([start, end], {
      duration: 320,
      easing: 'cubic-bezier(.4, 0, .2, 1)',
      pseudoElement
    }));
  };
  const settle = (element, transform, pseudoElement) =>
    slide(element, { transform }, { transform: 'none' }, pseudoElement);

  // Kept visible until it is fully out. Set once: animating an inherited
  // property would restyle every row on every frame.
  ui.sidebar.style.visibility = 'visible';
  ui.shell.classList.add('is-sliding');
  slide(ui.sidebar,
    { transform: `translateX(${from.sidebar.left}px)` },
    { transform: `translateX(${to.sidebar.left}px)` });
  slides[0].onfinish = () => {
    ui.sidebar.style.visibility = '';
    ui.shell.classList.remove('is-sliding');
  };

  parts.forEach((part, i) => {
    const a = from.parts[i];
    const b = to.parts[i];
    // Centred text keeps its centre; everything else keeps its left edge.
    const x = part.classList.contains('hint')
      ? (a.left + a.right - b.left - b.right) / 2
      : a.left - b.left;
    const y = a.top - b.top;
    if (Math.abs(x) + Math.abs(y) > 0.5) settle(part, `translate(${x}px, ${y}px)`);
  });

  // The card and seek bar also change width: stretch them, and keep the time
  // at the end of the bar.
  const ratio = from.surface.width / to.surface.width;
  if (from.surface.left !== to.surface.left || ratio !== 1) {
    const x = from.surface.left + from.surface.width / 2 - to.surface.left - to.surface.width / 2;
    const transform = `translateX(${x}px) scaleX(${ratio})`;
    settle(ui.playerCard, transform, '::before');
    settle(ui.queuePosition.parentElement, transform, '::before');
  }
  const barRatio = from.scrubber.width / to.scrubber.width;
  if (Math.abs(barRatio - 1) > 0.001) {
    settle(ui.scrubber, `scaleX(${barRatio})`);
    const moved = from.info.left - to.info.left;
    settle(ui.remaining, `translateX(${from.remaining.right - to.remaining.right - moved}px)`);
  }
}

// Where the card's surface (a pseudo-element) is right now, mid-slide or not.
function surfaceBox() {
  const card = ui.playerCard.getBoundingClientRect();
  const matrix = new DOMMatrix(getComputedStyle(ui.playerCard, '::before').transform);
  const width = card.width * matrix.a;
  return { left: card.left + matrix.e + (card.width - width) / 2, width };
}

async function api(path, options) {
  const opts = Object.assign({ cache: 'no-store' }, options || {});
  const headers = Object.assign({}, opts.headers || {});
  if (opts.method && opts.method !== 'GET') headers['X-Music-Player'] = '1';
  opts.headers = headers;
  const res = await fetch(path, opts);
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch (err) { data = {}; }
  }
  if (!res.ok) {
    throw new Error(data.error || ('Request failed (' + res.status + ')'));
  }
  return data;
}

function toast(message, isError) {
  ui.toast.textContent = message;
  ui.toast.classList.toggle('is-error', !!isError);
  ui.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('is-visible'), 2600);
}

function setConnection(status) {
  const s = status || {};
  let connection = s.connection;
  if (!connection) connection = s.live === false ? 'offline' : 'live';
  ui.connection.dataset.state = connection;
  ui.connectionText.textContent = connection === 'live' ? 'Live'
    : connection === 'connecting' ? 'Connecting'
      : connection === 'reconnecting' ? 'Reconnecting'
        : 'Offline';
  if (s.source) {
    ui.engineLabel.textContent = s.source;
    ui.engineLabel.title = 'Playing from ' + s.source;
  }
  if (s.playerOpen !== undefined) playerOpen = !!s.playerOpen;
  ui.engineStatus.textContent = remotePhone
    ? 'Remote for the PC'
    : 'Plays on ' + deviceName;
  updateQueueHint(connection);
}

function setCover(src) {
  const value = src || '';
  if (!value) {
    ui.coverImg.removeAttribute('src');
    ui.discWrap.classList.remove('has-cover');
    return;
  }
  if (ui.coverImg.getAttribute('src') === value) return;
  ui.coverImg.onload = () => ui.discWrap.classList.add('has-cover');
  ui.coverImg.onerror = () => {
    if (appearance && appearance.fallbackCover && appearance.fallbackCover !== value) {
      ui.coverImg.onerror = () => ui.discWrap.classList.remove('has-cover');
      ui.coverImg.src = appearance.fallbackCover;
    } else {
      ui.coverImg.removeAttribute('src');
      ui.discWrap.classList.remove('has-cover');
    }
  };
  ui.coverImg.src = value;
}

function updateDisc() {
  const track = currentTrack();
  const id = track && track.id;
  const custom = id && appearance && appearance.covers ? appearance.covers[id] : null;
  const primary = custom || (track && (track.art || track.cover)) ||
    (appearance && appearance.fallbackCover) || '';
  ui.coverImg.alt = track && track.title ? track.title : '';
  setCover(primary);
}

function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  if (!track || !track.title) {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
    return;
  }
  const art = track.art || track.cover || '';
  const artwork = art ? [{ src: art }] : [];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist || '',
    album: track.album || '',
    artwork
  });
  navigator.mediaSession.playbackState = localMode
    ? (localPlaying() ? 'playing' : 'paused')
    : (snapshot && snapshot.state === 'playing' ? 'playing' : 'paused');
}

function updateNowPlaying() {
  const track = currentTrack() || { title: 'Nothing playing', artist: '', album: '' };
  ui.trackTitle.textContent = track.title || 'Nothing playing';
  ui.trackArtist.textContent = track.artist || 'Unknown artist';
  ui.trackAlbum.textContent = track.album || 'Music library';
  ui.labelInitial.textContent = initialOf(track.title);
  document.title = track.title && track.title !== 'Nothing playing'
    ? track.title + ' · music-player'
    : (remotePhone ? 'music-player · PC remote' : 'music-player');

  const playing = localMode ? localPlaying() : !!(snapshot && snapshot.state === 'playing');
  ui.playerCard.classList.toggle('is-playing', !!playing);
  ui.shell.classList.toggle('is-playing', !!playing);
  ui.liveDot.classList.toggle('is-live', !!playing);
  ui.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  ui.playBtn.setAttribute('title', playing ? 'Pause' : 'Play');

  const shuffle = localMode ? local.shuffle : !!(snapshot && snapshot.shuffle);
  ui.shuffleBtn.classList.toggle('is-active', shuffle);
  ui.shuffleBtn.setAttribute('aria-pressed', shuffle ? 'true' : 'false');
  updateShuffleMenu();

  const repeat = localMode
    ? local.repeat
    : (snapshot && snapshot.repeat ? snapshot.repeat : 'off');
  ui.repeatBtn.classList.toggle('is-active', repeat !== 'off');
  ui.repeatBtn.setAttribute('aria-pressed', repeat !== 'off' ? 'true' : 'false');
  ui.repeatBtn.setAttribute('aria-label', 'Repeat ' + repeat);
  ui.repeatBtn.setAttribute('title', 'Repeat ' + repeat);
  ui.repeatBadge.hidden = repeat !== 'one';

  const duration = snippetDuration();
  ui.scrubber.disabled = localMode
    ? !duration
    : (!duration || !(snapshot && snapshot.seekable));
  ui.scrubber.max = String(duration || 0);

  if (!volumeDragging && Date.now() > volumeQuietUntil) {
    const percent = localMode ? local.volume : (snapshot ? snapshot.volumePercent : 100);
    showVolume(percent);
    if (!localMode && percent > 0) lastVolumePercent = percent;
  }

  const total = localMode ? localList().length : (snapshot ? snapshot.total : queue.total);
  const index = localMode ? Math.max(0, local.position) : currentIndex();
  ui.queuePosition.textContent = total
    ? 'Track ' + (clamp(index + 1, 1, total)) + ' of ' + total
    : 'Queue empty';

  const id = track.id || '';
  ui.coverClear.disabled = !(id && appearance && appearance.covers && appearance.covers[id]);
  ui.coverUpload.disabled = !id;

  updateDisc();
  updateActiveRows();
  updateDeviceUi();
  updateMediaSession(track);
  reportPlayer();
}

function snippetDuration() {
  if (localMode) return localDuration();
  return snapshot && snapshot.duration ? Number(snapshot.duration) : 0;
}

function isActiveTrack(track) {
  const current = currentTrack();
  return !!(track && current && current.id && current.id === track.id);
}

function setRowState(row, track, active) {
  row.classList.toggle('is-active', active);
  row.setAttribute('aria-selected', active ? 'true' : 'false');
  const cell = row.querySelector('.track-state');
  if (!cell) return;
  const hasEq = !!cell.firstElementChild;
  if (active && !hasEq) {
    cell.textContent = '';
    const eq = document.createElement('span');
    eq.className = 'eq';
    eq.setAttribute('aria-hidden', 'true');
    eq.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    cell.appendChild(eq);
  } else if (!active && (hasEq || !cell.textContent)) {
    cell.textContent = String(track.index + 1);
  }
}

// Only rendered rows (a few dozen) are touched, however long the list is.
function updateActiveRows() {
  for (const [pos, row] of renderedRows) {
    const track = filteredTracks[pos];
    if (track) setRowState(row, track, isActiveTrack(track));
  }
}

function sortTracks(list, sort, dir) {
  return MusicPlayback.sortTracks(list, sort, dir, collator);
}

function currentViewTracks() {
  const tracks = sourceList(view.source);
  if (!tracks) return null;
  const key = view.source + '\u0000' + view.sort + '\u0000' + view.dir + '\u0000' + dataVersion;
  if (sortedCache.key !== key) {
    sortedCache = { key, list: sortTracks(tracks, view.sort, view.dir) };
  }
  return sortedCache.list;
}

function searchText(track) {
  if (track._q === undefined) {
    track._q = [track.title, track.artist, track.album].join(' ').toLowerCase();
  }
  return track._q;
}

function showPlaceholder(text) {
  for (const row of renderedRows.values()) row.remove();
  renderedRows.clear();
  spacer = null;
  const empty = document.createElement('div');
  empty.className = 'queue-placeholder';
  empty.textContent = text;
  ui.tracklist.replaceChildren(empty);
}

function renderQueue() {
  const query = ui.search.value.trim().toLowerCase();
  const tracks = currentViewTracks();
  if (!tracks) {
    viewTracks = [];
    filteredTracks = [];
    ui.queueCount.textContent = sourceLabel(view.source);
    showPlaceholder(genreSource(view.source) ? 'Loading genres…' : 'Loading playlist…');
    return;
  }
  viewTracks = tracks;
  filteredTracks = query
    ? tracks.filter(track => (searchText(track) + ' ' + genreText(track).toLowerCase()).includes(query))
    : tracks;

  const noun = n => n + (n === 1 ? ' song' : ' songs');
  const prefix = view.source ? sourceLabel(view.source) + ' · ' : '';
  ui.queueCount.textContent = prefix + (query
    ? filteredTracks.length + ' of ' + noun(tracks.length)
    : noun(tracks.length));

  if (!filteredTracks.length) {
    showPlaceholder(query
      ? 'No songs match "' + ui.search.value.trim() + '".'
      : genreSource(view.source)
        ? 'No songs in this genre.'
      : view.source
        ? 'This playlist is empty. Use + on a song to add it.'
        : queue.truncated
          ? 'Showing the first ' + queue.tracks.length + ' songs.'
          : 'No music found. Add songs to the folder and they show up here.');
    return;
  }

  if (!spacer || spacer.parentNode !== ui.tracklist) {
    spacer = document.createElement('div');
    spacer.className = 'tracklist-spacer';
    ui.tracklist.replaceChildren(spacer);
  }
  for (const row of renderedRows.values()) row.remove();
  renderedRows.clear();
  spacer.style.height = (filteredTracks.length * ROW_HEIGHT) + 'px';
  renderWindow();
}

function scheduleWindow() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(renderWindow);
}

function renderWindow() {
  scrollFrame = 0;
  if (!spacer) return;
  const top = ui.tracklist.scrollTop;
  const height = ui.tracklist.clientHeight || window.innerHeight || 800;
  const count = filteredTracks.length;
  const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - ROW_OVERSCAN);
  const last = Math.min(count - 1, Math.ceil((top + height) / ROW_HEIGHT) + ROW_OVERSCAN);
  for (const [pos, row] of renderedRows) {
    if (pos < first || pos > last) {
      row.remove();
      renderedRows.delete(pos);
    }
  }
  const fragment = document.createDocumentFragment();
  for (let pos = first; pos <= last; pos++) {
    if (renderedRows.has(pos)) continue;
    const row = buildRow(filteredTracks[pos], pos);
    renderedRows.set(pos, row);
    fragment.appendChild(row);
  }
  if (fragment.firstChild) spacer.appendChild(fragment);
  scheduleThumbs();
}

// Cover thumbnails load once scrolling settles, so flinging through a long
// list does not queue hundreds of art extractions on the server.
function scheduleThumbs() {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => {
    for (const row of renderedRows.values()) {
      const img = row.querySelector('img[data-src]');
      if (!img) continue;
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
  }, 140);
}

const ICON_ADD = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const ICON_REMOVE = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

function buildRow(track, pos) {
  const row = document.createElement('div');
  row.className = 'track-row has-action';
  row.dataset.pos = String(pos);
  row.style.top = (pos * ROW_HEIGHT) + 'px';
  row.setAttribute('role', 'option');
  row.tabIndex = 0;
  row.title = track.title + (track.artist ? ' — ' + track.artist : '');

  const thumb = document.createElement('span');
  thumb.className = 'track-thumb';
  const glyph = document.createElement('span');
  glyph.className = 'thumb-glyph';
  glyph.textContent = initialOf(track.title);
  thumb.appendChild(glyph);

  const src = coverForTrack(track);
  if (src) {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => img.classList.add('is-loaded');
    img.onerror = () => {
      if (appearance && appearance.fallbackCover &&
        img.src !== new URL(appearance.fallbackCover, location.href).href) {
        img.src = appearance.fallbackCover;
      } else {
        img.remove();
      }
    };
    img.dataset.src = src;
    thumb.insertBefore(img, glyph);
  }

  const copy = document.createElement('span');
  copy.className = 'track-copy';
  const title = document.createElement('span');
  title.className = 'track-title';
  title.textContent = track.title;
  const sub = document.createElement('span');
  sub.className = 'track-sub';
  const genreName = genreText(track);
  sub.textContent = [track.artist, genreName || track.album].filter(Boolean).join(' · ') || 'Unknown artist';
  copy.append(title, sub);

  const state = document.createElement('span');
  state.className = 'track-state';

  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'track-action';
  const removing = !!(view.source && playlistView);
  action.dataset.action = removing ? 'remove' : 'add';
  action.setAttribute('aria-label', removing ? 'Remove from playlist' : 'Add to playlist');
  action.title = removing ? 'Remove from playlist' : 'Add to playlist';
  action.innerHTML = removing ? ICON_REMOVE : ICON_ADD;

  row.append(thumb, copy, state, action);
  setRowState(row, track, isActiveTrack(track));
  return row;
}

function rowTrack(target) {
  const row = target && target.closest ? target.closest('.track-row') : null;
  if (!row || !ui.tracklist.contains(row)) return null;
  return filteredTracks[Number(row.dataset.pos)] || null;
}

function onTracklistClick(event) {
  const track = rowTrack(event.target);
  if (!track) return;
  const action = event.target.closest('.track-action');
  if (action) {
    event.stopPropagation();
    if (action.dataset.action === 'remove') removeFromPlaylist(track);
    else openPopover('add', action, track);
    return;
  }
  playTrack(track);
  if (window.innerWidth <= 860 && !collapsed) toggleSidebar();
}

function onTracklistKey(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (!event.target.classList || !event.target.classList.contains('track-row')) return;
  event.preventDefault();
  const track = rowTrack(event.target);
  if (track) playTrack(track);
}

/* ---------- sorting & sources ---------- */

function updateLibraryBar() {
  ui.sortSelect.value = view.sort;
  ui.sortDir.dataset.dir = view.dir;
  const label = view.dir === 'desc' ? 'Descending' : 'Ascending';
  ui.sortDir.setAttribute('aria-label', 'Sort ' + label.toLowerCase() + ' · reverse order');
  ui.sortDir.title = 'Sorted ' + label.toLowerCase() + ' — click to reverse';
  const target = view.source
    ? (genreSource(view.source) ? 'genre ' + sourceLabel(view.source) : 'playlist ' + sourceLabel(view.source))
    : 'queue';
  ui.search.setAttribute('aria-label', 'Search ' + target);
  ui.search.placeholder = view.source ? 'Search ' + sourceLabel(view.source) : 'Search songs, artists, albums';
  ui.tracklist.setAttribute('aria-label', view.source ? 'Songs in ' + sourceLabel(view.source) : 'Songs in queue');
}

function setSort(sort) {
  if (!SORT_KEYS.includes(sort)) return;
  view.sort = sort;
  // Newest first is the useful default for dates; A→Z for text.
  view.dir = sort === 'added' ? 'desc' : 'asc';
  saveView();
  updateLibraryBar();
  ui.tracklist.scrollTop = 0;
  adoptShownSort();
  renderQueue();
}

function toggleSortDir() {
  view.dir = view.dir === 'desc' ? 'asc' : 'desc';
  saveView();
  updateLibraryBar();
  adoptShownSort();
  renderQueue();
}

function setSource(name) {
  const value = name || '';
  const isGenre = !!genreSource(value);
  if (value === view.source &&
    (value === '' || isGenre || (playlistView && playlistView.name === value))) return;
  view.source = value;
  saveView();
  updateLibraryBar();
  ui.tracklist.scrollTop = 0;
  if (value && !isGenre) {
    if (!playlistView || playlistView.name !== value) playlistView = null;
    renderSourceOptions();
    renderQueue();
    loadPlaylistView(value);
  } else {
    playlistView = null;
    renderSourceOptions();
    renderQueue();
  }
}

function genreCounts() {
  const counts = new Map();
  for (const track of queue.tracks || []) {
    const found = genres.tracks[track.id];
    if (found) counts.set(found.genre, (counts.get(found.genre) || 0) + 1);
  }
  return counts;
}

function sortedGenreCounts() {
  return Array.from(genreCounts()).sort((a, b) =>
    (b[1] - a[1]) || a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
}

function activeSourcePanel() {
  if (sourcePanel !== 'queue') return sourcePanel;
  if (genreSource(view.source)) return 'genres';
  return view.source ? 'playlists' : 'queue';
}

function focusActiveSourceTab() {
  const panel = activeSourcePanel();
  const tab = panel === 'playlists' ? ui.tabPlaylists
    : panel === 'genres' ? ui.tabGenres : ui.tabQueue;
  tab.focus({ preventScroll: true });
}

function selectSourceTab(panel) {
  const target = panel === 'playlists' || panel === 'genres' ? panel : 'queue';
  if (target !== 'playlists' && !ui.playlistNewForm.hidden) closePlaylistForm(false);
  if (target === 'queue') {
    sourcePanel = 'queue';
    if (view.source) setSource('');
    else renderSourceOptions();
    return;
  }
  sourcePanel = sourcePanel === target ? 'queue' : target;
  renderSourceOptions();
}

function closeSourcePanel(focusTab) {
  if (!ui.playlistNewForm.hidden) closePlaylistForm(false);
  sourcePanel = 'queue';
  renderSourceOptions();
  if (focusTab) focusActiveSourceTab();
}

function findChooserButton(container, value) {
  for (const button of container.querySelectorAll('.chooser-item')) {
    if (button.dataset.source === value) return button;
  }
  return null;
}

function setChooserEmpty(container, title, copy, withClear) {
  const empty = document.createElement('div');
  empty.className = 'chooser-empty';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const text = document.createElement('span');
  text.textContent = copy;
  empty.append(strong, text);
  if (withClear) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'chooser-link';
    clear.dataset.clear = '1';
    clear.textContent = 'Clear search';
    empty.append(clear);
  }
  container.replaceChildren(empty);
}

function chooserButton(name, count, sourceValue, active) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chooser-item' + (active ? ' is-current' : '');
  button.dataset.source = sourceValue;
  button.setAttribute('aria-pressed', active ? 'true' : 'false');
  if (active) button.setAttribute('aria-current', 'true');
  button.setAttribute('aria-label', name + ', ' + count + (count === 1 ? ' song' : ' songs') +
    (active ? ', current' : ''));
  const label = document.createElement('span');
  label.className = 'chooser-name';
  label.textContent = name;
  const meta = document.createElement('span');
  meta.className = 'chooser-meta';
  meta.textContent = String(count);
  meta.title = count === 1 ? '1 song' : count + ' songs';
  button.append(label, meta);
  if (active) {
    const check = document.createElement('span');
    check.className = 'chooser-check';
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    button.append(check);
  }
  return button;
}

function renderPlaylistChooser() {
  const container = ui.playlistChooser;
  const focusedSource = container.contains(document.activeElement)
    ? document.activeElement.dataset.source : null;
  const query = ui.playlistSearch.value.trim();
  const lower = query.toLowerCase();
  const items = playlists.filter(playlist => !lower || playlist.name.toLowerCase().includes(lower));
  if (!playlists.length) {
    if (playlistLoadError) {
      setChooserEmpty(container, 'Playlists unavailable', playlistLoadError);
    } else {
      setChooserEmpty(container, 'No playlists yet',
        'Use New playlist to start one, or press + on a song to add it.');
    }
  } else if (!items.length) {
    setChooserEmpty(container, 'No playlists match “' + query + '”.',
      'Try another name or clear the search.', true);
  } else {
    container.replaceChildren(...items.map(playlist =>
      chooserButton(playlist.name, Number(playlist.count) || 0, playlist.name,
        view.source === playlist.name)));
  }
  const showNote = !!playlistLoadError && playlists.length > 0;
  ui.playlistNote.hidden = !showNote;
  ui.playlistNote.textContent = showNote ? 'Could not refresh playlists: ' + playlistLoadError : '';
  if (focusedSource !== null && focusedSource !== undefined) {
    const restored = findChooserButton(container, focusedSource);
    if (restored) restored.focus({ preventScroll: true });
  }
}

function renderGenreChooser() {
  const container = ui.genreChooser;
  const focusedSource = container.contains(document.activeElement)
    ? document.activeElement.dataset.source : null;
  const entries = sortedGenreCounts();
  const query = ui.genreSearch.value.trim();
  const lower = query.toLowerCase();
  const items = entries.filter(([genre]) => !lower || genre.toLowerCase().includes(lower));
  const left = Number(genres.unclassified) || 0;
  const pending = Number(genres.featurePending) || 0;
  if (!genres.loaded && !genreLoadError) {
    setChooserEmpty(container, 'Loading genres…', 'Checking your record shelf for identified genres.');
  } else if (!entries.length) {
    if (genreLoadError) {
      setChooserEmpty(container, 'Genres unavailable', genreLoadError);
    } else if (genres.running) {
      setChooserEmpty(container, 'Identifying genres…', 'Genres appear here as songs finish listening.');
    } else if (genres.problem) {
      setChooserEmpty(container, 'No genres yet', 'The genre model is not installed. Run the setup command shown above.');
    } else if (left > 0) {
      setChooserEmpty(container, 'No genres yet', 'Choose Analyze songs to detect genres and measure the audio.');
    } else if (!(queue.tracks || []).length) {
      setChooserEmpty(container, 'No songs yet', 'Add music to your folder, then identify genres.');
    } else {
      setChooserEmpty(container, 'No genres yet', 'Use Analyze songs to identify genres and moods.');
    }
  } else if (!items.length) {
    setChooserEmpty(container, 'No genres match “' + query + '”.',
      'Try another genre or clear the search.', true);
  } else {
    container.replaceChildren(...items.map(([genre, count]) =>
      chooserButton(genre, count, GENRE_PREFIX + genre, view.source === GENRE_PREFIX + genre)));
  }
  if (focusedSource !== null && focusedSource !== undefined) {
    const restored = findChooserButton(container, focusedSource);
    if (restored) restored.focus({ preventScroll: true });
  }
}

function renderGenreBar() {
  const left = Number(genres.unclassified) || 0;
  let text = '';
  let button = '';
  let action = 'scan';
  if (!genres.loaded && !genreLoadError) {
    text = 'Loading genres…';
  } else if (genres.running) {
    text = 'Analyzing audio · ' + (Number(genres.done) || 0) + ' / ' + (Number(genres.total) || 0);
    button = 'Stop';
    action = 'stop';
  } else if (genres.error || genreActionError) {
    text = 'Genres: ' + (genres.error || genreActionError);
    if (!genres.problem) {
      button = 'Retry';
      action = 'scan';
    }
  } else if (genreLoadError) {
    text = 'Could not load genres: ' + genreLoadError;
    button = 'Retry';
    action = 'reload';
  } else if ((left || pending) && genres.problem) {
    text = 'Genre model not installed. Run: music-player genres --setup';
  } else if (left || pending) {
    const total = left + pending;
    text = total + (total === 1 ? ' song needs' : ' songs need') + ' analysis';
    if (genres.failed) text = total + (total === 1 ? ' song still needs' : ' songs still need') + ' analysis. Check unreadable files.';
    button = genres.failed ? 'Retry' : 'Analyze songs';
    action = 'scan';
  } else if (genres.loaded && sortedGenreCounts().length) {
    text = 'Audio analysis up to date';
  } else if (genres.loaded) {
    text = (queue.tracks || []).length ? 'No genres yet' : 'No songs to identify yet';
  }
  ui.genreStatus.textContent = text;
  ui.genreStatus.title = genres.problem || text;
  ui.genreBtn.textContent = button;
  ui.genreBtn.dataset.action = action;
  ui.genreBtn.hidden = !button;
  ui.genreBtn.disabled = genreActionPending;
  const total = Number(genres.total) || 0;
  const done = Number(genres.done) || 0;
  const percent = total > 0 ? clamp(Math.round((done / total) * 100), 0, 100) : 0;
  ui.genreProgress.hidden = !genres.running;
  ui.genreProgress.setAttribute('aria-valuenow', String(percent));
  ui.genreProgressBar.style.width = percent + '%';
  ui.genreRefresh.disabled = genreRefreshing;
  ui.genreRefresh.setAttribute('aria-busy', genreRefreshing ? 'true' : 'false');
  ui.genreTabCount.textContent = genres.running
    ? done + '/' + total
    : (genres.loaded ? String(sortedGenreCounts().length) : '…');
  ui.tabGenres.classList.toggle('is-busy', !!genres.running);
}

function renderSourceOptions() {
  const counts = genreCounts();
  const genre = genreSource(view.source);
  // Until playlists, genres, and songs have loaded, a remembered source cannot be checked.
  const missingPlaylist = !genre && playlistsLoaded && !playlists.some(p => p.name === view.source);
  const missingGenre = !!genre && genres.loaded && queue.tracks.length && !counts.has(genre);
  if (view.source && (missingPlaylist || missingGenre)) {
    sourcePanel = 'queue';
    setSource('');
    return;
  }
  ui.playlistTabCount.textContent = String(playlists.length);
  const panel = activeSourcePanel();
  ui.playlistPanel.hidden = sourcePanel !== 'playlists';
  ui.genrePanel.hidden = sourcePanel !== 'genres';
  for (const tab of [ui.tabQueue, ui.tabPlaylists, ui.tabGenres]) {
    const selected = tab.dataset.panel === panel;
    tab.classList.toggle('is-active', selected);
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.tabIndex = selected ? 0 : -1;
  }
  ui.sourceCurrentName.textContent = view.source
    ? (genre ? 'Genre' : 'Playlist') + ' · ' + sourceLabel(view.source)
    : 'Queue';
  ui.sourceBack.hidden = !view.source;
  renderPlaylistChooser();
  renderGenreChooser();
  renderGenreBar();
}

function chooseSource(value) {
  setSource(value);
  closeSourcePanel(true);
}

function onSourceTabsKey(event) {
  const tabs = [ui.tabQueue, ui.tabPlaylists, ui.tabGenres];
  const tab = event.target.closest ? event.target.closest('.source-tab') : null;
  const index = tabs.indexOf(tab);
  if (index < 0) return;
  let next = -1;
  if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = tabs.length - 1;
  if (next < 0) return;
  event.preventDefault();
  const target = tabs[next];
  target.focus();
  selectSourceTab(target.dataset.panel);
}

function openPlaylistForm() {
  ui.playlistNewForm.hidden = false;
  ui.playlistNewBtn.setAttribute('aria-expanded', 'true');
  ui.playlistNewName.value = '';
  ui.playlistNewName.focus();
}

function closePlaylistForm(returnFocus) {
  ui.playlistNewForm.hidden = true;
  ui.playlistNewBtn.setAttribute('aria-expanded', 'false');
  ui.playlistNewName.value = '';
  if (returnFocus) ui.playlistNewBtn.focus();
}

async function submitNewPlaylist(event) {
  event.preventDefault();
  if (playlistCreating) return;
  const name = ui.playlistNewName.value.trim();
  const problem = playlistNameError(name);
  if (problem) {
    toast(problem, true);
    ui.playlistNewName.focus();
    return;
  }
  const existing = findPlaylist(name);
  if (existing) {
    toast('A playlist named “' + existing.name + '” already exists.', true);
    ui.playlistNewName.focus();
    return;
  }
  const submit = ui.playlistNewForm.querySelector('button[type="submit"]');
  playlistCreating = true;
  if (submit) submit.disabled = true;
  try {
    const data = await api('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, ids: [] })
    });
    toast('Created ' + data.name);
    closePlaylistForm(false);
    await loadPlaylists();
    chooseSource(data.name);
  } catch (err) {
    toast(err.message, true);
    ui.playlistNewName.focus();
  } finally {
    playlistCreating = false;
    if (submit) submit.disabled = false;
  }
}

function genreText(track) {
  const found = genres.tracks[track.id];
  if (!found) return '';
  return found.genre === 'Unsure' ? 'Unsure genre' : found.style;
}

// One request at a time; news that arrives meanwhile triggers one more.
function loadGenres() {
  if (genreRequest) {
    genreStale = true;
    return genreRequest;
  }
  genreRequest = (async () => {
    try {
      const data = await api('/api/genres');
      genres = Object.assign({ loaded: true, tracks: {} }, data);
      genreLoadError = '';
      const key = JSON.stringify(genres.tracks);
      const meta = JSON.stringify([
        genres.running, genres.done, genres.total, genres.failed, genres.error, genres.problem,
        genres.unclassified, genres.featurePending, genres.loaded
      ]);
      const tracksChanged = key !== genreKey;
      if (tracksChanged || meta !== genreMeta) {
        genreKey = key;
        genreMeta = meta;
        if (tracksChanged) {
          dataVersion++;
          if (genreSource(local.source)) rebuildLocalList();
          renderQueue();
        }
        refreshMoodVisibility();
        renderSourceOptions();
        updateShuffleMenu();
        reportPlayer();
      } else {
        renderGenreBar();
      }
    } catch (err) {
      genreLoadError = err.message || 'Request failed';
      renderSourceOptions();
      updateShuffleMenu();
    }
  })().finally(() => {
    genreRequest = null;
    if (genreStale) {
      genreStale = false;
      loadGenres();
    }
  });
  return genreRequest;
}

async function onGenreButton() {
  if (genreActionPending) return;
  const action = ui.genreBtn.dataset.action || (genres.running ? 'stop' : 'scan');
  if (action === 'reload') {
    await onGenreRefresh();
    return;
  }
  genreActionPending = true;
  genreActionError = '';
  renderGenreBar();
  try {
    await api('/api/genres/scan', { method: genres.running ? 'DELETE' : 'POST' });
    await loadGenres();
  } catch (err) {
    genreActionError = err.message || 'Genre request failed';
    toast(err.message, true);
  } finally {
    genreActionPending = false;
    renderSourceOptions();
  }
}

async function onGenreRefresh() {
  if (genreRefreshing) return;
  genreRefreshing = true;
  genreActionError = '';
  renderGenreBar();
  try {
    await loadGenres();
    if (genreLoadError) toast(genreLoadError, true);
  } finally {
    genreRefreshing = false;
    renderSourceOptions();
  }
}

async function loadPlaylists() {
  try {
    const data = await api('/api/playlists');
    playlists = Array.isArray(data.playlists) ? data.playlists : [];
    playlistsLoaded = true;
    playlistLoadError = '';
  } catch (err) {
    playlistLoadError = err.message || 'Request failed';
  }
  renderSourceOptions();
}

async function loadPlaylistView(name) {
  try {
    const data = await api('/api/playlists/' + encodeURIComponent(name));
    if (view.source !== name) return;
    playlistView = {
      name,
      tracks: Array.isArray(data.tracks) ? data.tracks : []
    };
    dataVersion++;
    if (local.source === name) rebuildLocalList();
    renderSourceOptions();
    renderQueue();
    if (localMode) updateNowPlaying();
  } catch (err) {
    if (view.source !== name) return;
    toast(err.message, true);
    setSource('');
  }
}

/* ---------- playlists ---------- */

function playTrack(track) {
  if (localMode) {
    localPlayFrom(track, view.source, view.sort, view.dir, sourceList(view.source) || []);
    return;
  }
  sendControl('playTrack', { id: track.id, source: view.source, sort: view.sort, dir: view.dir });
}

function findPlaylist(name) {
  const lower = String(name || '').toLowerCase();
  return playlists.find(playlist => playlist.name.toLowerCase() === lower) || null;
}

async function addToPlaylist(name, ids) {
  try {
    const data = await api('/api/playlists/' + encodeURIComponent(name) + '/tracks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    });
    toast(data.added ? 'Added to ' + name : 'Already in ' + name);
  } catch (err) {
    toast(err.message, true);
  }
}

async function createPlaylist(name, ids) {
  const existing = findPlaylist(name);
  if (existing) {
    await addToPlaylist(existing.name, ids);
    return;
  }
  try {
    const data = await api('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, ids })
    });
    toast('Created ' + data.name + (ids.length > 1 ? ' with ' + ids.length + ' songs' : ''));
    await loadPlaylists();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeFromPlaylist(track) {
  if (!playlistView) return;
  const name = playlistView.name;
  try {
    await api('/api/playlists/' + encodeURIComponent(name) + '/tracks/' + track.index, {
      method: 'DELETE'
    });
    toast('Removed from ' + name);
    // The SSE "playlists" event reloads the view for every open client.
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteCurrentPlaylist() {
  const name = view.source;
  if (!name) return;
  if (!window.confirm('Delete the playlist "' + name + '"? The songs stay on disk, but the playlist cannot be restored.')) return;
  try {
    await api('/api/playlists/' + encodeURIComponent(name), { method: 'DELETE' });
    toast('Deleted ' + name);
    sourcePanel = 'queue';
    setSource('');
    await loadPlaylists();
  } catch (err) {
    toast(err.message, true);
  }
}

function popoverButton(label, meta, onClick, danger) {
  const button = document.createElement('button');
  button.type = 'button';
  if (danger) button.className = 'is-danger';
  const left = document.createElement('span');
  left.textContent = label;
  button.append(left);
  if (meta) {
    const right = document.createElement('span');
    right.textContent = meta;
    button.append(right);
  }
  button.addEventListener('click', onClick);
  return button;
}

function openPopover(mode, anchor, track) {
  popoverState.mode = mode;
  popoverState.track = track || null;
  popoverState.anchor = anchor;
  const items = [];
  if (mode === 'add') {
    ui.popoverTitle.textContent = 'Add “' + track.title + '” to';
    for (const playlist of playlists) {
      items.push(popoverButton(playlist.name, String(playlist.count), () => {
        closePopover();
        addToPlaylist(playlist.name, [track.id]);
      }));
    }
    ui.popoverName.placeholder = 'New playlist name';
  } else {
    const count = filteredTracks.length;
    ui.popoverTitle.textContent = 'Save ' + count + (count === 1 ? ' song' : ' songs') + ' as a playlist';
    if (view.source) {
      items.push(popoverButton('Back to queue', '', () => {
        closePopover();
        sourcePanel = 'queue';
        setSource('');
      }));
      if (playlistView) {
        items.push(popoverButton('Delete “' + view.source + '”', '', () => {
          closePopover();
          deleteCurrentPlaylist();
        }, true));
      }
    }
    ui.popoverName.placeholder = 'Playlist name';
  }
  ui.popoverList.replaceChildren(...items);
  ui.popoverName.value = '';
  ui.popover.hidden = false;
  ui.playlistActions.setAttribute('aria-expanded', 'true');

  const rect = anchor.getBoundingClientRect();
  const width = ui.popover.offsetWidth;
  const height = ui.popover.offsetHeight;
  const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  ui.popover.style.left = left + 'px';
  ui.popover.style.top = top + 'px';
  const first = ui.popoverList.querySelector('button');
  (mode === 'add' && first ? first : ui.popoverName).focus();
}

function closePopover() {
  if (ui.popover.hidden) return;
  ui.popover.hidden = true;
  ui.playlistActions.setAttribute('aria-expanded', 'false');
  const anchor = popoverState.anchor;
  popoverState.mode = '';
  popoverState.track = null;
  popoverState.anchor = null;
  if (anchor && document.contains(anchor)) anchor.focus({ preventScroll: true });
}

function playlistNameError(name) {
  if (!name) return 'Enter a playlist name.';
  if (/[\\/:*?"<>|]/.test(name) || name.startsWith('-') || name.startsWith('.')) {
    return 'Playlist names cannot contain / \\ : * ? " < > | or start with - or .';
  }
  return '';
}

function submitPopover(event) {
  event.preventDefault();
  const name = ui.popoverName.value.trim();
  const problem = playlistNameError(name);
  if (problem) {
    toast(problem, true);
    ui.popoverName.focus();
    return;
  }
  const ids = popoverState.mode === 'add'
    ? [popoverState.track && popoverState.track.id]
    : filteredTracks.map(track => track.id);
  const clean = ids.filter(Boolean);
  closePopover();
  if (!clean.length) {
    toast('Those songs cannot be saved to a playlist.', true);
    return;
  }
  createPlaylist(name, clean);
}

function coverForTrack(track) {
  if (!track) return '';
  const custom = track.id && appearance && appearance.covers
    ? appearance.covers[track.id]
    : '';
  return custom || track.cover || (appearance && appearance.fallbackCover) || '';
}

function canPickDirectory() {
  return typeof window.showDirectoryPicker === 'function';
}

function supportsFolderInput() {
  try {
    return 'webkitdirectory' in ui.bgFolderInput ||
      'webkitdirectory' in document.createElement('input');
  } catch (err) {
    return false;
  }
}

function renderBackdrop() {
  if (slideshow.active) {
    if (slideshow.index >= 0 ||
      ui.backdropImg.classList.contains('is-active') ||
      ui.backdropNext.classList.contains('is-active')) {
      ui.backdrop.classList.add('is-set');
    }
    return;
  }
  clearLayer(ui.backdropNext);
  if (staticBackdrop.src) {
    if (ui.backdropImg.getAttribute('src') !== staticBackdrop.src) {
      ui.backdropImg.src = staticBackdrop.src;
    }
    ui.backdropImg.classList.add('is-active');
    ui.backdrop.classList.add('is-set');
  } else {
    ui.backdropImg.classList.remove('is-active');
    ui.backdropImg.removeAttribute('src');
    ui.backdrop.classList.remove('is-set');
  }
}

function clearLayer(layer) {
  layer.onload = null;
  layer.onerror = null;
  layer.classList.remove('is-active');
  layer.removeAttribute('src');
}

function healthyCount() {
  let count = 0;
  for (let i = 0; i < slideshow.urls.length; i++) {
    if (slideshow.urls[i] && !slideshow.broken.has(i)) count++;
  }
  return count;
}

function nextHealthyIndex(after) {
  const total = slideshow.urls.length;
  for (let step = 1; step <= total; step++) {
    const index = (after + step + total) % total;
    if (slideshow.urls[index] && !slideshow.broken.has(index)) return index;
  }
  return -1;
}

function loadSlideshowInterval() {
  let raw = null;
  try { raw = localStorage.getItem('mp-slideshow-interval'); } catch (err) {}
  slideshow.interval = Slideshow.clampInterval(raw);
  ui.slideshowInterval.value = String(slideshow.interval);
  ui.slideshowIntervalValue.textContent = slideshow.interval + 's';
  const span = Slideshow.INTERVAL_MAX - Slideshow.INTERVAL_MIN;
  setRangeFill(ui.slideshowInterval, ((slideshow.interval - Slideshow.INTERVAL_MIN) / span) * 100);
}

function setSlideshowInterval(value, persist) {
  slideshow.interval = Slideshow.clampInterval(value);
  ui.slideshowInterval.value = String(slideshow.interval);
  ui.slideshowIntervalValue.textContent = slideshow.interval + 's';
  const span = Slideshow.INTERVAL_MAX - Slideshow.INTERVAL_MIN;
  setRangeFill(ui.slideshowInterval, ((slideshow.interval - Slideshow.INTERVAL_MIN) / span) * 100);
  if (persist) {
    try { localStorage.setItem('mp-slideshow-interval', String(slideshow.interval)); } catch (err) {}
  }
  if (slideshow.active && !slideshow.loading && healthyCount() > 1) {
    clearTimeout(slideshow.timer);
    slideshow.timer = null;
    scheduleSlideshow();
  }
}

function updateSlideshowControls() {
  const pending = slideshow.pendingReconnect && !slideshow.active;
  const active = slideshow.active;
  ui.bgFolder.textContent = canPickDirectory() || supportsFolderInput() ? 'Choose folder' : 'Choose images';
  ui.bgFolderClear.hidden = !(active || pending);
  ui.bgFolderClear.textContent = active ? 'Stop' : 'Forget';
  ui.bgFolderReconnect.hidden = !pending;
  const remembered = slideshow.scope === 'remembered' && !pending;
  let scope = 'Session only';
  if (active && slideshow.scope === 'remembered') scope = 'Remembered on this device';
  else if (pending) scope = 'Remembered folder';
  else if (canPickDirectory()) scope = 'Session only';
  ui.slideshowScope.textContent = scope;
  ui.slideshowScope.title = scope === 'Session only'
    ? 'This browser keeps the chosen folder only until the page is reloaded.'
    : 'The folder is remembered in this browser with permission; reconnect after reloading.';
  ui.slideshowScope.dataset.scope = remembered || pending ? 'remembered' : 'session';
}

function renderSlideshowUi() {
  updateSlideshowControls();
  const total = slideshow.urls.length;
  const healthy = healthyCount();
  const broken = slideshow.broken.size;
  const name = slideshow.folderName || 'Folder';
  let text = '';
  if (slideshow.statusMessage) {
    text = slideshow.statusMessage;
  } else if (slideshow.pendingReconnect && !slideshow.active) {
    text = 'Remembered folder “' + name + '”. Reconnect to allow access again.';
  } else if (slideshow.active) {
    if (slideshow.index < 0 && slideshow.loading) {
      text = 'Loading “' + name + '” · ' + total + (total === 1 ? ' image' : ' images') + '…';
    } else if (healthy <= 1) {
      text = '“' + name + '” · ' + healthy + (healthy === 1 ? ' image' : ' images') +
        ' · slideshow paused' + (broken ? ' (' + broken + ' skipped)' : '');
    } else {
      text = '“' + name + '” · ' + (slideshow.index + 1) + ' / ' + total + ' images' +
        (broken ? ' · ' + broken + ' skipped' : '');
    }
  } else {
    text = 'Choose a folder of images to rotate them behind the player. Nothing is uploaded.' +
      (canPickDirectory() ? '' : ' Session only: the folder is forgotten when this page reloads.');
  }
  ui.slideshowStatus.textContent = text;
}

function scheduleSlideshow() {
  clearTimeout(slideshow.timer);
  slideshow.timer = null;
  if (!slideshow.active || slideshow.loading) {
    renderSlideshowUi();
    return;
  }
  if (healthyCount() <= 1) {
    renderSlideshowUi();
    return;
  }
  const generation = slideshow.generation;
  slideshow.timer = setTimeout(() => {
    slideshow.timer = null;
    if (!slideshow.active || generation !== slideshow.generation) return;
    const next = nextHealthyIndex(slideshow.index);
    if (next < 0 || next === slideshow.index) {
      renderSlideshowUi();
      return;
    }
    showSlide(next, generation);
  }, slideshow.interval * 1000);
  renderSlideshowUi();
}

function cleanupSlideshowLayers() {
  slideshow.generation++;
  clearTimeout(slideshow.timer);
  slideshow.timer = null;
  for (const url of slideshow.urls) {
    if (!url) continue;
    try { URL.revokeObjectURL(url); } catch (err) {}
  }
  slideshow.urls = [];
  slideshow.files = [];
  slideshow.broken = new Set();
  slideshow.index = -1;
  slideshow.loading = false;
  slideshow.active = false;
  clearLayer(ui.backdropImg);
  clearLayer(ui.backdropNext);
  renderBackdrop();
}

function showSlide(index, generation) {
  if (!slideshow.active || generation !== slideshow.generation) return;
  const url = slideshow.urls[index];
  if (!url || slideshow.broken.has(index)) {
    const next = nextHealthyIndex(index);
    if (next >= 0 && next !== slideshow.index) showSlide(next, generation);
    else if (slideshow.index < 0) failSlideshow('None of the images in that folder could be shown.');
    return;
  }
  slideshow.loading = true;
  if (slideshow.index < 0) renderSlideshowUi();
  const current = ui.backdropImg.classList.contains('is-active')
    ? ui.backdropImg
    : (ui.backdropNext.classList.contains('is-active') ? ui.backdropNext : null);
  const layer = current === ui.backdropImg ? ui.backdropNext : ui.backdropImg;
  const previous = layer === ui.backdropImg ? ui.backdropNext : ui.backdropImg;
  layer.onload = () => {
    if (generation !== slideshow.generation) return;
    layer.onload = null;
    layer.onerror = null;
    previous.classList.remove('is-active');
    layer.classList.add('is-active');
    ui.backdrop.classList.add('is-set');
    slideshow.index = index;
    slideshow.loading = false;
    scheduleSlideshow();
  };
  layer.onerror = () => {
    if (generation !== slideshow.generation) return;
    layer.onload = null;
    layer.onerror = null;
    layer.removeAttribute('src');
    slideshow.broken.add(index);
    const failedUrl = slideshow.urls[index];
    if (failedUrl) {
      try { URL.revokeObjectURL(failedUrl); } catch (err) {}
      slideshow.urls[index] = null;
    }
    const next = nextHealthyIndex(index);
    if (next < 0) {
      failSlideshow(slideshow.index >= 0
        ? 'The remaining images in that folder could not be shown.'
        : 'None of the images in that folder could be shown.');
      return;
    }
    if (next === slideshow.index) {
      slideshow.loading = false;
      if (!slideshow.warnedBroken) {
        slideshow.warnedBroken = true;
        toast('Skipped an image that could not be read.', true);
      }
      scheduleSlideshow();
      return;
    }
    if (!slideshow.warnedBroken) {
      slideshow.warnedBroken = true;
      toast('Skipped an image that could not be read.', true);
    }
    showSlide(next, generation);
  };
  layer.src = url;
}

function startSlideshow(files, options) {
  const opts = options || {};
  const images = Slideshow.imageFilesFrom(files);
  if (!images.length) {
    toast('No images found. Choose JPEG, PNG, WebP, GIF, AVIF, or BMP files.', true);
    return false;
  }
  cleanupSlideshowLayers();
  slideshow.active = true;
  slideshow.files = images;
  slideshow.urls = [];
  slideshow.broken = new Set();
  slideshow.index = -1;
  slideshow.loading = true;
  slideshow.scope = opts.scope === 'remembered' ? 'remembered' : 'session';
  slideshow.folderName = opts.folderName || (slideshow.scope === 'remembered' ? 'Folder' : 'Selected images');
  slideshow.handle = opts.scope === 'remembered' ? (opts.handle || null) : null;
  slideshow.remembered = slideshow.scope === 'remembered' ? slideshow.handle : null;
  slideshow.pendingReconnect = false;
  slideshow.warnedBroken = false;
  slideshow.statusMessage = '';
  for (const file of images) {
    let url = null;
    try { url = URL.createObjectURL(file); } catch (err) {}
    slideshow.urls.push(url);
  }
  const generation = slideshow.generation;
  renderSlideshowUi();
  const first = nextHealthyIndex(-1);
  if (first < 0) {
    failSlideshow('None of the images in that folder could be shown.');
    return false;
  }
  showSlide(first, generation);
  return true;
}

function stopSlideshow(options) {
  const opts = options || {};
  const wasActive = slideshow.active;
  if (wasActive) {
    cleanupSlideshowLayers();
  } else {
    clearTimeout(slideshow.timer);
    slideshow.timer = null;
    slideshow.generation++;
  }
  slideshow.active = false;
  slideshow.scope = 'session';
  slideshow.folderName = '';
  slideshow.handle = null;
  slideshow.remembered = null;
  slideshow.pendingReconnect = false;
  slideshow.statusMessage = opts.statusMessage || '';
  if (!opts.keepRemembered) {
    Slideshow.clearFolderHandle().catch(() => {});
  }
  if (!wasActive) renderBackdrop();
  renderSlideshowUi();
}

function failSlideshow(message) {
  const wasActive = slideshow.active;
  if (wasActive) cleanupSlideshowLayers();
  slideshow.active = false;
  slideshow.scope = 'session';
  slideshow.folderName = '';
  slideshow.handle = null;
  slideshow.remembered = null;
  slideshow.pendingReconnect = false;
  slideshow.statusMessage = message || 'Those images could not be shown.';
  Slideshow.clearFolderHandle().catch(() => {});
  if (!wasActive) renderBackdrop();
  renderSlideshowUi();
  toast(slideshow.statusMessage, true);
}

async function readImagesFromHandle(handle) {
  const files = [];
  if (!handle || typeof handle.values !== 'function') return files;
  for await (const entry of handle.values()) {
    if (!entry || entry.kind !== 'file' || typeof entry.getFile !== 'function') continue;
    try {
      const file = await entry.getFile();
      if (Slideshow.isImageFile(file)) files.push(file);
    } catch (err) {}
  }
  return Slideshow.imageFilesFrom(files);
}

async function startFromHandle(handle, options) {
  const opts = options || {};
  let images;
  try {
    images = await readImagesFromHandle(handle);
  } catch (err) {
    if (opts.remembered) {
      slideshow.remembered = handle;
      slideshow.folderName = handle.name || 'Folder';
      slideshow.scope = 'remembered';
      slideshow.pendingReconnect = true;
      slideshow.statusMessage = '';
      renderSlideshowUi();
      if (!opts.restoring) toast('Reconnect to allow reading that folder again.', true);
      return false;
    }
    toast(Slideshow.isAbortError(err) ? 'Folder access was cancelled.'
      : 'Could not read that folder.', true);
    return false;
  }
  if (!images.length) {
    if (!opts.restoring) toast('No images found in “' + (handle.name || 'that folder') + '”.', true);
    if (opts.remembered) {
      slideshow.remembered = null;
      slideshow.pendingReconnect = false;
      slideshow.scope = 'session';
      slideshow.folderName = '';
      slideshow.statusMessage = 'Remembered folder “' + (handle.name || 'Folder') + '” has no images.';
      Slideshow.clearFolderHandle().catch(() => {});
      renderSlideshowUi();
    }
    return false;
  }
  let remembered = !!opts.remembered;
  if (opts.save) {
    try {
      remembered = await Slideshow.saveFolderHandle(handle);
    } catch (err) {
      remembered = false;
    }
    if (!remembered) Slideshow.clearFolderHandle().catch(() => {});
  }
  const started = startSlideshow(images, {
    scope: remembered ? 'remembered' : 'session',
    folderName: handle.name || 'Folder',
    handle: remembered ? handle : null
  });
  if (!started) return false;
  if (opts.save && !remembered) toast('Slideshow started for this session only.');
  return true;
}

async function chooseSlideshowFolder() {
  if (canPickDirectory()) {
    let handle = null;
    try {
      handle = await window.showDirectoryPicker({ id: 'music-player-background', mode: 'read' });
    } catch (err) {
      if (Slideshow.isAbortError(err)) return;
    }
    if (handle) {
      await startFromHandle(handle, { save: true });
      return;
    }
  }
  if (supportsFolderInput()) {
    ui.bgFolderInput.click();
    return;
  }
  ui.bgFilesInput.click();
}

async function restoreRememberedSlideshow() {
  if (!canPickDirectory()) return;
  const handle = await Slideshow.loadFolderHandle();
  if (!handle) return;
  slideshow.remembered = handle;
  slideshow.folderName = handle.name || 'Folder';
  slideshow.scope = 'remembered';
  let permission = 'prompt';
  try {
    if (typeof handle.queryPermission === 'function') {
      permission = await handle.queryPermission({ mode: 'read' });
    }
  } catch (err) {
    permission = 'prompt';
  }
  if (permission === 'granted') {
    await startFromHandle(handle, { remembered: true, restoring: true });
    return;
  }
  slideshow.pendingReconnect = true;
  slideshow.statusMessage = '';
  renderSlideshowUi();
}

async function reconnectSlideshow() {
  if (!canPickDirectory()) return;
  const handle = slideshow.remembered || await Slideshow.loadFolderHandle();
  if (!handle) {
    slideshow.pendingReconnect = false;
    slideshow.remembered = null;
    slideshow.scope = 'session';
    renderSlideshowUi();
    return;
  }
  slideshow.remembered = handle;
  slideshow.folderName = handle.name || 'Folder';
  let permission = 'denied';
  try {
    if (typeof handle.requestPermission === 'function') {
      permission = await handle.requestPermission({ mode: 'read' });
    } else {
      permission = 'granted';
    }
  } catch (err) {
    if (Slideshow.isAbortError(err)) return;
    permission = 'denied';
  }
  if (permission !== 'granted') {
    slideshow.statusMessage = 'Permission was not granted. Choose the folder again to use it.';
    renderSlideshowUi();
    return;
  }
  slideshow.statusMessage = '';
  slideshow.pendingReconnect = false;
  await startFromHandle(handle, { remembered: true, restoring: true });
}

function onSlideshowFolderPicked(input) {
  const list = Array.from(input.files || []);
  input.value = '';
  if (!list || !list.length) return;
  const images = Slideshow.imageFilesFrom(list);
  if (!images.length) {
    toast('No images found. Choose JPEG, PNG, WebP, GIF, AVIF, or BMP files.', true);
    return;
  }
  const folderName = Slideshow.folderNameFrom(list) || 'Selected folder';
  const started = startSlideshow(images, { scope: 'session', folderName, handle: null });
  if (started) Slideshow.clearFolderHandle().catch(() => {});
}

function onSlideshowFilesPicked(input) {
  const list = Array.from(input.files || []);
  input.value = '';
  if (!list || !list.length) return;
  const images = Slideshow.imageFilesFrom(list);
  if (!images.length) {
    toast('No images found. Choose JPEG, PNG, WebP, GIF, AVIF, or BMP files.', true);
    return;
  }
  const started = startSlideshow(images, { scope: 'session', folderName: 'Selected images', handle: null });
  if (started) Slideshow.clearFolderHandle().catch(() => {});
}

function stopSlideshowFromButton() {
  if (slideshow.active) {
    stopSlideshow({ statusMessage: 'Slideshow stopped. Showing the saved backdrop.' });
  } else {
    stopSlideshow({ statusMessage: 'Remembered folder forgotten.' });
  }
}

function applyAppearance(next) {
  if (!next) return;
  const previous = appearance;
  appearance = next;
  const coversChanged = !previous ||
    previous.fallbackCover !== next.fallbackCover ||
    JSON.stringify(previous.covers || {}) !== JSON.stringify(next.covers || {});

  document.documentElement.dataset.palette = String(next.palette);
  document.documentElement.dataset.vinyl = next.vinylStyle;
  document.documentElement.style.setProperty('--veil', String(next.shade));

  staticBackdrop.src = next.background || '';
  renderBackdrop();
  renderSlideshowUi();

  for (const button of ui.paletteGrid.querySelectorAll('.palette-card')) {
    button.classList.toggle('is-active', Number(button.dataset.palette) === next.palette);
  }
  for (const button of ui.vinylSegmented.querySelectorAll('button')) {
    button.classList.toggle('is-active', button.dataset.vinyl === next.vinylStyle);
  }

  const shadePercent = Math.round(next.shade * 100);
  ui.shadeRange.value = String(shadePercent);
  ui.shadeValue.textContent = shadePercent + '%';
  setRangeFill(ui.shadeRange, shadePercent);

  const id = currentTrack() ? currentTrack().id : '';
  ui.bgClear.disabled = !next.background;
  ui.fallbackClear.disabled = !next.fallbackCover;
  ui.coverClear.disabled = !(id && next.covers && next.covers[id]);
  ui.coverUpload.disabled = !id;

  if (coversChanged) {
    renderQueue();
    updateDisc();
  }
}

// What the PC tab is playing, for the phone remote.
function setSnapshot(next) {
  if (localMode || !next || typeof next !== 'object') return;
  if (next.blocked && !(snapshot && snapshot.blocked)) {
    toast('Press play once on the PC to allow sound there.', true);
  }
  snapshot = next;
  positionBase = Number(next.position) || 0;
  positionAt = performance.now();
  if (next.duration && positionBase > next.duration) positionBase = next.duration;
  updateNowPlaying();
  updateProgress();
}

function updateProgress() {
  const duration = snippetDuration();
  const position = scrubbing ? scrubValue : playbackPosition();
  const percent = duration ? (position / duration) * 100 : 0;
  if (!scrubbing) ui.scrubber.value = String(duration ? position : 0);
  setRangeFill(ui.scrubber, percent);
  ui.elapsed.textContent = formatTime(position);
  ui.remaining.textContent = '-' + formatTime(duration ? Math.max(0, duration - position) : 0);
}

function tick() {
  if (document.hidden) return;
  if (localMode ? !local.track : !snapshot) return;
  updateProgress();
}

async function loadQueue(force) {
  if (queueLoading) return;
  const now = Date.now();
  if (!force && now - lastQueueRequest < 1200) return;
  lastQueueRequest = now;
  queueLoading = true;
  try {
    const data = await api('/api/queue');
    queue = {
      tracks: Array.isArray(data.tracks) ? data.tracks : [],
      total: Number(data.total) || 0,
      index: Number(data.index) || 0,
      playlistRevision: Number(data.playlistRevision) || 0,
      truncated: !!data.truncated
    };
    queueLoaded = true;
    dataVersion++;
    syncLocalTrack();
    refreshMoodVisibility();
    renderSourceOptions();
    renderQueue();
    if (snapshot || local.track) updateNowPlaying();
  } catch (err) {
    ui.queueCount.textContent = 'Queue unavailable';
    if (!ui.tracklist.querySelector('.track-row')) {
      const empty = document.createElement('div');
      empty.className = 'queue-placeholder';
      empty.textContent = 'Waiting for the music library…';
      ui.tracklist.replaceChildren(empty);
    }
  } finally {
    queueLoading = false;
  }
}

async function sendControl(action, payload) {
  if (localMode) return null;
  try {
    const body = Object.assign({ action }, payload || {});
    return await api('/api/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (err) {
    toast(err.message, true);
    return null;
  }
}

function togglePlayback() {
  if (localMode) {
    if (localPlaying()) localPause();
    else localPlay();
    return;
  }
  if (!snapshot) return;
  sendControl('toggle');
}

function seekTo(seconds) {
  if (localMode) {
    localSeek(seconds);
    return;
  }
  const duration = snippetDuration();
  const target = duration ? clamp(seconds, 0, duration) : Math.max(0, seconds);
  positionBase = target;
  positionAt = performance.now();
  updateProgress();
  sendControl('seek', { value: target });
}

function seekBy(delta) {
  if (localMode) {
    seekTo(playbackPosition() + delta);
    return;
  }
  if (!snapshot) return;
  let base = positionBase;
  if (snapshot.state === 'playing' && !scrubbing) {
    base += (performance.now() - positionAt) / 1000;
  }
  seekTo(base + delta);
}

function setRepeat(value) {
  local.repeat = value;
  updateNowPlaying();
}

function setShuffle(value, mode = local.shuffleMode) {
  const nextMode = validShuffleMode(mode);
  if (!canUseShuffleMode(nextMode)) return;
  const usedGenreShuffle = usesGenreShuffle();
  const wasMood = usesMoodShuffle();
  if (!value || local.shuffleMode !== nextMode) local.journey = null;
  if (local.shuffle !== value) local.history = [];
  local.shuffle = value;
  local.shuffleMode = nextMode;
  if (usedGenreShuffle !== usesGenreShuffle() || wasMood !== usesMoodShuffle()) {
    local.played.clear();
    local.moodCount = usesMoodShuffle() && local.trackId ? 1 : 0;
    if (usesGenreShuffle() && !usesMoodShuffle() && local.trackId) local.played.add(local.trackId);
  }
  saveSession();
  updateNowPlaying();
}

function positionSoundDetails() {
  const anchor = ui.soundToggle.getBoundingClientRect();
  const width = Math.min(296, window.innerWidth - 24);
  const top = Math.max(12, anchor.bottom + 8);
  ui.soundLine.style.left = clamp(anchor.right - width, 12, window.innerWidth - width - 12) + 'px';
  ui.soundLine.style.top = top + 'px';
  ui.soundLine.style.maxHeight = Math.max(0, window.innerHeight - top - 12) + 'px';
}

function displayAudioStats(modeName, enabled) {
  const track = currentTrack();
  const label = track && genres.tracks[track.id];
  const f = label && label.features;
  const phase = localMode ? currentJourneyPhase() : snapshot && snapshot.journeyPhase;
  ui.activeMix.textContent = modeName + (phase ? ' · ' + phase : '');
  ui.activeMix.hidden = !enabled;
  ui.soundDetails.hidden = !f;
  ui.soundEmpty.hidden = !!f;
  if (!f) ui.soundEmpty.textContent = track
    ? 'No measurements yet. Open Genres to analyze songs.'
    : 'Select a song to see its details.';
  if (!f) return;
  const bpm = Number.isFinite(f.bpm) ? Math.round(f.bpm) + ' BPM' : 'Tempo unknown';
  ui.soundSummary.textContent = bpm + ' · ' + (f.key || 'Key unknown');
  ui.soundSummary.setAttribute('aria-label', ui.soundSummary.textContent + ', audio measurements');
  const percent = value => Number.isFinite(value) ? Math.round(value * 100) + '%' : '—';
  ui.trackEnergy.textContent = percent(f.energy);
  ui.trackValence.textContent = percent(f.valence);
  ui.trackLoudness.textContent = Number.isFinite(f.loudness) ? f.loudness.toFixed(1) + ' LUFS' : '—';
}

function updateShuffleMenu() {
  const counts = moodCounts();
  const threshold = MusicPlayback.MOOD_COOLDOWN + 1;
  const storedMode = localMode ? local.shuffleMode : validShuffleMode(snapshot && snapshot.shuffleMode);
  const mode = canUseShuffleMode(storedMode) ? storedMode : 'classic';
  let showMood = false;
  let showActivity = false;
  let hiddenMoods = 0;
  for (const button of ui.shuffleModeMenu.querySelectorAll('[data-mode]')) {
    const option = button.dataset.mode;
    const mood = MusicPlayback.isMoodMode(option);
    const visible = !mood || !counts || counts[option] >= threshold;
    button.hidden = !visible;
    if (mood) {
      let count = button.querySelector('.mode-count');
      if (!count) {
        count = document.createElement('small');
        count.className = 'mode-count';
        count.setAttribute('aria-hidden', 'true');
        button.appendChild(count);
      }
      if (visible && counts) {
        count.textContent = String(counts[option]);
        count.title = counts[option] + ' preferred tracks';
      } else {
        count.textContent = '';
        count.removeAttribute('title');
      }
      if (!visible) hiddenMoods++;
      else if (option === 'focus' || option === 'gym' || option === 'party') showActivity = true;
      else showMood = true;
    }
    const selected = option === mode;
    button.setAttribute('aria-pressed', String(selected));
    if (selected) {
      const name = button.querySelector('strong').textContent.trim();
      displayAudioStats(name, localMode ? local.shuffle : !!(snapshot && snapshot.shuffle));
      const label = 'Shuffle mode, ' + name;
      ui.shuffleModeBtn.setAttribute('aria-label', label);
      ui.shuffleModeBtn.title = label;
    }
  }
  for (const heading of ui.shuffleModeMenu.querySelectorAll('.mode-heading')) {
    if (heading.dataset.group === 'mood') heading.hidden = !showMood;
    else if (heading.dataset.group === 'activity') heading.hidden = !showActivity;
  }
  const unlabeled = localMode ? shuffleUnlabeledCount() : snapshot && snapshot.shuffleUnlabeled;
  let note = 'Mood estimates guide the order. All songs stay in the mix.';
  if (genres.running) note = 'Analyzing audio · ' + genres.done + ' / ' + genres.total;
  else if (genres.featurePending || genres.unclassified) {
    note = 'For missing measurements, open Genres → Analyze songs.';
  } else if (unlabeled > 0) {
    note = 'Songs without a clear genre still play.';
  }
  if (hiddenMoods) note += ' Moods need ' + threshold + '+ preferred tracks.';
  ui.shuffleModeNote.textContent = note;
}

function positionShuffleMenu() {
  const menu = ui.shuffleModeMenu;
  const anchor = ui.shuffleModeBtn.getBoundingClientRect();
  const width = Math.min(378, window.innerWidth - 24);
  const above = anchor.top - 20;
  const below = window.innerHeight - anchor.bottom - 20;
  menu.style.left = clamp(anchor.left, 12, window.innerWidth - width - 12) + 'px';
  if (anchor.left > width + 66 && Math.max(above, below) < 530) {
    // Open beside the transport on a wide screen so every mode fits at once.
    menu.style.left = (ui.shuffleBtn.getBoundingClientRect().left - width - 10) + 'px';
    menu.style.bottom = 'auto';
    menu.style.top = Math.max(12, Math.min(anchor.top - 230, window.innerHeight - 542)) + 'px';
    menu.style.maxHeight = Math.min(window.innerHeight - 24, 530) + 'px';
    return;
  }
  const showAbove = above >= below;
  menu.style.top = showAbove ? 'auto' : (anchor.bottom + 8) + 'px';
  menu.style.bottom = showAbove ? (window.innerHeight - anchor.top + 8) + 'px' : 'auto';
  menu.style.maxHeight = Math.max(above, below) + 'px';
}

function cycleRepeat() {
  if (!localMode && !snapshot) return;
  const order = { off: 'all', all: 'one', one: 'off' };
  const next = order[localMode ? local.repeat : snapshot.repeat] || 'off';
  if (localMode) setRepeat(next);
  else sendControl('repeat', { value: next });
}

function toggleShuffle() {
  if (localMode) setShuffle(!local.shuffle);
  else if (snapshot) sendControl('shuffle', { value: !snapshot.shuffle });
}

function toggleMute() {
  if (localMode) {
    if (local.volume > 0) {
      local.lastVolume = local.volume;
      setLocalVolume(0, true);
    } else {
      setLocalVolume(local.lastVolume || 100, true);
    }
    return;
  }
  if (!snapshot) return;
  if (snapshot.volumePercent > 0) {
    lastVolumePercent = snapshot.volumePercent;
    sendControl('volume', { value: 0 });
  } else {
    sendControl('volume', { value: lastVolumePercent || 75 });
  }
}

function setVolumeFromInput() {
  const percent = Number(ui.volume.value);
  if (localMode) {
    setLocalVolume(percent, false);
    volumeDragging = true;
    volumeQuietUntil = Date.now() + 800;
    clearTimeout(volumeTimer);
    volumeTimer = setTimeout(() => setLocalVolume(percent, true), 120);
    return;
  }
  showVolume(percent);
  if (percent > 0) lastVolumePercent = percent;
  volumeDragging = true;
  volumeQuietUntil = Date.now() + 800;
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => {
    sendControl('volume', { value: percent });
  }, 120);
}

async function saveAppearance(patch) {
  try {
    const data = await api('/api/appearance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    applyAppearance(data);
  } catch (err) {
    toast(err.message, true);
  }
}

function setPalette(index) {
  if (!appearance) return;
  applyAppearance(Object.assign({}, appearance, { palette: index }));
  saveAppearance({ palette: index });
}

function setVinylStyle(style) {
  if (!appearance) return;
  applyAppearance(Object.assign({}, appearance, { vinylStyle: style }));
  saveAppearance({ vinylStyle: style });
}

async function uploadImage(path, file, message) {
  if (!file) return;
  if (!file.type || !file.type.startsWith('image/')) {
    toast('Choose a JPEG, PNG, GIF, or WebP image.', true);
    return;
  }
  if (file.size > MAX_UPLOAD) {
    toast('That image is larger than 8 MB.', true);
    return;
  }
  try {
    const data = await api(path, {
      method: 'POST',
      headers: { 'Content-Type': file.type },
      body: file
    });
    applyAppearance(data);
    if (path === '/api/appearance/background' && slideshow.active) {
      stopSlideshow({ statusMessage: 'Slideshow stopped. Showing the uploaded backdrop.' });
    }
    toast(message);
  } catch (err) {
    toast(err.message, true);
  }
}

async function clearImage(path, message) {
  try {
    const data = await api(path, { method: 'DELETE' });
    applyAppearance(data);
    toast(message);
  } catch (err) {
    toast(err.message, true);
  }
}

function openDrawer() {
  clearTimeout(drawerCloseTimer);
  ui.drawerBackdrop.hidden = false;
  requestAnimationFrame(() => {
    ui.appearanceDrawer.classList.add('is-open');
    ui.appearanceDrawer.setAttribute('aria-hidden', 'false');
  });
}

function closeDrawer() {
  ui.appearanceDrawer.classList.remove('is-open');
  ui.appearanceDrawer.setAttribute('aria-hidden', 'true');
  clearTimeout(drawerCloseTimer);
  drawerCloseTimer = setTimeout(() => {
    if (!ui.appearanceDrawer.classList.contains('is-open')) {
      ui.drawerBackdrop.hidden = true;
    }
  }, 360);
}

function toggleSidebar() {
  collapsed = !collapsed;
  slideLayout(applySidebar);
  try { localStorage.setItem('mp-sidebar', collapsed ? '1' : '0'); } catch (err) {}
}

function applySidebar() {
  ui.shell.classList.toggle('is-collapsed', collapsed);
  ui.sidebarToggle.setAttribute('aria-label', collapsed ? 'Expand queue' : 'Collapse queue');
  ui.sidebarToggle.setAttribute('title', collapsed ? 'Expand queue' : 'Collapse queue');
}

function connectEvents() {
  if (source) source.close();
  source = new EventSource('/api/events' + (playerId ? '?player=' + playerId : ''));
  source.addEventListener('state', event => {
    try { setSnapshot(JSON.parse(event.data)); } catch (err) {}
  });
  source.addEventListener('status', event => {
    let data = {};
    try { data = JSON.parse(event.data) || {}; } catch (err) {}
    setConnection(data);
    if (data.reportHere !== undefined) {
      canReport = !!data.reportHere;
      reportPlayer(true);
    }
  });
  source.addEventListener('command', event => {
    if (!localMode) return;
    let command = {};
    try { command = JSON.parse(event.data) || {}; } catch (err) {}
    runCommand(command).catch(err => toast(err.message, true));
  });
  source.addEventListener('appearance', event => {
    try { applyAppearance(JSON.parse(event.data)); } catch (err) {}
  });
  source.addEventListener('queue', event => {
    try {
      const data = JSON.parse(event.data);
      if (data && data.refresh) loadQueue(true);
    } catch (err) {}
  });
  source.addEventListener('playlists', event => {
    let data = {};
    try { data = JSON.parse(event.data) || {}; } catch (err) {}
    loadPlaylists();
    if (data.deleted && view.source === data.deleted) {
      sourcePanel = 'queue';
      setSource('');
    } else if (view.source && data.changed === view.source) {
      loadPlaylistView(view.source);
    }
  });
  source.addEventListener('genres', () => loadGenres());
  source.addEventListener('queue-meta', event => {
    try {
      const data = JSON.parse(event.data);
      if (data && data.playlistRevision !== queue.playlistRevision) {
        loadQueue(true).then(loadGenres).then(renderSourceOptions);
      }
    } catch (err) {}
  });
  source.onopen = () => setConnection({ connection: 'live' });
  source.onerror = () => setConnection({ connection: 'reconnecting' });
}

function wireEvents() {
  ui.sidebarToggle.addEventListener('click', toggleSidebar);
  ui.sidebarOpen.addEventListener('click', toggleSidebar);

  ui.search.addEventListener('input', scheduleQueueRender);
  ui.search.addEventListener('search', renderQueue);

  ui.tracklist.addEventListener('click', onTracklistClick);
  ui.tracklist.addEventListener('keydown', onTracklistKey);
  ui.tracklist.addEventListener('scroll', () => {
    scheduleWindow();
    closePopover();
  }, { passive: true });
  window.addEventListener('resize', scheduleWindow);

  ui.sourceTabs.addEventListener('click', event => {
    const tab = event.target.closest('.source-tab');
    if (tab) selectSourceTab(tab.dataset.panel);
  });
  ui.sourceTabs.addEventListener('keydown', onSourceTabsKey);
  ui.sourceBack.addEventListener('click', () => {
    sourcePanel = 'queue';
    setSource('');
    ui.tabQueue.focus({ preventScroll: true });
  });
  ui.playlistSearch.addEventListener('input', renderPlaylistChooser);
  ui.genreSearch.addEventListener('input', renderGenreChooser);
  ui.playlistChooser.addEventListener('click', event => {
    const clear = event.target.closest('.chooser-link');
    if (clear) {
      ui.playlistSearch.value = '';
      renderPlaylistChooser();
      ui.playlistSearch.focus();
      return;
    }
    const button = event.target.closest('.chooser-item');
    if (!button || !ui.playlistChooser.contains(button)) return;
    chooseSource(button.dataset.source);
  });
  ui.genreChooser.addEventListener('click', event => {
    const clear = event.target.closest('.chooser-link');
    if (clear) {
      ui.genreSearch.value = '';
      renderGenreChooser();
      ui.genreSearch.focus();
      return;
    }
    const button = event.target.closest('.chooser-item');
    if (!button || !ui.genreChooser.contains(button)) return;
    chooseSource(button.dataset.source);
  });
  ui.playlistNewBtn.setAttribute('aria-expanded', 'false');
  ui.playlistNewBtn.addEventListener('click', () => {
    if (ui.playlistNewForm.hidden) openPlaylistForm();
    else closePlaylistForm(true);
  });
  ui.playlistNewCancel.addEventListener('click', () => closePlaylistForm(true));
  ui.playlistNewForm.addEventListener('submit', submitNewPlaylist);
  ui.genreRefresh.addEventListener('click', onGenreRefresh);
  ui.sortSelect.addEventListener('change', () => setSort(ui.sortSelect.value));
  ui.sortDir.addEventListener('click', toggleSortDir);
  ui.playlistActions.addEventListener('click', event => {
    event.stopPropagation();
    if (!ui.popover.hidden && popoverState.mode === 'manage') closePopover();
    else openPopover('manage', ui.playlistActions);
  });
  ui.popoverForm.addEventListener('submit', submitPopover);
  ui.genreBtn.addEventListener('click', onGenreButton);
  document.addEventListener('pointerdown', event => {
    if (!ui.popover.hidden && !ui.popover.contains(event.target) &&
      !(popoverState.anchor && popoverState.anchor.contains(event.target))) {
      closePopover();
    }
  });

  ui.playBtn.addEventListener('click', togglePlayback);
  ui.prevBtn.addEventListener('click', () => {
    if (localMode) localPrevious();
    else sendControl('previous');
  });
  ui.nextBtn.addEventListener('click', () => {
    if (localMode) localNext('manual');
    else sendControl('next');
  });
  ui.shuffleBtn.addEventListener('click', toggleShuffle);
  ui.soundLine.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') positionSoundDetails();
  });
  ui.shuffleModeMenu.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') {
      updateShuffleMenu();
      positionShuffleMenu();
    }
  });
  ui.shuffleModeMenu.addEventListener('toggle', event => {
    if (event.newState !== 'open') return;
    const menu = ui.shuffleModeMenu;
    const selected = menu.querySelector('[aria-pressed="true"]');
    menu.scrollTop = selected && selected.offsetTop + selected.offsetHeight > menu.clientHeight
      ? selected.offsetTop - menu.clientHeight / 2 : 0;
  });
  ui.shuffleModeMenu.addEventListener('click', event => {
    const option = event.target.closest('[data-mode]');
    if (!option || option.hidden || !canUseShuffleMode(option.dataset.mode)) return;
    const mode = option.dataset.mode;
    ui.shuffleModeMenu.hidePopover();
    ui.shuffleModeBtn.focus();
    if (localMode) setShuffle(true, mode);
    else sendControl('shuffleMode', { value: mode });
  });
  window.addEventListener('resize', () => {
    if (ui.soundLine.matches(':popover-open')) positionSoundDetails();
    if (ui.shuffleModeMenu.matches(':popover-open')) positionShuffleMenu();
  });
  ui.repeatBtn.addEventListener('click', cycleRepeat);
  ui.muteBtn.addEventListener('click', toggleMute);

  ui.scrubber.addEventListener('pointerdown', () => { scrubbing = true; });
  ui.scrubber.addEventListener('input', () => {
    scrubbing = true;
    scrubValue = Number(ui.scrubber.value);
    updateProgress();
  });
  ui.scrubber.addEventListener('change', () => {
    scrubbing = false;
    seekTo(Number(ui.scrubber.value));
  });
  ui.scrubber.addEventListener('pointerup', () => {
    if (!scrubbing) return;
    scrubbing = false;
    seekTo(Number(ui.scrubber.value));
  });

  ui.volume.addEventListener('input', setVolumeFromInput);
  ui.volume.addEventListener('change', () => {
    volumeDragging = false;
    volumeQuietUntil = Date.now() + 700;
    clearTimeout(volumeTimer);
    if (localMode) setLocalVolume(Number(ui.volume.value), true);
    else sendControl('volume', { value: Number(ui.volume.value) });
  });

  ui.phoneListen.addEventListener('click', openPhoneDialog);
  ui.phoneDialogClose.addEventListener('click', closePhoneDialog);
  ui.phoneDialogBackdrop.addEventListener('click', closePhoneDialog);
  ui.phoneCopy.addEventListener('click', copyPhoneUrl);
  ui.phoneQr.addEventListener('load', () => {
    if (ui.phoneDialog.hidden) return;
    ui.phoneQrFrame.hidden = false;
    ui.phoneDialogStatus.textContent = 'Scan with your phone camera';
  });
  ui.phoneQr.addEventListener('error', () => {
    ui.phoneQrFrame.hidden = true;
    ui.phoneDialogStatus.textContent = 'Could not render the QR code.';
  });
  ui.phoneAudio.addEventListener('loadedmetadata', () => {
    if (!localMode) return;
    local.duration = localDuration();
    if (local.pendingSeek !== null) {
      try { ui.phoneAudio.currentTime = local.pendingSeek; } catch (err) {}
      local.pendingSeek = null;
    }
    if (local.wantPlay) localPlay();
    updateNowPlaying();
    updateProgress();
  });
  ui.phoneAudio.addEventListener('durationchange', () => {
    if (!localMode) return;
    local.duration = localDuration();
    updateNowPlaying();
    updateProgress();
  });
  ui.phoneAudio.addEventListener('play', () => {
    if (!localMode) return;
    local.started = true;
    local.blocked = false;
    local.wantPlay = true;
    updateNowPlaying();
  });
  ui.phoneAudio.addEventListener('pause', () => {
    if (!localMode) return;
    updateNowPlaying();
    saveSession();
  });
  ui.phoneAudio.addEventListener('playing', () => {
    local.failures = 0;
    if (localMode) MusicPlayback.rememberPlay(local.recentPlays, local.trackId);
  });
  window.addEventListener('pagehide', saveSession);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    clearTimeout(slideshow.timer);
    slideshow.timer = null;
    for (const url of slideshow.urls) {
      if (!url) continue;
      try { URL.revokeObjectURL(url); } catch (err) {}
    }
  });
  ui.phoneAudio.addEventListener('ended', () => {
    if (localMode) localNext('ended');
  });
  ui.phoneAudio.addEventListener('error', () => {
    if (!localMode || !local.track) return;
    // Step over a missing or unplayable file, but not over a lost server.
    const skip = local.wantPlay && ui.connection.dataset.state === 'live' &&
      local.failures < 5 && localList().length > 1;
    toast('Could not play “' + local.track.title + '”.', true);
    if (skip) {
      local.failures++;
      localNext('manual');
      return;
    }
    local.wantPlay = false;
    updateNowPlaying();
  });

  if ('mediaSession' in navigator) {
    const actions = localMode ? {
      play: localPlay,
      pause: localPause,
      previoustrack: localPrevious,
      nexttrack: () => localNext('manual'),
      seekbackward: details => seekBy(-(details.seekOffset || 10)),
      seekforward: details => seekBy(details.seekOffset || 10),
      seekto: details => {
        if (details.seekTime !== undefined && details.seekTime !== null) seekTo(details.seekTime);
      }
    } : {
      play: () => sendControl('play'),
      pause: () => sendControl('pause'),
      previoustrack: () => sendControl('previous'),
      nexttrack: () => sendControl('next'),
      seekbackward: details => seekBy(-(details.seekOffset || 10)),
      seekforward: details => seekBy(details.seekOffset || 10),
      seekto: details => {
        if (details.seekTime !== undefined && details.seekTime !== null) seekTo(details.seekTime);
      }
    };
    for (const action of Object.keys(actions)) {
      try { navigator.mediaSession.setActionHandler(action, actions[action]); } catch (err) {}
    }
  }

  ui.appearanceToggle.addEventListener('click', openDrawer);
  ui.appearanceClose.addEventListener('click', closeDrawer);
  ui.drawerBackdrop.addEventListener('click', closeDrawer);

  ui.paletteGrid.addEventListener('click', event => {
    const button = event.target.closest('.palette-card');
    if (button) setPalette(Number(button.dataset.palette));
  });
  ui.vinylSegmented.addEventListener('click', event => {
    const button = event.target.closest('button[data-vinyl]');
    if (button) setVinylStyle(button.dataset.vinyl);
  });

  ui.shadeRange.addEventListener('input', () => {
    const percent = Number(ui.shadeRange.value);
    ui.shadeValue.textContent = percent + '%';
    setRangeFill(ui.shadeRange, percent);
    document.documentElement.style.setProperty('--veil', String(percent / 100));
    if (appearance) appearance = Object.assign({}, appearance, { shade: percent / 100 });
    clearTimeout(shadeTimer);
    shadeTimer = setTimeout(() => saveAppearance({ shade: percent / 100 }), 220);
  });

  ui.bgUpload.addEventListener('click', () => ui.bgInput.click());
  ui.bgInput.addEventListener('change', () => {
    const file = ui.bgInput.files && ui.bgInput.files[0];
    ui.bgInput.value = '';
    uploadImage('/api/appearance/background', file, 'Backdrop updated');
  });
  ui.bgClear.addEventListener('click', () => {
    clearImage('/api/appearance/background', 'Backdrop cleared');
  });
  ui.bgFolder.addEventListener('click', chooseSlideshowFolder);
  ui.bgFolderReconnect.addEventListener('click', reconnectSlideshow);
  ui.bgFolderClear.addEventListener('click', stopSlideshowFromButton);
  ui.bgFolderInput.addEventListener('change', () => onSlideshowFolderPicked(ui.bgFolderInput));
  ui.bgFilesInput.addEventListener('change', () => onSlideshowFilesPicked(ui.bgFilesInput));
  ui.slideshowInterval.addEventListener('input', () => setSlideshowInterval(ui.slideshowInterval.value, true));

  ui.coverUpload.addEventListener('click', () => {
    if (!currentTrack() || !currentTrack().id) {
      toast('Play a local track first.', true);
      return;
    }
    ui.coverInput.click();
  });
  ui.coverInput.addEventListener('change', () => {
    const file = ui.coverInput.files && ui.coverInput.files[0];
    ui.coverInput.value = '';
    const track = currentTrack();
    if (!track || !track.id) return;
    uploadImage('/api/appearance/cover?track=' + encodeURIComponent(track.id), file, 'Cover updated');
  });
  ui.coverClear.addEventListener('click', () => {
    const track = currentTrack();
    if (!track || !track.id) return;
    clearImage('/api/appearance/cover?track=' + encodeURIComponent(track.id), 'Cover reset');
  });

  ui.fallbackUpload.addEventListener('click', () => ui.fallbackInput.click());
  ui.fallbackInput.addEventListener('change', () => {
    const file = ui.fallbackInput.files && ui.fallbackInput.files[0];
    ui.fallbackInput.value = '';
    uploadImage('/api/appearance/cover', file, 'Fallback cover updated');
  });
  ui.fallbackClear.addEventListener('click', () => {
    clearImage('/api/appearance/cover', 'Fallback cover cleared');
  });

  document.addEventListener('keydown', event => {
    const tag = (event.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' ||
      event.target.isContentEditable;
    const onControl = !!event.target.closest('button, a, [role="option"]');

    if (event.key === '/' && !typing) {
      event.preventDefault();
      if (collapsed) toggleSidebar();
      ui.search.focus();
      ui.search.select();
      return;
    }
    if (event.key === 'Escape') {
      if (ui.shuffleModeMenu.matches(':popover-open') || ui.soundLine.matches(':popover-open')) return;
      if (!ui.popover.hidden) {
        closePopover();
        return;
      }
      if (!ui.phoneDialog.hidden) {
        closePhoneDialog();
        return;
      }
      if (document.activeElement === ui.search) {
        ui.search.value = '';
        renderQueue();
        ui.search.blur();
        return;
      }
      if (ui.appearanceDrawer.classList.contains('is-open')) {
        closeDrawer();
        return;
      }
      if (sourcePanel !== 'queue') {
        const inNav = !!(event.target.closest && event.target.closest('.source-nav'));
        closeSourcePanel(inNav);
        return;
      }
      closeDrawer();
      return;
    }
    if (typing || onControl) return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayback();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      seekBy(-5);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      seekBy(5);
    } else if (event.key.toLowerCase() === 'm') {
      toggleMute();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (localMode) updateProgress();
      else api('/api/state').then(setSnapshot).catch(() => {});
    }
  });
}

async function init() {
  let stored = null;
  try { stored = localStorage.getItem('mp-sidebar'); } catch (err) {}
  collapsed = stored === null ? window.innerWidth <= 860 : stored === '1';
  sourcePanel = 'queue';
  applySidebar();
  updateLibraryBar();
  loadSlideshowInterval();
  renderSourceOptions();
  renderSlideshowUi();
  if (localMode) setLocalVolume(storedLocalVolume(), false);
  if (!touchDevice) ui.phoneAudio.preload = 'metadata';
  updateDeviceUi();
  updateShuffleMenu();
  wireEvents();

  try {
    const data = await api('/api/appearance');
    applyAppearance(data);
  } catch (err) {
    toast('Could not load appearance settings.', true);
  }
  await loadQueue();
  await loadGenres();
  await loadPlaylists();
  if (view.source && !genreSource(view.source)) loadPlaylistView(view.source);
  connectEvents();
  restoreRememberedSlideshow().catch(err => console.error(err));
  setInterval(tick, 250);
}

init().catch(err => {
  console.error(err);
  toast('Could not start the web player.', true);
});
