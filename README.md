# Kugou Toolkit

Kugou Toolkit is a modular music workspace for importing, organizing, inspecting, and analyzing playlist data. It focuses on Kugou music workflows while keeping its data model and feature modules independent of any single music platform.

## Workspace

### Overview

Provides a summary of the local music workspace and direct access to its tools.

### Playlist Analyzer

Imports playlist data from JSON files, displays playlist tracks, compares multiple playlists, identifies shared and unique tracks, measures playlist similarity, groups tracks by playlist membership, detects repeated entries, and exports playlist or analysis data as TXT and JSON.

Selecting a track opens its detail dialog, which presents available cover artwork, artist and producer credits, genre metadata, and lyrics. Genre metadata and lyrics are requested separately and only when selected.

### Music Style Analysis

Analyzes genre and style metadata supplied with imported tracks. It presents genre distribution, artist relationships, playlist genre overlap, and the source and classification of style evidence.

### Library

Stores playlists locally in the browser, provides access to saved playlist contents, and supports playlist export and removal.

### Settings

Controls workspace appearance, compact layout, and local library preferences.

## Independent Feature Modules

### Lyrics

Provides LRC parsing, timestamp adjustment, preview, and export independently of the main playlist analysis workflow.
