# Music Style Analysis

Music style analysis operates on track and artist metadata. Playlist names are never treated as genre evidence.

## Evidence Model

A track may contain imported genre labels and sourced style evidence. Each evidence item records a label, source, classification, optional confidence from 0 to 1, and optional parent genre.

Classifications are supported, inferred, or unknown. Missing evidence remains unknown rather than being guessed.

## Analysis Views

The result provides genre distribution, a configurable genre hierarchy, artist analysis, pairwise genre overlap, and a listening profile. Counts use available provider identifiers or normalized title-and-artist fallback identities.

## External Sources

Provider adapters can supply evidence from Kugou metadata and supported music metadata services such as MusicBrainz, Last.fm, and Discogs. Each adapter must preserve source attribution and confidence information. API credentials must remain on a trusted server; browser code must not embed private API keys.

The analysis layer performs no network requests. Source adapters are responsible for checking current API availability, usage limits, terms, and cross-origin constraints.
