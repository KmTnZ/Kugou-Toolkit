# Playlist Analysis

The Playlist Analyzer accepts supported Kugou playlist URLs and JSON playlist files. Imported playlists are placed in a comparison queue and can be analyzed without first saving them to browser storage.

## URL Import

Numeric Kugou playlist IDs are resolved through the public mobile playlist endpoint. The browser importer maps returned track names, artists, durations, hashes, and available artwork into the internal playlist model.

Some Kugou share links use global collection IDs rather than numeric special IDs. Those links are recognized, but the direct browser importer does not currently resolve them. JSON import remains available for those playlists.

Direct provider access depends on Kugou's endpoint availability and browser cross-origin policy. A provider or network error is reported in the interface rather than silently creating an empty playlist.

## Track Matching

Track identity uses the following precedence:

1. A Kugou-specific identifier, including a Kugou hash identifier, when available.
2. A normalized title and artist combination when no Kugou identifier exists.

Text normalization handles Unicode compatibility forms, letter case, punctuation, and repeated whitespace. Version markers are intentionally retained. A live recording, remix, acoustic version, or remaster must not be silently merged with the standard recording by the fallback matcher.

## Comparison Metrics

For every playlist pair, the engine returns shared unique track count, tracks unique to each playlist, Jaccard track similarity, shared artist count, and Jaccard artist similarity.

Similarity is calculated as the size of the intersection divided by the size of the union. Repeated entries do not inflate set similarity.

## Venn Data

Tracks are grouped by their exact playlist membership signature. These groups provide the data required by a Venn-style visualization, including intersections shared by multiple playlists and tracks unique to individual playlists.

## Duplicate Entries

Repeated occurrences within an individual playlist are reported separately. The first occurrence remains the representative track for set comparisons; each additional occurrence increments that playlist's duplicate-entry count.

## Limitations

Similarity is based on available track identities and should not be interpreted as a subjective measure of musical similarity. Provider access can change independently of the analysis engine.
