export const APPLICATION_NAVIGATION = Object.freeze([
  Object.freeze({ id: "overview", label: "Overview", path: "/" }),
  Object.freeze({ id: "playlist-analyzer", label: "Playlist Analyzer", path: "/playlist-analyzer" }),
  Object.freeze({ id: "music-style-analysis", label: "Music Style Analysis", path: "/music-style-analysis" }),
  Object.freeze({ id: "library", label: "Library", path: "/library" }),
  Object.freeze({ id: "settings", label: "Settings", path: "/settings" })
]);

export const FEATURE_MODULES = Object.freeze([
  Object.freeze({ id: "playlist-analyzer", name: "Playlist Analyzer", category: "analysis" }),
  Object.freeze({ id: "music-style-analysis", name: "Music Style Analysis", category: "analysis" }),
  Object.freeze({ id: "lyrics", name: "Lyrics", category: "music-tools" })
]);

export function getNavigationItem(id) {
  return APPLICATION_NAVIGATION.find((item) => item.id === id) ?? null;
}
