import test from "node:test";
import assert from "node:assert/strict";
import {
  searchKugouCatalog,
  fetchKugouAlbum,
  fetchKugouArtist
} from "../src/providers/kugou-catalog-client.js";

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

test("searches Kugou songs with pagination and normalizes track metadata", async () => {
  let requestedUrl = "";
  const result = await searchKugouCatalog("Color Bass", "song", 2, {
    pageSize: 20,
    fetchImpl: async (url) => {
      requestedUrl = String(url);
      return jsonResponse({
        status: 1,
        data: {
          total: 41,
          info: [{
            SongName: "Example Track",
            SingerName: "Example Artist",
            AlbumName: "Example Album",
            FileHash: "0123456789abcdef0123456789abcdef",
            Audioid: "song-123",
            AlbumID: "album-456",
            SingerId: "artist-789",
            timelength: 184000,
            Image: "http://img.example.test/album.jpg"
          }]
        }
      });
    }
  });

  const url = new URL(requestedUrl);
  assert.match(url.pathname, /\/search\/song$/);
  assert.equal(url.searchParams.get("keyword"), "Color Bass");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(result.total, 41);
  assert.equal(result.hasMore, true);
  assert.equal(result.items[0].title, "Example Track");
  assert.equal(result.items[0].artists[0], "Example Artist");
  assert.equal(result.items[0].album, "Example Album");
  assert.equal(result.items[0].durationMs, 184000);
  assert.equal(result.items[0].coverUrl, "https://img.example.test/album.jpg");
  assert.deepEqual(result.items[0].identifiers.map((item) => item.provider), [
    "kugou-hash", "kugou-song-id", "kugou-album-id", "kugou-artist-id"
  ]);
});

test("continues paged album tracks and appends their album identifier", async () => {
  let requestedUrl = "";
  const result = await fetchKugouAlbum("album-456", 2, {
    pageSize: 2,
    fetchImpl: async (url) => {
      requestedUrl = String(url);
      return jsonResponse({
        status: 1,
        data: {
          total: 5,
          info: [
            { SongName: "Track 3", SingerName: "Artist", Audioid: "3" },
            { SongName: "Track 4", SingerName: "Artist", Audioid: "4" }
          ]
        }
      });
    }
  });

  const url = new URL(requestedUrl);
  assert.match(url.pathname, /\/album\/song$/);
  assert.equal(url.searchParams.get("albumid"), "album-456");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(result.hasMore, true);
  assert.equal(result.items.length, 2);
  assert.ok(result.items[0].identifiers.some((item) => item.provider === "kugou-album-id" && item.id === "album-456"));
});

test("normalizes artist detail responses wrapped in data.info arrays", async () => {
  const artist = await fetchKugouArtist("artist-789", {
    fetchImpl: async () => jsonResponse({
      status: 1,
      data: { info: [{ SingerId: "artist-789", SingerName: "Example Artist", song_count: 42 }] }
    })
  });

  assert.equal(artist.id, "artist-789");
  assert.equal(artist.name, "Example Artist");
  assert.equal(artist.songCount, 42);
});

test("falls back to MusicBrainz artist results when Kugou artist search is unavailable", async () => {
  let calls = 0;
  const result = await searchKugouCatalog("Example Artist", "artist", 1, {
    pageSize: 10,
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return new Response("Unavailable", { status: 503 });
      return jsonResponse({
        count: 1,
        artists: [{ id: "mbid-1", name: "Example Artist", disambiguation: "Electronic musician", area: { name: "US" } }]
      });
    }
  });

  assert.equal(calls, 4);
  assert.equal(result.items[0].provider, "musicbrainz");
  assert.equal(result.items[0].name, "Example Artist");
});


test("falls back to artist IDs derived from matching Kugou song results", async () => {
  let calls = 0;
  const result = await searchKugouCatalog("Example Artist", "artist", 1, {
    pageSize: 10,
    fetchImpl: async (url) => {
      calls += 1;
      if (calls === 1) return new Response("Not found", { status: 404 });
      return jsonResponse({
        status: 1,
        data: {
          total: 1,
          info: [{
            SongName: "Example Track",
            SingerName: "Example Artist",
            SingerId: "artist-789",
            FileHash: "0123456789abcdef0123456789abcdef"
          }]
        }
      });
    }
  });

  assert.equal(calls, 3);
  assert.equal(result.items[0].provider, "kugou");
  assert.equal(result.items[0].id, "artist-789");
  assert.equal(result.items[0].name, "Example Artist");
});


test("falls back to the mobile CDN when the retry search host is unavailable", async () => {
  const hosts = [];
  const result = await searchKugouCatalog("Color Bass", "song", 1, {
    fetchImpl: async (url) => {
      hosts.push(new URL(String(url)).hostname);
      if (hosts.length === 1) return new Response("Unavailable", { status: 503 });
      return jsonResponse({
        status: 1,
        data: { total: 1, info: [{ SongName: "Fallback Track", SingerName: "Fallback Artist" }] }
      });
    }
  });

  assert.deepEqual(hosts, ["msearchretry.kugou.com", "mobilecdn.kugou.com"]);
  assert.equal(result.items[0].title, "Fallback Track");
});

test("reports a useful timeout after all search hosts fail to respond", async () => {
  const result = await searchKugouCatalog("Color Bass", "song", 1, {
    timeoutMs: 10,
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  }).catch((error) => error);

  assert.match(result.message, /did not respond in time/i);
});
