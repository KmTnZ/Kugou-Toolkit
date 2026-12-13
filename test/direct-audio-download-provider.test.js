import test from "node:test";
import assert from "node:assert/strict";
import { createDirectAudioUrlProvider } from "../src/providers/direct-audio-download-provider.js";

test("direct provider exposes an explicitly confirmed HTTPS audio file", async () => {
  const provider = createDirectAudioUrlProvider();
  const track = { title: "Example" };
  assert.deepEqual(await provider.getDownloadOptions(track, {
    sourceUrl: "https://cdn.example.test/music/example.flac",
    userConfirmed: true
  }), [{
    id: "user-direct-audio",
    label: "Direct audio file",
    format: "flac",
    codec: "FLAC",
    mimeType: "audio/flac",
    sourceId: "user-provided-direct-url",
    sourceLabel: "User-provided direct audio URL",
    authorization: "authorized",
    url: "https://cdn.example.test/music/example.flac"
  }]);
});

test("direct provider requires user permission confirmation", async () => {
  const provider = createDirectAudioUrlProvider();
  assert.deepEqual(await provider.getDownloadOptions({}, {
    sourceUrl: "https://cdn.example.test/music/example.mp3",
    userConfirmed: false
  }), []);
});

test("direct provider rejects insecure URLs, credentials and non-audio pages", async () => {
  const provider = createDirectAudioUrlProvider();
  await assert.rejects(provider.getDownloadOptions({}, {
    sourceUrl: "http://cdn.example.test/music/example.mp3",
    userConfirmed: true
  }), /HTTPS/);
  await assert.rejects(provider.getDownloadOptions({}, {
    sourceUrl: "https://user:pass@cdn.example.test/music/example.mp3",
    userConfirmed: true
  }), /credentials/);
  await assert.rejects(provider.getDownloadOptions({}, {
    sourceUrl: "https://www.example.test/share/track?id=1",
    userConfirmed: true
  }), /directly to an audio file/);
});
