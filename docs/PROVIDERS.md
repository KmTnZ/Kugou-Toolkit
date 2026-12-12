# Metadata Providers

The application requests optional metadata only after a user opens a track and selects the relevant detail section.

## Genre and Tags

The MusicBrainz adapter searches for a recording using its title and primary artist, then requests the selected recording's community tags. Returned labels retain their source attribution and tag counts.

The adapter serializes requests and waits at least 1.1 seconds between MusicBrainz requests. This follows the service's published limit of no more than one request per second. The public web service does not require an API key for ordinary read requests.

MusicBrainz may not contain a matching recording or community tags for every track. The interface reports missing results rather than inventing genre labels.

## Lyrics

The lyrics adapter uses the lyrics.ovh lookup endpoint with the track's primary artist and title. It is called only after the user selects the Lyrics section and requests the content. A missing result is handled separately from network and service errors.

## Provider Boundaries

Provider clients are isolated under src/providers. UI components call these clients only in response to explicit user interaction. Provider responses are normalized before display, and provider failures remain visible as retryable errors.

External services can change availability, response formats, and usage policies. The application does not prefetch metadata for every track.
