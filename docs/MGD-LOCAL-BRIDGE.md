# Local mgd bridge (Android / Termux)

The Download tab uses the existing `mgd` executable on the same Android device. The website never receives the Kugou cookie or token. The bridge listens on loopback only and only accepts the configured GitHub Pages origin.

## Install

In Termux, install Go. Install ffmpeg only if you want output-format conversion:

```sh
pkg update
pkg install golang
# Optional: required for MP3 / M4A / WAV / OGG / Opus conversion
pkg install ffmpeg
```

Download the bridge source archive from the Toolkit repository and extract it:

```sh
mkdir -p ~/kugou-toolkit-mgd-bridge
cd ~/kugou-toolkit-mgd-bridge
curl -L https://raw.githubusercontent.com/KmTnZ/Kugou-Toolkit/main/tools/mgd-bridge-source.tar.gz -o mgd-bridge-source.tar.gz
tar -xzf mgd-bridge-source.tar.gz
go test ./...
go build -o mgd-bridge .
```

The bridge defaults match the layout used by the Termux `mgd` setup:

- executable: `$HOME/mgd/mgd`
- config: `$HOME/.config/mgd/config.json`
- listener: `127.0.0.1:8765`

Start it in Termux:

```sh
./mgd-bridge
```

Leave that process running while using the website on the same Android device.

## Use

Open [Kugou Toolkit](https://kmtnz.github.io/Kugou-Toolkit/), open any song from Search, Library, a playlist, or analysis, then select **Download**.

1. Select **Check local connection**.
2. When the bridge reports that Kugou is not logged in, choose **Sign in with Kugou QR code** and scan it with the Kugou app.
3. Choose an available quality. The bridge passes that exact quality to `mgd` with `-no-fallback`; it will not silently substitute a lower tier.
4. Choose **Original format** to keep the file format returned by mgd. Other output formats appear only when ffmpeg is installed.
5. Start the download. When it is ready, tap **Save audio file to device**.

The bridge searches by the selected song's title, artist, album and duration before downloading. It stops if it cannot find exactly one match instead of guessing another recording. This deliberately does not parse share links.

## Security and limitations

- Keep the listener on `127.0.0.1`. Do not change it to `0.0.0.0` or expose port 8765 to a network.
- The bridge only allows the configured origin (`https://kmtnz.github.io`) by default.
- Kugou credentials remain in the local mgd config. The web page receives only login state and task status.
- The bridge uses the existing mgd program for QR login, search and download. It does not implement a new Kugou signature flow or bypass platform access controls.
- Encrypted `.mgg` output is not decrypted. The bridge reports failure instead of presenting it as a playable file.
- Browser download and local-network permissions depend on the Android browser. Use the site and Termux on the same device.
