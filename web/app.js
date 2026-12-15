'use strict';

const VOLUME_MIN = -50;
const VOLUME_MAX = 6;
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
  coverUpload: $('coverUpload'),
  coverClear: $('coverClear'),
  coverInput: $('coverInput'),
  fallbackUpload: $('fallbackUpload'),
  fallbackClear: $('fallbackClear'),
  fallbackInput: $('fallbackInput'),
  vinylSegmented: $('vinylSegmented'),
  toast: $('toast'),
  liveDot: $('liveDot'),
  sourceSelect: $('sourceSelect'),
  sortSelect: $('sortSelect'),
  sortDir: $('sortDir'),
  playlistActions: $('playlistActions'),
  popover: $('playlistPopover'),
  popoverTitle: $('popoverTitle'),
  popoverList: $('popoverList'),
  popoverForm: $('popoverForm'),
  popoverName: $('popoverName')
};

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
let sidebarTimer = null;
let searchTimer = null;
let phoneErrorAt = 0;

let view = loadView();
let playlists = [];
let playlistView = null;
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
const localMode = touchDevice && !remotePhone;

const local = {
  track: null,
  trackId: '',
  index: -1,
  position: -1,
  wantPlay: false,
  pendingSeek: null,
  duration: 0,
  repeat: 'off',
  shuffle: false,
  volume: 100,
  lastVolume: 100,
  history: [],
  started: false,
  // Phone playback follows the list the track was picked from (queue or a
  // playlist), in the sort order shown at the time.
  source: '',
  list: null
};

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

function dbToPercent(db) {
  return Math.round(((clamp(db, VOLUME_MIN, VOLUME_MAX) - VOLUME_MIN) /
    (VOLUME_MAX - VOLUME_MIN)) * 100);
}

