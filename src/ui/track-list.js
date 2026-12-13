import { normalizePlaylist } from "../domain/playlist.js";

function formatDuration(durationMs) {
  if (!Number.isFinite(durationMs)) return "--:--";
  const seconds = Math.floor(durationMs / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function filterAndSortTracks(tracks, query = "", sortOrder = "original") {
  const normalizedQuery = String(query).trim().toLocaleLowerCase("en");
  const entries = tracks.map((track, index) => ({ track, index })).filter(({ track }) => {
    if (!normalizedQuery) return true;
    const searchable = [track.title, ...(track.artists || []), track.album]
      .filter(Boolean).join(" ").toLocaleLowerCase("en");
    return searchable.includes(normalizedQuery);
  });

  if (sortOrder === "title") {
    entries.sort((left, right) =>
      String(left.track.title || "").localeCompare(String(right.track.title || ""), undefined, {
        sensitivity: "base",
        numeric: true
      }) || left.index - right.index
    );
  }
  return entries;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function renderTrackList(container, input, onTrackSelect) {
  const playlist = normalizePlaylist(input);
  container.replaceChildren();
  container.classList.add("track-list-component");

  let query = "";
  let sortOrder = "original";
  let searchOpen = false;
  let sortOpen = false;

  const toolbar = makeElement("div", "track-list-toolbar");
  const actions = makeElement("div", "track-list-tools");
  const searchButton = makeElement("button", "track-list-tool-button", "⌕");
  searchButton.type = "button";
  searchButton.title = "Search tracks";
  searchButton.setAttribute("aria-label", "Search tracks");
  searchButton.setAttribute("aria-expanded", "false");

  const sortButton = makeElement("button", "track-list-tool-button", "↕");
  sortButton.type = "button";
  sortButton.title = "Sort tracks";
  sortButton.setAttribute("aria-label", "Sort tracks");
  sortButton.setAttribute("aria-expanded", "false");

  const searchInput = makeElement("input", "track-list-search");
  const searchCount = makeElement("span", "track-list-search-count");
  searchCount.hidden = true;
  searchCount.setAttribute("aria-label", "Matching tracks");
  searchInput.type = "search";
  searchInput.placeholder = "Search by title or artist";
  searchInput.setAttribute("aria-label", "Search tracks by title or artist");
  searchInput.hidden = true;

  const sortSelect = makeElement("select", "track-list-sort");
  sortSelect.setAttribute("aria-label", "Track order");
  sortSelect.hidden = true;
  [
    { value: "original", label: "Original order" },
    { value: "title", label: "Title A–Z" }
  ].forEach((optionData) => {
    const option = makeElement("option", "", optionData.label);
    option.value = optionData.value;
    sortSelect.append(option);
  });

  const syncToolbar = () => {
    searchInput.hidden = !searchOpen;
    searchCount.hidden = !searchOpen || !query.trim();
    sortSelect.hidden = !sortOpen;
    searchButton.setAttribute("aria-expanded", String(searchOpen));
    searchButton.setAttribute("aria-pressed", String(searchOpen));
    sortButton.setAttribute("aria-expanded", String(sortOpen));
    sortButton.setAttribute("aria-pressed", String(sortOpen || sortOrder === "title"));
  };

  actions.append(searchButton, sortButton);
  toolbar.append(searchInput, searchCount, sortSelect, actions);
  const scroll = makeElement("div", "track-list-scroll");
  scroll.setAttribute("role", "list");
  scroll.setAttribute("aria-label", playlist.name + " tracks");
  container.append(toolbar, scroll);

  const renderRows = () => {
    const entries = filterAndSortTracks(playlist.tracks, query, sortOrder);
    searchCount.textContent = query.trim() ? String(entries.length) : "";
    searchCount.hidden = !searchOpen || !query.trim();
    scroll.replaceChildren();
    scroll.classList.toggle("is-empty", entries.length === 0);
    if (!entries.length) {
      scroll.append(makeElement("p", "track-list-empty", query ? "No tracks match this search." : "No tracks in this list."));
      return;
    }

    entries.forEach(({ track, index }) => {
      const row = makeElement("button", "track-row" + (sortOrder === "title" ? " is-sorted" : ""));
      row.type = "button";
      row.setAttribute("role", "listitem");
      row.setAttribute("aria-label", "Open details for " + track.title);

      const number = makeElement("span", "track-index", String(index + 1).padStart(2, "0"));
      number.hidden = sortOrder === "title";

      const artwork = makeElement("span", "track-row-cover");
      if (track.coverUrl) {
        const image = makeElement("img");
        image.src = track.coverUrl;
        image.alt = "";
        image.loading = "lazy";
        artwork.append(image);
      } else {
        artwork.append(makeElement("span", "cover-placeholder", "♪"));
      }

      const main = makeElement("span", "track-row-main");
      const title = makeElement("strong", "", track.title);
      const artist = makeElement("small", "", (track.artists || []).join(", ") || "Unknown artist");
      main.append(title, artist);

      const duration = makeElement("span", "track-row-duration", formatDuration(track.durationMs));
      const open = makeElement("span", "track-row-open", "›");
      open.setAttribute("aria-hidden", "true");
      row.append(number, artwork, main, duration, open);
      row.addEventListener("click", () => onTrackSelect(track, row));
      scroll.append(row);
    });
  };

  searchButton.addEventListener("click", () => {
    if (searchOpen) {
      searchOpen = false;
    } else {
      searchOpen = true;
      sortOpen = false;
    }
    syncToolbar();
    if (searchOpen) searchInput.focus();
  });

  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    renderRows();
  });

  sortButton.addEventListener("click", () => {
    if (sortOpen) {
      sortOpen = false;
    } else {
      sortOpen = true;
      searchOpen = false;
    }
    syncToolbar();
    if (sortOpen) sortSelect.focus();
  });

  sortSelect.addEventListener("change", () => {
    sortOrder = sortSelect.value;
    sortOpen = false;
    syncToolbar();
    sortButton.title = sortOrder === "title" ? "Sorted by title · Change order" : "Sort tracks";
    renderRows();
  });

  renderRows();
}
