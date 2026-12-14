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
  const downloadService = options.downloadService ?? null;
  let bridgeHealth = null;
  let currentLoginSessionId = null;
  let loginPollTimer = null;
  let downloadPollTimer = null;
  let currentDownloadTaskId = null;
  let activeTrack = null;
  let requestToken = 0;
  let previousFocus = null;
  const onOpen = options.onOpen ?? (() => {});
  const onClose = options.onClose ?? (() => {});
  const onOpenAlbum = options.onOpenAlbum ?? (() => {});
  const onOpenArtist = options.onOpenArtist ?? (() => {});
  const onAddToPlaylist = options.onAddToPlaylist ?? (() => {});
  const onPlayTrack = options.onPlayTrack ?? null;
  const onQueueTrack = options.onQueueTrack ?? null;

  const overlay = document.createElement("div");
  overlay.className = "track-dialog-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <section class="track-dialog" role="dialog" aria-modal="true" aria-labelledby="track-dialog-title" tabindex="-1">
      <button class="dialog-close" type="button" aria-label="Close dialog" data-dialog-close>×</button>
      <div class="track-dialog-scroll">
        <header class="track-dialog-header">
          <img class="track-cover" alt="" />
          <div class="track-heading"><p class="eyebrow">TRACK DETAILS</p><h2 id="track-dialog-title"></h2><p class="track-artists"></p><p class="track-album"></p><div class="track-entity-actions"><button type="button" class="track-entity-action" data-track-play-now>Play now</button><button type="button" class="track-entity-action" data-track-queue>Add to queue</button><button type="button" class="track-entity-action" data-add-track-to-playlist>Add to playlist</button></div></div>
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
            <p data-download-message>Connect to the local mgd bridge in Termux to use your existing Kugou login and download workflow.</p>
            <div class="download-connection-row">
              <span data-download-bridge-status>Connection not checked</span>
              <button type="button" class="text-action" data-check-download-bridge>Check local connection</button>
            </div>
            <details class="download-help" data-download-help hidden>
              <summary>How to connect Termux</summary>
              <p>Run the bridge in Termux on the same Android device as this browser.</p>
              <p class="download-help-label">Already installed? Start the local bridge:</p>
              <div class="download-help-command">
                <pre><code data-termux-start-command>cd ~/kugou-toolkit-mgd-bridge && ./mgd-bridge</code></pre>
                <button type="button" class="text-action" data-copy-termux="start">Copy command</button>
              </div>
              <details class="download-help-first-time">
                <summary>First-time setup</summary>
                <p>Build the bridge in Termux. This does not install mgd itself; the existing executable must already be at <code>~/mgd/mgd</code>.</p>
                <pre><code data-termux-setup-commands>pkg update
