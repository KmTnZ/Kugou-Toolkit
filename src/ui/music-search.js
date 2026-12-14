function node(tag, className = "", value = "") {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (value !== undefined && value !== null) item.textContent = String(value);
  return item;
}
function button(label, className, action) {
  const item = node("button", className, label);
  item.type = "button";
  item.dataset.searchAction = action;
  return item;
}
function appendArtwork(container, url, label) {
  if (url && /^https?:\/\//i.test(url)) {
    const image = node("img");
    image.src = url;
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    container.append(image);
  } else {
    container.textContent = label || "♫";
  }
}
function timestamp(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.getFullYear() + (date.getMonth() + 1).toString().padStart(2, "0") + date.getDate().toString().padStart(2, "0") : "";
}

function countLabel(value, singular) {
  const count = Number(value) || 0;
  return count + " " + (count === 1 ? singular : singular + "s");
}

export function createMusicSearch(root, options = {}) {
  const searchCatalog = options.searchCatalog;
  const loadAlbum = options.loadAlbum;
  const loadArtist = options.loadArtist;
  const loadArtistAlbums = options.loadArtistAlbums;
  const loadArtistSongs = options.loadArtistSongs;
  const onTrackSelect = options.onTrackSelect ?? (() => {});
  const onPushHistory = options.onPushHistory ?? (() => {});
  if (!root || typeof searchCatalog !== "function" || typeof loadAlbum !== "function") {
    throw new TypeError("Music search requires a root and catalog API functions.");
  }

  let query = "";
  let tab = "all";
  let loading = false;
  let loadError = "";
  let requestToken = 0;
  let pageByType = { song: 1, artist: 1, album: 1 };
  let hasMoreByType = { song: false, artist: false, album: false };
  let results = { song: [], artist: [], album: [] };
  let detailsStack = [];
  let currentDetail = null;
  let disposed = false;
  let debounceId = null;
  let scrollContainer = null;
  let searchAbortController = null;
  let paginationAbortController = null;

  const tabs = [
    ["all", "All"], ["song", "Songs"], ["artist", "Artists"], ["album", "Albums"]
  ];
  const typeName = { song: "Song", artist: "Artist", album: "Album" };

  function depth() { return detailsStack.length; }
  function snapshot() {
    return {
      tab, query,
      results: { song: results.song.slice(), artist: results.artist.slice(), album: results.album.slice() },
      pageByType: { ...pageByType },
      hasMoreByType: { ...hasMoreByType },
      detail: currentDetail ? structuredClone(currentDetail) : null
    };
  }
  function restoreSnapshot(value) {
    tab = value.tab;
    query = value.query;
    results = value.results;
    pageByType = value.pageByType;
    hasMoreByType = value.hasMoreByType;
    currentDetail = value.detail;
    render();
  }
  function captureSearchFocus() {
    const input = root.querySelector(".music-search-input");
    if (!input || document.activeElement !== input) return null;
    return { start: input.selectionStart, end: input.selectionEnd };
  }
  function restoreSearchFocus(position) {
    if (!position) return;
    const input = root.querySelector(".music-search-input");
    if (!input) return;
    input.focus();
    try { input.setSelectionRange(position.start, position.end); } catch {}
  }

  function render() {
    if (disposed) return;
    root.replaceChildren();
    if (currentDetail) renderEntity();
    else renderSearch();
  }

  function makeResultRow(type, item, index) {
    const row = node("button", "music-search-result");
    row.type = "button";
    row.dataset.resultType = type;
    row.dataset.resultIndex = String(index);
    row._catalogItem = item;
    const art = node("span", "music-search-art");
    appendArtwork(art, type === "song" ? item.coverUrl : type === "artist" ? item.avatarUrl : item.coverUrl, type === "artist" ? "♙" : "♫");
    const text = node("span", "music-search-result-text");
    text.append(node("strong", "", type === "song" ? item.title : item.name));
    const secondary = type === "song"
      ? [...(item.artists || []), item.album].filter(Boolean).join(" · ")
      : type === "artist"
        ? [item.disambiguation, item.area, item.songCount ? countLabel(item.songCount, "song") : ""].filter(Boolean).join(" · ")
        : [item.artist, item.trackCount ? countLabel(item.trackCount, "song") : "", item.releaseDate].filter(Boolean).join(" · ");
    text.append(node("small", "", secondary || (typeName[type] + " information")));
    row.append(art, text, node("span", "music-search-result-arrow", "›"));
    return row;
  }

  function renderSection(type, list, label, emptyMessage = "") {
    const section = node("section", "music-search-section");
    const header = node("div", "music-search-section-heading");
    header.append(node("h3", "", label), node("span", "", list.length ? String(list.length) : ""));
    section.append(header);
    if (!list.length) {
      if (emptyMessage) section.append(node("p", "music-search-empty-hint", emptyMessage));
      return section;
    }
    const rows = node("div", "music-search-result-list");
    list.forEach((item, index) => rows.append(makeResultRow(type, item, index)));
    section.append(rows);
    if (tab !== "all" && hasMoreByType[type]) {
      section.append(button(loading ? "Loading…" : "Load more", "music-search-more", "more-" + type));
    }
    return section;
  }

  function renderSearch() {
    const header = node("section", "music-search-header");
    header.append(node("p", "eyebrow", "DISCOVER MUSIC"), node("h2", "", "Search music"), node("p", "", "Search songs, artists, and albums. Select a result to explore related content."));
    root.append(header);

    const searchBar = node("form", "music-search-bar");
    const input = node("input", "music-search-input");
    input.type = "search";
    input.value = query;
    input.placeholder = "Search for a song, artist, or album";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Search songs, artists, or albums");
    const submit = node("button", "music-search-submit", "Search");
    submit.type = "submit";
    searchBar.append(input, submit);
    searchBar.addEventListener("submit", (event) => {
      event.preventDefault();
      query = input.value.trim();
      runSearch();
    });
    input.addEventListener("input", () => {
      query = input.value;
      requestToken += 1;
      searchAbortController?.abort();
      paginationAbortController?.abort();
      searchAbortController = null;
      paginationAbortController = null;
      loading = false;
      loadError = "";
      clearTimeout(debounceId);
      debounceId = setTimeout(() => {
        if (query.trim()) runSearch();
        else {
          const focus = captureSearchFocus();
          results = { song: [], artist: [], album: [] };
          pageByType = { song: 1, artist: 1, album: 1 };
          hasMoreByType = { song: false, artist: false, album: false };
          render();
          restoreSearchFocus(focus);
        }
      }, 380);
    });
    root.append(searchBar);

    const tabBar = node("div", "music-search-tabs");
    tabBar.setAttribute("role", "tablist");
    tabs.forEach(([id, label]) => {
      const item = button(label, "music-search-tab" + (tab === id ? " is-active" : ""), "tab-" + id);
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", String(tab === id));
      tabBar.append(item);
    });
    root.append(tabBar);

    const content = node("div", "music-search-results");
    content.setAttribute("aria-live", "polite");
    if (!query.trim()) {
      content.append(node("div", "music-search-empty", "Start with the search box above. Enter a song, artist, or album name."));
    } else if (loading && !Object.values(results).some((list) => list.length)) {
      content.append(node("div", "music-search-status", "Searching…"));
    } else if (loadError && !Object.values(results).some((list) => list.length)) {
      content.append(node("div", "music-search-error", loadError), button("Retry", "music-search-retry", "retry"));
    } else {
      if (tab === "all") {
        const artists = results.artist.slice().sort((a, b) => {
          const aExact = a.name.toLocaleLowerCase() === query.trim().toLocaleLowerCase() ? 1 : 0;
          const bExact = b.name.toLocaleLowerCase() === query.trim().toLocaleLowerCase() ? 1 : 0;
          return bExact - aExact;
        });
        const hasAny = artists.length || results.song.length || results.album.length;
        if (!hasAny && !loading) content.append(node("div", "music-search-empty", "No matching results. Try another keyword."));
        if (artists.length) content.append(renderSection("artist", artists.slice(0, 5), "Related artists"));
        if (results.song.length) content.append(renderSection("song", results.song.slice(0, 8), "Related songs"));
        if (results.album.length) content.append(renderSection("album", results.album.slice(0, 5), "Related albums"));
        if (loadError && hasAny) content.append(node("div", "music-search-error", "Some results could not be loaded. " + loadError), button("Retry", "music-search-retry", "retry"));
        if (hasAny && (hasMoreByType.song || hasMoreByType.artist || hasMoreByType.album)) {
          content.append(button(loading ? "Loading…" : "Load more results", "music-search-more-all", "more-all"));
        }
      } else {
        const list = results[tab];
        content.append(renderSection(tab, list, typeName[tab] + " results", loading ? "" : "No matching results."));
        if (loading) content.append(node("div", "music-search-status", "Loading…"));
        if (loadError) content.append(node("div", "music-search-error", loadError), button("Retry", "music-search-retry", "retry"));
      }
    }
    root.append(content);
    scrollContainer = content;
  }

  function renderTrackRows(container, tracks) {
    const list = node("div", "music-entity-track-list");
    tracks.forEach((track, index) => {
      const row = makeResultRow("song", track, index);
      delete row.dataset.resultType;
      delete row.dataset.resultIndex;
      row.dataset.entityTrackIndex = String(index);
      list.append(row);
    });
    container.append(list);
  }

  function renderEntity() {
    if (!currentDetail) { renderSearch(); return; }
    const detail = currentDetail;
    const top = node("section", "music-entity-header");
    top.append(button("‹ Back", "music-entity-back", "back"), node("p", "eyebrow", detail.type === "album" ? "ALBUM" : "ARTIST"));
    const heading = node("div", "music-entity-title-row");
    const art = node("span", "music-entity-art");
    appendArtwork(art, detail.type === "album" ? detail.item.coverUrl : detail.item.avatarUrl, detail.type === "album" ? "♫" : "♙");
    const title = node("div", "music-entity-title");
    title.append(node("h2", "", detail.item.name));
    const subtitle = detail.type === "album"
      ? [detail.item.artist, detail.item.releaseDate, detail.item.trackCount ? countLabel(detail.item.trackCount, "song") : ""].filter(Boolean).join(" · ")
      : [detail.item.disambiguation, detail.item.area, detail.item.songCount ? countLabel(detail.item.songCount, "song") : ""].filter(Boolean).join(" · ");
    title.append(node("p", "", subtitle));
    heading.append(art, title);
    top.append(heading);
    root.append(top);

    if (detail.loading) root.append(node("div", "music-search-status", "Loading details…"));
    if (detail.error) root.append(node("div", "music-search-error", detail.error));

    if (detail.type === "album") {
      const section = node("section", "music-entity-section");
      section.append(node("h3", "", "Album tracks"));
      if (detail.tracks?.length) renderTrackRows(section, detail.tracks);
      else if (!detail.loading && !detail.error) section.append(node("p", "music-search-empty-hint", "No track information is available yet."));
      if (detail.hasMore) section.append(button(detail.loadingMore ? "Loading…" : "Load more tracks", "music-entity-more", "album-more"));
      root.append(section);
    } else {
      const songSection = node("section", "music-entity-section");
      songSection.append(node("h3", "", "Popular tracks"));
      if (detail.songs?.length) renderTrackRows(songSection, detail.songs);
      else if (!detail.loading && !detail.error) songSection.append(node("p", "music-search-empty-hint", "No tracks are available yet."));
      if (detail.songsMore) songSection.append(button(detail.loadingMoreSongs ? "Loading…" : "Load more tracks", "music-entity-more", "artist-songs-more"));
      root.append(songSection);

      const albumSection = node("section", "music-entity-section");
      albumSection.append(node("h3", "", "Albums"));
      if (detail.albums?.length) {
        const grid = node("div", "music-entity-album-grid");
        detail.albums.forEach((album, index) => {
          const card = node("button", "music-entity-album");
          card.type = "button";
          card.dataset.entityAlbumIndex = String(index);
          const artwork = node("span", "music-entity-album-art");
          appendArtwork(artwork, album.coverUrl, "♫");
          card.append(artwork, node("strong", "", album.name), node("small", "", [album.releaseDate, album.trackCount ? album.trackCount + " songs" : ""].filter(Boolean).join(" · ")));
          grid.append(card);
        });
        albumSection.append(grid);
      } else if (!detail.loading && !detail.error) albumSection.append(node("p", "music-search-empty-hint", "No albums are available yet."));
      if (detail.albumsMore) albumSection.append(button(detail.loadingMoreAlbums ? "Loading…" : "Load more albums", "music-entity-more", "artist-albums-more"));
      root.append(albumSection);
    }
  }

  async function loadMoreSearch(type) {
    if (loading || !query.trim()) return;
    const requestedQuery = query.trim();
    const token = requestToken;
    const previousScrollTop = scrollContainer?.scrollTop ?? 0;
    const targets = type === "all" ? ["artist", "song", "album"].filter((key) => hasMoreByType[key]) : (hasMoreByType[type] ? [type] : []);
    if (!targets.length) return;

    paginationAbortController?.abort();
    const controller = new AbortController();
    paginationAbortController = controller;
    loading = true;
    loadError = "";
    render();

    try {
      const values = await Promise.allSettled(targets.map(async (key) => {
        const result = await searchCatalog(requestedQuery, key, pageByType[key] + 1, { signal: controller.signal });
        return [key, result];
      }));
      if (token !== requestToken || requestedQuery !== query.trim() || disposed) return;

      const failures = [];
      values.forEach((value) => {
        if (value.status === "rejected") {
          failures.push(value.reason);
          return;
        }
        const [key, result] = value.value;
        const merged = [...results[key], ...(Array.isArray(result?.items) ? result.items : [])];
        const seen = new Set();
        results[key] = merged.filter((item) => {
          const id = item.id || item.identifiers?.[0]?.id || (item.title || item.name) + "|" + (item.artists || []).join(",");
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        pageByType[key] = Number(result?.page) || pageByType[key] + 1;
        hasMoreByType[key] = Boolean(result?.hasMore);
      });
      loadError = failures.length
        ? (failures[0] instanceof Error ? failures[0].message : "Some results could not be loaded. Please try again.")
        : "";
    } catch (error) {
      if (token === requestToken && !disposed) {
        loadError = error instanceof Error ? error.message : "Could not load more results.";
      }
    } finally {
      if (token === requestToken && !disposed) {
        loading = false;
        if (paginationAbortController === controller) paginationAbortController = null;
        render();
        if (scrollContainer) scrollContainer.scrollTop = previousScrollTop;
      }
    }
  }

  async function runSearch() {
    const searchFocus = captureSearchFocus();
    const searchQuery = query.trim();
    const token = ++requestToken;
    clearTimeout(debounceId);
    searchAbortController?.abort();
    paginationAbortController?.abort();
    searchAbortController = null;
    paginationAbortController = null;

    if (!searchQuery) {
      results = { song: [], artist: [], album: [] };
      pageByType = { song: 1, artist: 1, album: 1 };
      hasMoreByType = { song: false, artist: false, album: false };
      loading = false;
      loadError = "";
      render();
      restoreSearchFocus(searchFocus);
      return;
    }

    const controller = new AbortController();
    searchAbortController = controller;
    loading = true;
    loadError = "";
    results = { song: [], artist: [], album: [] };
    pageByType = { song: 1, artist: 1, album: 1 };
    hasMoreByType = { song: false, artist: false, album: false };
    render();
    restoreSearchFocus(searchFocus);

    const types = tab === "all" ? ["artist", "song", "album"] : [tab];
    try {
      const values = await Promise.allSettled(types.map(async (type) => [
        type,
        await searchCatalog(searchQuery, type, 1, { signal: controller.signal })
      ]));
      if (token !== requestToken || disposed) return;

      const failures = [];
      values.forEach((value) => {
        if (value.status === "rejected") {
          failures.push(value.reason);
          return;
        }
        const [type, result] = value.value;
        results[type] = Array.isArray(result?.items) ? result.items : [];
        pageByType[type] = Number(result?.page) || 1;
        hasMoreByType[type] = Boolean(result?.hasMore);
      });
      loadError = failures.length
        ? (failures[0] instanceof Error ? failures[0].message : "Some results could not be loaded. Please try again.")
        : "";
    } catch (error) {
      if (token !== requestToken || disposed) return;
      loadError = error instanceof Error ? error.message : "Search failed. Please try again.";
    } finally {
      if (token === requestToken && !disposed) {
        loading = false;
        if (searchAbortController === controller) searchAbortController = null;
        render();
        restoreSearchFocus(searchFocus);
      }
    }
  }

  async function openAlbum(item) {
    if (!item?.id) {
      const found = await searchCatalog(item?.name || item?.album || "", "album", 1);
      const candidate = found.items.find((album) => album.name.toLocaleLowerCase() === String(item?.name || item?.album || "").toLocaleLowerCase()) || found.items[0];
      if (!candidate) return;
      item = candidate;
    }
    detailsStack.push(snapshot());
    currentDetail = { type: "album", item, tracks: [], page: 1, hasMore: false, loading: true, error: "" };
    onPushHistory();
    render();
    try {
      const result = await loadAlbum(item.id, 1);
      if (disposed || currentDetail?.item.id !== item.id) return;
      currentDetail.tracks = result.items;
      currentDetail.page = result.page;
      currentDetail.hasMore = result.hasMore;
      currentDetail.loading = false;
      render();
    } catch (error) {
      if (disposed || currentDetail?.item.id !== item.id) return;
      currentDetail.loading = false;
      currentDetail.error = error instanceof Error ? error.message : "Could not load album tracks.";
      render();
    }
  }

  async function openArtist(item) {
    if (!item?.id) {
      const found = await searchCatalog(item?.name || "", "artist", 1);
      const candidate = found.items.find((artist) => artist.name.toLocaleLowerCase() === String(item?.name || "").toLocaleLowerCase()) || found.items[0];
      if (!candidate) return;
      item = candidate;
    }
    detailsStack.push(snapshot());
    currentDetail = { type: "artist", item, songs: [], albums: [], songsPage: 1, albumsPage: 1, songsMore: false, albumsMore: false, loading: true, error: "" };
    onPushHistory();
    render();
    try {
      const jobs = await Promise.allSettled([
        typeof loadArtist === "function" && item.provider !== "musicbrainz" && item.id ? loadArtist(item.id) : Promise.resolve(item),
        typeof loadArtistSongs === "function" && item.provider !== "musicbrainz" && item.id ? loadArtistSongs(item.id, 1) : Promise.resolve({ items: [], hasMore: false, page: 1 }),
        typeof loadArtistAlbums === "function" && item.provider !== "musicbrainz" && item.id ? loadArtistAlbums(item.id, 1) : Promise.resolve({ items: [], hasMore: false, page: 1 })
      ]);
      if (disposed || currentDetail?.item.id !== item.id) return;
      const valueAt = (index, fallback) => jobs[index].status === "fulfilled" ? jobs[index].value : fallback;
      const artistInfo = valueAt(0, item);
      const songs = valueAt(1, { items: [], hasMore: false, page: 1 });
      const albums = valueAt(2, { items: [], hasMore: false, page: 1 });
      currentDetail.item = { ...item, ...artistInfo, name: artistInfo?.name || item.name };
      currentDetail.songs = songs.items || [];
      currentDetail.songsPage = songs.page || 1;
      currentDetail.songsMore = Boolean(songs.hasMore);
      currentDetail.albums = albums.items || [];
      currentDetail.albumsPage = albums.page || 1;
      currentDetail.albumsMore = Boolean(albums.hasMore);
      const failed = jobs.some((job) => job.status === "rejected");
      currentDetail.loading = false;
      currentDetail.error = failed && !currentDetail.songs.length && !currentDetail.albums.length
        ? "Artist details are temporarily unavailable. Please try again."
        : "";
      render();
    } catch (error) {
      if (disposed || currentDetail?.item.id !== item.id) return;
      currentDetail.loading = false;
      currentDetail.error = error instanceof Error ? error.message : "Could not load artist details.";
      render();
    }
  }

  async function loadDetailMore(kind) {
    if (!currentDetail || currentDetail.loadingMoreSongs || currentDetail.loadingMoreAlbums || currentDetail.loadingMore) return;
    const detail = currentDetail;
    if (detail.type === "album") {
      detail.loadingMore = true;
      render();
      try {
        const result = await loadAlbum(detail.item.id, detail.page + 1);
        if (currentDetail !== detail) return;
        detail.tracks.push(...result.items);
        detail.page = result.page;
        detail.hasMore = result.hasMore;
      } catch (error) {
        detail.error = error instanceof Error ? error.message : "Could not load album tracks.";
      } finally {
        detail.loadingMore = false;
        render();
      }
      return;
    }
    const isSongs = kind === "songs";
    const key = isSongs ? "songs" : "albums";
    const pageKey = isSongs ? "songsPage" : "albumsPage";
    const loadingKey = isSongs ? "loadingMoreSongs" : "loadingMoreAlbums";
    const fetcher = isSongs ? loadArtistSongs : loadArtistAlbums;
    if (typeof fetcher !== "function") return;
    detail[loadingKey] = true;
    render();
    try {
      const result = await fetcher(detail.item.id, detail[pageKey] + 1);
      if (currentDetail !== detail) return;
      detail[key].push(...result.items);
      detail[pageKey] = result.page;
      detail[isSongs ? "songsMore" : "albumsMore"] = result.hasMore;
    } catch (error) {
      detail.error = error instanceof Error ? error.message : "Could not load more results.";
    } finally {
      detail[loadingKey] = false;
      render();
    }
  }

  function back() {
    if (!detailsStack.length) return false;
    if (window.history.state?.__kugouToolkit?.layer === "catalog-entity") {
      window.history.back();
      return true;
    }
    popToDepth(detailsStack.length - 1);
    return true;
  }

  function popToDepth(targetDepth) {
    while (detailsStack.length > targetDepth) {
      const previous = detailsStack.pop();
      restoreSnapshot(previous);
    }
    currentDetail = detailsStack.length ? currentDetail : null;
    render();
  }

  function handleHistoryDepth(targetDepth) {
    if (targetDepth >= detailsStack.length) return false;
    popToDepth(Math.max(0, targetDepth));
    return true;
  }

  root.addEventListener("click", (event) => {
    const action = event.target.closest("[data-search-action]");
    if (action) {
      const value = action.dataset.searchAction;
      if (value.startsWith("tab-")) {
        tab = value.slice(4);
        if (query.trim()) runSearch(); else render();
      } else if (value.startsWith("more-")) {
        loadMoreSearch(value.slice(5));
      } else if (value === "retry") runSearch();
      else if (value === "back") back();
      else if (value === "album-more") loadDetailMore("album");
      else if (value === "artist-songs-more") loadDetailMore("songs");
      else if (value === "artist-albums-more") loadDetailMore("albums");
    }
    const resultRow = event.target.closest("[data-result-type]");
    if (resultRow) {
      const type = resultRow.dataset.resultType;
      const item = resultRow._catalogItem ?? results[type]?.[Number(resultRow.dataset.resultIndex)];
      if (!item) return;
      if (type === "song") onTrackSelect(item, resultRow);
      else if (type === "artist") openArtist(item);
      else if (type === "album") openAlbum(item);
    }
    const albumCard = event.target.closest("[data-entity-album-index]");
    if (albumCard && currentDetail?.type === "artist") {
      const item = currentDetail.albums[Number(albumCard.dataset.entityAlbumIndex)];
      if (item) openAlbum(item);
    }
    const detailTrack = event.target.closest("[data-entity-track-index]");
    if (detailTrack && currentDetail) {
      const track = currentDetail.type === "album"
        ? currentDetail.tracks[Number(detailTrack.dataset.entityTrackIndex)]
        : currentDetail.songs[Number(detailTrack.dataset.entityTrackIndex)];
      if (track) onTrackSelect(track, detailTrack);
    }
  });

  root.addEventListener("scroll", () => {
    if (!scrollContainer || loading || !query.trim() || currentDetail) return;
    if (scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 160) loadMoreSearch(tab);
  }, true);

  render();
  if (query) runSearch();
  return Object.freeze({
    openAlbum,
    openArtist,
    back,
    get depth() { return depth(); },
    handleHistoryDepth,
    destroy() { disposed = true; requestToken += 1; searchAbortController?.abort(); paginationAbortController?.abort(); clearTimeout(debounceId); root.replaceChildren(); }
  });
}
