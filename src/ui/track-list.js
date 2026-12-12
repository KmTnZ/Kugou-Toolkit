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

    const number = document.createElement("span");
    number.className = "track-index";
    number.textContent = String(index + 1).padStart(2, "0");

    const artwork = document.createElement("span");
    artwork.className = "track-row-cover";
    if (track.coverUrl) {
      const image = document.createElement("img");
      image.src = track.coverUrl;
      image.alt = "";
      image.loading = "lazy";
      artwork.append(image);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "cover-placeholder";
      placeholder.textContent = "♪";
      artwork.append(placeholder);
    }

    const main = document.createElement("span");
    main.className = "track-row-main";
    const title = document.createElement("strong");
    title.textContent = track.title;
    const artist = document.createElement("small");
    artist.textContent = track.artists.join(", ") || "Unknown artist";
    main.append(title, artist);

    const duration = document.createElement("span");
    duration.className = "track-row-duration";
    duration.textContent = formatDuration(track.durationMs);
    const open = document.createElement("span");
    open.className = "track-row-open";
    open.setAttribute("aria-hidden", "true");
    open.textContent = "›";

    row.append(number, artwork, main, duration, open);
    row.addEventListener("click", () => onTrackSelect(track, row));
    container.append(row);
  });
}
