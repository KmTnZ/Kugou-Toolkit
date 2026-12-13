import { APPLICATION_NAVIGATION } from "./core/navigation.js";
import { createLibraryStore } from "./core/library-store.js";
import { createSettingsStore } from "./core/settings-store.js";
import { parsePlaylistJson } from "./importers/playlist-json.js";
import { fetchKugouPlaylist, fetchKugouTrackDetails } from "./providers/kugou-playlist-client.js";
import { analyzePlaylists } from "./analysis/playlist-analysis.js";
import { createVennCircleLayout, createVennDiagramConfig, getVennRegionInfo } from "./analysis/venn-layout.js";
import { analyzeMusicStyles } from "./analysis/music-style-analysis.js";
import { exportPlaylist, exportAnalysis, createExportFilename } from "./exporters/playlist-export.js";
import { createTrackDetailDialog } from "./ui/track-detail-dialog.js";
import { renderTrackList } from "./ui/track-list.js";
import { createCreatorNetwork } from "./ui/creator-network.js";
import { fetchLyrics } from "./providers/lyrics-client.js";
import { fetchMusicBrainzTags } from "./providers/musicbrainz-client.js";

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
function writeHistory(layer = "page") {
  if (restoringHistory) return;
  const snapshot = { page: state.page, layer };
  history.pushState({ ...(history.state || {}), [HISTORY_MARKER]: snapshot }, "", location.href);
}
function restoreHistory(event) {
  const snapshot = event.state?.[HISTORY_MARKER];
  restoringHistory = true;
  const nextPage = snapshot?.page || "overview";
  if (dialog.isOpen()) dialog.close("history");
  if (snapshot?.layer === "track-list" && nextPage === state.page) {
    // Keep the existing playlist panel in place when returning from a track dialog.
    restoringHistory = false;
    return;
  }
  document.querySelectorAll(".track-list-panel").forEach((panel) => panel.remove());
  state.page = nextPage;
  render();
  restoringHistory = false;
}
window.addEventListener("popstate", restoreHistory);
history.replaceState({ ...(history.state || {}), [HISTORY_MARKER]: { page: state.page, layer: "page" } }, "", location.href);
const app = document.querySelector("#app");
const dialog = createTrackDetailDialog({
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
  loadTrackDetails: async (track) => fetchKugouTrackDetails(track)
});

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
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
  const glyph = { overview:"⌂", "playlist-analyzer":"↓", analysis:"◉", library:"▤", settings:"⚙" };
  return APPLICATION_NAVIGATION.map((item) => {
    if (item.id === "lyrics") return "";
    return '<button class="nav-item ' + (state.page === item.id ? "is-active" : "") + '" data-page="' + item.id + '" type="button" aria-label="' + item.label + '" title="' + item.label + '"><span class="nav-glyph">' + glyph[item.id] + '</span><span>' + item.label + '</span></button>';
  }).join("");
}
function empty(title, description) {
  return '<div class="empty-state"><span class="empty-symbol">♫</span><h3>' + title + '</h3><p>' + description + '</p></div>';
}
function playlistCard(item, index) {
  return '<article class="playlist-card"><span class="playlist-art art-' + (index % 4) + '">♫</span><div class="playlist-card-info"><strong>' + esc(item.name) + '</strong><span>' + playlistCountLabel(item) + ' · ' + esc(item.provider || "Imported") + '</span></div><span class="playlist-card-arrow">›</span></article>';
}
function overview() {
  const items = playlists();
  const tracks = items.reduce((sum, item) => sum + item.trackCount, 0);
  return '<section class="welcome-block"><div><p class="eyebrow">MUSIC TOOLS</p><h2>Useful tools for your playlists.</h2><p>Connect a Kugou playlist or import a file, compare collections, and explore the sounds behind your music.</p></div><button class="button button-primary" data-page="playlist-analyzer">Open Analyzer ↗</button></section>' +
    '<section class="stat-grid"><article class="stat-card"><span class="stat-label">Playlists available</span><strong>' + items.length + '</strong><span class="stat-foot">Imported and saved</span></article><article class="stat-card"><span class="stat-label">Track entries</span><strong>' + tracks + '</strong><span class="stat-foot">Order and duplicates preserved</span></article><article class="stat-card"><span class="stat-label">Saved locally</span><strong>' + library.list().length + '</strong><span class="stat-foot">Stored in this browser</span></article></section>' +
    '<section class="section-block"><div class="section-heading"><div><p class="eyebrow">TOOLS</p><h2>Explore your collection</h2></div></div><div class="tool-grid">' +
    tool("↓","purple","Music Import","Import playlists from Kugou links or JSON files.","playlist-analyzer") +
    tool("◉","orange","Analysis","Explore playlist relationships, styles, and creator connections.","analysis") +
'</div></section><section class="section-block"><div class="section-heading"><div><p class="eyebrow">RECENT</p><h2>Recently added playlists</h2></div><button class="text-link" data-page="library">View library →</button></div>' +
    (items.length ? '<div class="playlist-card-list">' + items.slice(-4).reverse().map(playlistCard).join("") + '</div>' : empty("No playlists yet","Connect a Kugou playlist or import a JSON file to begin.")) + '</section>';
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
    return layer;
