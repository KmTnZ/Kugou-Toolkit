import test from "node:test";
import assert from "node:assert/strict";
import { createKugouApiService } from "../src/providers/kugou-api-service.js";

function response(payload, ok = true, status = 200) {
  return {
    ok, status,
    headers: { get: () => "application/json" },
    async json() { return payload; }
  };
}

test("validates API service URLs and requires HTTPS for remote services", () => {
  assert.throws(() => createKugouApiService({ baseUrl: "http://example.com" }), /must use HTTPS/i);
  assert.throws(() => createKugouApiService({ baseUrl: "javascript:alert(1)" }), /HTTP\(S\)/i);
  assert.equal(createKugouApiService({ baseUrl: "http://127.0.0.1:3000" }).baseUrl, "http://127.0.0.1:3000");
});

test("search normalizes song metadata from a self-hosted Kugou API", async () => {
  const api = createKugouApiService({
    baseUrl: "https://music-api.example.test",
    fetchImpl: async (url) => {
      assert.match(url, /\/search\?/);
      return response({
        status: 200,
        body: { data: { total: 1, info: [{
          SongName: "Cryptochrome", SingerName: "Au5", AlbumName: "The Way to Infinity",
          FileHash: "0123456789abcdef0123456789abcdef", AlbumID: "12", timelength: 240000
        }] } }
      });
    }
  });
  const result = await api.search("Cryptochrome", "song");
  assert.equal(result.items[0].title, "Cryptochrome");
  assert.deepEqual(result.items[0].artists, ["Au5"]);
  assert.equal(result.items[0].durationMs, 240000);
  assert.equal(result.items[0].identifiers[0].provider, "kugou-hash");
});

test("playback resolver selects HTTPS URLs from the API response", async () => {
  const api = createKugouApiService({
    baseUrl: "https://music-api.example.test",
    fetchImpl: async () => response({ status: 200, body: { data: [{ url: "https://cdn.example.test/song.mp3" }] } })
  });
  const url = await api.resolvePlayUrl({
    identifiers: [{ provider: "kugou-hash", id: "0123456789abcdef0123456789abcdef" }]
  });
  assert.equal(url, "https://cdn.example.test/song.mp3");
});

test("requests include credentials for a user's configured self-hosted service", async () => {
  let requestInit;
  const api = createKugouApiService({
    baseUrl: "https://music-api.example.test",
    fetchImpl: async (_url, init) => {
      requestInit = init;
      return response({ status: 200, body: { data: [] } });
    }
  });
  await api.search("test");
  assert.equal(requestInit.credentials, "include");
});

test("artist catalogue searches use the upstream author type", async () => {
  const api = createKugouApiService({
    baseUrl: "https://music-api.example.test",
    fetchImpl: async (url) => {
      assert.match(url, /type=author/);
      return response({
        status: 200,
        body: { data: { info: [{ SingerId: 42, SingerName: "Au5", song_count: 12 }] } }
      });
    }
  });
  const result = await api.search("Au5", "artist");
  assert.equal(result.items[0].name, "Au5");
  assert.equal(result.items[0].id, "42");
});
