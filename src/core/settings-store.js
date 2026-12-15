export const DESIGN_THEMES = Object.freeze([
  Object.freeze({ id: "spotify", label: "Spotify" }),
  Object.freeze({ id: "claude", label: "Claude" }),
  Object.freeze({ id: "material-you", label: "Material You" }),
  Object.freeze({ id: "apple", label: "Apple" }),
  Object.freeze({ id: "fluent", label: "Microsoft Fluent" }),
  Object.freeze({ id: "ant-design", label: "Ant Design" }),
  Object.freeze({ id: "minecraft", label: "Minecraft" }),
  Object.freeze({ id: "windows-98", label: "Windows 98" }),
  Object.freeze({ id: "windows-xp", label: "Windows XP" })
]);
const DESIGN_THEME_IDS = DESIGN_THEMES.map((item) => item.id);

const DEFAULT_SETTINGS = Object.freeze({
  theme: "system",
  designTheme: "spotify",
  compactMode: false,
  rememberLibrary: true,
  networkMotionMode: "soft",
  kugouApiBaseUrl: ""
});

export function createSettingsStore(storage, key = "kugou-toolkit-settings-v1") {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("A storage object with getItem and setItem methods is required.");
  }

  function get() {
    const raw = storage.getItem(key);
    if (!raw) return { ...DEFAULT_SETTINGS };
    try {
      const saved = JSON.parse(raw);
      return {
        theme: ["system", "light", "dark"].includes(saved.theme) ? saved.theme : "system",
        designTheme: DESIGN_THEME_IDS.includes(saved.designTheme) ? saved.designTheme : "spotify",
        compactMode: saved.compactMode === true,
        rememberLibrary: saved.rememberLibrary !== false,
        networkMotionMode: ["soft", "silk"].includes(saved.networkMotionMode) ? "soft" : ["plastic", "elastic"].includes(saved.networkMotionMode) ? "plastic" : "soft",
        kugouApiBaseUrl: typeof saved.kugouApiBaseUrl === "string" ? saved.kugouApiBaseUrl.slice(0, 2048) : ""
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function update(patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      throw new TypeError("Settings updates must be an object.");
    }
    const next = { ...get(), ...patch };
    if (!["system", "light", "dark"].includes(next.theme)) {
      throw new TypeError('Theme must be "system", "light", or "dark".');
    }
    if (!DESIGN_THEME_IDS.includes(next.designTheme)) {
      throw new TypeError("Design theme must be one of: " + DESIGN_THEME_IDS.join(", ") + ".");
    }
    if (typeof next.kugouApiBaseUrl !== "string" || next.kugouApiBaseUrl.length > 2048) {
      throw new TypeError("Kugou API service URL must be a string no longer than 2048 characters.");
    }
    if (typeof next.compactMode !== "boolean" || typeof next.rememberLibrary !== "boolean" || !["soft", "plastic"].includes(next.networkMotionMode)) {
      throw new TypeError("Boolean settings must be true or false.");
    }
    storage.setItem(key, JSON.stringify(next));
    return next;
  }

  function reset() {
    storage.setItem(key, JSON.stringify(DEFAULT_SETTINGS));
    return { ...DEFAULT_SETTINGS };
  }

  return Object.freeze({ get, update, reset });
}