pkg install golang
mkdir -p ~/kugou-toolkit-mgd-bridge
cd ~/kugou-toolkit-mgd-bridge
curl -fL https://raw.githubusercontent.com/KmTnZ/Kugou-Toolkit/main/tools/mgd-bridge-source.tar.gz -o mgd-bridge-source.tar.gz
tar -xzf mgd-bridge-source.tar.gz
go test ./...
go build -o mgd-bridge .
./mgd-bridge</code></pre>
                <button type="button" class="text-action" data-copy-termux="setup">Copy setup commands</button>
                <p>Optional: install <code>ffmpeg</code> with <code>pkg install ffmpeg</code> if you need output format conversion.</p>
              </details>
              <p>Keep the Termux process running, then return here and select <strong>Check local connection</strong>. The bridge must stay on <code>127.0.0.1</code>; do not expose port <code>8765</code> to your network.</p>
            </details>
            <div class="download-login-panel" data-download-login-panel hidden>
              <button type="button" class="button button-primary" data-start-kugou-login>Sign in with Kugou QR code</button>
              <div class="download-qr-panel" data-download-qr-panel hidden>
                <img data-download-qr-image alt="Kugou QR login code" />
                <p data-download-login-status>Waiting for QR code...</p>
                <button type="button" class="text-action" data-cancel-kugou-login>Cancel login</button>
              </div>
            </div>
          </div>
          <div class="download-options-container" data-download-options-container hidden>
            <label class="download-quality-label"><span>Audio quality</span><select data-download-quality aria-label="Audio quality"></select></label>
            <label class="download-quality-label download-format-label"><span>Output format</span><select data-download-format aria-label="Output format"></select></label>
            <div class="download-option-details" data-download-option-details></div>
            <button type="button" class="button button-primary download-start-button" data-start-download disabled>Download to this device</button>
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
  const playTrackButton = overlay.querySelector("[data-track-play-now]");
  const queueTrackButton = overlay.querySelector("[data-track-queue]");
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
  const downloadBridgeStatus = overlay.querySelector("[data-download-bridge-status]");
  const downloadCheckButton = overlay.querySelector("[data-check-download-bridge]");
  const downloadHelp = overlay.querySelector("[data-download-help]");
  const downloadLoginPanel = overlay.querySelector("[data-download-login-panel]");
  const downloadLoginButton = overlay.querySelector("[data-start-kugou-login]");
  const downloadQrPanel = overlay.querySelector("[data-download-qr-panel]");
  const downloadQrImage = overlay.querySelector("[data-download-qr-image]");
  const downloadLoginStatus = overlay.querySelector("[data-download-login-status]");
  const downloadCancelLoginButton = overlay.querySelector("[data-cancel-kugou-login]");
  const downloadOptionsContainer = overlay.querySelector("[data-download-options-container]");
  const downloadQualitySelect = overlay.querySelector("[data-download-quality]");
  const downloadFormatSelect = overlay.querySelector("[data-download-format]");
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
    if (tab === "download" && !bridgeHealth) void checkDownloadBridge();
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
    return {
      quality: downloadQualitySelect.value || "128",
      format: downloadFormatSelect.value || "original"
    };
  }

  function renderDownloadOptionDetails(selection = selectedDownloadOption()) {
    downloadOptionDetails.replaceChildren();
    const qualityLabel = downloadQualitySelect.selectedOptions[0]?.textContent || selection.quality;
    const formatLabel = downloadFormatSelect.selectedOptions[0]?.textContent || selection.format;
    const detail = document.createElement("p");
    detail.textContent = qualityLabel + " · Output: " + formatLabel + " · Automatic quality fallback is disabled.";
    downloadOptionDetails.append(detail);
    downloadStartButton.disabled = !bridgeHealth?.authenticated;
  }

  function clearDownloadTimers() {
    if (loginPollTimer) clearInterval(loginPollTimer);
    if (downloadPollTimer) clearInterval(downloadPollTimer);
    loginPollTimer = null;
    downloadPollTimer = null;
  }

  function populateDownloadChoices(capabilities) {
    downloadQualitySelect.replaceChildren();
    downloadFormatSelect.replaceChildren();
    for (const option of capabilities.qualities || []) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      downloadQualitySelect.append(item);
    }
    for (const option of capabilities.formats || []) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      downloadFormatSelect.append(item);
    }
    if ([...downloadQualitySelect.options].some((item) => item.value === "128")) {
      downloadQualitySelect.value = "128";
    }
    downloadFormatSelect.value = "original";
    renderDownloadOptionDetails();
  }

  async function checkDownloadBridge() {
    if (!downloadService) {
      downloadMessage.textContent = "The local mgd bridge is not configured in this app build.";
      downloadBridgeStatus.textContent = "Unavailable";
      downloadHelp.hidden = false;
      downloadHelp.open = true;
      return;
    }
    downloadCheckButton.disabled = true;
    downloadBridgeStatus.textContent = "Checking...";
    try {
      bridgeHealth = await downloadService.health();
      if (!bridgeHealth.connected) {
        throw new Error("mgd was not found. Check the executable path in the Termux bridge command.");
      }
      downloadBridgeStatus.textContent = "Local mgd connected";
      downloadHelp.hidden = true;
      downloadHelp.open = false;
      populateDownloadChoices(bridgeHealth);
      downloadLoginPanel.hidden = !!bridgeHealth.authenticated;
      downloadOptionsContainer.hidden = !bridgeHealth.authenticated;
      downloadStartButton.disabled = !bridgeHealth.authenticated;
      downloadMessage.textContent = bridgeHealth.authenticated
        ? "Kugou is logged in on this device. Choose quality and output format below."
        : "mgd is ready, but Kugou is not logged in. Sign in with the QR code below.";
    } catch (error) {
      bridgeHealth = null;
      downloadBridgeStatus.textContent = "Not connected";
      downloadHelp.hidden = false;
      downloadHelp.open = true;
      downloadLoginPanel.hidden = true;
      downloadOptionsContainer.hidden = true;
      downloadMessage.textContent = error instanceof Error
        ? error.message
        : "Start the local mgd bridge in Termux and retry.";
    } finally {
      downloadCheckButton.disabled = false;
    }
  }

  async function pollKugouLogin(id) {
    try {
      const status = await downloadService.loginStatus(id);
      if (status.status === "scanned") {
        downloadLoginStatus.textContent = status.message || "QR code scanned. Confirm the login in Kugou.";
        return;
      }
      if (status.qrAvailable && !downloadQrImage.getAttribute("src")) {
        downloadQrImage.src = downloadService.qrUrl(id) + "?v=" + Date.now();
      }
      downloadLoginStatus.textContent = status.qrAvailable
        ? (status.message || "Waiting for you to scan the QR code...")
        : "Generating the QR code...";
      if (status.status === "completed" || status.authenticated) {
        clearInterval(loginPollTimer);
        loginPollTimer = null;
        currentLoginSessionId = null;
        downloadQrPanel.hidden = true;
        await checkDownloadBridge();
      } else if (status.status === "failed" || status.status === "cancelled") {
        clearInterval(loginPollTimer);
        loginPollTimer = null;
        downloadLoginStatus.textContent = status.message || "QR login did not complete.";
        downloadLoginButton.disabled = false;
      }
    } catch (error) {
      clearInterval(loginPollTimer);
      loginPollTimer = null;
      downloadLoginStatus.textContent = error instanceof Error ? error.message : "Login status could not be checked.";
      downloadLoginButton.disabled = false;
    }
  }

  async function startKugouLogin() {
    if (!downloadService) return;
    downloadLoginButton.disabled = true;
    downloadLoginStatus.textContent = "Requesting a Kugou QR code...";
    downloadQrPanel.hidden = false;
    try {
      const session = await downloadService.startLogin();
      if (session.authenticated) {
        currentLoginSessionId = null;
        downloadQrPanel.hidden = true;
        await checkDownloadBridge();
        return;
      }
      currentLoginSessionId = session.id;
      downloadQrImage.removeAttribute("src");
      downloadLoginStatus.textContent = "Preparing the QR code...";
      if (loginPollTimer) clearInterval(loginPollTimer);
      loginPollTimer = setInterval(() => void pollKugouLogin(session.id), 1800);
      void pollKugouLogin(session.id);
    } catch (error) {
      downloadLoginStatus.textContent = error instanceof Error ? error.message : "Could not start Kugou QR login.";
      downloadLoginButton.disabled = false;
    }
  }

  async function cancelKugouLogin() {
    if (currentLoginSessionId && downloadService) {
      try { await downloadService.cancelLogin(currentLoginSessionId); } catch {}
    }
    if (loginPollTimer) clearInterval(loginPollTimer);
    loginPollTimer = null;
    currentLoginSessionId = null;
    downloadQrPanel.hidden = true;
    downloadLoginButton.disabled = false;
  }

  function renderDownloadTask(task) {
    downloadTaskContainer.replaceChildren();
    downloadTaskContainer.hidden = false;
    const normalizedStatus = task.status === "running" || task.status === "queued"
      ? "downloading"
      : task.status;
    const heading = document.createElement("p");
    heading.className = "download-task-status";
    const statusLabels = {
      downloading: "Downloading",
      completed: "Download ready",
      failed: "Download failed",
      cancelled: "Download cancelled"
    };
    heading.textContent = task.message || statusLabels[normalizedStatus] || normalizedStatus;
    downloadTaskContainer.append(heading);

    if (normalizedStatus === "downloading") {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "text-action";
      cancel.dataset.cancelDownload = "";
      cancel.textContent = "[ Cancel ]";
      downloadTaskContainer.append(cancel);
    } else if (normalizedStatus === "failed" || normalizedStatus === "cancelled") {
      const error = document.createElement("p");
      error.className = "inline-error";
      error.textContent = task.error || task.message || "The download did not complete.";
      downloadTaskContainer.append(error);
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "text-action";
      retry.dataset.retryDownload = "";
      retry.textContent = "[ Retry download ]";
      downloadTaskContainer.append(retry);
      downloadStartButton.disabled = false;
    } else if (normalizedStatus === "completed") {
      const filename = document.createElement("p");
      filename.className = "download-task-meta";
      filename.textContent = task.fileName || "Audio file ready";
      downloadTaskContainer.append(filename);
      if (task.sizeBytes) {
        const size = document.createElement("p");
        size.className = "download-task-meta";
        size.textContent = (task.sizeBytes / (1024 * 1024)).toFixed(2) + " MB";
        downloadTaskContainer.append(size);
      }
      const save = document.createElement("button");
      save.type = "button";
      save.className = "button button-primary";
      save.dataset.saveDownload = "";
      save.textContent = "Save audio file to device";
      downloadTaskContainer.append(save);
    }
  }

  async function pollDownloadTask(id) {
    try {
      const task = await downloadService.downloadStatus(id);
      if (currentDownloadTaskId !== id || overlay.hidden) return;
      renderDownloadTask(task);
      if (task.status === "completed") {
        clearInterval(downloadPollTimer);
        downloadPollTimer = null;
        downloadStartButton.disabled = false;

      } else if (task.status === "failed" || task.status === "cancelled") {
        clearInterval(downloadPollTimer);
        downloadPollTimer = null;
      }
    } catch (error) {
      clearInterval(downloadPollTimer);
      downloadPollTimer = null;
      downloadTaskContainer.hidden = false;
      downloadTaskContainer.textContent = error instanceof Error ? error.message : "Download status could not be checked.";
      downloadStartButton.disabled = false;
    }
  }

  async function startTrackDownload() {
    if (!downloadService || !activeTrack || !bridgeHealth?.authenticated) return;
    downloadStartButton.disabled = true;
    downloadTaskContainer.hidden = false;
    downloadTaskContainer.textContent = "Submitting the selected song to mgd...";
    try {
      const handle = await downloadService.startDownload(activeTrack, selectedDownloadOption());
      currentDownloadTaskId = handle.id;
      if (downloadPollTimer) clearInterval(downloadPollTimer);
      downloadPollTimer = setInterval(() => void pollDownloadTask(handle.id), 1500);
      await pollDownloadTask(handle.id);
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
    playTrackButton.hidden = typeof onPlayTrack !== "function";
    queueTrackButton.hidden = typeof onQueueTrack !== "function";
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
    clearDownloadTimers();
    currentDownloadTaskId = null;
    currentLoginSessionId = null;
    bridgeHealth = null;
    downloadQrImage.removeAttribute("src");
    downloadBridgeStatus.textContent = "Connection not checked";
    downloadHelp.hidden = true;
    downloadHelp.open = false;
    downloadLoginStatus.textContent = "Waiting for QR code...";
    downloadLoginPanel.hidden = true;
    downloadQrPanel.hidden = true;
    downloadLoginButton.disabled = false;
    downloadQualitySelect.replaceChildren();
    downloadFormatSelect.replaceChildren();
    downloadOptionDetails.replaceChildren();
    downloadTaskContainer.replaceChildren();
    downloadTaskContainer.hidden = true;
    downloadOptionsContainer.hidden = true;
    downloadPlaceholder.hidden = false;
    downloadMessage.textContent = "Connect to the local mgd bridge in Termux to use your existing Kugou login and download workflow.";
    downloadCheckButton.disabled = false;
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
    clearDownloadTimers();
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
    if (event.target.closest("[data-track-play-now]") && activeTrack && onPlayTrack) {
      void onPlayTrack(activeTrack);
    }
    if (event.target.closest("[data-track-queue]") && activeTrack && onQueueTrack) {
      onQueueTrack(activeTrack);
    }
    if (event.target.closest("[data-load-track-details]")) requestTrackDetails();
    if (event.target.closest("[data-load-genres]")) requestMetadata("genres");
    if (event.target.closest("[data-load-lyrics]")) requestMetadata("lyrics");
    if (event.target.closest("[data-load-more-info]")) requestMoreInfo();
    const copyTermuxButton = event.target.closest("[data-copy-termux]");
    if (copyTermuxButton) {
      const command = copyTermuxButton.dataset.copyTermux === "setup"
        ? overlay.querySelector("[data-termux-setup-commands]")
        : overlay.querySelector("[data-termux-start-command]");
      if (command) {
        const textToCopy = command.textContent.trim();
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(textToCopy).then(() => {
            copyTermuxButton.textContent = "Copied";
          }).catch(() => {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(command);
            selection?.removeAllRanges();
            selection?.addRange(range);
            copyTermuxButton.textContent = "Select and copy the highlighted command";
          });
        } else {
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(command);
          selection?.removeAllRanges();
          selection?.addRange(range);
          copyTermuxButton.textContent = "Select and copy the highlighted command";
        }
      }
    }
    if (event.target.closest("[data-check-download-bridge]")) void checkDownloadBridge();
    if (event.target.closest("[data-start-kugou-login]")) void startKugouLogin();
    if (event.target.closest("[data-cancel-kugou-login]")) void cancelKugouLogin();
    if (event.target.closest("[data-start-download]")) void startTrackDownload();
    if (event.target.closest("[data-save-download]") && currentDownloadTaskId) {
      downloadService.saveFile(currentDownloadTaskId);
    }
    if (event.target.closest("[data-cancel-download]") && currentDownloadTaskId) {
      void downloadService?.cancelDownload(currentDownloadTaskId);
      if (downloadPollTimer) clearInterval(downloadPollTimer);
      downloadPollTimer = null;
      downloadStartButton.disabled = false;
    }
    if (event.target.closest("[data-retry-download]")) void startTrackDownload();
  });
  downloadQualitySelect.addEventListener("change", () => renderDownloadOptionDetails());
  downloadFormatSelect.addEventListener("change", () => renderDownloadOptionDetails());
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
