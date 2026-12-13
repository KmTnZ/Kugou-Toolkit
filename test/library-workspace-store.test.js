import test from "node:test";
import assert from "node:assert/strict";
import { createLibraryStore } from "../src/core/library-store.js";

function memoryStorage(initial = null) {
  const values = new Map();
  if (initial !== null) values.set("kugou-toolkit-library-v1", initial);
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); }
  };
}
function track(title, artist = "Artist", extra = {}) {
  return { title, artists: [artist], ...extra };
}
function playlist(name, sourceId, tracks = []) {
  return { name, sourceId, provider: "test", tracks };
}

test("migrates legacy Library records and assigns ordered timestamps to old tracks", () => {
  const storage = memoryStorage(JSON.stringify([{
    id: "legacy-playlist",
    addedAt: "2024-05-01T12:00:00.000Z",
    playlist: playlist("Legacy", null, [track("First"), track("Second")])
  }]));
  const store = createLibraryStore(storage);
  const [record] = store.list();

  assert.equal(record.id, "legacy-playlist");
  assert.equal(record.playlist.name, "Legacy");
  assert.equal(record.updatedAt, record.addedAt);
  assert.equal(record.playlist.tracks[0].addedAt, "2024-05-01T12:00:00.000Z");
  assert.equal(record.playlist.tracks[1].addedAt, "2024-05-01T12:00:00.001Z");
});

test("creates playlists with unique numbered names and keeps newest first", () => {
  const store = createLibraryStore(memoryStorage());
  const first = store.create("Favorites");
  const second = store.create("Favorites");
  const third = store.create("Favorites");

  assert.equal(first.playlist.name, "Favorites");
  assert.equal(second.playlist.name, "Favorites (1)");
  assert.equal(third.playlist.name, "Favorites (2)");
  assert.deepEqual(store.list().map((item) => item.id), [third.id, second.id, first.id]);
});

test("renames and imported playlists use the same duplicate-name rule", () => {
  const store = createLibraryStore(memoryStorage());
  const first = store.create("Road trip");
  const second = store.create("Other");
  store.rename(second.id, "Road trip");
  const imported = store.add(playlist("Road trip", "source-1", [track("Song")]), "source-1");

  assert.equal(store.list().find((item) => item.id === second.id).playlist.name, "Road trip (1)");
  assert.equal(imported.record.playlist.name, "Road trip (2)");
});

test("preserves supplied addedAt values and creates monotonic timestamps for missing track times", () => {
  const store = createLibraryStore(memoryStorage());
  const record = store.add(playlist("Timestamped", "timestamped", [
    track("Imported", "Artist", { addedAt: "2020-01-01T00:00:00.000Z" }),
    track("Generated one"),
    track("Generated two")
  ]), "timestamped").record;
  const [imported, generatedOne, generatedTwo] = record.playlist.tracks;

  assert.equal(imported.addedAt, "2020-01-01T00:00:00.000Z");
  assert.ok(new Date(generatedTwo.addedAt).getTime() > new Date(generatedOne.addedAt).getTime());
  assert.equal(new Date(generatedTwo.addedAt).getTime() - new Date(generatedOne.addedAt).getTime(), 1);
});

test("adds a new track with a timestamp and updates the playlist modified time", () => {
  const store = createLibraryStore(memoryStorage());
  const record = store.create("To listen");
  const before = record.updatedAt;
  const result = store.addTrack(record.id, track("New song"));

  assert.equal(result.added, true);
  assert.ok(result.track.addedAt);
  assert.ok(new Date(result.record.updatedAt).getTime() >= new Date(before).getTime());
  assert.equal(result.record.playlist.trackCount, 1);
  assert.equal(store.addTrack(record.id, track("New song")).duplicate, true);
});

test("soft deletes tracks and restores the original track at its position", () => {
  const store = createLibraryStore(memoryStorage());
  const record = store.add(playlist("Queue", "queue", [track("One"), track("Two"), track("Three")]), "queue").record;
  const originalTimestamp = record.playlist.tracks[1].addedAt;

  assert.equal(store.removeTrack(record.id, 1), true);
  assert.deepEqual(store.list()[0].playlist.tracks.map((item) => item.title), ["One", "Three"]);
  const [trash] = store.listTrash();
  assert.equal(trash.type, "track");
  assert.equal(trash.playlistName, "Queue");

  store.restoreTrash(trash.id);
  assert.deepEqual(store.list()[0].playlist.tracks.map((item) => item.title), ["One", "Two", "Three"]);
  assert.equal(store.list()[0].playlist.tracks[1].addedAt, originalTimestamp);
  assert.equal(store.listTrash().length, 0);
});

test("soft deletes whole playlists and restores them with a unique name", () => {
  const store = createLibraryStore(memoryStorage());
  const original = store.create("Archived");
  store.remove(original.id);
  store.create("Archived");
  const [trash] = store.listTrash();
  const restored = store.restoreTrash(trash.id);

  assert.equal(restored.playlist.name, "Archived (1)");
  assert.equal(restored.playlist.trackCount, 0);
  assert.equal(store.listTrash().length, 0);
});

test("reorders playlists using a complete ordered ID list", () => {
  const store = createLibraryStore(memoryStorage());
  const a = store.create("A");
  const b = store.create("B");
  const c = store.create("C");
  const ids = [a.id, b.id, c.id];
  store.reorder(ids);
  assert.deepEqual(store.list().map((item) => item.id), ids);
});
