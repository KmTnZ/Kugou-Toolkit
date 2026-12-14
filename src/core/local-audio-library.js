const DB_NAME = "kugou-toolkit-local-audio";
const DB_VERSION = 1;
const STORE_NAME = "tracks";

const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "aiff", "ape", "wma"]);

export function parseAudioFilename(filename) {
  const original = String(filename ?? "").split(/[\\/]/).pop() || "Untitled audio";
  const clean = original.replace(/\\.[^.]+$/, "").replace(/[._]+/g, " ").trim() || "Untitled audio";
  const separator = clean.indexOf(" - ");
  if (separator > 0 && separator < clean.length - 3) {
    const artists = clean.slice(0, separator).split(/[,，、;&]+/).map((name) => name.trim()).filter(Boolean);
    return { title: clean.slice(separator + 3).trim(), artists };
  }
  return { title: clean, artists: [] };
}

function makeId(file) {
  const random = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  return ["local", file.size, file.lastModified || 0, random].join("-");
}

function openDatabase(indexedDBImpl) {
  return new Promise((resolve, reject) => {
    if (!indexedDBImpl) {
      reject(new Error("This browser does not support persistent local music storage."));
      return;
    }
    const request = indexedDBImpl.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("addedAt", "addedAt");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local music storage."));
    request.onblocked = () => reject(new Error("Local music storage is blocked by another browser tab."));
  });
}

export function createLocalAudioLibrary(options = {}) {
  const indexedDBImpl = options.indexedDBImpl ?? globalThis.indexedDB;
  let databasePromise = null;

  function database() {
    if (!databasePromise) databasePromise = openDatabase(indexedDBImpl);
    return databasePromise;
  }

  async function transaction(mode, operation) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      let result;
      try { result = operation(store); }
      catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error || new Error("Local music storage transaction failed."));
      tx.onabort = () => reject(tx.error || new Error("Local music storage transaction was aborted."));
    });
  }

  async function addFiles(files) {
    const accepted = [...(files || [])].filter((file) => {
      const extension = String(file.name || "").split(".").pop().toLowerCase();
      return String(file.type || "").startsWith("audio/") || AUDIO_EXTENSIONS.has(extension);
    });
    if (!accepted.length) return [];
    const addedAt = new Date().toISOString();
    const records = accepted.map((file) => {
      const parsed = parseAudioFilename(file.name);
      return {
        id: makeId(file),
        title: parsed.title,
        artists: parsed.artists,
        album: "",
        durationMs: null,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeBytes: Number(file.size) || 0,
        lastModified: Number(file.lastModified) || 0,
        addedAt,
        file
      };
    });
    await transaction("readwrite", (store) => records.forEach((record) => store.put(record)));
    return records.map(({ file, ...metadata }) => metadata);
  }

  async function list() {
    const records = await transaction("readonly", (store) => store.getAll());
    return (records || []).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)))
      .map(({ file, ...metadata }) => metadata);
  }

  async function getBlob(id) {
    const record = await transaction("readonly", (store) => store.get(String(id)));
    return record?.file || null;
  }

  async function remove(id) {
    await transaction("readwrite", (store) => store.delete(String(id)));
    return true;
  }

  async function clear() {
    await transaction("readwrite", (store) => store.clear());
  }

  async function count() {
    return Number(await transaction("readonly", (store) => store.count())) || 0;
  }

  return Object.freeze({ addFiles, list, getBlob, remove, clear, count });
}
