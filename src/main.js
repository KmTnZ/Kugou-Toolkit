import { APPLICATION_NAVIGATION } from "./core/navigation.js";
import { createLibraryStore } from "./core/library-store.js";
import { createSettingsStore } from "./core/settings-store.js";
import { parsePlaylistJson } from "./importers/playlist-json.js";
import { fetchKugouPlaylist, fetchKugouTrackDetails } from "./providers/kugou-playlist-client.js";
import { analyzePlaylists } from "./analysis/playlist-analysis.js";
import { analyzeMusicStyles } from "./analysis/music-style-analysis.js";
import { exportPlaylist, exportAnalysis, createExportFilename } from "./exporters/playlist-export.js";
import { createTrackDetailDialog } from "./ui/track-detail-dialog.js";
import { renderTrackList } from "./ui/track-list.js";
import { fetchLyrics } from "./providers/lyrics-client.js";
import { fetchMusicBrainzTags } from "./providers/musicbrainz-client.js";

const settings = createSettingsStore(window.localStorage);
const temporaryLibraryStorage = new Map();
const libraryStorage = {
  getItem(key) { return settings.get().rememberLibrary ? window.localStorage.getItem(key) : temporaryLibraryStorage.get(key) ?? null; },
  setItem(key, value) { if (settings.get().rememberLibrary) window.localStorage.setItem(key, value); else temporaryLibraryStorage.set(key, value); }
};
const library = createLibraryStore(libraryStorage);
const state = { page: "overview", imported: [], selectedIds: [], currentAnalysis: null, importing: false, importInput: "", importStatus: [] };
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
function playlists() { return state.imported.concat(library.list().map((record) => record.playlist)); }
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
  writeHistory("page");
  state.page = page;
  render();
}
function nav() {
  const glyph = { overview:"⌂", "playlist-analyzer":"≋", "music-style-analysis":"◉", library:"▤", settings:"⚙" };
  return APPLICATION_NAVIGATION.map((item) => {
    if (item.id === "lyrics") return "";
    return '<button class="nav-item ' + (state.page === item.id ? "is-active" : "") + '" data-page="' + item.id + '" type="button" aria-label="' + item.label + '" title="' + item.label + '"><span class="nav-glyph">' + glyph[item.id] + '</span><span>' + item.label + '</span></button>';
  }).join("");
}
function empty(title, description) {
  return '<div class="empty-state"><span class="empty-symbol">♫</span><h3>' + title + '</h3><p>' + description + '</p></div>';
}
function playlistCard(item, index) {
  return '<article class="playlist-card"><span class="playlist-art art-' + (index % 4) + '">♫</span><div class="playlist-card-info"><strong>' + esc(item.name) + '</strong><span>' + item.trackCount + ' tracks · ' + esc(item.provider || "Imported") + '</span></div><span class="playlist-card-arrow">›</span></article>';
}
function overview() {
  const items = playlists();
  const tracks = items.reduce((sum, item) => sum + item.trackCount, 0);
  return '<section class="welcome-block"><div><p class="eyebrow">MUSIC TOOLS</p><h2>Useful tools for your playlists.</h2><p>Connect a Kugou playlist or import a file, compare collections, and explore the sounds behind your music.</p></div><button class="button button-primary" data-page="playlist-analyzer">Open Analyzer ↗</button></section>' +
    '<section class="stat-grid"><article class="stat-card"><span class="stat-label">Playlists available</span><strong>' + items.length + '</strong><span class="stat-foot">Imported and saved</span></article><article class="stat-card"><span class="stat-label">Track entries</span><strong>' + tracks + '</strong><span class="stat-foot">Order and duplicates preserved</span></article><article class="stat-card"><span class="stat-label">Saved locally</span><strong>' + library.list().length + '</strong><span class="stat-foot">Stored in this browser</span></article></section>' +
    '<section class="section-block"><div class="section-heading"><div><p class="eyebrow">TOOLS</p><h2>Explore your collection</h2></div></div><div class="tool-grid">' +
    tool("≋","purple","Playlist Analyzer","Compare playlists, find overlaps, and export results.","playlist-analyzer") +
    tool("◉","orange","Music Style Analysis","Explore genre distribution and artist relationships.","music-style-analysis") +
'</div></section><section class="section-block"><div class="section-heading"><div><p class="eyebrow">RECENT</p><h2>Recently added playlists</h2></div><button class="text-link" data-page="library">View library →</button></div>' +
    (items.length ? '<div class="playlist-card-list">' + items.slice(-4).reverse().map(playlistCard).join("") + '</div>' : empty("No playlists yet","Connect a Kugou playlist or import a JSON file to begin.")) + '</section>';
}
function tool(icon, color, name, description, page) {
  return '<button class="tool-card" data-page="' + page + '"><span class="tool-icon ' + color + '">' + icon + '</span><strong>' + name + '</strong><span>' + description + '</span><b>Open tool ↗</b></button>';
}
function analyzer() {
  const items = playlists();
  const rows = items.map((item, index) => {
    const id = item.sourceId || "index-" + index;
    return '<label class="selection-row"><input type="checkbox" data-select-playlist="' + esc(id) + '" ' + (state.selectedIds.includes(id) ? "checked" : "") + '><span class="selection-art">♫</span><span class="selection-info"><strong>' + esc(item.name) + '</strong><small>' + item.trackCount + ' tracks · ' + esc(item.provider || "Imported") + '</small></span><button type="button" class="mini-button" data-open-playlist="' + index + '">View</button></label>';
  }).join("");
  return '<section class="intro-row"><div><p class="eyebrow">PLAYLIST ANALYZER</p><h2>Connect. Compare. Discover.</h2><p>Add Kugou playlist links or import JSON files. Every source is added to the queue automatically.</p></div></section>' +
    '<section class="panel import-panel"><div class="panel-heading"><div><h3>Connect a playlist</h3><p>Paste one or more Kugou playlist links. Press Enter or paste to add.</p></div><span class="import-mark">↗</span></div><div class="url-import-row"><textarea id="playlist-url-input" rows="2" inputmode="url" autocomplete="url" placeholder="Paste a Kugou playlist link&#10;Add multiple links on separate lines" aria-label="Kugou playlist URLs">' + esc(state.importInput) + '</textarea><button class="button button-primary" id="connect-playlist" ' + (state.importing ? 'disabled data-loading="true"' : '') + '>' + (state.importing ? 'Connecting' : 'Connect') + '</button></div><p class="import-hint">Multiple links can be pasted on separate lines. Public playlist access is required.</p>' + (state.importStatus.length ? '<div class="import-status-list" aria-live="polite">' + state.importStatus.map((item) => '<div class="import-status-item" data-status="' + item.status + '"><span>' + esc(item.url) + '</span><strong>' + esc(item.message) + '</strong></div>').join('') + '</div>' : '') + '<div class="file-import-row"><label class="button button-quiet file-button">Import JSON files<input id="playlist-files" type="file" accept=".json,application/json" multiple hidden></label><span>Multiple files supported</span></div></section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Playlist queue</h3><p>' + items.length + ' playlist(s) available for analysis</p></div><button class="button button-quiet" id="clear-imports">Clear imported</button></div>' +
    (items.length ? '<div class="selection-list">' + rows + '</div>' : empty("Your queue is empty","Connect a Kugou playlist or import one or more JSON files to start.")) +
    '<div class="panel-actions"><span class="selection-hint">Select at least two playlists to compare.</span><button class="button button-primary" id="run-analysis" ' + (state.selectedIds.length < 2 ? "disabled" : "") + '>Analyze selected playlists</button></div></section>' +
    '<div id="playlist-detail-slot"></div><div id="analysis-result-slot">' + (state.currentAnalysis ? analysisMarkup(state.currentAnalysis) : "") + '</div>';
}
function vennMarkup(result) {
  const names = result.playlists.map((item) => item.name);
  const ids = result.playlists.map((item) => item.id);
  const counts = new Map();
  for (const group of result.vennGroups) {
    const key = group.playlistIds.slice().sort().join("|");
    counts.set(key, group.trackCount);
  }
  const countFor = (members) => counts.get(members.slice().sort().join("|")) || 0;
  const diagramCountFor = (members) => {
    if (ids.length <= 3) return countFor(members);
    const target = members.slice().sort().join("|");
    return result.vennGroups.reduce((sum, group) => {
      const visibleMembers = group.playlistIds.filter((id) => ids.slice(0, 3).includes(id)).sort().join("|");
      return sum + (visibleMembers === target ? group.trackCount : 0);
    }, 0);
  };
  const total = result.totalUniqueTrackCount;
  const label = (value) => esc(value);
  const region = (members, x, y, color = "currentColor") =>
    '<text x="' + x + '" y="' + y + '" text-anchor="middle" class="venn-count" fill="' + color + '">' + diagramCountFor(members) + '</text>';

  if (ids.length === 2) {
    const [a, b] = ids;
    const aOnly = countFor([a]), bOnly = countFor([b]), shared = countFor([a,b]);
    const aInsideB = aOnly === 0 && shared > 0;
    const bInsideA = bOnly === 0 && shared > 0;
    let graphic = "";
    if (aInsideB || bInsideA) {
      const outer = aInsideB ? b : a;
      const inner = aInsideB ? a : b;
      const outerName = aInsideB ? names[1] : names[0];
      const innerName = aInsideB ? names[0] : names[1];
      graphic = '<svg viewBox="0 0 520 260" role="img" aria-label="Nested set diagram"><circle class="venn-circle venn-b" cx="260" cy="130" r="105"/><circle class="venn-circle venn-a" cx="260" cy="130" r="57"/><text class="venn-set-label" x="260" y="42" text-anchor="middle">' + label(outerName) + '</text><text class="venn-set-label" x="260" y="126" text-anchor="middle">' + label(innerName) + '</text>' + region([inner,outer],260,151) + region([outer],260,225) + '</svg>';
    } else if (shared === 0) {
      graphic = '<svg viewBox="0 0 520 250" role="img" aria-label="Disjoint sets"><circle class="venn-circle venn-a" cx="145" cy="130" r="78"/><circle class="venn-circle venn-b" cx="375" cy="130" r="78"/><text class="venn-set-label" x="145" y="30" text-anchor="middle">' + label(names[0]) + '</text><text class="venn-set-label" x="375" y="30" text-anchor="middle">' + label(names[1]) + '</text>' + region([a],145,135) + region([b],375,135) + '</svg>';
    } else {
      graphic = '<svg viewBox="0 0 520 250" role="img" aria-label="Two-set Venn diagram"><circle class="venn-circle venn-a" cx="190" cy="122" r="88"/><circle class="venn-circle venn-b" cx="330" cy="122" r="88"/><text class="venn-set-label" x="145" y="24" text-anchor="middle">' + label(names[0]) + '</text><text class="venn-set-label" x="375" y="24" text-anchor="middle">' + label(names[1]) + '</text>' + region([a],150,127) + region([a,b],260,127) + region([b],370,127) + '</svg>';
    }
    return '<section class="venn-section"><div class="section-heading"><div><h4>Playlist overlap</h4><p>Exact track membership across both playlists</p></div></div><div class="venn-visual">' + graphic + '</div><div class="venn-legend"><span><i class="venn-dot venn-left"></i>' + label(names[0]) + '</span><span><i class="venn-dot venn-right"></i>' + label(names[1]) + '</span></div></section>';
  }

  let threeSetOverview = "";
  if (ids.length >= 3) {
    const [a,b,c] = ids;
    const outside = (member, container) => result.vennGroups
      .filter((group) => group.playlistIds.includes(member) && !group.playlistIds.includes(container))
      .reduce((sum, group) => sum + group.trackCount, 0);
    const aInsideB = outside(a,b) === 0;
    const bInsideA = outside(b,a) === 0;
    const aInsideC = outside(a,c) === 0;
    const cInsideA = outside(c,a) === 0;
    let graphic = "";
    let subtitle = "Three-set overview · exact counts by membership";
    if (ids.length === 3 && aInsideB) {
      subtitle = label(names[0]) + " is contained in " + label(names[1]);
      graphic = '<svg viewBox="0 0 520 330" role="img" aria-label="Nested set diagram showing ' + label(names[0]) + ' contained in ' + label(names[1]) + '"><circle class="venn-circle venn-b" cx="235" cy="153" r="125"/><circle class="venn-circle venn-a" cx="195" cy="153" r="77"/><circle class="venn-circle venn-c" cx="300" cy="153" r="91"/><text class="venn-set-label" x="150" y="18" text-anchor="middle">' + label(names[1]) + '</text><text class="venn-set-label" x="365" y="18" text-anchor="middle">' + label(names[2]) + '</text><text class="venn-set-label" x="195" y="153" text-anchor="middle">' + label(names[0]) + '</text>' + region([a],155,157) + region([a,b],180,192) + region([a,c],210,210) + region([a,b,c],215,164) + region([b],235,286) + region([b,c],350,245) + region([c],425,155) + '</svg>';
    } else if (ids.length === 3 && bInsideA) {
      subtitle = label(names[1]) + " is contained in " + label(names[0]);
      graphic = '<svg viewBox="0 0 520 330" role="img" aria-label="Nested set diagram"><circle class="venn-circle venn-a" cx="235" cy="153" r="125"/><circle class="venn-circle venn-b" cx="195" cy="153" r="77"/><circle class="venn-circle venn-c" cx="300" cy="153" r="91"/><text class="venn-set-label" x="150" y="18" text-anchor="middle">' + label(names[0]) + '</text><text class="venn-set-label" x="365" y="18" text-anchor="middle">' + label(names[2]) + '</text><text class="venn-set-label" x="195" y="153" text-anchor="middle">' + label(names[1]) + '</text>' + region([a],235,286) + region([b],155,157) + region([a,b],180,192) + region([b,c],210,210) + region([a,c],350,245) + region([a,b,c],215,164) + region([c],425,155) + '</svg>';
    } else if (ids.length === 3 && aInsideC) {
      subtitle = label(names[0]) + " is contained in " + label(names[2]);
      graphic = '<svg viewBox="0 0 520 330" role="img" aria-label="Nested set diagram"><circle class="venn-circle venn-c" cx="260" cy="153" r="125"/><circle class="venn-circle venn-a" cx="260" cy="153" r="77"/><circle class="venn-circle venn-b" cx="340" cy="153" r="91"/><text class="venn-set-label" x="260" y="18" text-anchor="middle">' + label(names[2]) + '</text><text class="venn-set-label" x="430" y="18" text-anchor="middle">' + label(names[1]) + '</text><text class="venn-set-label" x="260" y="153" text-anchor="middle">' + label(names[0]) + '</text>' + region([a],230,157) + region([a,c],260,192) + region([a,b],285,210) + region([a,b,c],285,164) + region([c],200,286) + region([b,c],365,245) + region([b],455,155) + '</svg>';
    } else {
      const graphicSvg = '<svg viewBox="0 0 520 310" role="img" aria-label="Three-set Venn diagram"><circle class="venn-circle venn-a" cx="205" cy="112" r="91"/><circle class="venn-circle venn-b" cx="315" cy="112" r="91"/><circle class="venn-circle venn-c" cx="260" cy="190" r="91"/><text class="venn-set-label" x="150" y="23" text-anchor="middle">' + label(names[0]) + '</text><text class="venn-set-label" x="370" y="23" text-anchor="middle">' + label(names[1]) + '</text><text class="venn-set-label" x="260" y="300" text-anchor="middle">' + label(names[2]) + '</text>' + region([a],145,105) + region([b],375,105) + region([c],260,264) + region([a,b],260,86) + region([a,c],190,185) + region([b,c],330,185) + region([a,b,c],260,164) + '</svg>';
      graphic = graphicSvg;
    }
    threeSetOverview = '<section class="venn-section"><div class="section-heading"><div><h4>Playlist overlap</h4><p>' + subtitle + '</p></div></div><div class="venn-visual">' + graphic + '</div>' + (ids.length > 3 ? '<p class="venn-note">The diagram previews the first three playlists. The complete intersection matrix below includes every selected playlist.</p>' : '') + '</section>';
    if (ids.length === 3) return threeSetOverview;
  }

  // For four or more sets, the complete UpSet-style matrix supplements the three-set overview.
  const groups = [...result.vennGroups].sort((x,y) => y.trackCount - x.trackCount);
  const head = ids.map((id,i) => '<th title="' + label(names[i]) + '">' + label(names[i]) + '</th>').join("");
  const rows = groups.map((group) => {
    const active = new Set(group.playlistIds);
    const dots = ids.map((id) => '<td><span class="set-dot ' + (active.has(id) ? "is-active" : "") + '"></span></td>').join("");
    const members = group.playlistIds.map((id) => label(names[ids.indexOf(id)] || id)).join(" ∩ ");
    return '<tr><td class="set-intersection-name">' + (members || "—") + '</td>' + dots + '<td class="set-count">' + group.trackCount + '</td></tr>';
  }).join("");
  return threeSetOverview + '<section class="venn-section"><div class="section-heading"><div><h4>Set intersections</h4><p>Membership matrix · ' + ids.length + ' playlists · ' + total + ' unique tracks</p></div></div><div class="set-matrix-wrap"><table class="set-matrix"><thead><tr><th>Intersection</th>' + head + '<th>Tracks</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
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
    venn + '<div class="table-wrap"><table><thead><tr><th>Playlist pair</th><th>Shared tracks</th><th>Similarity</th><th>Shared artists</th></tr></thead><tbody>' + pairs + '</tbody></table></div><h4 class="subheading">Track membership</h4><div class="membership-list">' + groups + '</div></section>';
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
  const nodes = contributors.map((item,index) => {
    const angle = index * 2.399963229728653;
    const radius = 42 + 5.1 * Math.sqrt(index);
    return { ...item, x: 260 + Math.cos(angle)*radius*2.0, y: 180 + Math.sin(angle)*radius*1.15 };
  });
  const edges = [];
  for(let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++) {
    const right = new Set(nodes[j].tracks.map((track)=>track.identifiers?.[0]?.id || track.title+"::"+(track.artists||[]).join("|")));
    const shared = nodes[i].tracks.filter((track)=>right.has(track.identifiers?.[0]?.id || track.title+"::"+(track.artists||[]).join("|"))).length;
    if(shared) edges.push({a:i,b:j,shared});
  }
  const paths = edges.map((edge,index) => {
    const a=nodes[edge.a],b=nodes[edge.b],dx=b.x-a.x,dy=b.y-a.y;
    const distance=Math.max(1,Math.hypot(dx,dy)),bend=((index%5)-2)*Math.min(13,distance*.035);
    const cx=(a.x+b.x)/2-dy/distance*bend,cy=(a.y+b.y)/2+dx/distance*bend;
    return '<path class="collab-edge" d="M '+a.x.toFixed(1)+' '+a.y.toFixed(1)+' Q '+cx.toFixed(1)+' '+cy.toFixed(1)+' '+b.x.toFixed(1)+' '+b.y.toFixed(1)+'" opacity="'+Math.min(.72,.22+edge.shared*.12).toFixed(2)+'"><title>'+esc(a.name)+' × '+esc(b.name)+': '+edge.shared+' shared track(s)</title></path>';
  }).join("");
  const circles=nodes.map((node,index)=>'<g class="collab-node" data-collab-artist="'+index+'" tabindex="0" role="button" aria-label="Show tracks by '+esc(node.name)+'"><circle cx="'+node.x.toFixed(1)+'" cy="'+node.y.toFixed(1)+'" r="'+Math.min(11,5+Math.sqrt(node.tracks.length))+'"/><text x="'+(node.x+12).toFixed(1)+'" y="'+(node.y+4).toFixed(1)+'">'+esc(node.name)+'</text></g>').join("");
  return '<section class="panel collaboration-panel"><div class="panel-heading"><div><h3>Creator collaboration network</h3><p>Connections represent tracks credited to multiple artists or producers. Select a node to inspect their tracks.</p></div></div><div class="collab-graph-wrap"><svg class="collab-graph" viewBox="0 0 520 360" role="img" aria-label="Network of credited artists and producers">'+paths+circles+'</svg></div><p class="collab-legend">Top '+nodes.length+' credited creators · '+edges.length+' collaboration links</p></section>';
}
function stylesPage() {
  const saved = library.list().map((record)=>record.playlist);
  if (!saved.length) return '<section class="intro-row"><div><p class="eyebrow">GENRE &amp; ARTIST RELATIONSHIPS</p><h2>Explore the sound of your collection.</h2><p>Save playlists to Library to analyze their style and creator relationships.</p></div><button class="button button-primary" data-page="playlist-analyzer">Add playlists</button></section>' + empty("No playlists in Library","Save playlists from Playlist Analyzer to begin.");
  const result = analyzeMusicStyles(saved);
  const genres = result.genreDistribution.map((genre) => '<div class="genre-row"><div class="genre-row-top"><strong>' + esc(genre.label) + '</strong><span>' + genre.trackCount + ' tracks · ' + (genre.share * 100).toFixed(1) + '%</span></div><div class="bar-track"><span style="width:' + Math.min(100, genre.share * 100) + '%"></span></div><small>' + esc(genre.classification) + ' · ' + esc(genre.sources.join(", ")) + '</small></div>').join("");
  const creators=artistTrackCollection(saved);
  const artists = creators.slice().sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,40).map((creator,index) => '<button class="artist-chip" type="button" data-creator-index="'+index+'"><strong>' + esc(creator.name) + '</strong><span>' + creator.tracks.length + ' tracks</span></button>').join("");
  const graph=collaborationGraph(saved);
  return '<section class="intro-row"><div><p class="eyebrow">GENRE &amp; ARTIST RELATIONSHIPS</p><h2>Explore the sound of your collection.</h2><p>Style analysis uses imported metadata and attributed evidence. Unknown styles remain unclassified rather than guessed.</p></div><button class="button button-primary" data-page="library">Open Library</button></section>' +
    '<section class="stat-grid"><article class="stat-card"><span class="stat-label">Tracks analyzed</span><strong>' + result.totalTracks + '</strong></article><article class="stat-card"><span class="stat-label">Classified tracks</span><strong>' + result.classifiedTrackCount + '</strong></article><article class="stat-card"><span class="stat-label">Distinct styles</span><strong>' + result.listeningProfile.distinctGenreCount + '</strong></article></section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Genre distribution</h3><p>Based on imported tags and sourced style evidence</p></div></div>' + (genres || empty("No genre metadata available","Imported tracks do not currently contain genre tags or sourced style evidence.")) + '</section>' +
    '<section class="panel"><div class="panel-heading"><div><h3>Artist &amp; producer overview</h3><p>Tap a credited creator to inspect their tracks</p></div></div><div class="artist-grid">' + artists + '</div><div id="creator-track-slot"></div></section>' + graph;
}
function libraryPage() {
  const records = library.list();
  const rows = records.map((record, index) => '<article class="library-row"><span class="playlist-art art-' + (index % 4) + '">♫</span><div class="library-row-info"><strong>' + esc(record.playlist.name) + '</strong><small>' + record.playlist.trackCount + ' tracks · Added ' + new Date(record.addedAt).toLocaleDateString() + '</small></div><button class="mini-button" data-library-view="' + esc(record.id) + '">Open</button><button class="mini-button" data-library-export="' + esc(record.id) + '">Export</button><button class="icon-button" data-library-remove="' + esc(record.id) + '" aria-label="Remove playlist">×</button></article>').join("");
  return '<section class="intro-row"><div><p class="eyebrow">YOUR COLLECTION</p><h2>A home for your saved playlists.</h2><p>Saved playlists stay in this browser. Open a playlist, inspect its tracks, or export its data.</p></div><button class="button button-primary" data-page="playlist-analyzer">Import playlists</button></section><section class="panel"><div class="panel-heading"><div><h3>Saved playlists</h3><p>' + records.length + ' item(s) in your library</p></div><button class="button button-quiet" id="clear-library" ' + (records.length ? "" : "disabled") + '>Clear library</button></div>' + (records.length ? '<div class="library-list">' + rows + '</div>' : empty("No saved playlists","Use the Playlist Analyzer to import and save your first playlist.")) + '</section><div id="library-track-slot"></div>';
}
function settingsPage() {
  const current = settings.get();
  return '<section class="intro-row"><div><p class="eyebrow">PREFERENCES</p><h2>Set your tool preferences.</h2><p>These settings are stored locally in this browser.</p></div></section><section class="panel settings-panel">' +
    '<div class="setting-row"><div><strong>Appearance</strong><p>Choose how the tools should look.</p></div><select id="setting-theme"><option value="system" ' + (current.theme==="system"?"selected":"") + '>System</option><option value="light" ' + (current.theme==="light"?"selected":"") + '>Light</option><option value="dark" ' + (current.theme==="dark"?"selected":"") + '>Dark</option></select></div>' +
    '<div class="setting-row"><div><strong>Compact layout</strong><p>Reduce spacing in lists and tables.</p></div><input id="setting-compact" type="checkbox" ' + (current.compactMode?"checked":"") + '></div>' +
    '<div class="setting-row"><div><strong>Remember Library</strong><p>Keep saved playlists in this browser.</p></div><input id="setting-remember" type="checkbox" ' + (current.rememberLibrary?"checked":"") + '></div>' +
    '<div class="setting-row"><div><strong>Local data</strong><p>Remove saved playlists and restore default preferences.</p></div><button class="button button-danger" id="reset-data">Reset local data</button></div></section>';
}
function render() {
  const page = state.page;
  document.documentElement.dataset.theme = settings.get().theme;
  document.documentElement.classList.toggle("compact-mode", settings.get().compactMode);
  const title = APPLICATION_NAVIGATION.find((item) => item.id === page)?.label || "Overview";
  const content = ({ overview, "playlist-analyzer": analyzer, "music-style-analysis": stylesPage, library: libraryPage, settings: settingsPage })[page]();
  app.innerHTML = '<div class="app-shell"><aside class="sidebar"><a class="brand" href="#overview"><span class="brand-mark">K</span><span>Kugou Toolkit</span></a><p class="nav-caption">TOOLS</p><nav class="primary-nav">' + nav() + '</nav><div class="sidebar-bottom"><div class="sidebar-note"><span class="status-dot"></span><span>Runs in your browser</span></div></div></aside><main class="main-area"><header class="topbar"><div><p class="topbar-kicker">MUSIC TOOLS</p><h1>' + title + '</h1></div><button class="topbar-library" data-page="library" aria-label="Saved playlists" title="Saved playlists">▤ <span>' + library.list().length + '</span></button></header><div class="page-content">' + content + '</div></main><div class="toast" role="status" aria-live="polite"></div><nav class="mobile-nav">' + nav() + '</nav></div>';
  app.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => go(button.dataset.page)));
  bindEvents();
}
function showTracks(playlist, slot) {
  if (!slot) return;
  writeHistory("track-list");
  slot.innerHTML = '<section class="panel track-list-panel"><div class="panel-heading"><div><p class="eyebrow">PLAYLIST CONTENTS</p><h3>' + esc(playlist.name) + '</h3><p>' + playlist.trackCount + ' tracks · Select a track to view its details</p></div><button class="icon-button" id="close-track-list" aria-label="Close track list">×</button></div><div id="track-list-rows" class="track-list-rows"></div><div class="track-list-actions"><button class="button button-primary" id="save-playlist">Save to Library</button><button class="button button-quiet" id="export-playlist">Export JSON</button></div></section>';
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
    try {
      // Resolve each URL independently and publish it as soon as it succeeds.
      const playlist = await fetchKugouPlaylist(urls[index]);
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
      state.importStatus[index].status = "error";
      state.importStatus[index].message = error?.message || "Connection failed";
    }
    render();
  }

  const added = state.importStatus.filter((item) => item.status === "success").length;
  const failed = state.importStatus.filter((item) => item.status === "error").length;
  state.importing = false;
  state.importInput = "";
  render();
  if (added) notify(added + " playlist(s) added to the queue.", "success");
  if (failed) notify(failed + " playlist(s) could not be connected.", "error");
}
function bindEvents() {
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
  document.querySelector("#clear-imports")?.addEventListener("click", () => { state.imported=[]; state.selectedIds=[]; render(); });
  document.querySelectorAll("[data-select-playlist]").forEach((input) => input.addEventListener("change", () => {
    const id=input.dataset.selectPlaylist;
    state.selectedIds=input.checked ? [...state.selectedIds,id] : state.selectedIds.filter((item)=>item!==id);
    render();
  }));
  document.querySelector("#run-analysis")?.addEventListener("click", () => {
    const selected=playlists().filter((item,index)=>state.selectedIds.includes(item.sourceId || "index-"+index));
    try { state.currentAnalysis=analyzePlaylists(selected); render(); } catch(error) { notify(error.message,"error"); }
  });
  document.querySelectorAll("[data-creator-index]").forEach((button)=>button.addEventListener("click",()=>{
    const saved=library.list().map((record)=>record.playlist);
    const creator=artistTrackCollection(saved).sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,40)[Number(button.dataset.creatorIndex)];
    const slot=document.querySelector("#creator-track-slot");
    if(!creator||!slot)return;
    slot.innerHTML='<div class="creator-detail"><div class="panel-heading"><div><h3>'+esc(creator.name)+'</h3><p>'+creator.tracks.length+' credited tracks</p></div><button class="icon-button" id="close-creator-detail" aria-label="Close creator tracks">×</button></div><div id="creator-track-list"></div></div>';
    renderTrackList(slot.querySelector("#creator-track-list"),{name:creator.name,provider:"library",sourceId:"creator-"+button.dataset.creatorIndex,tracks:creator.tracks},(track,trigger)=>dialog.open(track,trigger));
    slot.querySelector("#close-creator-detail").addEventListener("click",()=>slot.replaceChildren());
  }));
  document.querySelectorAll("[data-collab-artist]").forEach((node)=>node.addEventListener("click",()=>{
    const index=Number(node.dataset.collabArtist), saved=library.list().map((record)=>record.playlist);
    const creator=artistTrackCollection(saved).sort((a,b)=>b.tracks.length-a.tracks.length).slice(0,32)[index];
    if(!creator)return;
    const slot=document.querySelector("#creator-track-slot");
    if(!slot){notify(creator.name+": "+creator.tracks.length+" tracks");return;}
    slot.innerHTML='<div class="creator-detail"><div class="panel-heading"><div><h3>'+esc(creator.name)+'</h3><p>'+creator.tracks.length+' credited tracks</p></div><button class="icon-button" id="close-creator-detail" aria-label="Close creator tracks">×</button></div><div id="creator-track-list"></div></div>';
    renderTrackList(slot.querySelector("#creator-track-list"),{name:creator.name,provider:"library",sourceId:"creator-network-"+index,tracks:creator.tracks},(track,trigger)=>dialog.open(track,trigger));
    slot.querySelector("#close-creator-detail").addEventListener("click",()=>slot.replaceChildren());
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
  document.querySelector("#setting-theme")?.addEventListener("change",(event)=>{settings.update({theme:event.target.value});render();});
  document.querySelector("#setting-compact")?.addEventListener("change",(event)=>{settings.update({compactMode:event.target.checked});render();});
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
  document.querySelector("#reset-data")?.addEventListener("click",()=>{if(confirm("Reset all local playlists and preferences?")){library.clear();settings.reset();state.imported=[];state.selectedIds=[];state.currentAnalysis=null;render();}});

}
render();
