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
  let activeTrack = null;
  let requestToken = 0;
  let previousFocus = null;
  const onOpen = options.onOpen ?? (() => {});
  const onClose = options.onClose ?? (() => {});

  const overlay = document.createElement("div");
  overlay.className = "track-dialog-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <section class="track-dialog" role="dialog" aria-modal="true" aria-labelledby="track-dialog-title" tabindex="-1">
      <button class="dialog-close" type="button" aria-label="Close dialog" data-dialog-close>×</button>
      <div class="track-dialog-scroll">
        <header class="track-dialog-header">
          <img class="track-cover" alt="" />
          <div class="track-heading"><p class="eyebrow">TRACK DETAILS</p><h2 id="track-dialog-title"></h2><p class="track-artists"></p><p class="track-album"></p></div>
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
        <footer class="track-dialog-footer"><span class="track-duration"></span><span>Details are loaded on demand</span></footer>
      </div>
    </section>`;
  root.append(overlay);

  const dialog = overlay.querySelector(".track-dialog");
  const title = overlay.querySelector("#track-dialog-title");
  const cover = overlay.querySelector(".track-cover");
  const artists = overlay.querySelector(".track-artists");
  const album = overlay.querySelector(".track-album");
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
    artists.textContent = activeTrack.artists.join(", ") || "Unknown artist";
    album.textContent = activeTrack.album ?? "Album unavailable";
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
    if (event.target.closest("[data-load-track-details]")) requestTrackDetails();
    if (event.target.closest("[data-load-genres]")) requestMetadata("genres");
    if (event.target.closest("[data-load-lyrics]")) requestMetadata("lyrics");
    if (event.target.closest("[data-load-more-info]")) requestMoreInfo();
  });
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
