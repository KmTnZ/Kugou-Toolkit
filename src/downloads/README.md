# Authorized audio download provider

The browser download manager is intentionally source-agnostic. A provider may expose
download variants only when it can confirm that the current user is permitted to
download the audio from that source.

## Provider contract

Pass a provider to `createDownloadManager({ provider })`. It must expose:

```js
{
  async getDownloadOptions(track, { signal }) {
    return [
      {
        id: "lossless",
        label: "Lossless",
        format: "flac",
        codec: "FLAC",
        bitrateKbps: 900,
        sampleRateHz: 44100,
        bitDepth: 16,
        sizeBytes: 12345678,
        mimeType: "audio/flac",
        sourceId: "provider-id",
        sourceLabel: "Provider name",
        authorization: "authorized",
        url: "https://download.example/audio.flac"
      }
    ];
  }
}
```

The manager validates HTTPS URLs, known audio formats, required source metadata,
and the explicit authorization declaration. Never set `authorization: "authorized"`
merely because a URL is visible or technically reachable. The provider must rely
on the source's documented permission model and only return variants available
to the user under that model. Do not implement membership, signature, or access
control bypasses in a provider.

## Download lifecycle

The manager streams response chunks, reports byte progress, checks declared
content length, rejects non-audio responses and empty files, limits buffered
downloads to 128 MiB, and saves only after the full response has passed checks.
Interrupted transfers are retried up to three times with a short exponential
backoff. When the source supports HTTP Range and returns a valid Content-Range,
the manager requests only the missing bytes; if the server ignores Range, it
restarts the transfer rather than corrupting the file.
Tasks expose `downloading`, `completed`, `failed`, and `cancelled` states.
Failed and cancelled tasks can be retried. Browser downloads are saved through
a temporary Blob URL, so the page must remain open until the save is triggered.

No production audio provider is currently wired into the app. The detail dialog
therefore reports that no authorized source is available instead of presenting
invented qualities or non-functional download links.

## Direct audio URL source

The app also includes a minimal direct-file provider. The user supplies an HTTPS
URL whose path ends in a supported audio extension and confirms they are permitted
to save that file. It does not resolve share pages, call undocumented media APIs,
generate client signatures, or bypass platform access controls. Browser CORS and
the remote server's response headers still apply; a URL that cannot be fetched by
the browser will fail visibly rather than being treated as a successful download.
