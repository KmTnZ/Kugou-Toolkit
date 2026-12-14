import test from "node:test";
import assert from "node:assert/strict";
import { createAudioPlayer } from "../src/core/audio-player.js";
import { parseAudioFilename } from "../src/core/local-audio-library.js";

class FakeAudio extends EventTarget {
  constructor() {
    super();
    this.src = "";
    this.currentTime = 0;
    this.duration = 100;
    this.volume = 1;
    this.paused = true;
    this.ended = false;
  }
  async play() {
    if (!this.src) throw new Error("No source");
    this.paused = false;
    this.dispatchEvent(new Event("play"));
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  removeAttribute(name) { if (name === "src") this.src = ""; }
  load() {}
}

test("audio filename parser extracts artist and title", () => {
  assert.deepEqual(parseAudioFilename("Au5, Oolacile - Cryptochrome.mp3"), {
    title: "Cryptochrome",
    artists: ["Au5", "Oolacile"]
  });
});

test("audio filename parser handles title-only files", () => {
  assert.deepEqual(parseAudioFilename("My_Favorite-Track.flac"), {
    title: "My Favorite-Track",
    artists: []
  });
});


test("audio filename parser handles Windows paths and strips the extension", () => {
  assert.deepEqual(parseAudioFilename("C:\\Music\\Au5 - Cryptochrome.flac"), {
    title: "Cryptochrome",
    artists: ["Au5"]
  });
});

test("player queues and plays a track with a supported source", async () => {
  const audio = new FakeAudio();
  const player = createAudioPlayer({ audio });
  const track = { id: "one", title: "Track", audioUrl: "https://cdn.example.test/audio.mp3" };
  assert.equal(await player.playTrack(track), true);
  assert.equal(player.getState().currentTrack.title, "Track");
  assert.equal(player.getState().isPlaying, true);
  assert.equal(audio.src, track.audioUrl);
});

test("player reports tracks without an audio source instead of pretending to play", async () => {
  const player = createAudioPlayer({ audio: new FakeAudio() });
  assert.equal(await player.playTrack({ id: "missing", title: "Unavailable" }), false);
  assert.match(player.getState().error, /no playable audio source/i);
  assert.equal(player.getState().isPlaying, false);
});

test("repeat and shuffle controls update player state", () => {
  const player = createAudioPlayer({ audio: new FakeAudio() });
  assert.equal(player.toggleRepeat(), "all");
  assert.equal(player.toggleRepeat(), "one");
  assert.equal(player.toggleRepeat(), "off");
  assert.equal(player.toggleShuffle(), true);
});
