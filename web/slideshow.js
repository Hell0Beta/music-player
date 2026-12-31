'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MusicSlideshow = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const INTERVAL_MIN = 2;
  const INTERVAL_MAX = 60;
  const INTERVAL_DEFAULT = 8;
  const DB_NAME = 'music-player-slideshow';
  const DB_STORE = 'folders';
  const DB_KEY = 'background-folder';
  const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp)$/i;
  const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;

  function clampInterval(value) {
    if (value === null || value === undefined || value === '') return INTERVAL_DEFAULT;
    const number = Number(value);
    if (!Number.isFinite(number)) return INTERVAL_DEFAULT;
    return Math.min(INTERVAL_MAX, Math.max(INTERVAL_MIN, Math.round(number)));
  }

  function isImageFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    if (type) return IMAGE_TYPES.test(type);
    return IMAGE_EXT.test(String(file.name || ''));
  }

  function imageFilesFrom(files) {
    const list = Array.from(files || []).filter(isImageFile);
    return list.sort((a, b) => {
      const left = String(a.webkitRelativePath || a.name || '');
      const right = String(b.webkitRelativePath || b.name || '');
      return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  function folderNameFrom(files) {
    for (const file of files || []) {
      const relative = String(file && file.webkitRelativePath || '');
      if (relative) return relative.split('/')[0] || '';
    }
    return '';
  }

  function isAbortError(error) {
    return !!error && (error.name === 'AbortError' || error.code === 20);
  }

  function idbRequest(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
    });
  }

  function openDb(idb) {
    return new Promise((resolve, reject) => {
      const request = idb.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(DB_STORE)) {
          request.result.createObjectStore(DB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB is unavailable'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
  }

  async function saveFolderHandle(handle, idb) {
    const factory = idb || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!factory) return false;
    const db = await openDb(factory);
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(handle, DB_KEY);
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Could not save folder'));
        tx.onabort = () => reject(tx.error || new Error('Could not save folder'));
      });
      return true;
    } finally {
      db.close();
    }
  }

  async function loadFolderHandle(idb) {
    const factory = idb || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!factory) return null;
    let db;
    try {
      db = await openDb(factory);
      const tx = db.transaction(DB_STORE, 'readonly');
      const value = await idbRequest(tx.objectStore(DB_STORE).get(DB_KEY));
      return value || null;
    } catch (err) {
      return null;
    } finally {
      if (db) db.close();
    }
  }

  async function clearFolderHandle(idb) {
    const factory = idb || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!factory) return;
    let db;
    try {
      db = await openDb(factory);
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(DB_KEY);
      await new Promise(resolve => {
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
      });
    } catch (err) {
    } finally {
      if (db) db.close();
    }
  }

  return {
    INTERVAL_MIN,
    INTERVAL_MAX,
    INTERVAL_DEFAULT,
    clampInterval,
    isImageFile,
    imageFilesFrom,
    folderNameFrom,
    isAbortError,
    saveFolderHandle,
    loadFolderHandle,
    clearFolderHandle
  };
}));
