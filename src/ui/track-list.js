import { normalizePlaylist } from "../domain/playlist.js";

function formatDuration(durationMs) {
  if (!Number.isFinite(durationMs)) return "--:--";
  const seconds = Math.floor(durationMs / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function renderTrackList(container, input, onTrackSelect) {
  const playlist = normalizePlaylist(input);
  container.replaceChildren();
  playlist.tracks.forEach((track, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "track-row";
    row.setAttribute("aria-label", "Open details for " + track.title);
    row.innerHTML = `
      <span class="track-index">${String(index + 1).padStart(2, "0")}</span>
      <span class="track-row-cover">${track.coverUrl ? `<img src="${track.coverUrl}" alt="" loading="lazy">` : '<span class="cover-placeholder">♪</span>'}</span>
      <span class="track-row-main"><strong></strong><small></small></span>
      <span class="track-row-duration">${formatDuration(track.durationMs)}</span><span class="track-row-open" aria-hidden="true">›</span>`;
    row.querySelector("strong").textContent = track.title;
    row.querySelector("small").textContent = track.artists.join(", ") || "Unknown artist";
    row.addEventListener("click", () => onTrackSelect(track, row));
    container.append(row);
  });
}
