# Playlist Analysis

The playlist analysis engine compares normalized playlist records without changing their source data.

## Track Matching

Track identity uses the following precedence:

1. A Kugou-specific identifier, including a Kugou hash identifier, when available.
2. A normalized title and artist combination when no Kugou identifier exists.

Text normalization handles Unicode compatibility forms, letter case, punctuation, and repeated whitespace. Version markers are intentionally retained. A live recording, remix, acoustic version, or remaster must not be silently merged with the standard recording by the fallback matcher.

## Comparison Metrics

For every playlist pair, the engine returns:

- Shared unique track count
- Tracks unique to the left playlist
- Tracks unique to the right playlist
- Jaccard track similarity
- Shared artist count
- Jaccard artist similarity

Similarity is calculated as the size of the intersection divided by the size of the union. Repeated entries do not inflate set similarity.

## Venn Data

Tracks are grouped by their exact playlist membership signature. These groups provide the data required by a Venn-style visualization, including intersections shared by multiple playlists and tracks unique to individual playlists.

## Duplicate Entries

Repeated occurrences within an individual playlist are reported separately. The first occurrence remains the representative track for set comparisons; each additional occurrence increments that playlist's duplicate-entry count.

## Limitations

The engine does not fetch playlist URLs or call external music services. Provider adapters must retrieve and normalize source data before analysis. Similarity is based on available track identities and should not be interpreted as a subjective measure of musical similarity.
