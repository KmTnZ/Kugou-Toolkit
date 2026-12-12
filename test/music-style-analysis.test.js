import test from "node:test";
import assert from "node:assert/strict";
import { analyzeMusicStyles } from "../src/analysis/music-style-analysis.js";

const playlist = (name, tracks, sourceId) => ({ name, tracks, sourceId, provider: "kugou" });

test("builds genre distribution from explicit metadata and evidence", () => {
  const result = analyzeMusicStyles([
    playlist("Electronic", [
      { title: "Track A", artists: ["Artist A"], genres: ["Dubstep"] },
      { title: "Track B", artists: ["Artist B"], styleEvidence: [
        { label: "Melodic Dubstep", source: "MusicBrainz", classification: "supported", confidence: 0.9, parentGenre: "Dubstep" }
      ] }
    ], "a")
  ], { taxonomy: { "Melodic Dubstep": "Dubstep" } });

  assert.equal(result.genreDistribution.length, 2);
  assert.equal(result.genreDistribution[0].label, "Dubstep");
  assert.equal(result.genreDistribution.find((item) => item.label === "Melodic Dubstep").confidence, 0.9);
  assert.deepEqual(result.genreHierarchy.find((item) => item.parent === "Dubstep").children, ["Melodic Dubstep"]);
});

test("separates supported, inferred, and unknown metadata", () => {
  const result = analyzeMusicStyles([
    playlist("Mixed", [
      { title: "Known", artists: ["A"], styleEvidence: [{ label: "House", source: "Last.fm", classification: "supported", confidence: 0.8 }] },
      { title: "Inferred", artists: ["B"], styleEvidence: [{ label: "Ambient", source: "Internal inference", classification: "inferred", confidence: 0.45 }] },
      { title: "Unknown", artists: ["C"] }
    ], "mixed")
  ]);

  assert.equal(result.classifiedTrackCount, 2);
  assert.equal(result.unknownTrackCount, 1);
  assert.equal(result.genreDistribution.find((item) => item.label === "House").classification, "supported");
  assert.equal(result.genreDistribution.find((item) => item.label === "Ambient").classification, "inferred");
});

test("reports artist analysis, genre overlap and listening profile", () => {
  const result = analyzeMusicStyles([
    playlist("A", [{ title: "One", artists: ["Shared Artist"], genres: ["House"] }], "a"),
    playlist("B", [{ title: "Two", artists: ["Shared Artist"], genres: ["House", "Techno"] }], "b")
  ]);

  assert.equal(result.artistAnalysis[0].artist, "Shared Artist");
  assert.equal(result.genreOverlap[0].sharedGenreCount, 1);
  assert.equal(result.listeningProfile.distinctGenreCount, 2);
});

test("does not count the same track as both classified and unknown across playlists", () => {
  const result = analyzeMusicStyles([
    playlist("A", [{ title: "Repeated", artists: ["Artist"] }], "a"),
    playlist("B", [{ title: "Repeated", artists: ["Artist"], genres: ["Electronic"] }], "b")
  ]);
  assert.equal(result.classifiedTrackCount, 1);
  assert.equal(result.unknownTrackCount, 0);
});
