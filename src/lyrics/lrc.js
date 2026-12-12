const TIMESTAMP = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;

function toMilliseconds(minutes, seconds, fraction = "") {
  const fractionMs = fraction ? Number((fraction + "00").slice(0, 3)) : 0;
  return Number(minutes) * 60000 + Number(seconds) * 1000 + fractionMs;
}

export function parseLrc(input) {
  if (typeof input !== "string") throw new TypeError("LRC content must be a string.");
  const metadata = {};
  const lines = [];

  for (const rawLine of input.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    const meta = line.match(/^\[([a-zA-Z]+):(.*)\]$/);
    if (meta && !/^\d/.test(meta[1])) {
      metadata[meta[1].toLowerCase()] = meta[2].trim();
      continue;
    }

    const match = line.match(TIMESTAMP);
    if (!match) continue;
    const timeMs = toMilliseconds(match[1], match[2], match[3]);
    if (Number(match[2]) >= 60) continue;
    lines.push({ timeMs, text: match[4].trim() });
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);
  return Object.freeze({
    metadata: Object.freeze(metadata),
    lines: Object.freeze(lines.map((line) => Object.freeze(line)))
  });
}

export function shiftLrc(parsed, offsetMs) {
  if (!parsed || !Array.isArray(parsed.lines) || !Number.isFinite(offsetMs)) {
    throw new TypeError("A parsed LRC document and a finite offset are required.");
  }
  return Object.freeze({
    metadata: parsed.metadata,
    lines: Object.freeze(parsed.lines.map((line) => Object.freeze({
      timeMs: Math.max(0, line.timeMs + offsetMs),
      text: line.text
    })))
  });
}

function formatTimestamp(timeMs) {
  const safe = Math.max(0, Math.round(timeMs));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const centiseconds = Math.floor((safe % 1000) / 10);
  return "[" + String(minutes).padStart(2, "0") + ":" +
    String(seconds).padStart(2, "0") + "." + String(centiseconds).padStart(2, "0") + "]";
}

export function stringifyLrc(parsed) {
  if (!parsed || !Array.isArray(parsed.lines)) throw new TypeError("A parsed LRC document is required.");
  const metadata = Object.entries(parsed.metadata ?? {}).map(([key, value]) => "[" + key + ":" + value + "]");
  const lines = parsed.lines.map((line) => formatTimestamp(line.timeMs) + line.text);
  return [...metadata, ...lines].join("\n");
}
