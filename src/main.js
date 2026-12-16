import { APPLICATION_NAVIGATION } from "./core/navigation.js";
import { createLibraryStore } from "./core/library-store.js";
import { createSettingsStore, DESIGN_THEMES } from "./core/settings-store.js";
import { createLocalAudioLibrary } from "./core/local-audio-library.js";
import { createAudioPlayer } from "./core/audio-player.js";
import { createMusicPlayerUI } from "./ui/music-player.js";
import { parsePlaylistJson } from "./importers/playlist-json.js";
import { fetchKugouPlaylist, fetchKugouTrackDetails } from "./providers/kugou-playlist-client.js";
import { analyzePlaylists } from "./analysis/playlist-analysis.js";
import { createVennCircleLayout, createVennDiagramConfig, getVennRegionInfo } from "./analysis/venn-layout.js";
import { analyzeMusicStyles } from "./analysis/music-style-analysis.js";
import { exportPlaylist, exportAnalysis, createExportFilename } from "./exporters/playlist-export.js";
import { createTrackDetailDialog } from "./ui/track-detail-dialog.js";
import { renderTrackList } from "./ui/track-list.js";
import { createCreatorNetwork } from "./ui/creator-network.js";
import { createMgdLocalBridge } from "./providers/mgd-local-bridge.js";
import { fetchLyrics } from "./providers/lyrics-client.js";
import { fetchMusicBrainzTags, fetchMusicBrainzDetails } from "./providers/musicbrainz-client.js";
import { searchKugouCatalog, fetchKugouAlbum, fetchKugouArtist, fetchKugouArtistAlbums, fetchKugouArtistSongs } from "./providers/kugou-catalog-client.js";
import { createLibraryWorkspace } from "./ui/library-workspace.js";
import { createMusicSearch } from "./ui/music-search.js";
import { createKugouApiService } from "./providers/kugou-api-service.js";

const settings = createSettingsStore(window.localStorage);
const temporaryLibraryStorage = new Map();
const libraryStorage = {
  getItem(key) { return settings.get().rememberLibrary ? window.localStorage.getItem(key) : temporaryLibraryStorage.get(key) ?? null; },
  setItem(key, value) { if (settings.get().rememberLibrary) window.localStorage.setItem(key, value); else temporaryLibraryStorage.set(key, value); }
};
const library = createLibraryStore(libraryStorage);
const state = { page: "overview", imported: [], selectedIds: [], analysisSelectedIds: [], analysisSelectionInitialized: false, analysisPlaylists: [], currentAnalysis: null, importing: false, importInput: "", importStatus: [] };
const HISTORY_MARKER = "__kugouToolkit";
let restoringHistory = false;
let libraryWorkspace = null;
let catalogWorkspace = null;
function writeHistory(layer = "page") {
  if (restoringHistory) return;
  const snapshot = {
    page: state.page,
    layer,
    catalogDepth: state.page === "search" ? (catalogWorkspace?.depth ?? 0) : 0
  };
  history.pushState({ ...(history.state || {}), [HISTORY_MARKER]: snapshot }, "", location.href);
}
function restoreHistory(event) {
  const snapshot = event.state?.[HISTORY_MARKER];
  restoringHistory = true;
  const nextPage = snapshot?.page || "overview";
  if (dialog.isOpen()) dialog.close("history");

  if (nextPage === "search" && state.page === "search" && catalogWorkspace) {
    const targetDepth = Number.isInteger(snapshot?.catalogDepth) ? snapshot.catalogDepth : 0;
    if (targetDepth < catalogWorkspace.depth) catalogWorkspace.handleHistoryDepth(targetDepth);
    // Preserve the search workspace when stepping back through artist/album pages
    // and through the track dialog's temporary history entries.
    restoringHistory = false;
    return;
  }
  if (snapshot?.layer === "track-list" && nextPage === state.page) {
    // Keep the existing playlist panel in place when returning from a track dialog.
    restoringHistory = false;
    return;
  }
  libraryWorkspace?.destroy();
  libraryWorkspace = null;
  catalogWorkspace?.destroy();
  catalogWorkspace = null;
  document.querySelectorAll(".track-list-panel").forEach((panel) => panel.remove());
  state.page = nextPage;
  render();
  restoringHistory = false;
}
window.addEventListener("popstate", restoreHistory);
history.replaceState({ ...(history.state || {}), [HISTORY_MARKER]: { page: state.page, layer: "page" } }, "", location.href);
const app = document.querySelector("#app");
const localAudioLibrary = createLocalAudioLibrary();
function configuredKugouApiService() {
  const baseUrl = settings.get().kugouApiBaseUrl.trim();
  return baseUrl ? createKugouApiService({ baseUrl }) : null;
}
async function searchMusicCatalog(query, type, pageNumber, requestOptions) {
  const service = configuredKugouApiService();
  return service
    ? service.search(query, type, pageNumber, requestOptions)
    : searchKugouCatalog(query, type, pageNumber, requestOptions);
}
const audioElement = new Audio();
const musicPlayer = createAudioPlayer({
  audio: audioElement,
  resolveSource: async (track) => {
    if (track?.localId) {
      const blob = await localAudioLibrary.getBlob(track.localId);
      if (!blob) throw new Error("This local audio file is no longer available.");
      return URL.createObjectURL(blob);
    }
    const directUrl = track?.audioUrl || track?.playUrl || track?.play_url || "";
    if (directUrl) return directUrl;
    const service = configuredKugouApiService();
    if (service) return service.resolvePlayUrl(track);
    if (track?.identifiers?.some((item) => item.provider === "kugou-hash")) {
      throw new Error("Connect a trusted self-hosted Kugou API service in Settings to play online tracks.");
    }
    return "";
  }
});
let musicPlayerUI = null;
let localAudioRecords = [];
const trackDownloadService = createMgdLocalBridge();
const dialog = createTrackDetailDialog({
  downloadService: trackDownloadService,
  onOpen: () => {
    if (history.state?.[HISTORY_MARKER]?.layer !== "track-list") writeHistory("track-list");
    writeHistory("track-dialog");
  },
  onClose: (reason) => {
    if (reason !== "history" && history.state?.[HISTORY_MARKER]?.layer === "track-dialog") history.back();
  },
  loadGenres: async (track) => {
    const known = [...track.genres, ...track.styleEvidence.map((item) => item.label)];
    if (known.length) return known;
    const tags = await fetchMusicBrainzTags(track);
    if (tags.length) return tags;
    throw new Error("No matching recording or community tags were found.");
  },
  loadLyrics: async (track) => fetchLyrics(track),
  loadTrackDetails: async (track) => fetchKugouTrackDetails(track),
  loadMoreInfo: async (track) => fetchMusicBrainzDetails(track),
  onOpenAlbum: (album) => openCatalogEntity("album", album),
  onOpenArtist: (artist) => openCatalogEntity("artist", artist),
  onAddToPlaylist: (track) => choosePlaylistForTrack(track),
  onPlayTrack: async (track) => {
    const played = await musicPlayer.playTrack(track);
    if (!played) notify(musicPlayer.getState().error || "Playback could not be started.", "error");
    else notify("Playing now.", "success");
  },
  onQueueTrack: (track) => {
    musicPlayer.addToQueue(track);
    notify("Added to the playback queue.", "success");
  }
});

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
}
function choosePlaylistForTrack(track) {
  const records = library.list();
  const overlay = document.createElement("div");
  overlay.className = "app-choice-overlay";
  const panel = document.createElement("section");
  panel.className = "app-choice-dialog";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "add-track-dialog-title");
  const heading = document.createElement("div");
  heading.className = "app-choice-heading";
  const title = document.createElement("h2");
  title.id = "add-track-dialog-title";
  title.textContent = "Add to playlist";
  const subtitle = document.createElement("p");
  subtitle.textContent = track.title + " · " + (track.artists || []).join(", ");
  heading.append(title, subtitle);
  const list = document.createElement("div");
  list.className = "app-choice-list";
  const close = () => overlay.remove();
  const add = (record) => {
    const result = library.addTrack(record.id, track);
    close();
    notify(result.duplicate ? "This song is already in that playlist." : "Song added to " + record.playlist.name + ".", result.duplicate ? "info" : "success");
    libraryWorkspace?.refresh();
  };
  if (records.length) {
    records.forEach((record) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "app-choice-item";
      const name = document.createElement("strong");
      name.textContent = record.playlist.name;
      const meta = document.createElement("small");
      meta.textContent = record.playlist.trackCount + " tracks";
      item.append(name, meta);
      item.addEventListener("click", () => add(record));
      list.append(item);
    });
  } else {
    const empty = document.createElement("p");
    empty.className = "app-choice-empty";
    empty.textContent = "You have no playlists yet. Create one to add this song.";
    list.append(empty);
  }
  const newPlaylist = document.createElement("div");
  newPlaylist.className = "app-choice-create";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 80;
  input.placeholder = "New playlist name";
  input.setAttribute("aria-label", "New playlist name");
  const create = document.createElement("button");
  create.type = "button";
  create.className = "button button-primary";
  create.textContent = "Create and add";
  create.addEventListener("click", () => {
    const name = input.value.trim();
    if (!name) { input.setCustomValidity("Enter a playlist name."); input.reportValidity(); return; }
    const record = library.create(name);
    add(record);
  });
  input.addEventListener("input", () => input.setCustomValidity(""));
  newPlaylist.append(input, create);
  const footer = document.createElement("footer");
  footer.className = "app-choice-footer";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button button-quiet";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", close);
  footer.append(cancel);
  panel.append(heading, list, newPlaylist, footer);
  overlay.append(panel);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
  document.body.append(overlay);
  (records.length ? list.querySelector("button") : input)?.focus();
}
function openCatalogEntity(type, item) {
  if (state.page !== "search") {
    state.page = "search";
    writeHistory("page");
    render();
  }
  if (type === "album") catalogWorkspace?.openAlbum(item);
  else catalogWorkspace?.openArtist(item);
}

