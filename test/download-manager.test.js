import test from "node:test";
import assert from "node:assert/strict";
import {
  createDownloadManager,
  normalizeDownloadOption,
  sanitizeAudioFileName
} from "../src/downloads/download-manager.js";

const option = {
  id: "lossless",
  label: "FLAC · 16-bit · 44.1 kHz",
  format: "flac",
  codec: "FLAC",
  bitrateKbps: 900,
  sampleRateHz: 44100,
  bitDepth: 16,
  sizeBytes: 4,
  mimeType: "audio/flac",
  sourceId: "test-library",
  sourceLabel: "Authorized test library",
  authorization: "authorized",
  url: "https://audio.example.test/track.flac"
};

test("requires explicit authorization and HTTPS URLs for audio variants", () => {
  assert.equal(normalizeDownloadOption(option).format, "flac");
  assert.throws(() => normalizeDownloadOption({ ...option, authorization: "unknown" }), /authorized/);
  assert.throws(() => normalizeDownloadOption({ ...option, url: "http://audio.example.test/track.flac" }), /HTTPS/);
  assert.throws(() => normalizeDownloadOption({ ...option, format: "mgg" }), /Unsupported audio format/);
});

test("creates safe filenames while preserving readable track names", () => {
  assert.equal(sanitizeAudioFileName("Artist / Live: Song?", "mp3"), "Artist _ Live_ Song_.mp3");
});

test("streams an authorized audio variant and reports progress", async () => {
  const saved = [];
  const updates = [];
  const manager = createDownloadManager({
    provider: { getDownloadOptions: async () => [option] },
    fetchImpl: async () => new Response(new Uint8Array([1, 2, 3, 4]), {
      headers: { "content-type": "audio/flac", "content-length": "4" }
    }),
    saveFile: (blob, filename) => saved.push({ blob, filename })
  });
  const track = { title: "Track", artists: ["Artist"] };
  const [resolvedOption] = await manager.getOptions(track);
  const handle = manager.start(track, resolvedOption, { onUpdate: (task) => updates.push(task) });
  const result = await handle.promise;

  assert.equal(result.status, "completed");
  assert.equal(result.progress, 100);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].filename, "Artist - Track.flac");
  assert.equal(saved[0].blob.size, 4);
  assert.ok(updates.some((task) => task.loadedBytes > 0));
});

test("rejects non-audio responses and allows retry", async () => {
  const saved = [];
  let calls = 0;
  const manager = createDownloadManager({
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return new Response("not audio", {
        status: 200,
        headers: { "content-type": "text/html" }
      });
      return new Response(new Uint8Array([7, 8]), {
        headers: { "content-type": "audio/flac", "content-length": "2" }
      });
    },
    saveFile: (blob, filename) => saved.push({ blob, filename })
  });
  const track = { title: "Track", artists: ["Artist"] };
  const first = await manager.start(track, option).promise;
  assert.equal(first.status, "failed");
  assert.match(first.error, /audio file/);

  const second = await manager.retry(first.id).promise;
  assert.equal(second.status, "completed");
  assert.equal(saved.length, 1);
});

test("reports interrupted responses instead of saving partial audio", async () => {
  const manager = createDownloadManager({
    fetchImpl: async () => new Response(new Uint8Array([1, 2]), {
      headers: { "content-type": "audio/flac", "content-length": "5" }
    }),
    saveFile: () => assert.fail("Incomplete audio must never be saved.")
  });
  const result = await manager.start({ title: "Track" }, option).promise;
  assert.equal(result.status, "failed");
  assert.match(result.error, /incomplete/);
});

test("cancels an in-flight response", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const manager = createDownloadManager({
    fetchImpl: async () => {
      await pending;
      return new Response(new Uint8Array([1]), {
        headers: { "content-type": "audio/flac" }
      });
    },
    saveFile: () => assert.fail("Cancelled audio must not be saved.")
  });
  const handle = manager.start({ title: "Track" }, option);
  manager.cancel(handle.id);
  release();
  const result = await handle.promise;
  assert.equal(result.status, "cancelled");
});

test("returns no variants when no authorized provider is configured", async () => {
  const manager = createDownloadManager();
  assert.deepEqual(await manager.getOptions({ title: "Track" }), []);
});

test("rejects provider variants that do not carry an authorization declaration", async () => {
  const manager = createDownloadManager({
    provider: {
      getDownloadOptions: async () => [{ ...option, authorization: "unknown" }]
    }
  });
  await assert.rejects(manager.getOptions({ title: "Track" }), /authorized/);
});


test("resumes an interrupted transfer with an HTTP Range request", async () => {
  const saved = [];
  const requests = [];
  const manager = createDownloadManager({
    fetchImpl: async (url, init) => {
      requests.push(init.headers);
      if (requests.length === 1) {
        return new Response(new Uint8Array([1, 2]), {
          headers: { "content-type": "audio/flac", "content-length": "5" }
        });
      }
      assert.equal(init.headers.Range, "bytes=2-");
      return new Response(new Uint8Array([3, 4, 5]), {
        status: 206,
        headers: {
          "content-type": "audio/flac",
          "content-length": "3",
          "content-range": "bytes 2-4/5"
        }
      });
    },
    saveFile: (blob, filename) => saved.push({ blob, filename })
  });

  const result = await manager.start({ title: "Track" }, option).promise;
  assert.equal(result.status, "completed");
  assert.equal(result.loadedBytes, 5);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].blob.size, 5);
  assert.equal(requests.length, 2);
});
