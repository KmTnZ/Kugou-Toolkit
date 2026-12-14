# Kugou Music Web Client Architecture

## Product boundary

Kugou Music is a browser client, not a direct reverse-engineering library. The frontend owns presentation, local media, playlists, queue state and analysis. Platform-specific request signing, login/session operations and playback URL acquisition belong behind a separately hosted API service.

The frontend must not embed account cookies, signing secrets, or private API credentials in the static GitHub Pages bundle.

## Implemented modules

| Area | Module | Responsibility |
|---|---|---|
| Player state | `src/core/audio-player.js` | Audio element, queue, play state, repeat, shuffle, seek and volume |
| Local library | `src/core/local-audio-library.js` | IndexedDB storage for user-selected audio files and metadata |
| Player UI | `src/ui/music-player.js` | Persistent dock, queue controls and playback status |
| API adapter | `src/providers/kugou-api-service.js` | Configured service validation, search, connection probe and playback URL resolution |
| Settings | `src/core/settings-store.js` | Local persistence of the optional API service root URL |
| Track details | `src/ui/track-detail-dialog.js` | Play now, add to queue, playlist actions and metadata panels |

The global audio player is created once and survives app route renders. The dock UI can be recreated when the active view changes without replacing the audio element.

## Self-hosted API contract

The optional service adapter currently uses:

- `GET /search/hot` — connection probe.
- `GET /search?keywords=<query>&type=song|album|author&page=<page>&pagesize=<size>` — catalogue search.
- `GET /song/url?hash=<fileHash>&album_id=<albumId>&quality=<quality>` — resolve a playable URL.

The adapter accepts the common response wrappers used by the reference services and normalizes the search result into the existing track/album/artist shape. The artist type is translated to the upstream `author` parameter.

The service URL is validated before use:
- HTTPS is required for remote hosts.
- HTTP is allowed for loopback hosts only (`localhost`, `127.0.0.1`, `[::1]`).
- Embedded URL credentials are rejected.
- Requests include credentials only to the origin explicitly entered by the user, so that the API service can manage its own session cookies.
- Request timeouts and caller cancellation are handled separately.

### CORS and browser deployment

The KuGouMusicApi reference server provides configurable CORS response headers and can be started as a separate Node service. Its default development port is 3000. Follow its current README for installation and startup commands.

KugouMusic.NET exposes compatible search and song URL controller routes. Its current `Program.cs` includes an `AllowAll` CORS policy but comments out `app.UseCors("AllowAll")`. Cross-origin browser use therefore requires enabling an appropriately restricted CORS policy or placing the API behind a same-origin reverse proxy.

A third-party public API endpoint must not be assumed safe or available. Users should enter only a service they operate or trust.

## Local audio lifecycle

1. The user explicitly selects files through the browser file picker.
2. The library stores the File/Blob and metadata in IndexedDB; audio bytes are not sent to the project server.
3. Playback creates a temporary Blob URL when a track is selected.
4. The player revokes old Blob URLs when the active source is replaced, a queue item is removed, or the queue is cleared.
5. Pending URL resolution is invalidated when playback is paused or the queue is cleared, preventing an old asynchronous response from starting playback afterward.

The library is browser-origin scoped and subject to device/browser quota and user-cleared site data.

## Download bridge boundary

The Termux MGD local bridge remains a download workflow. It handles local login/download actions and must not be treated as a streaming source resolver unless a separate, verified playback endpoint is implemented.

## Not yet integrated

This architecture leaves room for later connection of:
- QR/session login and account state.
- Recommended music, charts and hot searches.
- Public playlist discovery and playlist detail pages.
- Online lyrics and enhanced metadata from the API service.
- User cloud library, favorites and listening history.
- Equalizer, crossfade and playback restoration.

These are roadmap items, not claims about the current build.

## Reference projects

- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) — API route and server-side signing reference (MIT).
- [hoowhoami/EchoMusic](https://github.com/hoowhoami/EchoMusic) — product architecture reference for player state, queue, lyrics and media library (GPL-3.0; source code is not copied).
- [Linsxyx/KugouMusic.NET](https://github.com/Linsxyx/KugouMusic.NET) — typed service/controller separation and API route reference (MIT).
