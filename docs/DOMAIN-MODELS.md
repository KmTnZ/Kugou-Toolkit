# Music Domain Models

The domain layer defines provider-neutral records shared by feature modules.

## Track

A normalized track contains:

- `title`: required non-empty string
- `artists`: ordered array of artist names
- `album`: optional string or null
- `durationMs`: non-negative duration in milliseconds or null
- `isrc`: optional recording identifier or null
- `identifiers`: provider-specific identifier references
- `genres`: imported genre labels
- `styleEvidence`: sourced genre evidence with classification and optional confidence

Style evidence uses one of three classifications: supported, inferred, or unknown. Confidence values, when supplied, must be between 0 and 1. Each evidence record identifies its source.

## Playlist

A normalized playlist contains a name, optional description and provider identifiers, ordered track records, and a derived track count.

Track order and duplicates are intentionally preserved. A playlist is not a set: repeated songs and ordering can be meaningful user data.

## Boundary Rule

Provider adapters translate raw provider payloads into these models. The domain layer does not perform authentication, network requests, or scraping.
