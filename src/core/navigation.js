export const APPLICATION_NAVIGATION = Object.freeze([
  Object.freeze({ id: "overview", label: "Overview", path: "/" }),
  Object.freeze({ id: "playlist-analyzer", label: "Music Import", path: "/music-import" }),
  Object.freeze({ id: "analysis", label: "Analysis", path: "/analysis" }),
  Object.freeze({ id: "search", label: "Search", path: "/search" }),
  Object.freeze({ id: "library", label: "Library", path: "/library" }),
  Object.freeze({ id: "settings", label: "Settings", path: "/settings" })
]);

export const FEATURE_MODULES = Object.freeze([
  Object.freeze({ id: "playlist-analyzer", name: "Music Import", category: "import" }),
  Object.freeze({ id: "analysis", name: "Analysis", category: "analysis" })
]);

export function getNavigationItem(id) {
  return APPLICATION_NAVIGATION.find((item) => item.id === id) ?? null;
}