function percentToDb(percent) {
  return Math.round((VOLUME_MIN + (clamp(percent, 0, 100) / 100) *
    (VOLUME_MAX - VOLUME_MIN)) * 10) / 10;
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

function setLocalVolume(value, persist) {
  const percent = Math.round(clamp(value, 0, 100));
  local.volume = percent;
  if (percent > 0) local.lastVolume = percent;
  ui.phoneAudio.volume = percent / 100;
  ui.volume.value = String(percent);
  ui.volumeLabel.textContent = percent === 0 ? 'Muted' : percent + '%';
  ui.muteBtn.classList.toggle('is-muted', percent === 0);
  setRangeFill(ui.volume, percent);
  if (persist) {
    try { localStorage.setItem('mp-phone-volume', String(percent)); } catch (err) {}
  }
}

function updateQueueHint(connection) {
  const state = connection || ui.connection.dataset.state || 'live';
  if (remotePhone) {
    ui.queueHint.textContent = state === 'offline'
      ? 'Remote: PC offline'
      : state === 'connecting' || state === 'reconnecting'
        ? 'Remote: connecting to PC'
        : (snapshot ? 'Remote: controlling this PC' : 'Remote: waiting for PC');
    return;
  }
  ui.queueHint.textContent = state === 'offline'
    ? (localMode ? 'PC library offline' : 'cliamp is offline')
    : (localMode
      ? (localPlaying() ? 'Playing on this phone' : 'Tap a track to play on this phone')
      : 'Click a track to play');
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
  ui.volume.setAttribute('aria-label', 'PC volume');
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
      if (err && err.name === 'NotAllowedError') {
        local.wantPlay = false;
        if (Date.now() - phoneErrorAt > 10000) {
          phoneErrorAt = Date.now();
          toast('Tap play to start audio on this phone.', true);
        }
      } else if (Date.now() - phoneErrorAt > 10000) {
        phoneErrorAt = Date.now();
        local.wantPlay = false;
        toast('Phone audio could not play this track.', true);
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

function localPushHistory(index) {
  if (!local.shuffle || !Number.isInteger(index) || index < 0) return;
  if (local.history[local.history.length - 1] === index) return;
  local.history.push(index);
  if (local.history.length > 100) local.history.shift();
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
  if (position < 0) {
    setLocalTrack(tracks[0], true);
    return;
  }
  const next = MusicPlayback.nextIndex(position, tracks.length, {
    repeat: reason === 'ended' ? local.repeat : 'all',
    shuffle: local.shuffle,
    random: Math.random
  });
  if (next < 0 || !tracks[next]) {
    local.wantPlay = false;
    ui.phoneAudio.pause();
    updateNowPlaying();
    return;
  }
  localPushHistory(position);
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
    return;
  }
  const tracks = localList();
  if (!tracks.length) return;
  const position = localQueuePosition();
  const previous = MusicPlayback.previousIndex(position, tracks.length, {
    shuffle: local.shuffle,
    history: local.history
  });
  if (previous < 0 || !tracks[previous]) return;
  if (local.shuffle && local.history.length) local.history.pop();
  setLocalTrack(tracks[previous], true);
}

function localPlayTrack(track) {
  if (!track) return;
  if (local.source !== view.source) {
    local.history = [];
  } else if (local.shuffle) {
    localPushHistory(localQueuePosition());
  }
  local.source = view.source;
  local.list = viewTracks;
  setLocalTrack(track, true);
}

function syncLocalTrack() {
  if (!localMode || !queue.tracks.length) return;
  if (!local.source) {
    local.list = view.source ? sortTracks(queue.tracks, view.sort, view.dir) : null;
  }
  const tracks = localList();
  if (!local.track) {
    if (tracks.length) setLocalTrack(tracks[0], false);
    return;
  }
  const position = tracks.findIndex(track => track && track.id === local.trackId);
  if (position < 0) return;
  local.position = position;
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

function markSidebarSliding() {
  ui.shell.classList.add('is-sliding');
  clearTimeout(sidebarTimer);
  sidebarTimer = setTimeout(() => ui.shell.classList.remove('is-sliding'), 400);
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
  if (s.version) {
    ui.engineLabel.textContent = 'cliamp ' + s.version;
    ui.engineStatus.textContent = localMode
      ? 'This phone - local audio'
      : remotePhone
        ? 'This phone - PC remote'
        : 'cliamp ' + s.version + (s.mode ? ' - ' + s.mode : '');
  }
  updateQueueHint(connection);
  if (s.error) console.warn('cliamp:', s.error);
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
  if ((!localMode && !remotePhone) || !track || !track.title) {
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
  ui.trackAlbum.textContent = track.album || (localMode ? 'PC library' : 'cliamp queue');
  ui.labelInitial.textContent = initialOf(track.title);
  document.title = track.title && track.title !== 'Nothing playing'
    ? track.title + ' · music-player'
    : (localMode
      ? 'music-player · this phone'
      : (remotePhone ? 'music-player · PC remote' : 'music-player · cliamp'));

  const playing = localMode ? localPlaying() : !!(snapshot && snapshot.state === 'playing');
  ui.playerCard.classList.toggle('is-playing', !!playing);
  ui.liveDot.classList.toggle('is-live', !!playing);
  ui.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  ui.playBtn.setAttribute('title', playing ? 'Pause' : 'Play');

  const shuffle = localMode ? local.shuffle : !!(snapshot && snapshot.shuffle);
  ui.shuffleBtn.classList.toggle('is-active', shuffle);
  ui.shuffleBtn.setAttribute('aria-pressed', shuffle ? 'true' : 'false');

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
    if (localMode) {
      const percent = local.volume;
      ui.volume.value = String(percent);
      setRangeFill(ui.volume, percent);
      ui.volumeLabel.textContent = percent === 0 ? 'Muted' : percent + '%';
      ui.muteBtn.classList.toggle('is-muted', percent === 0);
    } else {
      const percent = snapshot && Number.isFinite(snapshot.volumePercent)
        ? snapshot.volumePercent
        : dbToPercent(snapshot ? snapshot.volumeDb : 0);
      ui.volume.value = String(percent);
      setRangeFill(ui.volume, percent);
      const db = percentToDb(percent);
      ui.volumeLabel.textContent = percent === 0
        ? 'Muted'
        : (db > 0 ? '+' : '') + db.toFixed(0) + ' dB';
      ui.muteBtn.classList.toggle('is-muted', percent === 0);
      if (percent > 0) lastVolumePercent = percent;
    }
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
}

function snippetDuration() {
  if (localMode) return localDuration();
  return snapshot && snapshot.duration ? Number(snapshot.duration) : 0;
}

function isActiveTrack(track) {
  if (!track) return false;
  if (localMode) {
    return !!local.trackId && local.source === view.source && track.id === local.trackId;
  }
  if (view.source) {
    const current = currentTrack();
    return !!(current && current.id && current.id === track.id);
  }
  return track.index === currentIndex();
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

function sourceTracks() {
  if (!view.source) return queue.tracks || [];
  return playlistView && playlistView.name === view.source ? playlistView.tracks : null;
}

function currentViewTracks() {
  const tracks = sourceTracks();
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
    ui.queueCount.textContent = view.source;
    showPlaceholder('Loading playlist…');
    return;
  }
  viewTracks = tracks;
  if (localMode && local.source === view.source && local.list !== tracks) {
    local.list = tracks;
    localQueuePosition();
  }
  filteredTracks = query ? tracks.filter(track => searchText(track).includes(query)) : tracks;

  const noun = n => n + (n === 1 ? ' song' : ' songs');
  const prefix = view.source ? view.source + ' · ' : '';
  ui.queueCount.textContent = prefix + (query
    ? filteredTracks.length + ' of ' + noun(tracks.length)
    : noun(tracks.length));

  if (!filteredTracks.length) {
    showPlaceholder(query
      ? 'No songs match "' + ui.search.value.trim() + '".'
      : view.source
        ? 'This playlist is empty. Use + on a song to add it.'
        : queue.truncated
          ? 'Showing the first ' + queue.tracks.length + ' songs.'
          : 'The queue is empty. Add music in cliamp.');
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
  sub.textContent = [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist';
  copy.append(title, sub);

  const state = document.createElement('span');
  state.className = 'track-state';

  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'track-action';
  const removing = !!(view.source && playlistView && !playlistView.readonly);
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
  ui.sortDir.setAttribute('aria-label', label);
  ui.sortDir.title = label;
  ui.sourceSelect.value = view.source;
  ui.search.setAttribute('aria-label', view.source ? 'Search playlist' : 'Search queue');
  ui.tracklist.setAttribute('aria-label', view.source ? 'Songs in ' + view.source : 'Songs in queue');
}

function setSort(sort) {
  if (!SORT_KEYS.includes(sort)) return;
  view.sort = sort;
  // Newest first is the useful default for dates; A→Z for text.
  view.dir = sort === 'added' ? 'desc' : 'asc';
  saveView();
  updateLibraryBar();
  ui.tracklist.scrollTop = 0;
  renderQueue();
}

function toggleSortDir() {
  view.dir = view.dir === 'desc' ? 'asc' : 'desc';
  saveView();
  updateLibraryBar();
  renderQueue();
}

function setSource(name) {
  const value = name || '';
  if (value === view.source && (value === '' || playlistView)) return;
  view.source = value;
  saveView();
  updateLibraryBar();
  ui.tracklist.scrollTop = 0;
  if (value) {
    if (!playlistView || playlistView.name !== value) playlistView = null;
    renderQueue();
    loadPlaylistView(value);
  } else {
    playlistView = null;
    renderQueue();
  }
}

function renderSourceOptions() {
  const options = [new Option('Queue', '')];
  for (const playlist of playlists) {
    options.push(new Option(playlist.name + ' (' + playlist.count + ')', playlist.name));
  }
  ui.sourceSelect.replaceChildren(...options);
  if (view.source && !playlists.some(p => p.name === view.source)) {
    setSource('');
    return;
  }
  ui.sourceSelect.value = view.source;
}

async function loadPlaylists() {
  try {
    const data = await api('/api/playlists');
    playlists = Array.isArray(data.playlists) ? data.playlists : [];
  } catch (err) {
    playlists = [];
  }
  renderSourceOptions();
}

async function loadPlaylistView(name) {
  try {
    const data = await api('/api/playlists/' + encodeURIComponent(name));
    if (view.source !== name) return;
    playlistView = {
      name,
      readonly: !!data.readonly,
      tracks: Array.isArray(data.tracks) ? data.tracks : []
    };
    dataVersion++;
    renderQueue();
    if (localMode) updateNowPlaying();
  } catch (err) {
    if (view.source !== name) return;
    toast(err.message, true);
    setSource('');
  }
}

/* ---------- playlists ---------- */

async function playTrack(track) {
  if (localMode) {
    localPlayTrack(track);
    return;
  }
  if (!view.source) {
    playIndex(track.index);
    return;
  }
  lastJumpAt = Date.now();
  try {
    const data = await api('/api/playlists/' + encodeURIComponent(view.source) + '/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ index: track.index })
    });
    if (data.state) setSnapshot(data.state);
  } catch (err) {
    toast(err.message, true);
  }
}

function editablePlaylists() {
  return playlists.filter(playlist => !playlist.readonly);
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
    if (existing.readonly) {
      toast('"' + existing.name + '" is managed by cliamp.', true);
      return;
    }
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
  if (!playlistView || playlistView.readonly) return;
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
    for (const playlist of editablePlaylists()) {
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
        setSource('');
      }));
      if (playlistView && !playlistView.readonly) {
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
  const anchor = popoverState.anchor;
  popoverState.mode = '';
  popoverState.track = null;
  popoverState.anchor = null;
  if (anchor && document.contains(anchor)) anchor.focus({ preventScroll: true });
}

function submitPopover(event) {
  event.preventDefault();
  const name = ui.popoverName.value.trim();
  if (!name) {
    ui.popoverName.focus();
    return;
  }
  if (/[\\/:*?"<>|]/.test(name) || name.startsWith('-') || name.startsWith('.')) {
    toast('Playlist names cannot contain / \\ : * ? " < > | or start with - or .', true);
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

  if (next.background) {
    if (ui.backdropImg.getAttribute('src') !== next.background) {
      ui.backdropImg.src = next.background;
    }
    ui.backdrop.classList.add('is-set');
  } else {
    ui.backdropImg.removeAttribute('src');
    ui.backdrop.classList.remove('is-set');
  }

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

/* ---------- PC playback order ----------
   cliamp advances through its own queue order. When the list here is shown
   in another order (sorted, reversed, or a playlist view), Next/Previous and
   automatic advances step through the shown order instead, by jumping cliamp
   to the right queue index. With cliamp's shuffle on, cliamp decides. */

let lastJumpAt = 0;

function shownOrderActive(state) {
  if (localMode || !state || state.shuffle) return false;
  return !!view.source || view.sort !== 'queue' || view.dir !== 'asc';
}

function shownPosition(track) {
  const list = viewTracks || [];
  if (!track || !list.length) return -1;
  if (!view.source && Number.isInteger(track.index)) {
    const byIndex = list.findIndex(t => t.index === track.index && (!track.id || t.id === track.id));
    if (byIndex >= 0) return byIndex;
  }
  return track.id ? list.findIndex(t => t.id === track.id) : -1;
}

// The neighbour of `track` in the shown list; null when the track is not in
// it, false when stepping past either end without wrapping.
function shownNeighbor(track, step, wrap) {
  const list = viewTracks || [];
  const pos = shownPosition(track);
  if (pos < 0) return null;
  let target = pos + step;
  if (target < 0 || target >= list.length) {
    if (!wrap) return false;
    target = (target + list.length) % list.length;
  }
  return list[target] || null;
}

function queueIndexFor(track) {
  if (!track) return -1;
  if (!view.source) return Number.isInteger(track.index) ? track.index : -1;
  const found = (queue.tracks || []).find(t => t.id === track.id);
  return found ? found.index : -1;
}

function remoteStep(step) {
  if (shownOrderActive(snapshot) && snapshot.track) {
    if (step < 0 && playbackPosition() > 3) {
      seekTo(0);
      return;
    }
    const index = queueIndexFor(shownNeighbor(snapshot.track, step, true));
    if (index >= 0) {
      lastJumpAt = Date.now();
      sendControl('playIndex', { index, ifRevision: snapshot.playlistRevision });
      return;
    }
  }
  sendControl(step > 0 ? 'next' : 'previous');
}

// Called before a new snapshot replaces `prev`: if cliamp just moved on by
// itself at the end of a song, steer it to the next song in the shown order.
function steerAutoAdvance(prev, next) {
  if (!shownOrderActive(next) || !prev.track || !next.track) return;
  if (!prev.track.id || !next.track.id || prev.track.id === next.track.id) return;
  if (prev.state !== 'playing' || Date.now() - lastJumpAt < 3000) return;
  const reached = positionBase + (performance.now() - positionAt) / 1000;
  if (!prev.duration || reached < prev.duration - 3) return;
  const target = shownNeighbor(prev.track, 1, next.repeat === 'all');
  if (target === null) return;
  if (target === false) {
    sendControl('stop', { expectTrack: next.track.id });
    return;
  }
  if (target.id === next.track.id) return;
  const index = queueIndexFor(target);
  if (index < 0) return;
  lastJumpAt = Date.now();
  sendControl('playIndex', { index, expectTrack: next.track.id });
}

function setSnapshot(next) {
  if (!next || typeof next !== 'object') return;
  const previousTotal = snapshot ? snapshot.total : null;
  if (snapshot && !localMode) steerAutoAdvance(snapshot, next);
  snapshot = next;
  if (!localMode) {
    positionBase = Number(next.position) || 0;
    positionAt = performance.now();
    if (next.duration && positionBase > next.duration) positionBase = next.duration;
  }
  updateNowPlaying();
  updateProgress();
  if (previousTotal === null || (next.total && next.total !== queue.total)) {
    loadQueue(true);
  }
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
    const data = await api('/api/queue' + (force ? '?refresh=1' : ''));
    queue = {
      tracks: Array.isArray(data.tracks) ? data.tracks : [],
      total: Number(data.total) || 0,
      index: Number(data.index) || 0,
      playlistRevision: Number(data.playlistRevision) || 0,
      truncated: !!data.truncated
    };
    dataVersion++;
    syncLocalTrack();
    renderQueue();
    if (snapshot || local.track) updateNowPlaying();
  } catch (err) {
    ui.queueCount.textContent = 'Queue unavailable';
    if (!ui.tracklist.querySelector('.track-row')) {
      const empty = document.createElement('div');
      empty.className = 'queue-placeholder';
      empty.textContent = localMode ? 'Waiting for the PC library…' : 'Waiting for cliamp…';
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
    const data = await api('/api/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (data.state) setSnapshot(data.state);
    return data;
  } catch (err) {
    toast(err.message, true);
    return null;
  }
}

function playIndex(index) {
  if (localMode) {
    localPlayTrack((queue.tracks || []).find(track => track.index === index));
    return;
  }
  lastJumpAt = Date.now();
  sendControl('playIndex', {
    index,
    ifRevision: snapshot ? snapshot.playlistRevision : undefined
  });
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

function cycleRepeat() {
  if (localMode) {
    const order = { off: 'all', all: 'one', one: 'off' };
    local.repeat = order[local.repeat] || 'off';
    updateNowPlaying();
    return;
  }
  if (!snapshot) return;
  const order = { off: 'all', all: 'one', one: 'off' };
  sendControl('repeat', { name: order[snapshot.repeat] || 'off' });
}

function toggleShuffle() {
  if (localMode) {
    local.shuffle = !local.shuffle;
    if (!local.shuffle) local.history = [];
    updateNowPlaying();
    return;
  }
  if (!snapshot) return;
  sendControl('shuffle', { value: !snapshot.shuffle });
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
    sendControl('volume', { value: VOLUME_MIN });
  } else {
    sendControl('volume', { value: percentToDb(lastVolumePercent || 75) });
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
  const db = percentToDb(percent);
  setRangeFill(ui.volume, percent);
  ui.volumeLabel.textContent = percent === 0
    ? 'Muted'
    : (db > 0 ? '+' : '') + db.toFixed(0) + ' dB';
  ui.muteBtn.classList.toggle('is-muted', percent === 0);
  if (percent > 0) lastVolumePercent = percent;
  volumeDragging = true;
  volumeQuietUntil = Date.now() + 800;
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => {
    sendControl('volume', { value: db });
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
  markSidebarSliding();
  applySidebar();
  try { localStorage.setItem('mp-sidebar', collapsed ? '1' : '0'); } catch (err) {}
}

function applySidebar() {
  ui.shell.classList.toggle('is-collapsed', collapsed);
  ui.sidebarToggle.setAttribute('aria-label', collapsed ? 'Expand queue' : 'Collapse queue');
  ui.sidebarToggle.setAttribute('title', collapsed ? 'Expand queue' : 'Collapse queue');
}

function connectEvents() {
  if (source) source.close();
  source = new EventSource('/api/events');
  source.addEventListener('state', event => {
    try { setSnapshot(JSON.parse(event.data)); } catch (err) {}
  });
  source.addEventListener('status', event => {
    try { setConnection(JSON.parse(event.data)); } catch (err) {}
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
    if (view.source && (data.changed === view.source)) loadPlaylistView(view.source);
  });
  source.addEventListener('queue-meta', event => {
    try {
      const data = JSON.parse(event.data);
      if (!queue.tracks.length && data && data.total !== undefined) loadQueue();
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

  ui.sourceSelect.addEventListener('change', () => setSource(ui.sourceSelect.value));
  ui.sortSelect.addEventListener('change', () => setSort(ui.sortSelect.value));
  ui.sortDir.addEventListener('click', toggleSortDir);
  ui.playlistActions.addEventListener('click', event => {
    event.stopPropagation();
    if (!ui.popover.hidden && popoverState.mode === 'manage') closePopover();
    else openPopover('manage', ui.playlistActions);
  });
  ui.popoverForm.addEventListener('submit', submitPopover);
  document.addEventListener('pointerdown', event => {
    if (!ui.popover.hidden && !ui.popover.contains(event.target) &&
      !(popoverState.anchor && popoverState.anchor.contains(event.target))) {
      closePopover();
    }
  });

  ui.playBtn.addEventListener('click', togglePlayback);
  ui.prevBtn.addEventListener('click', () => {
    if (localMode) localPrevious();
    else remoteStep(-1);
  });
  ui.nextBtn.addEventListener('click', () => {
    if (localMode) localNext('manual');
    else remoteStep(1);
  });
  ui.shuffleBtn.addEventListener('click', toggleShuffle);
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
    else sendControl('volume', { value: percentToDb(Number(ui.volume.value)) });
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
    local.wantPlay = true;
    updateNowPlaying();
  });
  ui.phoneAudio.addEventListener('pause', () => {
    if (!localMode) return;
    updateNowPlaying();
  });
  ui.phoneAudio.addEventListener('ended', () => {
    if (localMode) localNext('ended');
  });
  ui.phoneAudio.addEventListener('error', () => {
    if (!localMode || !local.track || Date.now() - phoneErrorAt < 10000) return;
    phoneErrorAt = Date.now();
    local.wantPlay = false;
    toast('Phone audio could not play this track.', true);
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
      previoustrack: () => remoteStep(-1),
      nexttrack: () => remoteStep(1),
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
      if (!ui.popover.hidden) {
        closePopover();
        return;
      }
      if (!ui.phoneDialog.hidden) {
        closePhoneDialog();
        return;
      }
      closeDrawer();
      if (document.activeElement === ui.search) {
        ui.search.value = '';
        renderQueue();
        ui.search.blur();
      }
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
      loadQueue(true);
      if (!localMode) api('/api/state').then(setSnapshot).catch(() => {});
    }
  });
}

async function init() {
  let stored = null;
  try { stored = localStorage.getItem('mp-sidebar'); } catch (err) {}
  collapsed = stored === null ? window.innerWidth <= 860 : stored === '1';
  applySidebar();
  updateLibraryBar();
  if (localMode) setLocalVolume(storedLocalVolume(), false);
  updateDeviceUi();
  wireEvents();

  try {
    const data = await api('/api/appearance');
    applyAppearance(data);
  } catch (err) {
    toast('Could not load appearance settings.', true);
  }
  await loadQueue();
  await loadPlaylists();
  if (view.source) loadPlaylistView(view.source);
  try {
    const health = await api('/api/health');
    if (health.engine) setConnection(health.engine);
  } catch (err) {}
  connectEvents();
  setInterval(tick, 250);
}

init().catch(err => {
  console.error(err);
  toast('Could not start the web player.', true);
});