function playlists() {
  const combined = state.imported.slice();
  const known = combined.map((playlist) => ({ playlist }));
  library.list().forEach((record) => {
    if (!isPlaylistInLibrary(record.playlist, known)) {
      combined.push(record.playlist);
      known.push(record);
    }
  });
  return combined;
}
function playlistCountLabel(playlist) {
  const loaded = Number(playlist.trackCount) || 0;
  const reported = Number(playlist.reportedTrackCount) || loaded;
  return reported > loaded ? loaded + " loaded / " + reported + " total" : loaded + " tracks";
}
function isPlaylistInLibrary(playlist, records = library.list()) {
  const firstTrackKey = (item) => {
    const track = item.tracks?.[0];
    if (!track) return "";
    return track.identifiers?.[0]?.id || track.title + "::" + (track.artists || []).join("|");
  };
  return records.some((record) => {
    const saved = record.playlist;
    if (playlist.sourceId && saved.sourceId) return playlist.sourceId === saved.sourceId;
    return saved.name === playlist.name &&
      saved.trackCount === playlist.trackCount &&
      firstTrackKey(saved) === firstTrackKey(playlist);
  });
}
function notify(message, type) {
  const toast = document.querySelector(".toast");
  if (!toast) return;
  toast.textContent = message;
  toast.dataset.type = type || "info";
  toast.classList.add("is-visible");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("is-visible"), 3000);
}
function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type: type || "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
function go(page) {
  if (!page || page === state.page) return;
  state.page = page;
  writeHistory("page");
  render();
}
function nav() {
  const glyph = { overview:"⌂", "playlist-analyzer":"↓", analysis:"◉", search:"⌕", library:"▤", settings:"⚙" };
  return APPLICATION_NAVIGATION.map((item) => {
    if (item.id === "lyrics") return "";
    return '<button class="nav-item ' + (state.page === item.id ? "is-active" : "") + '" data-page="' + item.id + '" type="button" aria-label="' + item.label + '" aria-current="' + (state.page === item.id ? "page" : "false") + '" title="' + item.label + '"><span class="nav-glyph" aria-hidden="true">' + glyph[item.id] + '</span><span>' + item.label + '</span></button>';
  }).join("");
}
function empty(title, description) {
  return '<div class="empty-state"><span class="empty-symbol">♫</span><h3>' + title + '</h3><p>' + description + '</p></div>';
}
function playlistCard(item, index) {
  return '<article class="playlist-card"><span class="playlist-art art-' + (index % 4) + '">♫</span><div class="playlist-card-info"><strong>' + esc(item.name) + '</strong><span>' + playlistCountLabel(item) + ' · ' + esc(item.provider || "Imported") + '</span></div><span class="playlist-card-arrow">›</span></article>';
}
function formatAudioBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + " B";
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
  if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + " MB";
  return (value / 1024 / 1024 / 1024).toFixed(2) + " GB";
}
function localAudioRow(record, index) {
  const artistLabel = (record.artists || []).join(", ") || "Unknown artist";
  const duration = Number(record.durationMs) > 0
    ? Math.floor(record.durationMs / 60000) + ":" + String(Math.floor(record.durationMs / 1000) % 60).padStart(2, "0")
    : formatAudioBytes(record.sizeBytes);
  return '<article class="local-audio-row">' +
    '<button class="local-audio-main" type="button" data-local-play="' + esc(record.id) + '">' +
      '<span class="local-audio-index">' + String(index + 1).padStart(2, "0") + '</span>' +
      '<span class="local-audio-copy"><strong>' + esc(record.title || record.fileName) + '</strong><small>' + esc(artistLabel) + ' · ' + esc(record.fileName) + '</small></span>' +
      '<span class="local-audio-duration">' + esc(duration) + '</span>' +
    '</button><button class="mini-button" type="button" data-local-queue="' + esc(record.id) + '" aria-label="Add to queue">＋</button>' +
    '<button class="icon-button" type="button" data-local-remove="' + esc(record.id) + '" aria-label="Remove local audio">×</button>' +
  '</article>';
}
async function refreshLocalAudioList() {
  const slot = document.querySelector("#local-audio-list");
  const count = document.querySelector("#local-audio-count");
  if (!slot) return;
  slot.innerHTML = '<p class="local-audio-empty">Loading your local music…</p>';
  try {
    localAudioRecords = await localAudioLibrary.list();
    if (count) count.textContent = String(localAudioRecords.length);
    const queueAllButton = document.querySelector("#local-audio-queue-all");
    const playAllButton = document.querySelector("#local-audio-play-all");
    if (queueAllButton) queueAllButton.disabled = !localAudioRecords.length;
    if (playAllButton) playAllButton.disabled = !localAudioRecords.length;
    slot.innerHTML = localAudioRecords.length
      ? localAudioRecords.map(localAudioRow).join("")
      : '<div class="local-audio-empty"><strong>Your local music shelf is empty.</strong><span>Import audio files from this device to build a private library.</span></div>';
  } catch (error) {
    localAudioRecords = [];
    if (count) count.textContent = "—";
    slot.innerHTML = '<div class="local-audio-empty"><strong>Local music storage is unavailable.</strong><span>' + esc(error.message) + '</span></div>';
  }
}
async function playLocalTrack(id) {
  const record = localAudioRecords.find((item) => item.id === id);
  if (!record) return;
  const played = await musicPlayer.playTrack({ ...record, id: record.id, localId: record.id, source: "local" });
  if (!played) notify(musicPlayer.getState().error || "This file could not be played.", "error");
}
function queueLocalTrack(id) {
  const record = localAudioRecords.find((item) => item.id === id);
  if (!record) return;
  musicPlayer.addToQueue({ ...record, id: record.id, localId: record.id, source: "local" });
  notify("Added to the playback queue.", "success");
}
function localAudioTrack(record) {
  return { ...record, id: record.id, localId: record.id, source: "local" };
}
function queueAllLocalAudio(playNow = false) {
  if (!localAudioRecords.length) return;
  if (playNow) musicPlayer.clearQueue();
  localAudioRecords.forEach((record) => musicPlayer.addToQueue(localAudioTrack(record)));
  if (playNow) void musicPlayer.playAt(0);
  notify(playNow ? "Playing your local music library." : "Local tracks added to the playback queue.", "success");
}
async function importLocalAudio(files) {
  const selected = [...(files || [])];
  if (!selected.length) return;
  try {
    const added = await localAudioLibrary.addFiles(selected);
    await refreshLocalAudioList();
    notify(added.length ? "Added " + added.length + " audio file(s) to your local library." : "No supported audio files were found.", added.length ? "success" : "info");
  } catch (error) {
    notify(error.message || "Could not import local audio.", "error");
  }
}
function overview() {
  const items = playlists();
  const tracks = items.reduce((sum, item) => sum + item.trackCount, 0);
  return '<section class="music-home-hero"><div class="music-home-copy"><p class="eyebrow">YOUR MUSIC SPACE</p><h2>All your music.<br><span>One listening space.</span></h2><p>Search the catalog, keep your playlists organized, and bring your own audio files into a private local library.</p><div class="music-home-actions"><button class="button button-primary" data-page="search">⌕ Search music</button><button class="button button-quiet" data-page="playlist-analyzer">Import playlists</button></div></div><div class="music-home-orbit" aria-hidden="true"><span class="orbit orbit-one"></span><span class="orbit orbit-two"></span><span class="orbit-disc">♫</span><span class="orbit-spark spark-one">✦</span><span class="orbit-spark spark-two">♪</span></div></section>' +
    '<section class="music-home-stats"><article><span>Local tracks</span><strong id="local-audio-count">' + localAudioRecords.length + '</strong><small>Stored on this device</small></article><article><span>Saved playlists</span><strong>' + library.list().length + '</strong><small>Your browser library</small></article><article><span>Imported tracks</span><strong>' + tracks + '</strong><small>Across ' + items.length + ' playlist(s)</small></article></section>' +
    '<section class="panel local-music-panel"><div class="panel-heading"><div><p class="eyebrow">ON THIS DEVICE</p><h3>Local music</h3><p>Audio files are stored in this browser only. They are not uploaded to a server.</p></div><div class="local-library-actions"><button class="button button-quiet" type="button" id="local-audio-queue-all" ' + (localAudioRecords.length ? "" : "disabled") + '>Add all to queue</button><button class="button button-primary" type="button" id="local-audio-play-all" ' + (localAudioRecords.length ? "" : "disabled") + '>Play all</button><label class="button button-quiet local-import-button">＋ Add audio files<input id="local-audio-files" type="file" accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus,.aiff,.ape,.wma" multiple hidden></label></div></div><div id="local-audio-list" class="local-audio-list"><p class="local-audio-empty">Loading your local music…</p></div></section>' +
    '<section class="section-block client-tools-block"><div class="section-heading"><div><p class="eyebrow">YOUR WORKSPACE</p><h2>Explore more</h2></div></div><div class="tool-grid">' +
      tool("⌕","purple","Music Search","Find songs, artists, and albums in the online catalog.","search") +
      tool("▤","blue","Your Library","Organize saved playlists and inspect their tracks.","library") +
      tool("↓","green","Playlist Import","Bring in supported playlists and JSON files.","playlist-analyzer") +
      tool("◉","orange","Collection Analysis","Explore playlist overlap, styles, and creator connections.","analysis") +
    '</div></section>';
}
function tool(icon, color, name, description, page) {
  return '<button class="tool-card" data-page="' + page + '"><span class="tool-icon ' + color + '">' + icon + '</span><strong>' + name + '</strong><span>' + description + '</span><b>Open tool ↗</b></button>';
}
function analyzer() {
  const items = playlists();
  const rows = items.map((item, index) => {
    const saved = isPlaylistInLibrary(item);
    return '<label class="selection-row"><span class="selection-art">♫</span><span class="selection-info"><strong>' + esc(item.name) + '</strong><small>' + playlistCountLabel(item) + ' · ' + esc(item.provider || "Imported") + (saved ? ' · In Library' : ' · Imported') + '</small></span><button type="button" class="mini-button" data-open-playlist="' + index + '">View</button>' + (!saved ? '<button type="button" class="mini-button" data-save-imported="' + index + '">Save</button>' : '') + '</label>';
  }).join("");
  return '<section class="intro-row"><div><p class="eyebrow">MUSIC IMPORT</p><h2>Bring your playlists together.</h2><p>Connect Kugou playlist links or import JSON files. Your imported playlists will be available in Analysis.</p></div></section>' +
    '<section class="panel import-panel"><div class="panel-heading"><div><h3>Import from Kugou</h3><p>Paste playlist links on separate lines, then select Connect.</p></div><span class="import-mark">↗</span></div><div class="url-import-row"><textarea id="playlist-url-input" rows="2" inputmode="url" autocomplete="url" placeholder="Paste a Kugou playlist link&#10;Add multiple links on separate lines" aria-label="Kugou playlist URLs">' + esc(state.importInput) + '</textarea><button class="button button-primary" id="connect-playlist" ' + (state.importing ? 'disabled data-loading="true"' : '') + '>' + (state.importing ? 'Connecting' : 'Connect') + '</button></div><p class="import-hint">Multiple links can be pasted on separate lines. Public playlist access is required.</p>' + (state.importStatus.length ? '<div class="import-status-list" aria-live="polite">' + state.importStatus.map((item) => '<div class="import-status-item" data-status="' + item.status + '"><span>' + esc(item.url) + '</span><strong>' + esc(item.message) + '</strong></div>').join('') + '</div>' : '') + '<div class="file-import-row"><label class="button button-quiet file-button">Import JSON files<input id="playlist-files" type="file" accept=".json,application/json" multiple hidden></label><span>Multiple files supported</span></div></section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Imported playlists</h3><p>' + items.length + ' playlist(s) available to analyze</p></div><button class="button button-quiet" id="clear-imports" ' + (state.imported.length ? '' : 'disabled') + '>Clear imported</button></div>' +
    (items.length ? '<div class="selection-list">' + rows + '</div>' : empty("No playlists yet","Connect a Kugou playlist or import one or more JSON files to begin.")) +
    '<div class="panel-actions"><span class="selection-hint">Playlist comparisons and collection diagrams are now in Analysis.</span><button class="button button-primary" data-page="analysis" ' + (items.length ? '' : 'disabled') + '>Open Analysis</button></div></section><div id="playlist-detail-slot"></div>';
}
function vennMarkup(result) {
  const config = createVennDiagramConfig(result);
  return '<section class="venn-section"><div class="section-heading"><div><h4>Playlist overlap</h4><p>Drag to pan · Wheel or pinch to zoom · Select a region to inspect its tracks</p></div></div>' +
    '<div class="venn-canvas-shell" data-venn-config="' + esc(JSON.stringify(config)) + '">' +
      '<div class="venn-canvas-viewport">' +
        '<canvas class="venn-canvas" aria-label="Interactive playlist overlap diagram. Select a region to highlight its tracks." role="img"></canvas>' +
        '<div class="venn-canvas-toolbar" role="toolbar" aria-label="Diagram controls">' +
          '<span class="venn-zoom-level" aria-live="polite">100%</span>' +
          '<button class="venn-icon-button" type="button" data-venn-reset aria-label="Reset view" title="Reset view"><span aria-hidden="true">↺</span></button>' +
          '<button class="venn-icon-button venn-view-button" type="button" data-venn-view hidden aria-label="View selected tracks" title="View selected tracks"><span aria-hidden="true">↗</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="venn-detail-panel" hidden></div>' +
    '</div><p class="venn-note"><span class="venn-empty-swatch" aria-hidden="true"></span>Hatched regions = 0 tracks. Geometric overlap does not always mean tracks exist in that exact combination.</p></section>';
}

