import test from "node:test";
import assert from "node:assert/strict";

import { normalizeTrack } from "../src/domain/track.js";
import { normalizePlaylist } from "../src/domain/playlist.js";

test("normalizes a track and keeps provider identifiers and style metadata", () => {
  const track = normalizeTrack({
    title: "  Example Track ",
    artists: [" Artist One ", "Artist Two"],
    album: " Example Album ",
    durationMs: 183000,
    isrc: "US-ABC-26-00001",
    producers: [],
    coverUrl: null,
    identifiers: [{ provider: "kugou", id: "kg-123" }],
    genres: ["Electronic"],
    styleEvidence: [{ label: "Dubstep", source: "MusicBrainz", classification: "supported", confidence: 0.9 }]
  });

  assert.deepEqual(track, {
    title: "Example Track",
    artists: ["Artist One", "Artist Two"],
    album: "Example Album",
    durationMs: 183000,
    isrc: "US-ABC-26-00001",
    producers: [],
    coverUrl: null,
    identifiers: [{ provider: "kugou", id: "kg-123" }],
    genres: ["Electronic"],
    styleEvidence: [{ label: "Dubstep", source: "MusicBrainz", classification: "supported", confidence: 0.9, parentGenre: null }]
  });
  assert.ok(Object.isFrozen(track));
  assert.ok(Object.isFrozen(track.artists));
  assert.ok(Object.isFrozen(track.identifiers));
  assert.ok(Object.isFrozen(track.genres));
  assert.ok(Object.isFrozen(track.styleEvidence));
});

test("accepts a single artist and optional metadata", () => {
  const track = normalizeTrack({ title: "Ambient Piece", artists: "Composer" });
  assert.deepEqual(track.artists, ["Composer"]);
  assert.equal(track.album, null);
  assert.equal(track.durationMs, null);
  assert.equal(track.isrc, null);
  assert.deepEqual(track.producers, []);
  assert.equal(track.coverUrl, null);
  assert.deepEqual(track.genres, []);
  assert.deepEqual(track.styleEvidence, []);
});

test("rejects malformed track data and invalid style confidence", () => {
  assert.throws(() => normalizeTrack(null), /plain object/);
  assert.throws(() => normalizeTrack({ title: " ", artists: [] }), /title/);
  assert.throws(() => normalizeTrack({ title: "Track", artists: [""] }), /artist/);
  assert.throws(() => normalizeTrack({ title: "Track", durationMs: -1 }), /durationMs/);
  assert.throws(() => normalizeTrack({ title: "Track", identifiers: [{ provider: "kugou" }] }), /identifier.id/);
  assert.throws(() => normalizeTrack({
    title: "Track",
    styleEvidence: [{ label: "House", source: "Unknown", confidence: 2 }]
  }), /between 0 and 1/);
});

test("normalizes playlists while preserving order and duplicate tracks", () => {
  const playlist = normalizePlaylist({
    name: "  My Playlist ",
    description: "  A test playlist. ",
    provider: "kugou",
    sourceId: "playlist-001",
    reportedTrackCount: 80,
    tracks: [
      { title: "Track A", artists: ["Artist A"] },
      { title: "Track B", artists: ["Artist B"] },
      { title: "Track A", artists: ["Artist A"] }
    ]
  });

  assert.equal(playlist.name, "My Playlist");
  assert.equal(playlist.description, "A test playlist.");
  assert.equal(playlist.provider, "kugou");
  assert.equal(playlist.sourceId, "playlist-001");
  assert.equal(playlist.trackCount, 3);
  assert.equal(playlist.reportedTrackCount, 80);
  assert.deepEqual(playlist.tracks.map((track) => track.title), ["Track A", "Track B", "Track A"]);
  assert.ok(Object.isFrozen(playlist));
  assert.ok(Object.isFrozen(playlist.tracks));
});

test("rejects malformed playlists and nested tracks", () => {
  assert.throws(() => normalizePlaylist(null), /plain object/);
  assert.throws(() => normalizePlaylist({ name: "Playlist", tracks: "not-an-array" }), /tracks/);
  assert.throws(() => normalizePlaylist({ name: "Playlist", tracks: [{ title: "" }] }), /Track "title"/);
});
