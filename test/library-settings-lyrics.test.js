import test from "node:test";
import assert from "node:assert/strict";
import { createLibraryStore } from "../src/core/library-store.js";
import { createSettingsStore } from "../src/core/settings-store.js";
import { parseLrc, shiftLrc, stringifyLrc } from "../src/lyrics/lrc.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
}

test("library store persists playlists and supports duplicate checks and removal", () => {
  const store = createLibraryStore(memoryStorage());
  const playlist = { name: "Saved", sourceId: "saved-1", reportedTrackCount: 80, tracks: [{ title: "Track", artists: ["Artist"] }] };
  assert.equal(store.add(playlist).added, true);
  assert.equal(store.add(playlist).duplicate, true);
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].playlist.reportedTrackCount, 80);
  assert.equal(store.remove("saved-1"), true);
  assert.equal(store.list().length, 0);
});

test("settings store validates and persists supported preferences", () => {
  const store = createSettingsStore(memoryStorage());
  assert.equal(store.get().theme, "system");
  assert.equal(store.get().networkMotionMode, "soft");
  assert.equal(store.get().kugouApiBaseUrl, "");
  assert.equal(store.update({ kugouApiBaseUrl: "https://music-api.example.test" }).kugouApiBaseUrl, "https://music-api.example.test");
  assert.equal(store.update({ theme: "dark" }).theme, "dark");
  assert.throws(() => store.update({ theme: "neon" }), /Theme/);
  assert.equal(store.reset().theme, "system");
});

test("settings store keeps the selected design theme and falls back to the default", () => {
  const storage = memoryStorage();
  const store = createSettingsStore(storage);
  assert.equal(store.get().designTheme, "spotify");
  assert.equal(store.update({ designTheme: "claude" }).designTheme, "claude");
  assert.equal(store.get().designTheme, "claude");
  assert.equal(store.update({ designTheme: "material-you" }).designTheme, "material-you");
  for (const id of ["spotify", "apple", "fluent", "ant-design", "minecraft", "windows-98", "windows-xp"]) assert.equal(store.update({ designTheme: id }).designTheme, id);
  assert.throws(() => store.update({ designTheme: "ai-generated" }), /Design theme/);
  assert.throws(() => store.update({ designTheme: "neon" }), /Design theme/);
  assert.equal(store.get().designTheme, "windows-xp");
  storage.setItem("kugou-toolkit-settings-v1", JSON.stringify({ theme: "dark", designTheme: "bogus" }));
  assert.equal(store.get().designTheme, "spotify");
  assert.equal(store.get().theme, "dark");
  storage.setItem("kugou-toolkit-settings-v1", JSON.stringify({ designTheme: "ai-generated" }));
  assert.equal(store.get().designTheme, "spotify");
  assert.equal(store.reset().designTheme, "spotify");
});

test("parses LRC metadata and timestamped lines", () => {
  const parsed = parseLrc("[ti:Example]\n[ar:Artist]\n[00:02.50]Second\n[00:01.00]First");
  assert.equal(parsed.metadata.ti, "Example");
  assert.equal(parsed.lines[0].text, "First");
  assert.equal(parsed.lines[0].timeMs, 1000);
});

test("shifts and serializes LRC timestamps", () => {
  const parsed = parseLrc("[00:01.00]First");
  const shifted = shiftLrc(parsed, 1500);
  assert.equal(shifted.lines[0].timeMs, 2500);
  assert.match(stringifyLrc(shifted), /\[00:02\.50\]First/);
});


test("network motion preferences default to Soft and support Soft and Plastic", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const store = createSettingsStore(storage);
  assert.equal(store.get().networkMotionMode, "soft");
  assert.equal(store.update({ networkMotionMode: "plastic" }).networkMotionMode, "plastic");
  assert.equal(store.update({ networkMotionMode: "soft" }).networkMotionMode, "soft");
  assert.throws(() => store.update({ networkMotionMode: "silk" }), /Boolean settings/);
});

test("legacy network motion preferences migrate to Soft and Plastic", () => {
  for (const [legacy, expected] of [["silk", "soft"], ["elastic", "plastic"]]) {
    const raw = JSON.stringify({ theme: "system", compactMode: false, rememberLibrary: true, networkMotionMode: legacy });
    const store = createSettingsStore({ getItem: () => raw, setItem() {} });
    assert.equal(store.get().networkMotionMode, expected);
  }
});

test("settings store validates the optional API service URL field", () => {
  const store = createSettingsStore(memoryStorage());
  assert.throws(() => store.update({ kugouApiBaseUrl: 42 }), /must be a string/i);
  assert.throws(() => store.update({ kugouApiBaseUrl: "x".repeat(2049) }), /2048 characters/i);
});