function initVennCanvas(analysis) {
  const shell = document.querySelector(".venn-canvas-shell");
  if (!shell || !analysis) return;
  const canvas = shell.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const viewport = shell.querySelector(".venn-canvas-viewport");
  const resetButton = shell.querySelector("[data-venn-reset]");
  const viewButton = shell.querySelector("[data-venn-view]");
  const detail = shell.querySelector(".venn-detail-panel");
  const config = JSON.parse(shell.dataset.vennConfig);
  const ids = config.ids;
  const groups = config.groups;
  const names = config.names;
  const world = { w: 800, h: 600 };
  const circles = (() => {
    const subset = (member, container) => analysis.vennGroups
      .filter((group) => group.playlistIds.includes(member) && !group.playlistIds.includes(container))
      .reduce((sum, group) => sum + group.trackCount, 0) === 0;
    if (ids.length === 1) return [
      { id: ids[0], x: 400, y: 300, r: 190, name: names[0], color: "#9b86ff" }
    ];
    if (ids.length === 2 && subset(ids[0], ids[1])) return [
      { id: ids[0], x: 390, y: 300, r: 135, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 400, y: 300, r: 245, name: names[1], color: "#ffb779" }
    ];
    if (ids.length === 2 && subset(ids[1], ids[0])) return [
      { id: ids[0], x: 400, y: 300, r: 245, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 390, y: 300, r: 135, name: names[1], color: "#ffb779" }
    ];
    if (ids.length === 2) return [
      { id: ids[0], x: 310, y: 300, r: 205, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 490, y: 300, r: 205, name: names[1], color: "#ffb779" }
    ];
    if (ids.length === 3 && subset(ids[0], ids[1])) return [
      { id: ids[0], x: 305, y: 300, r: 145, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 390, y: 300, r: 250, name: names[1], color: "#ffb779" },
      { id: ids[2], x: 520, y: 300, r: 185, name: names[2], color: "#66d8c1" }
    ];
    if (ids.length === 3 && subset(ids[1], ids[0])) return [
      { id: ids[0], x: 390, y: 300, r: 250, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 305, y: 300, r: 145, name: names[1], color: "#ffb779" },
      { id: ids[2], x: 520, y: 300, r: 185, name: names[2], color: "#66d8c1" }
    ];
    if (ids.length === 3 && subset(ids[0], ids[2])) return [
      { id: ids[0], x: 400, y: 300, r: 145, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 300, y: 300, r: 185, name: names[1], color: "#ffb779" },
      { id: ids[2], x: 400, y: 300, r: 250, name: names[2], color: "#66d8c1" }
    ];
    if (ids.length >= 4) return createVennCircleLayout(ids, names);
    return [
      { id: ids[0], x: 300, y: 250, r: 205, name: names[0], color: "#9b86ff" },
      { id: ids[1], x: 500, y: 250, r: 205, name: names[1], color: "#ffb779" },
      { id: ids[2], x: 400, y: 390, r: 205, name: names[2], color: "#66d8c1" }
    ];
  })();

  let scale = 1;
  let fitScale = 1;
  let minScale = 0.5;
  let maxScale = 6;
  let tx = 0;
  let ty = 0;
  let selected = null;
  let highlightCanvas = null;
  let animation = null;
  let animationFrame = 0;
  let lastLabelPosition = null;
  const pointers = new Map();
  let gesture = null;

  const regionKey = (members) => members.slice().sort().join("|");
  const membershipAt = (x, y) => circles.filter((circle) =>
    (x - circle.x) ** 2 + (y - circle.y) ** 2 <= circle.r ** 2
  ).map((circle) => circle.id);
  const matchingGroup = (members) => groups.find((group) =>
    regionKey(group.playlistIds) === regionKey(members)
  );
  const regionInfoAt = (members) => getVennRegionInfo(members, groups);
  const screenToWorld = (x, y) => ({ x: (x - tx) / scale, y: (y - ty) / scale });
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  const clampPan = () => {
    const rect = viewport.getBoundingClientRect();
    const visible = 44;
    const contentWidth = world.w * scale;
    const contentHeight = world.h * scale;
    const minX = Math.min(visible - contentWidth, rect.width - visible - contentWidth);
    const maxX = Math.max(visible - contentWidth, rect.width - visible);
    const minY = Math.min(visible - contentHeight, rect.height - visible - contentHeight);
    const maxY = Math.max(visible - contentHeight, rect.height - visible);
    tx = clamp(tx, minX, maxX);
    ty = clamp(ty, minY, maxY);
  };

  const setZoom = (nextScale, anchorX, anchorY) => {
    const rect = viewport.getBoundingClientRect();
    const x = Number.isFinite(anchorX) ? anchorX : rect.width / 2;
    const y = Number.isFinite(anchorY) ? anchorY : rect.height / 2;
    const next = clamp(nextScale, minScale, maxScale);
    const ratio = next / scale;
    tx = x - (x - tx) * ratio;
    ty = y - (y - ty) * ratio;
    scale = next;
    clampPan();
    draw();
  };

  const buildHighlight = (members) => {
    const layer = document.createElement("canvas");
    layer.width = world.w;
    layer.height = world.h;
    const layerCtx = layer.getContext("2d");
    const image = layerCtx.createImageData(world.w, world.h);
    const wanted = regionKey(members);
    for (let y = 0; y < world.h; y++) {
      for (let x = 0; x < world.w; x++) {
        if (regionKey(membershipAt(x + 0.5, y + 0.5)) !== wanted) continue;
        const offset = (y * world.w + x) * 4;
        image.data[offset] = 190;
        image.data[offset + 1] = 177;
        image.data[offset + 2] = 255;
        image.data[offset + 3] = 118;
      }
    }
    layerCtx.putImageData(image, 0, 0);
    return layer;
  };

  // Pre-render empty membership combinations once; drawing and gestures only
  // composite this lightweight layer, avoiding per-frame pixel classification.
  const buildEmptyRegionsOverlay = () => {
    const layer = document.createElement("canvas");
    const factor = 2;
    layer.width = world.w / factor;
    layer.height = world.h / factor;
    const layerCtx = layer.getContext("2d");
    const image = layerCtx.createImageData(layer.width, layer.height);
    for (let y = 0; y < layer.height; y++) {
      for (let x = 0; x < layer.width; x++) {
        const wx = (x + 0.5) * factor;
        const wy = (y + 0.5) * factor;
        const members = membershipAt(wx, wy);
        if (!members.length || !regionInfoAt(members).isEmpty) continue;
        // Diagonal gray hatching marks empty geometric intersections.
        if ((x + y) % 9 < 2) {
          const offset = (y * layer.width + x) * 4;
          image.data[offset] = 150;
          image.data[offset + 1] = 157;
          image.data[offset + 2] = 174;
          image.data[offset + 3] = 118;
        }
      }
    }
    layerCtx.putImageData(image, 0, 0);
    return { canvas: layer };
  };
  const emptyRegionsOverlay = buildEmptyRegionsOverlay();

  const findVisibleLabelPosition = (members) => {
    const rect = viewport.getBoundingClientRect();
    const margin = 28;
    const center = { x: rect.width / 2, y: rect.height / 2 };
    const wanted = regionKey(members);
    let best = null;
    let bestScore = -Infinity;
    for (let sy = margin + 10; sy <= rect.height - margin - 10; sy += 7) {
      for (let sx = margin + 18; sx <= rect.width - margin - 18; sx += 7) {
        const point = screenToWorld(sx, sy);
        if (regionKey(membershipAt(point.x, point.y)) !== wanted) continue;
        const clearance = Math.min(...circles.map((circle) =>
          Math.abs(Math.hypot(point.x - circle.x, point.y - circle.y) - circle.r) * scale
        ));
        const centerPenalty = Math.hypot(sx - center.x, sy - center.y) * 0.055;
        const score = clearance - centerPenalty;
        if (score > bestScore) {
          bestScore = score;
          best = { x: sx, y: sy };
        }
      }
    }
    // A region label exists only while its exact membership region is visible.
    return best;

  };

  const findWorldLabelPosition = (members) => {
    let best = null;
    let bestClearance = -Infinity;
    for (let y = 35; y < world.h - 35; y += 4) {
      for (let x = 35; x < world.w - 35; x += 4) {
        if (regionKey(membershipAt(x, y)) !== regionKey(members)) continue;
        const clearance = Math.min(...circles.map((circle) =>
          Math.abs(Math.hypot(x - circle.x, y - circle.y) - circle.r)
        ));
        if (clearance > bestClearance) {
          bestClearance = clearance;
          best = { x, y };
        }
      }
    }
    return best || { x: 400, y: 300 };
  };

  const drawSetLabels = (rect, dpr) => {
    const occupied = [];
    ctx.font = "600 13px system-ui,sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    circles.forEach((circle) => {
      const candidates = [
        { x: circle.x, y: circle.y - circle.r - 22 },
        { x: circle.x + circle.r + 30, y: circle.y },
        { x: circle.x, y: circle.y + circle.r + 22 },
        { x: circle.x - circle.r - 30, y: circle.y }
      ];
      const width = ctx.measureText(circle.name).width + 14;
      const centerX = tx + circle.x * scale;
      const centerY = ty + circle.y * scale;
      const radius = circle.r * scale;
      // Do not keep a playlist label on-screen after its circle leaves the viewport.
      if (centerX + radius < 0 || centerX - radius > rect.width ||
          centerY + radius < 0 || centerY - radius > rect.height) return;
      let chosen = null;
      for (const point of candidates) {
        const x = tx + point.x * scale;
        const y = ty + point.y * scale;
        if (x < width / 2 + 8 || x > rect.width - width / 2 - 8 || y < 18 || y > rect.height - 18) continue;
        if (occupied.some((box) => Math.abs(box.x - x) < (box.w + width) / 2 && Math.abs(box.y - y) < 20)) continue;
        chosen = { x, y };
        break;
      }
      if (!chosen) return;
      occupied.push({ x: chosen.x, y: chosen.y, w: width });
      ctx.lineWidth = 4;
      ctx.strokeStyle = getComputedStyle(shell).getPropertyValue("--surface") || "#191b28";
      ctx.strokeText(circle.name, chosen.x, chosen.y);
      ctx.fillStyle = "#f4f3ff";
      ctx.fillText(circle.name, chosen.x, chosen.y);
    });
  };

  const draw = () => {
    if (!ctx) return;
    const rect = viewport.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    circles.forEach((circle) => {
      ctx.beginPath();
      ctx.arc(circle.x, circle.y, circle.r, 0, Math.PI * 2);
      ctx.fillStyle = circle.color;
      ctx.globalAlpha = 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    ctx.drawImage(emptyRegionsOverlay.canvas, 0, 0, world.w, world.h);
    if (selected && highlightCanvas) ctx.drawImage(highlightCanvas, 0, 0);
    circles.forEach((circle) => {
      ctx.beginPath();
      ctx.arc(circle.x, circle.y, circle.r, 0, Math.PI * 2);
      ctx.strokeStyle = circle.color;
      ctx.lineWidth = 2 / scale;
      ctx.stroke();
    });
    ctx.restore();

    drawSetLabels(rect, dpr);
    if (selected) {
      const target = findVisibleLabelPosition(selected.members);
      if (target) {
        const now = performance.now();
        const elapsed = animation ? Math.min(1, (now - animation.started) / 420) : 1;
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * elapsed);
        const from = animation?.from || target;
        const position = {
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased
        };
        lastLabelPosition = position;
        ctx.font = "700 16px system-ui,sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 5;
        ctx.strokeStyle = "rgba(18,20,32,.96)";
        ctx.strokeText(String(selected.group.trackCount), position.x, position.y);
        ctx.fillStyle = "#fff";
        ctx.fillText(String(selected.group.trackCount), position.x, position.y);
        if (elapsed < 1) animationFrame = requestAnimationFrame(draw);
        else animation = null;
      } else {
        lastLabelPosition = null;
        animation = null;
      }
    }
    shell.querySelector(".venn-zoom-level").textContent = Math.round(scale / fitScale * 100) + "%";
  };

  const resize = () => {
    const rect = viewport.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    fitScale = Math.min(rect.width / world.w, rect.height / world.h);
    minScale = fitScale * 0.5;
    maxScale = fitScale * 6;
    scale = fitScale;
    tx = (rect.width - world.w * scale) / 2;
    ty = (rect.height - world.h * scale) / 2;
    clampPan();
    draw();
  };

  const clearSelection = () => {
    selected = null;
    highlightCanvas = null;
    animation = null;
    lastLabelPosition = null;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    viewButton.hidden = true;
    detail.hidden = true;
    draw();
  };

  const selectAt = (x, y) => {
    const point = screenToWorld(x, y);
    const members = membershipAt(point.x, point.y);
    if (!members.length) {
      clearSelection();
      return;
    }
    const info = regionInfoAt(members);
    const group = matchingGroup(members) || { playlistIds: members, trackCount: 0 };
    if (selected && regionKey(selected.group.playlistIds) === regionKey(group.playlistIds)) {
      clearSelection();
      return;
    }
    if (animationFrame) cancelAnimationFrame(animationFrame);
    selected = { group, members, isEmpty: info.isEmpty, worldLabel: findWorldLabelPosition(members) };
    highlightCanvas = buildHighlight(members);
    animation = { from: { x, y }, started: performance.now() };
    lastLabelPosition = { x, y };
    viewButton.hidden = info.isEmpty;
    detail.hidden = !info.isEmpty;
    if (info.isEmpty) {
      detail.innerHTML = '<div class="panel-heading"><div><h4>Empty intersection</h4><p>' +
        esc(members.map((id) => names[ids.indexOf(id)] || id).join(" ∩ ")) +
        ' · 0 tracks</p></div><button class="icon-button" type="button" data-venn-close aria-label="Close details">×</button></div>' +
        '<p class="venn-empty-message">These circles overlap geometrically, but no tracks belong to this exact playlist combination.</p>';
      detail.querySelector("[data-venn-close]").addEventListener("click", () => { detail.hidden = true; });
    }
    draw();
  };

  const pointerPosition = (event) => {
    const rect = viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  viewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    const point = pointerPosition(event);
    setZoom(scale * Math.exp(-event.deltaY * 0.0012), point.x, point.y);
  }, { passive: false });

  viewport.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".venn-canvas-toolbar")) return;
    if (event.cancelable) event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      gesture = { x: event.clientX, y: event.clientY, tx, ty, moved: false };
    } else if (pointers.size === 2) {
      const points = [...pointers.values()];
      gesture = {
        pinch: true,
        distance: Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y),
        scale,
        tx,
        ty,
        center: { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 }
      };
    }
  });

  viewport.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    if (event.cancelable) event.preventDefault();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2 && gesture?.pinch) {
      const points = [...pointers.values()];
      const distance = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
      const center = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
      const rect = viewport.getBoundingClientRect();
      const current = { x: center.x - rect.left, y: center.y - rect.top };
      const initial = { x: gesture.center.x - rect.left, y: gesture.center.y - rect.top };
      const next = clamp(gesture.scale * distance / Math.max(1, gesture.distance), minScale, maxScale);
      const ratio = next / gesture.scale;
      tx = current.x - (initial.x - gesture.tx) * ratio;
      ty = current.y - (initial.y - gesture.ty) * ratio;
      scale = next;
      clampPan();
      draw();
    } else if (pointers.size === 1 && gesture && !gesture.pinch) {
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (Math.hypot(dx, dy) > 5) gesture.moved = true;
      tx = gesture.tx + dx;
      ty = gesture.ty + dy;
      clampPan();
      draw();
    }
  });

  const endPointer = (event) => {
    const wasTap = gesture && !gesture.moved && !gesture.pinch && pointers.size === 1;
    if (wasTap) {
      const point = pointerPosition(event);
      selectAt(point.x, point.y);
    }
    pointers.delete(event.pointerId);
    if (!pointers.size) gesture = null;
    else if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      gesture = { x: remaining.x, y: remaining.y, tx, ty, moved: true };
    }
  };
  viewport.addEventListener("pointerup", endPointer);
  viewport.addEventListener("pointercancel", endPointer);

  resetButton.addEventListener("click", resize);
  viewButton.addEventListener("click", () => {
    if (!selected) return;
    const chosen = regionKey(selected.group.playlistIds);
    const matched = analysis.vennGroups.filter((group) =>
      regionKey(group.playlistIds.filter((id) => ids.includes(id))) === chosen
    );
    const tracks = [...new Map(matched.flatMap((group) => group.tracks || []).map((track) => [
      track.identifiers?.[0]?.id || track.title + "::" + (track.artists || []).join("|"),
      track
    ])).values()];
    detail.hidden = false;
    detail.innerHTML = '<div class="panel-heading"><div><h4>Selected intersection</h4><p>' +
      esc(selected.members.map((id) => names[ids.indexOf(id)] || id).join(" ∩ ")) + " · " + tracks.length +
      ' tracks</p></div><button class="icon-button" type="button" data-venn-close aria-label="Close details">×</button></div>' +
      '<div class="venn-track-list" id="venn-track-list"></div>';
    if (tracks.length) {
      renderTrackList(detail.querySelector("#venn-track-list"), {
        name: "Selected intersection",
        provider: "kugou",
        sourceId: "venn-selection",
        tracks
      }, (track, trigger) => dialog.open(track, trigger));
    } else {
      detail.insertAdjacentHTML("beforeend", "<p>No track-level records are available for this intersection.</p>");
    }
    detail.querySelector("[data-venn-close]").addEventListener("click", () => { detail.hidden = true; });
  });

  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(viewport);
  else window.addEventListener("resize", resize);
  resize();
}
function analysisMarkup(result) {
  const pairs = result.pairwise.map((pair) => {
    const left = result.playlists.find((item) => item.id === pair.leftPlaylistId)?.name || pair.leftPlaylistId;
    const right = result.playlists.find((item) => item.id === pair.rightPlaylistId)?.name || pair.rightPlaylistId;
    return '<tr><td>' + esc(left) + ' / ' + esc(right) + '</td><td>' + pair.sharedTrackCount + '</td><td>' + (pair.trackSimilarity * 100).toFixed(1) + '%</td><td>' + pair.sharedArtistCount + '</td></tr>';
  }).join("");
  const venn = vennMarkup(result);
  const groups = result.vennGroups
    .map((group, index) => {
      const members = group.playlistIds.map((id) => result.playlists.find((item) => item.id === id)?.name || id);
      return '<section class="membership-group"><button class="membership-row" type="button" data-membership-index="' + index + '" aria-expanded="false" aria-controls="membership-tracks-' + index + '"><span class="membership-count">' + group.trackCount + ' track(s)</span><span class="membership-names">' + members.map(esc).join(" · ") + '</span><span class="membership-chevron" aria-hidden="true">⌄</span></button><div class="membership-tracks" id="membership-tracks-' + index + '" hidden></div></section>';
    }).join("");
  return '<section class="panel result-panel"><div class="panel-heading"><div><p class="eyebrow">ANALYSIS RESULT</p><h3>Playlist comparison</h3></div><div class="export-actions"><button class="button button-quiet" id="export-analysis-txt">Export TXT</button><button class="button button-quiet" id="export-analysis-json">Export JSON</button></div></div>' +
    '<div class="result-stats"><div><strong>' + result.totalUniqueTrackCount + '</strong><span>Unique tracks</span></div><div><strong>' + result.duplicateEntryCount + '</strong><span>Repeated entries</span></div><div><strong>' + result.pairwise.length + '</strong><span>Comparisons</span></div></div>' +
    venn + '<div class="table-wrap viewport-list-scroll"><table><thead><tr><th>Playlist pair</th><th>Shared tracks</th><th>Similarity</th><th>Shared artists</th></tr></thead><tbody>' + pairs + '</tbody></table></div><h4 class="subheading">Track membership</h4><div class="membership-list viewport-list-scroll">' + groups + '</div></section>';
}
function trackContributors(track) {
  return [...new Set([...(track.artists || []), ...(track.producers || [])].map((name) => String(name).trim()).filter(Boolean))];
}
function artistTrackCollection(playlistItems) {
  const map = new Map();
  playlistItems.forEach((playlist) => playlist.tracks.forEach((track) => {
    trackContributors(track).forEach((name) => {
      const key = name.toLocaleLowerCase("en");
      if (!map.has(key)) map.set(key, { name, tracks: [], keys: new Set() });
      const item = map.get(key);
      const identity = track.identifiers?.[0]?.id || track.title + "::" + (track.artists || []).join("|");
      if (!item.keys.has(identity)) { item.keys.add(identity); item.tracks.push(track); }
    });
  }));
  return [...map.values()];
}
function collaborationGraph(playlistItems) {
  const contributors = artistTrackCollection(playlistItems).sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,32);
  const edges = [];
  for(let i=0;i<contributors.length;i++) for(let j=i+1;j<contributors.length;j++) {
    const right = new Set(contributors[j].tracks.map((track)=>track.identifiers?.[0]?.id || track.title+"::"+(track.artists||[]).join("|")));
    const shared = contributors[i].tracks.filter((track)=>right.has(track.identifiers?.[0]?.id || track.title+"::"+(track.artists||[]).join("|"))).length;
    if(shared) edges.push({a:i,b:j,shared});
  }
  const degrees = contributors.map((_,index)=>edges.filter((edge)=>edge.a===index||edge.b===index).length);
  const groups = [];
  const visited = new Set();
  for (let start = 0; start < contributors.length; start++) {
    if (visited.has(start)) continue;
    const stack = [start], members = [];
    visited.add(start);
    while (stack.length) {
      const current = stack.pop();
      members.push(current);
      edges.forEach((edge) => {
        const next = edge.a === current ? edge.b : edge.b === current ? edge.a : -1;
        if (next >= 0 && !visited.has(next)) { visited.add(next); stack.push(next); }
      });
    }
    groups.push(members.sort((a,b)=>a-b));
  }
  groups.sort((a,b)=>b.length-a.length || a[0]-b[0]);
  const groupLabel = (index) => {
    let value = index + 1, label = "";
    while (value > 0) { value--; label = String.fromCharCode(65 + value % 26) + label; value = Math.floor(value / 26); }
    return label;
  };
  const graphData = {
    nodes: contributors.map((item,index)=>({name:item.name,trackCount:item.tracks.length,degree:degrees[index]})),
    edges,
    groups
  };
  const groupOptions = groups.map((members,index)=>'<option value="'+index+'">'+groupLabel(index)+' ('+members.length+')</option>').join("");
  return '<section class="panel collaboration-panel"><div class="panel-heading"><div><h3>Creator collaboration network</h3><p>Tap a node to focus its direct connections; drag nodes to rearrange the network.</p></div><span class="network-count">'+contributors.length+' creators · '+edges.length+' links</span></div><div class="creator-network-viewport" id="creator-network" data-network="'+esc(JSON.stringify(graphData))+'"><div class="network-toolbar"><select class="network-group-select" data-network-group aria-label="Choose connected group">'+groupOptions+'</select><button class="network-reset" type="button" data-network-reset>Reset</button><button class="network-reset" type="button" data-network-locate>Locate</button><span class="network-zoom-level">100%</span></div><canvas aria-label="Interactive creator collaboration network" role="img"></canvas></div></section>';
}
function analysisPage() {
  const items = playlists();
  const idFor = (item, index) => item.sourceId || "index-" + index;
  if (!state.analysisSelectionInitialized) { state.analysisSelectedIds = items.map(idFor); state.analysisSelectionInitialized = true; }
  state.analysisSelectedIds = state.analysisSelectedIds.filter((id) => items.some((item,index) => idFor(item,index) === id));
  const selected = items.filter((item,index) => state.analysisSelectedIds.includes(idFor(item,index)));
  state.analysisPlaylists = selected;
  const selector = items.map((item,index) => {
    const id = idFor(item,index);
    return '<label class="selection-row"><input type="checkbox" data-analysis-playlist="' + esc(id) + '" ' + (state.analysisSelectedIds.includes(id) ? 'checked' : '') + '><span class="selection-art">♫</span><span class="selection-info"><strong>' + esc(item.name) + '</strong><small>' + playlistCountLabel(item) + ' · ' + esc(item.provider || "Imported") + '</small></span></label>';
  }).join("");
  state.currentAnalysis = selected.length >= 2 ? analyzePlaylists(selected) : null;
  const styleResult = selected.length ? analyzeMusicStyles(selected) : null;
  const genres = styleResult ? styleResult.genreDistribution.map((genre) => '<div class="genre-row"><div class="genre-row-top"><strong>' + esc(genre.label) + '</strong><span>' + genre.trackCount + ' tracks · ' + (genre.share * 100).toFixed(1) + '%</span></div><div class="bar-track"><span style="width:' + Math.min(100, genre.share * 100) + '%"></span></div><small>' + esc(genre.classification) + ' · ' + esc(genre.sources.join(", ")) + '</small></div>').join("") : "";
  const creators = selected.length ? artistTrackCollection(selected) : [];
  const artists = creators.slice().sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,40).map((creator,index) => '<button class="artist-chip" type="button" data-creator-index="' + index + '"><strong>' + esc(creator.name) + '</strong><span>' + creator.tracks.length + ' tracks</span></button>').join("");
  const graph = selected.length ? collaborationGraph(selected) : "";
  return '<section class="intro-row"><div><p class="eyebrow">COLLECTION OVERVIEW</p><h2>Explore your music collection.</h2><p>Choose which playlists contribute to the analysis. Every result below uses exactly this selection.</p></div><button class="button button-primary" data-page="playlist-analyzer">Import music</button></section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Analysis scope</h3><p>' + selected.length + ' of ' + items.length + ' playlist(s) selected</p></div><div class="export-actions"><button class="button button-quiet" id="analysis-select-all">' + (items.length > 0 && selected.length === items.length ? 'Clear selection' : 'Select all') + '</button></div></div>' +
    (items.length ? '<div class="selection-list">' + selector + '</div>' : empty("No playlists available","Import playlists first, then return here to analyze your collection.")) + '</section>' +
    (selected.length ? '<section class="stat-grid"><article class="stat-card"><span class="stat-label">Playlists</span><strong>' + selected.length + '</strong></article><article class="stat-card"><span class="stat-label">Tracks analyzed</span><strong>' + styleResult.totalTracks + '</strong></article><article class="stat-card"><span class="stat-label">Distinct styles</span><strong>' + styleResult.listeningProfile.distinctGenreCount + '</strong></article></section>' : '') +
    (state.currentAnalysis ? analysisMarkup(state.currentAnalysis) : selected.length === 1 ? '<section class="panel"><p>Select at least two playlists to compare collection overlap and membership.</p></section>' : '') +
    (selected.length ? '<section class="panel"><div class="panel-heading"><div><h3>Genre distribution</h3><p>Based on imported tags and attributed style evidence</p></div></div><div class="genre-list viewport-list-scroll">' + (genres || empty("No genre metadata available","Imported tracks do not currently contain genre tags or sourced style evidence.")) + '</div></section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Artist &amp; producer overview</h3><p>Tap a credited creator to inspect their tracks</p></div></div><div class="artist-grid viewport-list-scroll">' + artists + '</div><div id="creator-track-slot"></div></section>' + graph : '');
}
function libraryPage() {
  return '<div id="library-workspace" class="library-workspace-root"></div>';
}
function searchPage() {
  return '<div id="music-search-root" class="music-search-root"></div>';
}
function settingsPage() {
  const current = settings.get();
  return '<section class="intro-row"><div><p class="eyebrow">PREFERENCES</p><h2>Set your tool preferences.</h2><p>These settings are stored locally in this browser.</p></div></section><section class="panel settings-panel">' +
    '<div class="setting-row setting-row-theme"><div><strong>Design theme</strong><p>Choose a visual language. Your selection is saved on this device.</p></div><div class="theme-picker" aria-label="Design theme">' + DESIGN_THEMES.map((item) => {
      const descriptions = {
        spotify: "Dark and music-focused",
        claude: "Warm and editorial",
        "material-you": "Tonal and expressive",
        apple: "Minimal and spacious",
        fluent: "Layered and familiar",
        "ant-design": "Precise and structured",
        minecraft: "Pixel-inspired and playful",
        "windows-98": "Classic desktop style",
        "windows-xp": "Luna-inspired interface"
      };
      return '<button class="theme-choice" type="button" data-design-choice="' + item.id + '" aria-pressed="' + (current.designTheme === item.id) + '"><span class="theme-choice-preview" data-theme-preview="' + item.id + '" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="theme-choice-copy"><strong>' + item.label + '</strong><small>' + descriptions[item.id] + '</small></span><span class="theme-choice-check" aria-hidden="true">✓</span></button>';
    }).join("") + '</div></div>' +
    '<div class="setting-row"><div><strong>Appearance</strong><p>Choose how the tools should look.</p></div><select id="setting-theme"><option value="system" ' + (current.theme==="system"?"selected":"") + '>System</option><option value="light" ' + (current.theme==="light"?"selected":"") + '>Light</option><option value="dark" ' + (current.theme==="dark"?"selected":"") + '>Dark</option></select></div>' +
    '<div class="setting-row"><div><strong>Compact layout</strong><p>Reduce spacing in lists and tables.</p></div><input id="setting-compact" type="checkbox" ' + (current.compactMode?"checked":"") + '></div>' +
    '<div class="setting-row"><div><strong>Remember Library</strong><p>Keep saved playlists in this browser.</p></div><input id="setting-remember" type="checkbox" ' + (current.rememberLibrary?"checked":"") + '></div>' +
    '<div class="setting-row"><div><strong>Network motion</strong><p>Choose how creator connections move.</p></div><select id="setting-network-motion"><option value="soft" '+ (current.networkMotionMode==="soft"?"selected":"") + '>Soft</option><option value="plastic" '+ (current.networkMotionMode==="plastic"?"selected":"") + '>Plastic</option></select></div>' +
    '<div class="setting-row setting-row-api"><div><strong>Kugou API service</strong><p>Connect a self-hosted KuGouMusicApi or KugouMusic.NET service for signed playback URLs and expanded catalogue access. Only connect a server you trust.</p></div><div class="api-service-controls"><input id="setting-kugou-api-url" type="url" autocomplete="url" placeholder="https://your-kugou-api.example" value="' + esc(current.kugouApiBaseUrl) + '"><div class="api-service-actions"><button class="button button-quiet" id="setting-save-api">Save service</button><button class="button button-primary" id="setting-check-api">Test connection</button></div><p id="setting-api-status" class="api-service-status" role="status" aria-live="polite">' + (current.kugouApiBaseUrl ? "Service configured. Test the connection to enable online playback." : "Not connected. Direct catalogue search remains available.") + '</p></div></div>' +
    '<div class="setting-row"><div><strong>Local data</strong><p>Remove saved playlists and restore default preferences.</p></div><button class="button button-danger" id="reset-data">Reset local data</button></div></section>';
}
function render() {
  musicPlayerUI?.destroy();
  musicPlayerUI = null;
  libraryWorkspace?.destroy();
  libraryWorkspace = null;
  catalogWorkspace?.destroy();
  catalogWorkspace = null;
  const page = state.page;
  document.documentElement.dataset.theme = settings.get().theme;
  document.documentElement.dataset.design = settings.get().designTheme;
  document.documentElement.classList.toggle("compact-mode", settings.get().compactMode);
  const title = APPLICATION_NAVIGATION.find((item) => item.id === page)?.label || "Discover";
  const content = ({ overview, "playlist-analyzer": analyzer, analysis: analysisPage, search: searchPage, library: libraryPage, settings: settingsPage })[page]();
  app.innerHTML = '<div class="app-shell"><a class="skip-link" href="#page-main">Skip to content</a><aside class="sidebar"><a class="brand" href="#overview"><span class="brand-mark">K</span><span>Kugou Music</span></a><p class="nav-caption">LISTEN</p><nav class="primary-nav">' + nav() + '</nav><div class="sidebar-bottom"><div class="sidebar-note"><span class="status-dot"></span><span>Private local library</span></div></div></aside><main class="main-area" id="page-main" tabindex="-1"><header class="topbar"><div><p class="topbar-kicker">KUGOU MUSIC CLIENT</p><h1>' + title + '</h1></div><button class="topbar-library" data-page="library" aria-label="Saved playlists" title="Saved playlists">▤ <span>' + library.list().length + '</span></button></header><div class="page-content">' + content + '</div></main><div id="music-player-dock"></div><div class="toast" role="status" aria-live="polite"></div><nav class="mobile-nav">' + nav() + '</nav></div>';
  app.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => go(button.dataset.page)));
  bindEvents();
  musicPlayerUI = createMusicPlayerUI(document.querySelector("#music-player-dock"), musicPlayer);
  if (page === "overview") void refreshLocalAudioList();
  if (page === "library") {
    libraryWorkspace = createLibraryWorkspace(document.querySelector("#library-workspace"), {
      library,
      searchSongs: (query, pageNumber) => searchMusicCatalog(query, "song", pageNumber),
      onTrackSelect: (track, trigger) => dialog.open(track, trigger)
    });
  }
  if (page === "search") {
    catalogWorkspace = createMusicSearch(document.querySelector("#music-search-root"), {
      searchCatalog: (query, type, pageNumber, requestOptions) => searchMusicCatalog(query, type, pageNumber, requestOptions),
      loadAlbum: (id, pageNumber) => fetchKugouAlbum(id, pageNumber),
      loadArtist: (id) => fetchKugouArtist(id),
      loadArtistAlbums: (id, pageNumber) => fetchKugouArtistAlbums(id, pageNumber),
      loadArtistSongs: (id, pageNumber) => fetchKugouArtistSongs(id, pageNumber),
      onTrackSelect: (track, trigger) => dialog.open(track, trigger),
      onPushHistory: () => writeHistory("catalog-entity")
    });
  }
  if(state.currentAnalysis)initVennCanvas(state.currentAnalysis);
}
function showTracks(playlist, slot) {
  if (!slot) return;
  writeHistory("track-list");
  slot.innerHTML = '<section class="panel track-list-panel"><div class="panel-heading"><div><p class="eyebrow">PLAYLIST CONTENTS</p><h3>' + esc(playlist.name) + '</h3><p>' + playlistCountLabel(playlist) + ' · Select a track to view its details</p></div><button class="icon-button" id="close-track-list" aria-label="Close track list">×</button></div><div id="track-list-rows" class="track-list-rows"></div><div class="track-list-actions"><button class="button button-primary" id="save-playlist">Save to Library</button><button class="button button-quiet" id="export-playlist">Export JSON</button></div></section>';
  renderTrackList(slot.querySelector("#track-list-rows"), playlist, (track, trigger) => dialog.open(track, trigger));
  slot.querySelector("#close-track-list").addEventListener("click", () => {
    slot.replaceChildren();
    if (!restoringHistory && history.state?.[HISTORY_MARKER]?.layer === "track-list") history.back();
  });
  slot.querySelector("#save-playlist").addEventListener("click", () => {
    const result = library.add(playlist);
    notify(result.duplicate ? "This playlist is already in your Library." : "Playlist saved to Library.", result.duplicate ? "info" : "success");
  });
  slot.querySelector("#export-playlist").addEventListener("click", () => download(createExportFilename(playlist.name,"json"),exportPlaylist(playlist,"json"),"application/json"));
}
async function importKugouUrls(raw) {
  const urls = [...new Set(String(raw || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean))];
  if (!urls.length) {
    notify("Paste a Kugou playlist link first.", "error");
    return;
  }
  if (state.importing) return;
  state.importing = true;
  state.importInput = String(raw || "");
  state.importStatus = urls.map((url) => ({ url, status: "waiting", message: "Waiting" }));
  render();

  for (let index = 0; index < urls.length; index += 1) {
    state.importStatus[index].status = "loading";
    state.importStatus[index].message = "Connecting";
    render();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    try {
      // Resolve each URL independently and publish it as soon as it succeeds.
      const playlist = await fetchKugouPlaylist(urls[index], {
        signal: controller.signal,
        timeoutMs: 20000
      });
      const duplicate = playlists().some((item) => item.sourceId && item.sourceId === playlist.sourceId);
      if (duplicate) {
        state.importStatus[index].status = "duplicate";
        state.importStatus[index].message = "Already in queue";
      } else {
        state.imported.push(playlist);
        state.importStatus[index].status = "success";
        state.importStatus[index].message = "Added · " + playlist.name;
      }
    } catch (error) {
      if (controller.signal.aborted) {
        state.importStatus[index].status = "timeout";
        state.importStatus[index].message = "Timeout · API did not respond within 20 seconds";
      } else {
        state.importStatus[index].status = "error";
        state.importStatus[index].message = error?.message || "Connection failed";
      }
    } finally {
      clearTimeout(timeoutId);
    }
    render();
  }

  const added = state.importStatus.filter((item) => item.status === "success").length;
  const failed = state.importStatus.filter((item) => item.status === "error" || item.status === "timeout").length;
  state.importing = false;
  state.importInput = state.importStatus
    .filter((item) => item.status === "error" || item.status === "timeout")
    .map((item) => item.url)
    .join("\n");
  render();
  if (added) notify(added + " playlist(s) added to the queue.", "success");
  if (failed) notify(failed + " playlist(s) could not be connected.", "error");
}
let activeCreatorNetwork = null;
let activeCreatorGroupIndex = -1;
function updateCreatorDetail(creatorIndex) {
  const saved = state.analysisPlaylists;
  const creator = artistTrackCollection(saved).sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,40)[creatorIndex];
  const slot = document.querySelector("#creator-track-slot");
  if (!creator || !slot) return;
  slot.innerHTML = '<div class="creator-detail"><div class="panel-heading"><div><h3>' + esc(creator.name) + '</h3><p>' + creator.tracks.length + ' credited tracks</p></div><button class="icon-button" id="close-creator-detail" aria-label="Close creator tracks">×</button></div><div id="creator-track-list"></div></div>';
  renderTrackList(slot.querySelector("#creator-track-list"), { name: creator.name, provider: "library", sourceId: "creator-" + creatorIndex, tracks: creator.tracks }, (track, trigger) => dialog.open(track, trigger));
  slot.querySelector("#close-creator-detail").addEventListener("click", () => slot.replaceChildren());
}
function bindEvents() {
  document.querySelectorAll("[data-design-choice]").forEach((button) => button.addEventListener("click", () => {
    const designTheme = button.dataset.designChoice;
    if (!DESIGN_THEMES.some((item) => item.id === designTheme) || designTheme === settings.get().designTheme) return;
    settings.update({ designTheme });
    render();
  }));
  activeCreatorNetwork?.destroy();
  activeCreatorNetwork = null;
  const networkRoot = document.querySelector("#creator-network");
  if (networkRoot) {
    let networkData = { nodes: [], edges: [], groups: [] };
    try { networkData = JSON.parse(networkRoot.dataset.network || "{}"); } catch {}
    const groupSelect = networkRoot.querySelector("[data-network-group]");
    const createGroupView = (groupIndex) => {
      if (groupIndex === activeCreatorGroupIndex && activeCreatorNetwork) return;
      activeCreatorNetwork?.destroy();
      activeCreatorNetwork = null;
      activeCreatorGroupIndex = groupIndex;
      const members = networkData.groups?.[groupIndex] || [];
      const localByGlobal = new Map(members.map((globalIndex,localIndex)=>[globalIndex,localIndex]));
      const nodes = members.map((globalIndex)=>networkData.nodes[globalIndex]);
      const edges = networkData.edges.filter((edge)=>localByGlobal.has(edge.a)&&localByGlobal.has(edge.b))
        .map((edge)=>({...edge,a:localByGlobal.get(edge.a),b:localByGlobal.get(edge.b)}));
      activeCreatorNetwork = createCreatorNetwork(networkRoot, {
        nodes, edges, motionMode: settings.get().networkMotionMode,
        onNodeClick: (localIndex) => {
          const globalIndex = members[localIndex];
          const slot = document.querySelector("#creator-track-slot");
          if (slot?.querySelector(".creator-detail")) updateCreatorDetail(globalIndex);
        }
      });
      activeCreatorNetwork.globalToLocal = localByGlobal;
    };
    createGroupView(Number(groupSelect?.value || 0));
    groupSelect?.addEventListener("change",()=>createGroupView(Number(groupSelect.value)));
    networkRoot.querySelector("[data-network-reset]")?.addEventListener("click", () => activeCreatorNetwork?.resetView());
    networkRoot.querySelector("[data-network-locate]")?.addEventListener("click", () => activeCreatorNetwork?.locateSelected());
  }
  const urlInput = document.querySelector("#playlist-url-input");
  const connectButton = document.querySelector("#connect-playlist");
  connectButton?.addEventListener("click", () => importKugouUrls(urlInput?.value));
  urlInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      importKugouUrls(urlInput.value);
    }
  });
  document.querySelector("#playlist-files")?.addEventListener("change", async (event) => {
    for (const file of [...event.target.files]) {
      try {
        const parsed = parsePlaylistJson(await file.text(), { fallbackName: file.name.replace(/\.json$/i,"") });
        const fresh = parsed.filter((playlist) => !state.imported.some((item) =>
          (playlist.sourceId && item.sourceId === playlist.sourceId) || (item.name === playlist.name && item.trackCount === playlist.trackCount)
        ));
        state.imported.push(...fresh);
        notify(fresh.length ? "Imported " + fresh.length + " playlist(s) from " + file.name : "This file contains playlists already in the queue.", fresh.length ? "success" : "info");
      } catch (error) { notify(file.name + ": " + error.message, "error"); }
    }
    render();
  });
  document.querySelector("#clear-imports")?.addEventListener("click", () => { state.imported=[]; render(); });
  document.querySelectorAll("[data-save-imported]").forEach((button) => button.addEventListener("click", () => { const item = playlists()[Number(button.dataset.saveImported)]; if (item) { const result = library.add(item, item.sourceId || undefined); notify(result.duplicate ? "Already in Library." : "Playlist saved to Library.", result.duplicate ? "info" : "success"); render(); } }));
  document.querySelectorAll("[data-analysis-playlist]").forEach((input) => input.addEventListener("change", () => {
    const id = input.dataset.analysisPlaylist;
    state.analysisSelectedIds = input.checked ? [...state.analysisSelectedIds, id] : state.analysisSelectedIds.filter((item) => item !== id);
    state.currentAnalysis = null;
    render();
  }));
  document.querySelector("#analysis-select-all")?.addEventListener("click", () => {
    const items = playlists();
    const ids = items.map((item, index) => item.sourceId || "index-" + index);
    const allSelected = ids.length > 0 && ids.every((id) => state.analysisSelectedIds.includes(id));
    state.analysisSelectedIds = allSelected ? [] : ids;
    render();
  });
  document.querySelector("#add-selected-library")?.addEventListener("click", () => {
    const selected = playlists().filter((item, index) => state.selectedIds.includes(item.sourceId || "index-" + index));
    const records = library.list();
    let added = 0;
    let skipped = 0;
    selected.forEach((item) => {
      if (isPlaylistInLibrary(item, records)) {
        skipped += 1;
        return;
      }
      const result = library.add(item, item.sourceId || undefined);
      if (result.added) {
        added += 1;
        records.push(result.record);
      } else {
        skipped += 1;
      }
    });
    notify(added ? added + " playlist(s) added to Library." + (skipped ? " " + skipped + " already saved." : "") : "Selected playlists are already in Library.", added ? "success" : "info");
    render();
  });
  document.querySelectorAll("[data-creator-index]").forEach((button)=>button.addEventListener("click",()=>{
    const creatorIndex = Number(button.dataset.creatorIndex);
    const networkRoot = document.querySelector("#creator-network");
    if (networkRoot) {
      const graph = JSON.parse(networkRoot.dataset.network || "{}");
      const groupIndex = (graph.groups || []).findIndex((members) => members.includes(creatorIndex));
      const selector = networkRoot.querySelector("[data-network-group]");
      if (groupIndex >= 0 && selector) {
        if (Number(selector.value) !== groupIndex) {
          selector.value = String(groupIndex);
          selector.dispatchEvent(new Event("change"));
        }
        const localIndex = graph.groups[groupIndex].indexOf(creatorIndex);
        activeCreatorNetwork?.selectNode(localIndex);
      }
    }
    updateCreatorDetail(creatorIndex);
  }));
  document.querySelectorAll("[data-open-playlist]").forEach((button)=>button.addEventListener("click",()=>showTracks(playlists()[Number(button.dataset.openPlaylist)],document.querySelector("#playlist-detail-slot"))));
  document.querySelectorAll("[data-membership-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.membershipIndex);
      const group = state.currentAnalysis?.vennGroups[index];
      const panel = document.querySelector("#membership-tracks-" + index);
      if (!group || !panel) return;
      const expanded = button.getAttribute("aria-expanded") === "true";
      button.setAttribute("aria-expanded", String(!expanded));
      panel.hidden = expanded;
      if (!expanded && !panel.dataset.rendered) {
        renderTrackList(panel, {
          name: "Tracks in this intersection",
          provider: "analysis",
          sourceId: "analysis-membership-" + index,
          tracks: group.tracks
        }, (track, trigger) => dialog.open(track, trigger));
        panel.dataset.rendered = "true";
      }
    });
  });
  document.querySelector("#export-analysis-txt")?.addEventListener("click",()=>download("playlist-analysis.txt",exportAnalysis(state.currentAnalysis,"txt")));
  document.querySelector("#export-analysis-json")?.addEventListener("click",()=>download("playlist-analysis.json",exportAnalysis(state.currentAnalysis,"json"),"application/json"));
  document.querySelector("#clear-library")?.addEventListener("click",()=>{if(confirm("Remove every saved playlist from this browser?")){library.clear();render();}});
  document.querySelectorAll("[data-library-remove]").forEach((button)=>button.addEventListener("click",()=>{library.remove(button.dataset.libraryRemove);render();notify("Playlist removed from Library.");}));
  document.querySelectorAll("[data-library-export]").forEach((button)=>button.addEventListener("click",()=>{
    const record=library.list().find((item)=>item.id===button.dataset.libraryExport);
    if(record)download(createExportFilename(record.playlist.name,"json"),exportPlaylist(record.playlist,"json"),"application/json");
  }));
  document.querySelectorAll("[data-library-view]").forEach((button)=>button.addEventListener("click",()=>{
    const record=library.list().find((item)=>item.id===button.dataset.libraryView);
    if(record)showTracks(record.playlist,document.querySelector("#library-track-slot"));
  }));
  const apiUrlInput = document.querySelector("#setting-kugou-api-url");
  const saveApiButton = document.querySelector("#setting-save-api");
  const checkApiButton = document.querySelector("#setting-check-api");
  const apiStatus = document.querySelector("#setting-api-status");
  const setApiStatus = (message, state = "info") => {
    if (!apiStatus) return;
    apiStatus.textContent = message;
    apiStatus.dataset.state = state;
  };
  saveApiButton?.addEventListener("click", () => {
    const baseUrl = apiUrlInput?.value.trim() || "";
    try {
      if (baseUrl) createKugouApiService({ baseUrl });
      settings.update({ kugouApiBaseUrl: baseUrl });
      setApiStatus(baseUrl
        ? "Service address saved. Select Test connection to verify that the API is reachable."
        : "Service address cleared. Direct catalogue search remains available.", "success");
      notify(baseUrl ? "Kugou API service address saved." : "Kugou API service address cleared.", "success");
    } catch (error) {
      setApiStatus(error.message || "The API service URL is invalid.", "error");
    }
  });
  checkApiButton?.addEventListener("click", async () => {
    const baseUrl = apiUrlInput?.value.trim() || "";
    if (!baseUrl) {
      setApiStatus("Enter your API service URL first.", "error");
      apiUrlInput?.focus();
      return;
    }
    let service;
    try {
      service = createKugouApiService({ baseUrl });
      settings.update({ kugouApiBaseUrl: baseUrl });
    } catch (error) {
      setApiStatus(error.message || "The API service URL is invalid.", "error");
      return;
    }
    if (checkApiButton) {
      checkApiButton.disabled = true;
      checkApiButton.textContent = "Testing…";
    }
    if (saveApiButton) saveApiButton.disabled = true;
    setApiStatus("Connecting to " + service.baseUrl + " …", "pending");
    try {
      await service.checkConnection();
      setApiStatus("Connected. The API hot-search endpoint responded successfully.", "success");
      notify("Kugou API service connected.", "success");
    } catch (error) {
      const detail = error?.message || String(error);
      const hint = /failed to fetch|networkerror|load failed/i.test(detail)
        ? " Check that the Termux server is running and that browser CORS access is allowed."
        : "";
      setApiStatus("Connection failed: " + detail + hint, "error");
      notify("Kugou API connection failed.", "error");
    } finally {
      if (checkApiButton) {
        checkApiButton.disabled = false;
        checkApiButton.textContent = "Test connection";
      }
      if (saveApiButton) saveApiButton.disabled = false;
    }
  });
  document.querySelector("#setting-design-theme")?.addEventListener("change",(event)=>{settings.update({designTheme:event.target.value});render();});
  document.querySelector("#setting-theme")?.addEventListener("change",(event)=>{settings.update({theme:event.target.value});render();});
  document.querySelector("#setting-compact")?.addEventListener("change",(event)=>{settings.update({compactMode:event.target.checked});render();});
  document.querySelector("#setting-network-motion")?.addEventListener("change",(event)=>{settings.update({networkMotionMode:event.target.value});activeCreatorNetwork?.setMotionMode(event.target.value);notify(event.target.value==="soft"?"Network motion set to Soft.":"Network motion set to Plastic.");});
  document.querySelector("#setting-remember")?.addEventListener("change",(event)=>{
    const key="kugou-toolkit-library-v1";
    if(event.target.checked){
      const temporary=temporaryLibraryStorage.get(key) ?? "[]";
      settings.update({rememberLibrary:true});
      window.localStorage.setItem(key,temporary);
      temporaryLibraryStorage.delete(key);
    }else{
      const saved=window.localStorage.getItem(key) ?? "[]";
      settings.update({rememberLibrary:false});
      temporaryLibraryStorage.set(key,saved);
      window.localStorage.removeItem(key);
    }
    notify(event.target.checked ? "Library persistence enabled." : "Library will only remain available for this session.");
  });
  document.querySelector("#reset-data")?.addEventListener("click",()=>{if(confirm("Reset all local playlists and preferences?")){library.clear();settings.reset();state.imported=[];state.selectedIds=[];state.analysisSelectedIds=[];state.analysisPlaylists=[];state.currentAnalysis=null;render();}});
  document.querySelector("#local-audio-queue-all")?.addEventListener("click", () => queueAllLocalAudio(false));
  document.querySelector("#local-audio-play-all")?.addEventListener("click", () => queueAllLocalAudio(true));
  document.querySelector("#local-audio-files")?.addEventListener("change", async (event) => {
    await importLocalAudio(event.target.files);
    event.target.value = "";
  });
  document.querySelectorAll("[data-local-play]").forEach((button) => button.addEventListener("click", () => void playLocalTrack(button.dataset.localPlay)));
  document.querySelectorAll("[data-local-queue]").forEach((button) => button.addEventListener("click", () => queueLocalTrack(button.dataset.localQueue)));
  document.querySelectorAll("[data-local-remove]").forEach((button) => button.addEventListener("click", async () => {
    const id = button.dataset.localRemove;
    await localAudioLibrary.remove(id);
    await refreshLocalAudioList();
    notify("Audio file removed from your local library.");
  }));

}
render();
