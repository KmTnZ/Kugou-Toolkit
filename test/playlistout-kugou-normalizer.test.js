import test from "node:test";
import assert from "node:assert/strict";
import { normalizePlaylistOutKugou } from "../src/providers/playlistout-kugou-normalizer.js";

test("normalizes Playlist Out Kugou tracks into Toolkit track schema", () => {
  const hash = "A".repeat(32);
  const playlist = normalizePlaylistOutKugou({
    id: "gcid_demo",
    name: "Demo playlist",
    sourceUrl: "https://m.kugou.com/songlist/gcid_demo/",
    trackCount: 42,
    creator: "Playlist creator",
    coverUrl: "https://example.com/playlist.jpg",
    createTime: 1760000000,
    playCount: 900,
    tags: ["Bass", "Electronic"],
    retrieval: { mode: "preview", reason: "auth_required", expectedCount: 42, retrievedCount: 1 },
    tracks: [{
      index: 1,
      title: "Demo track",
      artist: "Demo artist",
      album: "Demo album",
      durationMs: 180000,
      id: hash,
      coverUrl: "https://example.com/cover.jpg"
    }]
  });

  assert.equal(playlist.name, "Demo playlist");
  assert.equal(playlist.provider, "kugou");
  assert.equal(playlist.trackCount, 1);
  assert.equal(playlist.reportedTrackCount, 42);
  assert.equal(playlist.creator, "Playlist creator");
  assert.equal(playlist.coverUrl, "https://example.com/playlist.jpg");
  assert.equal(playlist.createTime, 1760000000);
  assert.equal(playlist.playCount, 900);
  assert.deepEqual(playlist.tags, ["Bass", "Electronic"]);
  assert.equal(playlist.retrieval.mode, "preview");
  assert.equal(playlist.retrieval.expectedCount, 42);
  assert.deepEqual(playlist.tracks[0].artists, ["Demo artist"]);
  assert.deepEqual(playlist.tracks[0].identifiers, [{ provider: "kugou-hash", id: hash }]);
});

test("rejects empty Playlist Out results", () => {
  assert.throws(() => normalizePlaylistOutKugou({ name: "Empty", tracks: [] }), /no usable playlist tracks/);
});
