import { normalizeTrack } from "../domain/track.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}
function durationLabel(durationMs) {
  if (!Number.isFinite(durationMs)) return "Duration unavailable";
  const seconds = Math.floor(durationMs / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function createTrackDetailDialog(options = {}) {
  const root = options.root ?? document.body;
  const loadGenres = options.loadGenres ?? (async () => { throw new Error("No genre metadata provider is configured."); });
  const loadLyrics = options.loadLyrics ?? (async () => { throw new Error("No lyrics provider is configured."); });
  const loadTrackDetails = options.loadTrackDetails ?? (async () => { throw new Error("No Kugou track-detail provider is configured."); });
  const loadMoreInfo = options.loadMoreInfo ?? (async () => { throw new Error("No recording metadata provider is configured."); });
  const downloadManager = options.downloadManager ?? null;
  let downloadOptions = [];
  let currentDownloadTaskId = null;
  let activeTrack = null;
  let requestToken = 0;
  let previousFocus = null;
  const onOpen = options.onOpen ?? (() => {});
  const onClose = options.onClose ?? (() => {});
  const onOpenAlbum = options.onOpenAlbum ?? (() => {});
  const onOpenArtist = options.onOpenArtist ?? (() => {});
  const onAddToPlaylist = options.onAddToPlaylist ?? (() => {});

  const overlay = document.createElement("div");
  overlay.className = "track-dialog-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <section class="track-dialog" role="dialog" aria-modal="true" aria-labelledby="track-dialog-title" tabindex="-1">
      <button class="dialog-close" type="button" aria-label="Close dialog" data-dialog-close>×</button>
      <div class="track-dialog-scroll">
        <header class="track-dialog-header">
          <img class="track-cover" alt="" />
          <div class="track-heading"><p class="eyebrow">TRACK DETAILS</p><h2 id="track-dialog-title"></h2><p class="track-artists"></p><p class="track-album"></p><div class="track-entity-actions"><button type="button" class="track-entity-action" data-add-track-to-playlist>Add to playlist</button></div></div>
        </header>
        <section class="track-id-lookup">
          <button type="button" class="text-action" data-load-track-details>[ Load song details by Kugou ID ]</button>
          <div class="track-id-result" data-track-details-result hidden></div>
        </section>
        <section class="producer-section"><h3>Producers</h3><div class="producer-chips"></div></section>
        <nav class="detail-tabs" aria-label="Track information">
          <button type="button" class="detail-tab is-active" data-detail-tab="genres" aria-selected="true">Genre &amp; Tags</button>
          <button type="button" class="detail-tab" data-detail-tab="lyrics" aria-selected="false">Lyrics</button>
          <button type="button" class="detail-tab" data-detail-tab="more-info" aria-selected="false">More info</button>
          <button type="button" class="detail-tab" data-detail-tab="download" aria-selected="false">Download</button>
        </nav>
        <section class="detail-panel" data-detail-panel="genres">
          <div class="lazy-placeholder"><p>Genre information has not been requested.</p><button type="button" class="text-action" data-load-genres>[ Show genre &amp; tags ]</button></div>
          <div class="lazy-result" data-genre-result hidden></div>
        </section>
        <section class="detail-panel" data-detail-panel="lyrics" hidden>
          <div class="lazy-placeholder"><p>Lyrics have not been requested.</p><button type="button" class="text-action" data-load-lyrics>[ Show lyrics ]</button></div>
          <div class="lazy-result lyrics-result" data-lyrics-result hidden></div>
        </section>
        <section class="detail-panel" data-detail-panel="more-info" hidden>
          <div class="lazy-placeholder"><p>Release information has not been requested.</p><button type="button" class="text-action" data-load-more-info>[ Search release information ]</button></div>
          <div class="lazy-result track-more-info" data-more-info-result hidden></div>
        </section>
        <section class="detail-panel" data-detail-panel="download" hidden>
          <div class="download-placeholder">
            <p data-download-message>Paste a direct audio-file URL that you are permitted to save. This does not resolve Kugou share pages or bypass platform restrictions.</p>
            <label class="download-source-label"><span>Direct audio URL</span><input type="url" inputmode="url" autocomplete="off" spellcheck="false" data-download-source-url placeholder="https://example.com/audio.mp3" aria-label="Direct audio file URL"></label>
            <label class="download-permission"><input type="checkbox" data-download-permission> <span>I have permission to download this audio file.</span></label>
            <button type="button" class="text-action" data-load-download-options>[ Check audio URL ]</button>
          </div>
          <div class="download-options-container" data-download-options-container hidden>
            <label class="download-quality-label"><span>Audio quality</span><select data-download-quality aria-label="Audio quality"></select></label>
            <div class="download-option-details" data-download-option-details></div>
            <button type="button" class="button button-primary download-start-button" data-start-download disabled>Download</button>
            <div class="download-task" data-download-task hidden aria-live="polite"></div>
          </div>
        </section>
        <footer class="track-dialog-footer"><span class="track-duration"></span><span>Details are loaded on demand</span></footer>
      </div>
    </section>`;
  root.append(overlay);

  const dialog = overlay.querySelector(".track-dialog");
  const title = overlay.querySelector("#track-dialog-title");
  const cover = overlay.querySelector(".track-cover");
  const artists = overlay.querySelector(".track-artists");
  const album = overlay.querySelector(".track-album");
  const addTrackToPlaylistButton = overlay.querySelector("[data-add-track-to-playlist]");
  const producers = overlay.querySelector(".producer-chips");
  const duration = overlay.querySelector(".track-duration");
  const trackDetailsButton = overlay.querySelector("[data-load-track-details]");
  const trackDetailsResult = overlay.querySelector("[data-track-details-result]");
  const genrePlaceholder = overlay.querySelector('[data-detail-panel="genres"] .lazy-placeholder');
  const lyricsPlaceholder = overlay.querySelector('[data-detail-panel="lyrics"] .lazy-placeholder');
  const genreResult = overlay.querySelector("[data-genre-result]");
  const lyricsResult = overlay.querySelector("[data-lyrics-result]");
  const moreInfoPlaceholder = overlay.querySelector('[data-detail-panel="more-info"] .lazy-placeholder');
  const moreInfoResult = overlay.querySelector("[data-more-info-result]");
  const downloadPlaceholder = overlay.querySelector(".download-placeholder");
  const downloadMessage = overlay.querySelector("[data-download-message]");
  const downloadSourceInput = overlay.querySelector("[data-download-source-url]");
  const downloadPermissionInput = overlay.querySelector("[data-download-permission]");
  const downloadOptionsButton = overlay.querySelector("[data-load-download-options]");
  const downloadOptionsContainer = overlay.querySelector("[data-download-options-container]");
  const downloadQualitySelect = overlay.querySelector("[data-download-quality]");
  const downloadOptionDetails = overlay.querySelector("[data-download-option-details]");
  const downloadStartButton = overlay.querySelector("[data-start-download]");
  const downloadTaskContainer = overlay.querySelector("[data-download-task]");

  function setTab(tab) {
    overlay.querySelectorAll("[data-detail-tab]").forEach((button) => {
      const selected = button.dataset.detailTab === tab;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    overlay.querySelectorAll("[data-detail-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.detailPanel !== tab;
    });
  }

  function renderGenreResult(result) {
    const items = Array.isArray(result) ? result : result?.tags ?? result?.genres ?? [];
    genrePlaceholder.hidden = true;
    genreResult.hidden = false;
    genreResult.replaceChildren();
    if (!items.length) {
      genreResult.textContent = "No genre or tag metadata was found.";
      return;
    }
    for (const item of items) {
      const chip = document.createElement("span");
      chip.className = "metadata-chip";
      chip.textContent = typeof item === "string" ? item : item.label ?? item.name ?? "";
      if (chip.textContent) genreResult.append(chip);
    }
  }

  async function requestMetadata(kind) {
    if (!activeTrack) return;
    const token = requestToken;
    const isGenre = kind === "genres";
    const placeholder = isGenre ? genrePlaceholder : lyricsPlaceholder;
    const container = isGenre ? genreResult : lyricsResult;
    const button = placeholder.querySelector("button");
    button.disabled = true;
    button.textContent = isGenre ? "Loading genre metadata..." : "Loading lyrics...";
    try {
      const result = isGenre ? await loadGenres(activeTrack) : await loadLyrics(activeTrack);
      if (token !== requestToken || overlay.hidden) return;
      if (isGenre) {
        renderGenreResult(result);
      } else {
        const text = typeof result === "string" ? result : result?.text ?? result?.lyrics ?? "";
        placeholder.hidden = true;
        container.hidden = false;
        container.textContent = text || "No lyrics were found for this track.";
      }
    } catch (error) {
      if (token !== requestToken || overlay.hidden) return;
      button.disabled = false;
      button.textContent = isGenre ? "[ Retry genre & tags ]" : "[ Retry lyrics ]";
      const status = document.createElement("p");
      status.className = "inline-error";
      status.textContent = error instanceof Error ? error.message : "The request could not be completed.";
      placeholder.querySelector(".inline-error")?.remove();
      placeholder.append(status);
    }
  }


  async function requestMoreInfo() {
    if (!activeTrack) return;
    const token = requestToken;
    const button = moreInfoPlaceholder.querySelector("button");
    button.disabled = true;
    button.textContent = "Searching release information...";
    try {
      const result = await loadMoreInfo(activeTrack);
      if (token !== requestToken || overlay.hidden) return;
      const releases = Array.isArray(result?.releases) ? result.releases : [];
      const fields = [
        ["Recording", result?.title],
        ["Artist", Array.isArray(result?.artists) ? result.artists.join(", ") : result?.artists],
        ["First release", result?.firstReleaseDate],
        ["ISRC", Array.isArray(result?.isrcs) ? result.isrcs.join(", ") : result?.isrcs],
        ["MusicBrainz ID", result?.recordingId]
      ].filter(([, value]) => value !== null && value !== undefined && value !== "");
      moreInfoResult.replaceChildren();
      const addField = (label, value) => {
        const item = document.createElement("div");
        item.className = "track-more-info-item";
        const key = document.createElement("span");
        key.className = "track-more-info-label";
        key.textContent = label;
        const content = document.createElement("span");
        content.className = "track-more-info-value";
        content.textContent = String(value);
        item.append(key, content);
        moreInfoResult.append(item);
      };
      for (const [label, value] of fields) addField(label, value);
      if (releases.length) {
        const heading = document.createElement("h4");
        heading.className = "track-release-heading";
        heading.textContent = "Matched releases";
        moreInfoResult.append(heading);
        for (const release of releases) {
          const parts = [release.title, release.date, release.country, release.trackCount ? release.trackCount + " tracks" : "", release.format].filter(Boolean);
          addField("Release", parts.join(" · "));
        }
      }
      if (!fields.length && !releases.length) {
        const empty = document.createElement("p");
        empty.textContent = "No matching release information was found.";
        moreInfoResult.append(empty);
      }
      const source = document.createElement("p");
      source.className = "track-more-info-source";
      source.textContent = "Source: MusicBrainz · Community-maintained metadata";
      moreInfoResult.append(source);
      moreInfoPlaceholder.hidden = true;
      moreInfoResult.hidden = false;
    } catch (error) {
      if (token !== requestToken || overlay.hidden) return;
      button.disabled = false;
      button.textContent = "[ Retry release information ]";
      const status = document.createElement("p");
      status.className = "inline-error";
      status.textContent = error instanceof Error ? error.message : "Release information could not be loaded.";
      moreInfoPlaceholder.querySelector(".inline-error")?.remove();
      moreInfoPlaceholder.append(status);
    } finally {
      if (token === requestToken) button.disabled = false;
    }
  }


  function selectedDownloadOption() {
    return downloadOptions.find((option) => option.id === downloadQualitySelect.value) ?? null;
  }

  function renderDownloadOptionDetails(option) {
    downloadOptionDetails.replaceChildren();
    if (!option) {
      downloadStartButton.disabled = true;
      return;
    }
    const parts = [
      option.codec,
      option.bitrateKbps ? Math.round(option.bitrateKbps) + " kbps" : "",
      option.sampleRateHz ? (option.sampleRateHz / 1000).toLocaleString() + " kHz" : "",
      option.bitDepth ? option.bitDepth + "-bit" : "",
      option.sizeBytes ? (option.sizeBytes / (1024 * 1024)).toFixed(1) + " MB" : "",
      option.sourceLabel
    ].filter(Boolean);
    const detail = document.createElement("p");
    detail.textContent = parts.join(" · ") || option.format.toUpperCase();
    downloadOptionDetails.append(detail);
    downloadStartButton.disabled = false;
  }

  function renderDownloadTask(task) {
    downloadTaskContainer.replaceChildren();
    downloadTaskContainer.hidden = false;
    const heading = document.createElement("p");
    heading.className = "download-task-status";
    const statusLabels = {
      downloading: "Downloading",
      completed: "Download ready",
      failed: "Download failed",
      cancelled: "Download cancelled"
    };
    heading.textContent = statusLabels[task.status] || task.status;
    downloadTaskContainer.append(heading);

    if (task.status === "downloading") {
      const progress = document.createElement("progress");
      progress.max = 100;
      progress.value = task.progress ?? 0;
      progress.className = "download-progress";
      progress.setAttribute("aria-label", "Download progress");
      downloadTaskContainer.append(progress);
      const numbers = document.createElement("span");
      numbers.className = "download-task-meta";
      const loaded = (task.loadedBytes / (1024 * 1024)).toFixed(1) + " MB";
      const total = task.totalBytes > 0 ? " / " + (task.totalBytes / (1024 * 1024)).toFixed(1) + " MB" : "";
      numbers.textContent = loaded + total;
      downloadTaskContainer.append(numbers);
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "text-action";
      cancel.dataset.cancelDownload = "";
      cancel.textContent = "[ Cancel ]";
      downloadTaskContainer.append(cancel);
    } else if (task.status === "failed" || task.status === "cancelled") {
      const error = document.createElement("p");
      error.className = "inline-error";
      error.textContent = task.error || "The download did not complete.";
      downloadTaskContainer.append(error);
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "text-action";
      retry.dataset.retryDownload = "";
      retry.textContent = "[ Retry download ]";
      downloadTaskContainer.append(retry);
    } else if (task.status === "completed") {
      const filename = document.createElement("p");
      filename.className = "download-task-meta";
      filename.textContent = task.filename;
      downloadTaskContainer.append(filename);
    }
  }

  async function requestDownloadOptions() {
    if (!activeTrack) return;
    if (!downloadManager) {
      downloadMessage.textContent = "No authorized audio source is connected to this app.";
      downloadOptionsButton.disabled = true;
      return;
    }
    const token = requestToken;
    downloadOptionsButton.disabled = true;
    downloadOptionsButton.textContent = "Checking audio sources...";
    downloadMessage.textContent = "Checking for authorized audio variants...";
    try {
      const result = await downloadManager.getOptions(activeTrack, {
        sourceUrl: downloadSourceInput.value,
        userConfirmed: downloadPermissionInput.checked
      });
      if (token !== requestToken || overlay.hidden) return;
      downloadOptions = result;
      downloadQualitySelect.replaceChildren();
      if (!downloadOptions.length) {
        downloadOptionsContainer.hidden = true;
        downloadPlaceholder.hidden = false;
        downloadMessage.textContent = downloadSourceInput.value.trim()
          ? "No usable direct audio file was found. Check the URL and permission confirmation."
          : "Paste a direct audio-file URL to make a download option available.";
        downloadOptionsButton.textContent = "[ Check again ]";
        return;
      }
      for (const option of downloadOptions) {
        const item = document.createElement("option");
        item.value = option.id;
        const specs = [
          option.label,
          option.format.toUpperCase(),
          option.bitrateKbps ? Math.round(option.bitrateKbps) + " kbps" : ""
        ].filter(Boolean);
        item.textContent = [...new Set(specs)].join(" · ");
        downloadQualitySelect.append(item);
      }
      downloadPlaceholder.hidden = true;
      downloadOptionsContainer.hidden = false;
      renderDownloadOptionDetails(selectedDownloadOption());
    } catch (error) {
      if (token !== requestToken || overlay.hidden) return;
      downloadMessage.textContent = error instanceof Error ? error.message : "Audio options could not be loaded.";
      downloadOptionsButton.textContent = "[ Retry ]";
    } finally {
      if (token === requestToken) downloadOptionsButton.disabled = false;
    }
  }

  async function startTrackDownload(retry = false) {
    if (!downloadManager || !activeTrack) return;
    const option = retry ? null : selectedDownloadOption();
    if (!retry && !option) return;
    downloadStartButton.disabled = true;
    try {
      const handle = retry
        ? downloadManager.retry(currentDownloadTaskId, { onUpdate: renderDownloadTask })
        : downloadManager.start(activeTrack, option, { onUpdate: renderDownloadTask });
      currentDownloadTaskId = handle.id;
      const result = await handle.promise;
      if (currentDownloadTaskId === handle.id && !overlay.hidden) renderDownloadTask(result);
    } catch (error) {
      downloadTaskContainer.hidden = false;
      downloadTaskContainer.textContent = error instanceof Error ? error.message : "The download could not be started.";
      downloadStartButton.disabled = false;
    }
  }

  async function requestTrackDetails() {
    if (!activeTrack) return;
    const token = requestToken;
    trackDetailsButton.disabled = true;
    trackDetailsButton.textContent = "Loading song details...";
    trackDetailsResult.hidden = true;
    trackDetailsResult.replaceChildren();
    try {
      const result = await loadTrackDetails(activeTrack);
      if (token !== requestToken || overlay.hidden) return;
      const fields = [
        ["Title", result.title],
        ["Artist", result.artists],
        ["Album", result.album],
        ["Duration", result.durationMs ? durationLabel(result.durationMs) : ""],
        ["Kugou Hash", result.hash],
        ["Singer ID", result.singerId],
        ["Bit rate", result.bitRate ? result.bitRate + " kbps" : ""]
      ].filter(([, value]) => value !== null && value !== undefined && value !== "");
      for (const [label, value] of fields) {
        const item = document.createElement("div");
        item.className = "track-id-item";
        const key = document.createElement("span");
        key.className = "track-id-label";
        key.textContent = label;
        const content = document.createElement("span");
        content.className = "track-id-value";
        content.textContent = String(value);
        item.append(key, content);
        trackDetailsResult.append(item);
      }
      if (result.coverUrl) {
        cover.src = result.coverUrl;
        cover.hidden = false;
      }
      trackDetailsResult.hidden = false;
      trackDetailsButton.textContent = "[ Refresh song details ]";
    } catch (error) {
      if (token !== requestToken || overlay.hidden) return;
      trackDetailsButton.textContent = "[ Retry song details ]";
      const message = document.createElement("p");
      message.className = "inline-error";
      message.textContent = error instanceof Error ? error.message : "Song details could not be loaded.";
      trackDetailsResult.replaceChildren(message);
      trackDetailsResult.hidden = false;
    } finally {
      if (token === requestToken) trackDetailsButton.disabled = false;
    }
  }

  function open(input, trigger) {
    activeTrack = normalizeTrack(input);
    requestToken += 1;
    previousFocus = trigger ?? document.activeElement;
    title.textContent = activeTrack.title;
    artists.replaceChildren();
    if (activeTrack.artists.length) {
      const artistId = activeTrack.identifiers.find((item) => item.provider === "kugou-artist-id")?.id ?? "";
      activeTrack.artists.forEach((name, index) => {
        if (index) artists.append(document.createTextNode(", "));
        const link = document.createElement("button");
        link.type = "button";
        link.className = "track-entity-link";
        link.dataset.openTrackArtist = name;
        if (artistId && index === 0) link.dataset.artistId = artistId;
        link.textContent = name;
        artists.append(link);
      });
    } else {
      artists.textContent = "Unknown artist";
    }
    album.replaceChildren();
    if (activeTrack.album) {
      album.append(document.createTextNode("Album · "));
      const albumLink = document.createElement("button");
      albumLink.type = "button";
      albumLink.className = "track-entity-link";
      albumLink.dataset.openTrackAlbum = activeTrack.album;
      const albumId = activeTrack.identifiers.find((item) => item.provider === "kugou-album-id")?.id;
      if (albumId) albumLink.dataset.albumId = albumId;
      albumLink.textContent = activeTrack.album;
      album.append(albumLink);
    } else {
      album.textContent = "Album unavailable";
    }
    addTrackToPlaylistButton.hidden = typeof options.onAddToPlaylist !== "function";
    duration.textContent = durationLabel(activeTrack.durationMs);
    trackDetailsResult.replaceChildren();
    trackDetailsResult.hidden = true;
    const hasKugouHash = activeTrack.identifiers.some((item) => item.provider === "kugou-hash" && /^[a-f\\d]{32}$/i.test(item.id));
    trackDetailsButton.disabled = !hasKugouHash;
    trackDetailsButton.textContent = hasKugouHash ? "[ Load song details by Kugou ID ]" : "Kugou hash ID unavailable for this track";
    cover.hidden = !activeTrack.coverUrl;
    cover.removeAttribute("src");
    if (activeTrack.coverUrl) cover.src = activeTrack.coverUrl;
    cover.alt = activeTrack.coverUrl ? activeTrack.title + " cover" : "";
    producers.replaceChildren();
    if (activeTrack.producers.length) {
      for (const producer of activeTrack.producers) {
        const chip = document.createElement("span");
        chip.className = "producer-chip";
        chip.textContent = producer;
        producers.append(chip);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "muted";
      empty.textContent = "No producer information";
      producers.append(empty);
    }
    downloadOptions = [];
    currentDownloadTaskId = null;
    downloadQualitySelect.replaceChildren();
    downloadOptionDetails.replaceChildren();
    downloadTaskContainer.replaceChildren();
    downloadTaskContainer.hidden = true;
    downloadOptionsContainer.hidden = true;
    downloadPlaceholder.hidden = false;
    downloadMessage.textContent = "Paste a direct audio-file URL that you are permitted to save.";
    downloadSourceInput.value = "";
    downloadPermissionInput.checked = false;
    downloadOptionsButton.disabled = false;
    downloadOptionsButton.textContent = "[ Check available audio ]";
    downloadStartButton.disabled = true;

    for (const [placeholder, container, label] of [
      [genrePlaceholder, genreResult, "[ Show genre & tags ]"],
      [lyricsPlaceholder, lyricsResult, "[ Show lyrics ]"],
      [moreInfoPlaceholder, moreInfoResult, "[ Search release information ]"]
    ]) {
      placeholder.hidden = false;
      container.hidden = true;
      container.replaceChildren();
      const button = placeholder.querySelector("button");
      button.disabled = false;
      button.textContent = label;
      placeholder.querySelector(".inline-error")?.remove();
    }
    setTab("genres");
    overlay.hidden = false;
    document.body.classList.add("dialog-open");
    dialog.focus();
    onOpen(activeTrack);
  }

  function close(reason = "manual") {
    if (overlay.hidden) return;
    requestToken += 1;
    overlay.hidden = true;
    document.body.classList.remove("dialog-open");
    if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
    onClose(reason, activeTrack);
  }

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-dialog-close]")) return close();
    const tab = event.target.closest("[data-detail-tab]");
    if (tab) setTab(tab.dataset.detailTab);
    const albumLink = event.target.closest("[data-open-track-album]");
    if (albumLink && activeTrack) {
      const albumId = albumLink.dataset.albumId;
      close("history");
      onOpenAlbum({
        id: albumId || "",
        name: albumLink.dataset.openTrackAlbum,
        artist: activeTrack.artists.join(", "),
        coverUrl: activeTrack.coverUrl
      });
    }
    const artistLink = event.target.closest("[data-open-track-artist]");
    if (artistLink && activeTrack) {
      close("history");
      onOpenArtist({
        id: artistLink.dataset.artistId || "",
        name: artistLink.dataset.openTrackArtist
      });
    }
    if (event.target.closest("[data-add-track-to-playlist]") && activeTrack) {
      onAddToPlaylist(activeTrack);
    }
    if (event.target.closest("[data-load-track-details]")) requestTrackDetails();
    if (event.target.closest("[data-load-genres]")) requestMetadata("genres");
    if (event.target.closest("[data-load-lyrics]")) requestMetadata("lyrics");
    if (event.target.closest("[data-load-more-info]")) requestMoreInfo();
    if (event.target.closest("[data-load-download-options]")) requestDownloadOptions();
    if (event.target.closest("[data-start-download]")) startTrackDownload();
    if (event.target.closest("[data-cancel-download]") && currentDownloadTaskId) downloadManager?.cancel(currentDownloadTaskId);
    if (event.target.closest("[data-retry-download]") && currentDownloadTaskId) startTrackDownload(true);
  });
  downloadQualitySelect.addEventListener("change", () => renderDownloadOptionDetails(selectedDownloadOption()));
  document.addEventListener("keydown", (event) => {
    if (overlay.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); close(); }
    if (event.key === "Tab") {
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  return Object.freeze({ open, close, isOpen() { return !overlay.hidden; }, destroy() { close(); overlay.remove(); } });
}
