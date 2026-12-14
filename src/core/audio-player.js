function playableUrl(track) {
  const candidate = track?.audioUrl || track?.playUrl || track?.play_url || track?.url;
  if (typeof candidate !== "string") return "";
  return /^(https?:|blob:)/i.test(candidate) ? candidate : "";
}

function snapshot(state) {
  return Object.freeze({
    queue: state.queue.slice(),
    index: state.index,
    currentTrack: state.index >= 0 ? state.queue[state.index] || null : null,
    isPlaying: state.isPlaying,
    isLoading: state.isLoading,
    currentTime: state.currentTime,
    duration: state.duration,
    volume: state.volume,
    repeatMode: state.repeatMode,
    shuffle: state.shuffle,
    error: state.error
  });
}

export function createAudioPlayer(options = {}) {
  const audio = options.audio;
  const resolveSource = options.resolveSource ?? (async (track) => playableUrl(track));
  if (!audio || typeof audio.play !== "function") throw new TypeError("An audio element is required.");
  if (typeof resolveSource !== "function") throw new TypeError("resolveSource must be a function.");

  const state = {
    queue: [], index: -1, isPlaying: false, isLoading: false,
    currentTime: 0, duration: 0, volume: 0.78,
    repeatMode: "off", shuffle: false, error: ""
  };
  const listeners = new Set();
  let currentObjectUrl = "";
  let loadToken = 0;

  audio.volume = state.volume;
  audio.preload = "metadata";

  function emit() {
    const value = snapshot(state);
    for (const listener of listeners) {
      try { listener(value); } catch {}
    }
    return value;
  }

  function setError(error) {
    state.error = error instanceof Error ? error.message : String(error || "Playback failed.");
    state.isPlaying = false;
    state.isLoading = false;
    emit();
  }

  function onAudioEvent() {
    state.currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    state.duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    state.isPlaying = !audio.paused && !audio.ended;
    if (state.isPlaying) state.error = "";
    emit();
  }

  async function playCurrent() {
    const track = state.queue[state.index];
    if (!track) return false;
    const token = ++loadToken;
    state.isLoading = true;
    state.error = "";
    state.currentTime = 0;
    state.duration = Number(track.durationMs) > 0 ? Number(track.durationMs) / 1000 : 0;
    emit();

    try {
      const source = await resolveSource(track);
      if (token !== loadToken) {
        if (typeof source === "string" && source.startsWith("blob:")) URL.revokeObjectURL(source);
        return false;
      }
      if (typeof source !== "string" || !/^(https?:|blob:)/i.test(source)) {
        throw new Error("This item has no playable audio source yet. Import an audio file or connect a playback provider.");
      }
      if (currentObjectUrl && currentObjectUrl !== source) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = "";
      }
      if (source.startsWith("blob:")) currentObjectUrl = source;
      if (audio.src !== source) audio.src = source;
      audio.volume = state.volume;
      await audio.play();
      if (token !== loadToken) return false;
      state.isLoading = false;
      state.isPlaying = true;
      state.error = "";
      emit();
      return true;
    } catch (error) {
      if (token !== loadToken) return false;
      setError(error);
      return false;
    }
  }

  function addToQueue(track, options = {}) {
    if (!track || typeof track !== "object") throw new TypeError("A track is required.");
    const key = track.localId || track.id || track.hash || track.audioUrl || track.playUrl;
    const duplicateIndex = key ? state.queue.findIndex((item) =>
      (item.localId || item.id || item.hash || item.audioUrl || item.playUrl) === key
    ) : -1;
    if (duplicateIndex >= 0) {
      if (options.playNow) return playAt(duplicateIndex);
      return emit();
    }
    state.queue.push({ ...track });
    if (state.index < 0 || options.playNow) {
      state.index = state.queue.length - 1;
      if (options.playNow) return playCurrent();
    }
    emit();
    return true;
  }

  async function playTrack(track) {
    const key = track?.localId || track?.id || track?.hash || track?.audioUrl || track?.playUrl;
    const existing = key ? state.queue.findIndex((item) =>
      (item.localId || item.id || item.hash || item.audioUrl || item.playUrl) === key
    ) : -1;
    if (existing >= 0) return playAt(existing);
    state.queue.push({ ...track });
    state.index = state.queue.length - 1;
    return playCurrent();
  }

  async function playAt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= state.queue.length) return false;
    state.index = index;
    return playCurrent();
  }

  async function play() {
    if (state.index < 0 && state.queue.length) state.index = 0;
    if (state.index < 0) return false;
    if (audio.src && audio.paused && !state.error) {
      try {
        await audio.play();
        state.isPlaying = true;
        state.error = "";
        emit();
        return true;
      } catch (error) { setError(error); return false; }
    }
    return playCurrent();
  }

  function pause() {
    loadToken += 1;
    audio.pause();
    state.isPlaying = false;
    state.isLoading = false;
    emit();
  }

  function toggle() {
    return state.isPlaying ? (pause(), Promise.resolve(false)) : play();
  }

  async function next(auto = false) {
    if (!state.queue.length) return false;
    if (auto && state.repeatMode === "one") {
      audio.currentTime = 0;
      return play();
    }
    let nextIndex;
    if (state.shuffle && state.queue.length > 1) {
      const choices = state.queue.map((_, index) => index).filter((index) => index !== state.index);
      nextIndex = choices[Math.floor(Math.random() * choices.length)];
    } else if (state.index + 1 < state.queue.length) {
      nextIndex = state.index + 1;
    } else if (state.repeatMode === "all") {
      nextIndex = 0;
    } else {
      state.isPlaying = false;
      state.currentTime = state.duration;
      emit();
      return false;
    }
    return playAt(nextIndex);
  }

  async function previous() {
    if (!state.queue.length) return false;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      onAudioEvent();
      return true;
    }
    return playAt(Math.max(0, state.index - 1));
  }

  function seek(seconds) {
    if (!Number.isFinite(Number(seconds)) || !Number.isFinite(audio.duration)) return false;
    audio.currentTime = Math.max(0, Math.min(audio.duration, Number(seconds)));
    onAudioEvent();
    return true;
  }

  function setVolume(value) {
    const volume = Math.max(0, Math.min(1, Number(value)));
    if (!Number.isFinite(volume)) return false;
    state.volume = volume;
    audio.volume = volume;
    emit();
    return true;
  }

  function toggleRepeat() {
    state.repeatMode = ({ off: "all", all: "one", one: "off" })[state.repeatMode];
    emit();
    return state.repeatMode;
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    emit();
    return state.shuffle;
  }

  function removeFromQueue(index) {
    if (!Number.isInteger(index) || index < 0 || index >= state.queue.length) return false;
    const wasCurrent = index === state.index;
    state.queue.splice(index, 1);
    if (!state.queue.length) {
      loadToken += 1;
      audio.pause();
      audio.removeAttribute?.("src");
      audio.load?.();
      if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = "";
      state.index = -1;
      state.isPlaying = false;
      state.currentTime = 0;
      state.duration = 0;
    } else if (index < state.index) {
      state.index -= 1;
    } else if (wasCurrent) {
      loadToken += 1;
      audio.pause();
      audio.removeAttribute?.("src");
      audio.load?.();
      if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = "";
      state.index = Math.min(index, state.queue.length - 1);
      void playCurrent();
    }
    emit();
    return true;
  }

  function clearQueue() {
    loadToken += 1;
    audio.pause();
    audio.removeAttribute?.("src");
    audio.load?.();
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = "";
    state.queue = [];
    state.index = -1;
    state.isPlaying = false;
    state.isLoading = false;
    state.currentTime = 0;
    state.duration = 0;
    state.error = "";
    emit();
  }

  audio.addEventListener("timeupdate", onAudioEvent);
  audio.addEventListener("durationchange", onAudioEvent);
  audio.addEventListener("play", onAudioEvent);
  audio.addEventListener("pause", onAudioEvent);
  audio.addEventListener("ended", () => { void next(true); });
  audio.addEventListener("error", () => {
    if (state.queue[state.index]) setError(new Error("The audio source could not be played in this browser."));
  });

  return Object.freeze({
    getState: () => snapshot(state),
    subscribe(listener) {
      if (typeof listener !== "function") throw new TypeError("A listener function is required.");
      listeners.add(listener);
      listener(snapshot(state));
      return () => listeners.delete(listener);
    },
    addToQueue, playTrack, playAt, play, pause, toggle, next, previous,
    seek, setVolume, toggleRepeat, toggleShuffle, removeFromQueue, clearQueue
  });
}
