import test from "node:test";
import assert from "node:assert/strict";
import { parsePlaylistJson } from "../src/importers/playlist-json.js";
import { parseKugouPlaylistUrl } from "../src/importers/playlist-url.js";
import { createPlaylistQueue } from "../src/core/playlist-queue.js";
import { exportPlaylist } from "../src/exporters/playlist-export.js";

test("imports normalized playlist JSON and Kugou-style track fields", () => {
  const [playlist] = parsePlaylistJson(JSON.stringify({
    name: "Imported",
    listid: "123",
    songs: [
      { songname: "Track One", singer: "Artist One", hash: "ABC", timelength: 210, producer: "Producer One、Producer Two", cover: "https://example.com/cover.jpg" },
      { title: "Track Two", artists: [{ name: "Artist Two" }], audio_id: 456, durationMs: 180000 }
    ]
  }));

  assert.equal(playlist.name, "Imported");
  assert.equal(playlist.trackCount, 2);
  assert.equal(playlist.tracks[0].identifiers[0].provider, "kugou-hash");
  assert.equal(playlist.tracks[0].durationMs, 210000);
  assert.deepEqual(playlist.tracks[0].producers, ["Producer One", "Producer Two"]);
  assert.equal(playlist.tracks[0].coverUrl, "https://example.com/cover.jpg");
  assert.equal(playlist.tracks[1].artists[0], "Artist Two");
});

test("imports multiple playlists from one JSON payload", () => {
  const playlists = parsePlaylistJson({ playlists: [
    { name: "One", tracks: [{ title: "A", artist: "X" }] },
    { name: "Two", tracks: [{ title: "B", artist: "Y" }] }
  ] });
  assert.equal(playlists.length, 2);
});

test("returns clear errors for invalid JSON and unsupported structures", () => {
  assert.throws(() => parsePlaylistJson("{"), /valid JSON/);
  assert.throws(() => parsePlaylistJson({ name: "Empty", tracks: "bad" }), /track array/);
});

test("parses supported Kugou playlist URLs and rejects unrelated hosts", () => {
  assert.equal(parseKugouPlaylistUrl("https://www.kugou.com/playlist/12345").playlistId, "12345");
  assert.equal(parseKugouPlaylistUrl("https://www.kugou.com/yy/special/index/67890.html").playlistId, "67890");
  assert.equal(parseKugouPlaylistUrl("https://www.kugou.com/songlist/gcid_3_123456_4_0/").playlistId, "123456");
  assert.throws(() => parseKugouPlaylistUrl("https://example.com/playlist/123"), /not on a supported Kugou domain/);
});

test("queue deduplicates entries and supports removal and reparsing", () => {
  const queue = createPlaylistQueue();
  const playlist = { name: "Queue", sourceId: "q1", tracks: [{ title: "A", artists: ["X"] }] };
  assert.equal(queue.add(playlist).added, true);
  assert.equal(queue.add(playlist).duplicate, true);
  assert.equal(queue.size, 1);
  assert.equal(queue.replace("q1", { ...playlist, name: "Updated" }).playlist.name, "Updated");
  assert.equal(queue.remove("q1"), true);
  assert.equal(queue.size, 0);
});


test("re-imports exported playlist envelopes and retains playlist metadata", () => {
  const original = {
    name: "Round trip",
    provider: "kugou",
    sourceId: "round-trip-id",
    creator: "Curator",
    coverUrl: "https://example.com/playlist.jpg",
    sourceUrl: "https://www.kugou.com/songlist/round-trip-id",
    createTime: 1760000000,
    playCount: 12,
    reportedTrackCount: 9,
    tags: ["Electronic"],
    retrieval: { mode: "preview", reason: "auth_required", expectedCount: 9, retrievedCount: 2 },
    tracks: [{ title: "Track A", artists: ["Artist A"], identifiers: [{ provider: "kugou-hash", id: "A".repeat(32) }] }]
  };
  const [restored] = parsePlaylistJson(exportPlaylist(original, "json"));
  assert.equal(restored.name, "Round trip");
  assert.equal(restored.creator, "Curator");
  assert.equal(restored.reportedTrackCount, 9);
  assert.equal(restored.retrieval.mode, "preview");
  assert.equal(restored.tracks[0].identifiers[0].id, "A".repeat(32));
});
