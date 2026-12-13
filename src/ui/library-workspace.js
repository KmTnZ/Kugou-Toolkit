function el(tag, className = "", value = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined && value !== null) node.textContent = String(value);
  return node;
}
function actionButton(label, action, className = "library-action") {
  const button = el("button", className, label);
  button.type = "button";
  button.dataset.libraryAction = action;
  return button;
}
function dateLabel(value) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}
function trackKey(track) {
  return (track.artists || []).join(", ") + " · " + track.title;
}

function countLabel(value, singular) {
  const count = Number(value) || 0;
  return count + " " + (count === 1 ? singular : singular + "s");
}

export function createLibraryWorkspace(root, options = {}) {
  const library = options.library;
  const searchSongs = options.searchSongs;
  const onTrackSelect = options.onTrackSelect ?? (() => {});
  if (!root || !library || typeof library.list !== "function" || typeof searchSongs !== "function") {
    throw new TypeError("Library workspace requires a root, library store, and song search function.");
  }

  let view = "playlists";
  let activePlaylistId = null;
  let playlistSort = "recent";
  let trackSort = "original";
  let embeddedQuery = "";
  let embeddedResults = [];
  let embeddedPage = 1;
  let embeddedHasMore = false;
  let embeddedLoading = false;
  let embeddedError = "";
  let draggedPlaylistId = null;
  let expandedTrashPlaylistId = null;
  let pressTimer = null;
  let suppressTrackClick = false;
  let touchDragging = false;
  let touchDragPointerId = null;
  let disposed = false;
  const preferenceKey = "kugou-toolkit-library-ui-v1";
  let skipAddConfirmation = false;
  try { skipAddConfirmation = localStorage.getItem(preferenceKey) === "skip-add-confirmation"; } catch {}

  function modal(titleText, descriptionText, buildContent, confirmText, onConfirm) {
    const overlay = el("div", "library-modal-overlay");
    const box = el("section", "library-modal");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const header = el("header", "library-modal-header");
    header.append(el("h3", "", titleText), el("p", "", descriptionText));
    const body = el("div", "library-modal-body");
    const footer = el("footer", "library-modal-footer");
    const cancel = el("button", "library-modal-cancel", "Cancel");
    cancel.type = "button";
    const confirm = el("button", "library-modal-confirm", confirmText);
    confirm.type = "button";
    footer.append(cancel, confirm);
    box.append(header, body, footer);
    overlay.append(box);
    root.append(overlay);
    const cleanup = () => { overlay.remove(); suppressTrackClick = false; };
    cancel.addEventListener("click", cleanup);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) cleanup(); });
    if (typeof buildContent === "function") buildContent(body);
    confirm.addEventListener("click", () => {
      const result = onConfirm?.(body);
      if (result !== false) cleanup();
    });
    box.querySelector("input,button")?.focus();
    return { overlay, body, close: cleanup };
  }

  function textPrompt(title, description, initialValue, onSave) {
    let input;
    modal(title, description, (body) => {
      input = el("input", "library-modal-input");
      input.type = "text";
      input.maxLength = 80;
      input.value = initialValue || "";
      input.setAttribute("aria-label", title);
      input.addEventListener("input", () => input.setCustomValidity(""));
      body.append(input);
    }, "Save", () => {
      const name = input.value.trim();
      if (!name) { input.setCustomValidity("Enter a playlist name"); input.reportValidity(); return false; }
      onSave(name);
      return true;
    });
    input?.focus();
    input?.select();
  }

  function confirm(title, description, action, confirmLabel = "Delete") {
    modal(title, description, null, confirmLabel, () => { action(); return true; });
  }

  function currentRecord() {
    return library.list().find((record) => record.id === activePlaylistId) ?? null;
  }

  function render() {
    if (disposed) return;
    root.replaceChildren();
    if (view === "playlist") renderPlaylistDetail();
    else if (view === "trash") renderTrash();
    else renderPlaylistList();
  }

  function renderPlaylistList() {
    const records = library.list();
    const sorted = records.slice();
    if (playlistSort === "name") sorted.sort((a, b) => a.playlist.name.localeCompare(b.playlist.name, undefined, { sensitivity: "base", numeric: true }));
    else if (playlistSort === "modified") sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    else if (playlistSort === "manual") sorted.sort((a, b) => a.order - b.order);
    else sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt));

    const header = el("section", "library-workspace-header");
    const heading = el("div", "library-workspace-heading");
    heading.append(el("p", "eyebrow", "YOUR COLLECTION"), el("h2", "", "Library"), el("p", "", "Create, organize and edit your own playlists."));
    header.append(heading);
    const toolbar = el("div", "library-workspace-toolbar");
    const sort = el("select", "library-sort");
    sort.setAttribute("aria-label", "Sort playlists");
    [
      ["recent", "Recently added"], ["modified", "Recently updated"], ["name", "By name"], ["manual", "Manual order"]
    ].forEach(([value, label]) => {
      const option = el("option", "", label);
      option.value = value;
      option.selected = playlistSort === value;
      sort.append(option);
    });
    sort.addEventListener("change", () => { playlistSort = sort.value; render(); });
    toolbar.append(sort, actionButton("Trash", "open-trash", "library-secondary-button"), actionButton("+ New playlist", "new-playlist", "library-primary-button"));
    header.append(toolbar);
    root.append(header);

    const summary = el("div", "library-summary-line");
    summary.textContent = countLabel(records.length, "playlist") + " · " + countLabel(records.reduce((sum, record) => sum + record.playlist.trackCount, 0), "song");
    root.append(summary);

    const list = el("div", "library-playlist-grid");
    if (!sorted.length) {
      const empty = el("section", "library-empty");
      empty.append(el("span", "library-empty-icon", "♫"), el("h3", "", "No playlists yet"), el("p", "", "Create a playlist or add tracks from imports and search results."), actionButton("New playlist", "new-playlist", "library-primary-button"));
      list.append(empty);
    } else {
      sorted.forEach((record, index) => {
        const card = el("article", "library-playlist-card");
        card.dataset.playlistId = record.id;
        card.draggable = true;
        card.append(el("div", "library-playlist-cover", "♫"));
        const info = el("div", "library-playlist-info");
        info.append(el("strong", "", record.playlist.name));
        info.append(el("span", "", countLabel(record.playlist.trackCount, "song")));
        info.append(el("small", "", "Last updated · " + dateLabel(record.updatedAt)));
        const open = actionButton("›", "open-playlist", "library-open-playlist");
        open.dataset.playlistId = record.id;
        open.setAttribute("aria-label", "Open " + record.playlist.name);
        const more = actionButton("⋯", "playlist-actions", "library-more-button");
        more.dataset.playlistId = record.id;
        more.setAttribute("aria-label", "More actions");
        card.append(info, open, more);
        list.append(card);
      });
    }
    root.append(list);

    const drop = el("div", "library-trash-drop");
    drop.dataset.trashDrop = "true";
    drop.textContent = "♲  Drag a playlist here to delete it";
    drop.hidden = true;
    root.append(drop);
  }

  function renderPlaylistDetail() {
    const record = currentRecord();
    if (!record) { view = "playlists"; renderPlaylistList(); return; }
    const playlist = record.playlist;
    const header = el("section", "library-detail-header");
    const top = el("div", "library-detail-top");
    top.append(actionButton("‹ Back to Library", "back-library", "library-back-button"));
    const actions = el("div", "library-detail-actions");
    const rename = actionButton("Rename", "rename-playlist", "library-secondary-button");
    rename.dataset.playlistId = record.id;
    const add = actionButton("+ Add tracks", "toggle-add-songs", "library-primary-button");
    actions.append(rename, add);
    top.append(actions);
    header.append(top);
    const nameRow = el("div", "library-detail-title-row");
    nameRow.append(el("div", "library-detail-cover", "♫"));
    const titleBlock = el("div", "library-detail-title");
    titleBlock.append(el("p", "eyebrow", "PLAYLIST"), el("h2", "", playlist.name),
      el("p", "", countLabel(playlist.trackCount, "song") + " · Last updated " + dateLabel(record.updatedAt)));
    nameRow.append(titleBlock);
    header.append(nameRow);
    root.append(header);

    const addPanel = el("section", "library-add-panel");
    addPanel.hidden = view !== "playlist" || !showAddPanel;
    addPanel.append(el("h3", "", "Add tracks"), el("p", "", "Search for individual tracks here. You will be asked to confirm before adding a selection to this playlist."));
    const searchRow = el("div", "library-embedded-search-row");
    const input = el("input", "library-embedded-search");
    input.type = "search";
    input.placeholder = "Search by track title or artist";
    input.value = embeddedQuery;
    input.setAttribute("aria-label", "Search for tracks to add to this playlist");
    const searchButton = actionButton("Search", "embedded-search", "library-primary-button");
    searchRow.append(input, searchButton);
    addPanel.append(searchRow);
    const results = el("div", "library-embedded-results");
    if (embeddedLoading) results.append(el("p", "library-inline-status", "Searching…"));
    else if (embeddedError) results.append(el("p", "library-inline-error", embeddedError));
    else if (embeddedResults.length) {
      embeddedResults.forEach((track, index) => {
        const row = el("button", "library-embedded-result");
        row.type = "button";
        row.dataset.embeddedIndex = String(index);
        const main = el("span", "library-embedded-result-main");
        main.append(el("strong", "", track.title), el("small", "", (track.artists || []).join(", ") || "Unknown artist"));
        row.append(main, el("span", "library-add-mark", "+"));
        results.append(row);
      });
      if (embeddedHasMore) results.append(actionButton("Load more", "embedded-more", "library-load-more"));
    }
    addPanel.append(results);
    root.append(addPanel);

    const listHeader = el("div", "library-track-list-header");
    listHeader.append(el("h3", "", "Track list"));
    const sort = el("select", "library-sort");
    sort.setAttribute("aria-label", "Sort tracks");
    [["original","Original order"],["added","Date added"],["title","By title"]].forEach(([value,label]) => {
      const option = el("option", "", label);
      option.value = value;
      option.selected = trackSort === value;
      sort.append(option);
    });
    sort.addEventListener("change", () => { trackSort = sort.value; render(); });
    listHeader.append(sort);
    root.append(listHeader);

    const tracks = playlist.tracks.map((track, index) => ({ track, index }));
    if (trackSort === "added") tracks.sort((a, b) => new Date(a.track.addedAt || 0) - new Date(b.track.addedAt || 0));
    if (trackSort === "title") tracks.sort((a, b) => a.track.title.localeCompare(b.track.title, undefined, { sensitivity: "base", numeric: true }));
    const trackList = el("div", "library-track-rows");
    if (!tracks.length) trackList.append(el("p", "library-empty-inline", "This playlist is empty. Select “Add tracks” to start building it."));
    tracks.forEach(({ track, index }) => {
      const row = el("article", "library-track-row");
      row.dataset.trackIndex = String(index);
      const play = el("button", "library-track-open");
      play.type = "button";
      play.dataset.trackIndex = String(index);
      const cover = el("span", "library-track-cover", "♪");
      if (track.coverUrl) {
        const image = el("img");
        image.src = track.coverUrl;
        image.alt = "";
        image.loading = "lazy";
        cover.replaceChildren(image);
      }
      const main = el("span", "library-track-main");
      main.append(el("strong", "", track.title), el("small", "", (track.artists || []).join(", ") || "Unknown artist"));
      const meta = el("small", "library-track-added", "Added " + dateLabel(track.addedAt));
      play.append(cover, main);
      row.append(play, meta, actionButton("⋯", "track-actions", "library-more-button"));
      row.lastElementChild.dataset.trackIndex = String(index);
      trackList.append(row);
    });
    root.append(trackList);

    if (embeddedInputRef) embeddedInputRef = input;
    input.addEventListener("input", () => { embeddedQuery = input.value; });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") runEmbeddedSearch();
    });
    showAddPanel = showAddPanel;
  }

  let showAddPanel = false;
  let embeddedInputRef = null;

  function renderTrash() {
    const header = el("section", "library-workspace-header");
    const heading = el("div", "library-workspace-heading");
    heading.append(actionButton("‹ Back to Library", "back-library", "library-back-button"),
      el("p", "eyebrow", "RECENTLY DELETED"), el("h2", "", "Trash"),
      el("p", "", "Restore recently deleted playlists or tracks."));
    header.append(heading);
    const clear = actionButton("Empty Trash", "empty-trash", "library-danger-button");
    clear.disabled = library.listTrash().length === 0;
    header.append(clear);
    root.append(header);

    const entries = library.listTrash();
    const groups = new Map();
    entries.forEach((entry) => {
      const name = entry.playlistName || entry.record?.playlist?.name || "Other";
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(entry);
    });
    if (!entries.length) {
      const empty = el("section", "library-empty");
      empty.append(el("span", "library-empty-icon", "♲"), el("h3", "", "Trash is empty"), el("p", "", "Deleted playlists and tracks are kept here temporarily."));
      root.append(empty);
      return;
    }
    for (const [name, group] of groups) {
      const section = el("section", "library-trash-group");
      section.append(el("h3", "", name));
      group.forEach((entry) => {
        const row = el("article", "library-trash-row");
        const title = entry.type === "playlist" ? entry.record?.playlist?.name || name : entry.track?.title || "Deleted track";
        const detail = entry.type === "playlist"
          ? countLabel(entry.record?.playlist?.trackCount ?? 0, "song") + " · Full playlist"
          : (entry.track?.artists || []).join(", ") + " · Track";
        row.append(el("div", "library-trash-info", ""));
        row.firstChild.append(el("strong", "", title), el("small", "", detail + " · Deleted " + dateLabel(entry.deletedAt)));
        if (entry.type === "playlist" && entry.record?.playlist) {
          const viewSongs = actionButton(
            expandedTrashPlaylistId === entry.id ? "Hide tracks" : "View tracks",
            "view-trash-playlist",
            "library-secondary-button"
          );
          viewSongs.dataset.trashId = entry.id;
          row.append(viewSongs);
        }
        const restore = actionButton("Restore", "restore-trash", "library-primary-button");
        restore.dataset.trashId = entry.id;
        const remove = actionButton("Delete permanently", "delete-trash", "library-text-danger");
        remove.dataset.trashId = entry.id;
        row.append(restore, remove);
        section.append(row);
        if (entry.type === "playlist" && entry.record?.playlist && expandedTrashPlaylistId === entry.id) {
          const contents = el("div", "library-trash-playlist-contents");
          entry.record.playlist.tracks.forEach((track, index) => {
            const trackRow = el("div", "library-trash-track-row");
            trackRow.append(
              el("span", "library-trash-track-index", String(index + 1).padStart(2, "0")),
              el("span", "library-trash-track-title", track.title),
              el("span", "library-trash-track-artist", (track.artists || []).join(", ") || "Unknown artist"),
              el("span", "library-trash-track-added", dateLabel(track.addedAt))
            );
            contents.append(trackRow);
          });
          if (!entry.record.playlist.tracks.length) {
            contents.append(el("p", "library-empty-inline", "This playlist has no tracks."));
          }
          section.append(contents);
        }
      });
      root.append(section);
    }
  }

  async function runEmbeddedSearch(append = false) {
    const query = embeddedQuery.trim();
    if (!query || embeddedLoading) return;
    embeddedLoading = true;
    embeddedError = "";
    if (!append) { embeddedResults = []; embeddedPage = 1; embeddedHasMore = false; }
    render();
    try {
      const result = await searchSongs(query, append ? embeddedPage + 1 : 1);
      embeddedResults = append ? [...embeddedResults, ...result.items] : result.items;
      embeddedPage = result.page;
      embeddedHasMore = result.hasMore;
    } catch (error) {
      embeddedError = error instanceof Error ? error.message : "Search failed. Please try again.";
    } finally {
      embeddedLoading = false;
      render();
      const current = root.querySelector(".library-embedded-search");
      if (current) { current.focus(); current.setSelectionRange(current.value.length, current.value.length); }
    }
  }

  function askAdd(track) {
    const record = currentRecord();
    if (!record) return;
    const addNow = () => {
      const result = library.addTrack(record.id, track);
      if (result.duplicate) showNotice("This track is already in this playlist.");
      else showNotice("Added “" + record.playlist.name + "”.");
      embeddedResults = [];
      embeddedQuery = "";
      render();
    };
    if (skipAddConfirmation) { addNow(); return; }
    let checkbox;
    modal("Add to playlist", "Add “" + track.title + "” to “" + record.playlist.name + "”?", (body) => {
      const label = el("label", "library-modal-checkbox");
      checkbox = el("input");
      checkbox.type = "checkbox";
      label.append(checkbox, el("span", "", "Do not ask again"));
      body.append(label);
    }, "Confirm", () => {
      if (checkbox.checked) {
        skipAddConfirmation = true;
        try { localStorage.setItem(preferenceKey, "skip-add-confirmation"); } catch {}
      }
      addNow();
      return true;
    });
  }

  function showNotice(message) {
    const notice = el("div", "library-inline-notice", message);
    root.append(notice);
    setTimeout(() => notice.remove(), 2400);
  }

  function openPlaylist(id) {
    activePlaylistId = id;
    view = "playlist";
    showAddPanel = false;
    embeddedResults = [];
    embeddedQuery = "";
    embeddedError = "";
    render();
  }
  function performPlaylistAction(id) {
    const record = library.list().find((item) => item.id === id);
    if (!record) return;
    modal("Playlist actions", record.playlist.name, (body) => {
      const rename = actionButton("Rename", "modal-rename", "library-modal-choice");
      rename.dataset.playlistId = id;
      const remove = actionButton("Move to Trash", "modal-remove", "library-modal-choice danger");
      remove.dataset.playlistId = id;
      body.append(rename, remove);
    }, "Close", () => true);
  }

  root.addEventListener("click", (event) => {
    const target = event.target.closest("[data-library-action]");
    if (!target) {
      if (suppressTrackClick && event.target.closest(".library-track-open")) {
        suppressTrackClick = false;
        event.preventDefault();
        return;
      }
      const trackButton = event.target.closest("[data-track-index]");
      if (trackButton && trackButton.closest(".library-track-open")) {
        const record = currentRecord();
        const track = record?.playlist.tracks[Number(trackButton.dataset.trackIndex)];
        if (track) onTrackSelect(track, trackButton);
      }
      const embedded = event.target.closest("[data-embedded-index]");
      if (embedded) {
        const track = embeddedResults[Number(embedded.dataset.embeddedIndex)];
        if (track) askAdd(track);
      }
      return;
    }
    const action = target.dataset.libraryAction;
    const id = target.dataset.playlistId;
    if (action === "new-playlist") textPrompt("New playlist", "Enter a name. You can rename it later.", "", (name) => {
      const record = library.create(name);
      activePlaylistId = record.id;
      view = "playlist";
      render();
    });
    else if (action === "open-trash") { view = "trash"; render(); }
    else if (action === "back-library") { view = "playlists"; render(); }
    else if (action === "open-playlist" && id) openPlaylist(id);
    else if (action === "playlist-actions" && id) performPlaylistAction(id);
    else if (action === "rename-playlist" && id) {
      const record = library.list().find((item) => item.id === id);
      if (record) textPrompt("Rename playlist", "Changes are saved immediately.", record.playlist.name, (name) => { library.rename(id, name); render(); });
    } else if (action === "toggle-add-songs") { showAddPanel = !showAddPanel; render(); root.querySelector(".library-embedded-search")?.focus(); }
    else if (action === "embedded-search") runEmbeddedSearch();
    else if (action === "embedded-more") runEmbeddedSearch(true);
    else if (action === "track-actions") {
      const record = currentRecord();
      const index = Number(target.dataset.trackIndex);
      const track = record?.playlist.tracks[index];
      if (!track) return;
      modal("Track actions", track.title, (body) => {
        const remove = actionButton("Remove from playlist", "modal-remove-track", "library-modal-choice danger");
        remove.dataset.trackIndex = String(index);
        body.append(remove);
      }, "Close", () => true);
    } else if (action === "restore-trash") {
      const restored = library.restoreTrash(target.dataset.trashId);
      if (restored) { showNotice("Restored."); render(); }
    } else if (action === "delete-trash") {
      confirm("Delete permanently", "This action cannot be undone.", () => { library.deleteTrash(target.dataset.trashId); render(); });
    } else if (action === "empty-trash") {
      confirm("Empty Trash", "Items in Trash will be permanently deleted and cannot be restored.", () => { library.clearTrash(); render(); });
    }
  });

  root.addEventListener("click", (event) => {
    const rename = event.target.closest("[data-library-action='modal-rename']");
    if (rename) {
      const id = rename.dataset.playlistId;
      const record = library.list().find((item) => item.id === id);
      root.querySelector(".library-modal-overlay")?.remove();
      if (record) textPrompt("Rename playlist", "Changes are saved immediately.", record.playlist.name, (name) => { library.rename(id, name); render(); });
      return;
    }
    const remove = event.target.closest("[data-library-action='modal-remove']");
    if (remove) {
      const id = remove.dataset.playlistId;
      root.querySelector(".library-modal-overlay")?.remove();
      confirm("Delete playlist", "This playlist will be moved to Trash. You can restore it later.", () => { library.remove(id); view = "playlists"; render(); });
      return;
    }
    const removeTrack = event.target.closest("[data-library-action='modal-remove-track']");
    if (removeTrack) {
      const index = Number(removeTrack.dataset.trackIndex);
      root.querySelector(".library-modal-overlay")?.remove();
      confirm("Remove track", "This track will be removed from this playlist and moved to Trash.", () => {
        const record = currentRecord();
        if (record) library.removeTrack(record.id, index);
        render();
      }, "Remove");
    }
  });

  root.addEventListener("contextmenu", (event) => {
    const playlist = event.target.closest("[data-playlist-id]");
    if (playlist) { event.preventDefault(); performPlaylistAction(playlist.dataset.playlistId); return; }
    const track = event.target.closest("[data-track-index]");
    if (track && track.closest(".library-track-row")) {
      event.preventDefault();
      const index = Number(track.dataset.trackIndex);
      const item = currentRecord()?.playlist.tracks[index];
      if (!item) return;
      modal("Track actions", item.title, (body) => {
        const remove = actionButton("Remove from playlist", "modal-remove-track", "library-modal-choice danger");
        remove.dataset.trackIndex = String(index);
        body.append(remove);
      }, "Close", () => true);
    }
  });

  root.addEventListener("pointerdown", (event) => {
    const trackRow = event.target.closest(".library-track-row");
    if (trackRow) {
      const index = Number(trackRow.dataset.trackIndex);
      pressTimer = setTimeout(() => {
        if (disposed) return;
        const item = currentRecord()?.playlist.tracks[index];
        if (item) {
          suppressTrackClick = true;
          trackRow.classList.add("is-long-pressed");
          modal("Track actions", item.title, (body) => {
            const remove = actionButton("Remove from playlist", "modal-remove-track", "library-modal-choice danger");
            remove.dataset.trackIndex = String(index);
            body.append(remove);
          }, "Close", () => true);
        }
      }, 560);
      return;
    }
    const card = event.target.closest(".library-playlist-card[data-playlist-id]");
    if (!card || event.target.closest("button")) return;
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      touchDragPointerId = event.pointerId;
      pressTimer = setTimeout(() => {
        if (disposed) return;
        touchDragging = true;
        draggedPlaylistId = card.dataset.playlistId;
        card.classList.add("is-dragging");
        const drop = root.querySelector("[data-trash-drop]");
        if (drop) drop.hidden = false;
        try { card.setPointerCapture(event.pointerId); } catch {}
      }, 460);
    } else {
      pressTimer = setTimeout(() => {
        if (disposed) return;
        card.classList.add("is-long-pressed");
        performPlaylistAction(card.dataset.playlistId);
      }, 560);
    }
  });

  root.addEventListener("pointermove", (event) => {
    if (!touchDragging || event.pointerId !== touchDragPointerId) {
      if (pressTimer && !touchDragging) {
        clearTimeout(pressTimer);
        pressTimer = null;
        touchDragPointerId = null;
      }
      return;
    }
    event.preventDefault();
    const hovered = document.elementFromPoint(event.clientX, event.clientY);
    const card = hovered?.closest(".library-playlist-card[data-playlist-id]");
    const trash = hovered?.closest("[data-trash-drop]");
    root.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
    if (card && card.dataset.playlistId !== draggedPlaylistId) card.classList.add("is-drop-target");
    if (trash) trash.classList.add("is-drop-target");
  }, { passive: false });

  root.addEventListener("pointerup", (event) => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
    if (touchDragging && event.pointerId === touchDragPointerId) {
      const hovered = document.elementFromPoint(event.clientX, event.clientY);
      applyPlaylistDrop(hovered);
      finishDrag();
      touchDragging = false;
    }
    touchDragPointerId = null;
  });
  root.addEventListener("pointercancel", () => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
    if (touchDragging) finishDrag();
    touchDragging = false;
    touchDragPointerId = null;
  });

  root.addEventListener("dragstart", (event) => {
    const card = event.target.closest("[data-playlist-id]");
    if (!card) return;
    draggedPlaylistId = card.dataset.playlistId;
    card.classList.add("is-dragging");
    const drop = root.querySelector("[data-trash-drop]");
    if (drop) drop.hidden = false;
    event.dataTransfer?.setData("text/plain", draggedPlaylistId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  });
  root.addEventListener("dragover", (event) => {
    if (!draggedPlaylistId) return;
    const card = event.target.closest("[data-playlist-id]");
    const trash = event.target.closest("[data-trash-drop]");
    if (card || trash) event.preventDefault();
    root.querySelectorAll(".is-drop-target").forEach((node) => node.classList.remove("is-drop-target"));
    (card || trash)?.classList.add("is-drop-target");
  });
  function applyPlaylistDrop(target) {
    if (!draggedPlaylistId) return;
    const from = draggedPlaylistId;
    const toCard = target?.closest?.(".library-playlist-card[data-playlist-id]");
    const trash = target?.closest?.("[data-trash-drop]");
    if (trash) {
      confirm("Delete playlist", "This playlist will be moved to Trash.", () => { library.remove(from); render(); });
    } else if (toCard && toCard.dataset.playlistId !== from) {
      const ids = [...root.querySelectorAll(".library-playlist-card[data-playlist-id]")].map((item) => item.dataset.playlistId);
      const fromIndex = ids.indexOf(from);
      const toIndex = ids.indexOf(toCard.dataset.playlistId);
      if (fromIndex >= 0 && toIndex >= 0) {
        ids.splice(fromIndex, 1);
        ids.splice(toIndex, 0, from);
        library.reorder(ids);
        playlistSort = "manual";
        render();
      }
    }
  }
  root.addEventListener("drop", (event) => {
    if (!draggedPlaylistId) return;
    event.preventDefault();
    applyPlaylistDrop(event.target);
    finishDrag();
  });
  root.addEventListener("dragend", finishDrag);

  function finishDrag() {
    draggedPlaylistId = null;
    root.querySelectorAll(".is-dragging,.is-drop-target").forEach((node) => node.classList.remove("is-dragging", "is-drop-target"));
    const drop = root.querySelector("[data-trash-drop]");
    if (drop) drop.hidden = true;
  }

  render();
  return Object.freeze({
    openPlaylist,
    refresh() { render(); },
    getCurrentPlaylist() { return currentRecord(); },
    destroy() { disposed = true; if (pressTimer) clearTimeout(pressTimer); finishDrag(); root.replaceChildren(); }
  });
}
