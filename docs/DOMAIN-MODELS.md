# Music Domain Models

The domain layer defines provider-neutral records that feature modules can share.

## Track

`normalizeTrack(input)` returns:

- `title`: required non-empty string
- `artists`: ordered array of artist names
- `album`: optional string or `null`
- `durationMs`: non-negative duration in milliseconds or `null`
- `isrc`: optional recording identifier or `null`
- `identifiers`: provider-specific `{ provider, id }` references

## Playlist

`normalizePlaylist(input)` returns:

- `name`: required non-empty string
- `description`: optional string or `null`
- `provider`: optional source provider or `null`
- `sourceId`: optional provider playlist identifier or `null`
- `tracks`: ordered normalized track records
- `trackCount`: derived count

Track order and duplicates are intentionally preserved. A playlist is not a set: repeated songs and ordering can be meaningful user data.

## Boundary rule

Provider adapters must translate raw provider payloads into these models. The domain layer must not contain provider-specific field names, authentication, network calls, or scraping logic.
