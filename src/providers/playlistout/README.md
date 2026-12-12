# Vendored Playlist Out provider source

This directory contains original Kugou provider modules from [LengxiQwQ/playlistout](https://github.com/LengxiQwQ/playlistout), copied under the upstream MIT license. The original license is included as `LICENSE`.

The upstream source layout is preserved under `worker/src/` so relative imports remain intact. It includes Kugou input recognition, short-link validation, API client, response normalization, request-signature helpers, QR authentication, and pagination/completeness handling.

The upstream provider was designed for server-side Cloudflare Workers / Node.js fetch. Bundling it into a browser app does not bypass browser CORS restrictions or make server-only request headers available. Runtime integration must account for those transport constraints.

Upstream project: https://github.com/LengxiQwQ/playlistout
Upstream license: MIT
