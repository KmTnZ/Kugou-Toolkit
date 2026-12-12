import test from "node:test";
import assert from "node:assert/strict";
import { exportPlaylist, exportAnalysis, createExportFilename } from "../src/exporters/playlist-export.js";
import { analyzePlaylists } from "../src/analysis/playlist-analysis.js";

const sample = {
  name: "Night Drive",
  tracks: [
    { title: "First Track", artists: ["Artist A"] },
    { title: "Second Track", artists: ["Artist B"] }
  ]
};

test("exports playlist data as JSON without losing track order", () => {
  const output = JSON.parse(exportPlaylist(sample, "json"));
  assert.equal(output.playlist.name, "Night Drive");
  assert.equal(output.playlist.tracks[0].title, "First Track");
  assert.equal(output.playlist.tracks.length, 2);
  assert.ok(Array.isArray(output.playlist.tags));
  assert.ok(Object.prototype.hasOwnProperty.call(output.playlist, "retrieval"));
});

test("exports playlist data as readable TXT", () => {
  const output = exportPlaylist(sample, "txt");
  assert.match(output, /1\. First Track — Artist A/);
  assert.match(output, /2\. Second Track — Artist B/);
});

test("exports analysis summaries as TXT and JSON", () => {
  const analysis = analyzePlaylists([
    sample,
    { name: "Other", tracks: [{ title: "First Track", artists: ["Artist A"] }] }
  ]);
  assert.match(exportAnalysis(analysis, "txt"), /50\.0% track similarity/);
  assert.equal(JSON.parse(exportAnalysis(analysis, "json")).analysis.playlistCount, 2);
});

test("supports only TXT and JSON file extensions", () => {
  assert.equal(createExportFilename("Night/Drive", "txt"), "Night-Drive.txt");
  assert.throws(() => exportPlaylist(sample, "csv"), /txt.*json/);
  assert.throws(() => createExportFilename("Playlist", "csv"), /txt.*json/);
});
