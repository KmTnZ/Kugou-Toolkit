function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function clock(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}

export function createMusicPlayerUI(root, player) {
  if (!root || !player) throw new TypeError("The player dock and player are required.");
  root.innerHTML = `
    <section class="music-player-bar" aria-label="Music player">
      <div class="music-player-track">
        <div class="music-player-art" aria-hidden="true">♫</div>
        <div class="music-player-track-copy">
          <strong class="music-player-title">Nothing playing</strong>
          <span class="music-player-artist">Choose a local audio file to start listening</span>
        </div>
      </div>
      <div class="music-player-center">
        <div class="music-player-controls">
          <button type="button" class="player-control player-shuffle" data-player="shuffle" aria-label="Toggle shuffle" title="Shuffle">⤨</button>
          <button type="button" class="player-control" data-player="previous" aria-label="Previous track" title="Previous">|◀</button>
          <button type="button" class="player-play" data-player="toggle" aria-label="Play or pause" title="Play or pause">▶</button>
          <button type="button" class="player-control" data-player="next" aria-label="Next track" title="Next">▶|</button>
          <button type="button" class="player-control player-repeat" data-player="repeat" aria-label="Change repeat mode" title="Repeat off">↻</button>
          <button type="button" class="player-control player-queue-mobile" data-player="queue" aria-label="Open playback queue" aria-expanded="false" title="Queue">☷</button>
        </div>
        <div class="music-player-progress">
          <span class="player-current-time">0:00</span>
          <input class="player-seek" type="range" min="0" max="100" value="0" step="0.1" aria-label="Playback position">
          <span class="player-duration">0:00</span>
        </div>
      </div>
      <div class="music-player-extra">
        <button type="button" class="player-queue-toggle" data-player="queue" aria-expanded="false">Queue <span class="player-queue-count">0</span></button>
        <label class="player-volume-label" aria-label="Volume">♪ <input class="player-volume" type="range" min="0" max="1" step="0.01" value="0.78"></label>
      </div>
    </section>
    <div class="music-player-error" role="status" aria-live="polite" hidden></div>
    <section class="music-player-queue" hidden aria-label="Playback queue">
      <div class="music-player-queue-heading"><strong>Up next</strong><button type="button" class="player-clear-queue">Clear queue</button></div>
      <div class="music-player-queue-list"></div>
    </section>`;

  const title = root.querySelector(".music-player-title");
  const artist = root.querySelector(".music-player-artist");
  const playButton = root.querySelector('[data-player="toggle"]');
  const seek = root.querySelector(".player-seek");
  const currentTime = root.querySelector(".player-current-time");
  const duration = root.querySelector(".player-duration");
  const volume = root.querySelector(".player-volume");
  const queueCount = root.querySelector(".player-queue-count");
  const queuePanel = root.querySelector(".music-player-queue");
  const queueList = root.querySelector(".music-player-queue-list");
  const errorNode = root.querySelector(".music-player-error");
  const shuffleButton = root.querySelector(".player-shuffle");
  const repeatButton = root.querySelector(".player-repeat");
  let latestState = player.getState();

  function renderQueue(state) {
    queueList.replaceChildren();
    if (!state.queue.length) {
      queueList.append(element("p", "music-player-queue-empty", "Your queue is empty."));
      return;
    }
    state.queue.forEach((track, index) => {
      const row = element("div", "music-player-queue-row" + (index === state.index ? " is-current" : ""));
      const choose = element("button", "music-player-queue-track");
      choose.type = "button";
      const name = element("strong", "", track.title || track.fileName || "Untitled");
      const detail = element("small", "", [...(track.artists || []), track.album].filter(Boolean).join(" · ") || "Local audio");
      choose.append(name, detail);
      choose.addEventListener("click", () => { void player.playAt(index); });
      const remove = element("button", "player-queue-remove", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove from queue");
      remove.addEventListener("click", () => player.removeFromQueue(index));
      row.append(choose, remove);
      queueList.append(row);
    });
  }

  function update(state) {
    latestState = state;
    const track = state.currentTrack;
    title.textContent = track?.title || track?.fileName || "Nothing playing";
    artist.textContent = track
      ? [...(track.artists || []), track.album].filter(Boolean).join(" · ") || (track.source === "local" ? "Local music" : "Music")
      : "Choose a local audio file to start listening";
    playButton.textContent = state.isLoading ? "…" : state.isPlaying ? "Ⅱ" : "▶";
    playButton.disabled = !state.queue.length;
    currentTime.textContent = clock(state.currentTime);
    duration.textContent = clock(state.duration);
    seek.max = String(Math.max(1, state.duration || 1));
    if (document.activeElement !== seek) seek.value = String(Math.min(state.currentTime, Number(seek.max)));
    volume.value = String(state.volume);
    queueCount.textContent = String(state.queue.length);
    shuffleButton.classList.toggle("is-active", state.shuffle);
    repeatButton.classList.toggle("is-active", state.repeatMode !== "off");
    repeatButton.title = "Repeat " + state.repeatMode;
    repeatButton.setAttribute("aria-label", "Repeat " + state.repeatMode);
    errorNode.textContent = state.error;
    errorNode.hidden = !state.error;
    renderQueue(state);
  }

  root.querySelectorAll("[data-player]").forEach((button) => {
    button.addEventListener("click", () => {
      switch (button.dataset.player) {
        case "toggle": void player.toggle(); break;
        case "previous": void player.previous(); break;
        case "next": void player.next(); break;
        case "shuffle": player.toggleShuffle(); break;
        case "repeat": player.toggleRepeat(); break;
        case "queue": {
          const open = queuePanel.hidden;
          queuePanel.hidden = !open;
          button.setAttribute("aria-expanded", String(open));
          break;
        }
      }
    });
  });
  seek.addEventListener("change", () => player.seek(Number(seek.value)));
  volume.addEventListener("input", () => player.setVolume(Number(volume.value)));
  root.querySelector(".player-clear-queue").addEventListener("click", () => player.clearQueue());

  const unsubscribe = player.subscribe(update);
  return Object.freeze({
    update,
    destroy() { unsubscribe(); root.replaceChildren(); },
    getState() { return latestState; }
  });
}
