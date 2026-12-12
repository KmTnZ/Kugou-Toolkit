# Kugou Toolkit

Kugou Toolkit is a music library and playlist workspace. Its tools are organized into a single application menu, with each section focused on a different part of managing and understanding music collections.

## Application Menu

### Overview

The home page for the application, providing an entry point to its main tools and music workspace.

### Playlist Analyzer

A workspace for importing, comparing, and exploring playlists.

- **Add Playlists:** Add multiple playlist URLs or import playlist data from JSON files. Imported playlists are added to the analysis queue.
- **Playlist Queue:** Keep the playlists selected for comparison together in one workspace.
- **Venn Diagram:** Visualize shared and unique tracks across playlists.
- **Similarity Matrix:** Compare playlists using track overlap and similarity percentages.
- **Artist Network:** Explore artist connections and overlap between playlists.
- **Playlist Comparison:** Inspect intersections, differences, and duplicate track counts.
- **Export:** Export playlist analysis data in TXT or JSON format.

### Music Style Analysis

A workspace for exploring the musical styles represented in a music collection.

- **Genre Distribution:** View the distribution of genres in the analyzed collection.
- **Genre Hierarchy:** Explore relationships between broad genre groups and more specific styles.
- **Artist Analysis:** Examine the artists represented in the collection and their associated styles.
- **Genre Overlap:** Compare shared genres across playlists or collections.
- **Listening Profile:** Present an overview of the collection's overall musical profile.

### Library

A central place for the music data and playlists collected or imported into the application.

### Settings

The application settings section.

## Project Structure

Kugou Toolkit is designed as a modular application. Its menu sections provide distinct workflows while shared music data can be used across the different tools. Kugou is the initial focus, and provider-specific integrations are kept separate so that compatible services and data sources can be supported without coupling every feature to one platform.
