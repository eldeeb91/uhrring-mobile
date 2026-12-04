/** The LED colour themes of the clock's face: six groups of colours, each "rrggbbww" like the clock stores them. */

export const COLOUR_GROUPS: [key: string, title: string][] = [
  ["led_color", "Minute background"],
  ["fifth_min_color", "Every 5th minute"],
  ["min_color", "Current minute"],
  ["hr_bg", "Hour background"],
  ["hr_quarter_color", "Hours 12 / 3 / 6 / 9"],
  ["hr_color", "Current hour"],
];

export type Colours = Record<string, string>;

export const DEFAULT_COLOURS: Colours = {
  led_color: "00000005",
  fifth_min_color: "64000000",
  min_color: "0000ff00",
  hr_bg: "0a000000",
  hr_quarter_color: "50ff0000",
  hr_color: "19963c00",
};

/** The built-in themes (the same as the PC app's). */
export const THEMES: { key: string; title: string; colours: Colours }[] = [
  { key: "classic", title: "Classic (factory)", colours: DEFAULT_COLOURS },
  { key: "ocean", title: "Ocean", colours: { led_color: "00061000", fifth_min_color: "00508c00", min_color: "e0f8ff40", hr_bg: "00102800", hr_quarter_color: "0090c800", hr_color: "ff6a3c00" } },
  { key: "sunset", title: "Sunset", colours: { led_color: "18060000", fifth_min_color: "a0300000", min_color: "ffd23c00", hr_bg: "24081000", hr_quarter_color: "ff500000", hr_color: "ff2d6e00" } },
  { key: "forest", title: "Forest", colours: { led_color: "02080200", fifth_min_color: "20803000", min_color: "c8ff5000", hr_bg: "04180800", hr_quarter_color: "40c04000", hr_color: "ff501400" } },
  { key: "neon", title: "Neon", colours: { led_color: "08001400", fifth_min_color: "6000a000", min_color: "00ffe000", hr_bg: "14002000", hr_quarter_color: "c800ff00", hr_color: "ff289000" } },
  { key: "graphite", title: "Graphite (white and one accent)", colours: { led_color: "00000004", fifth_min_color: "00000030", min_color: "ff6a0000", hr_bg: "00000008", hr_quarter_color: "00000060", hr_color: "000000ff" } },
  { key: "contrast", title: "High contrast (bright rooms)", colours: { led_color: "00001400", fifth_min_color: "3c3cff00", min_color: "ffffff00", hr_bg: "0a0a3c00", hr_quarter_color: "ffff0000", hr_color: "00ff3c00" } },
  { key: "night", title: "Night (red and amber, bedroom)", colours: { led_color: "02000000", fifth_min_color: "28000000", min_color: "ff000000", hr_bg: "04000000", hr_quarter_color: "50000000", hr_color: "ff6a0000" } },
];

export const NAME_MAX = 24;
export const MAX_SAVED = 30;
export const CUSTOM = "Custom";

/** "rrggbbww" from "rrggbb" or "rrggbbww" (with or without #); throws Error with a message fit to show. */
export function normaliseColour(text: string): string {
  const plain = text.trim().replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(plain)) throw new Error(`a colour is 6 or 8 hex digits like ff8000 or ff800000, not "${text.trim()}"`);
  return plain.length === 6 ? plain + "00" : plain;
}

/** The colour an LED shows on screen: the white LED adds to all three, and the eye sees dim light brighter than its level. */
export function ledCss(colour: string): string {
  const [r, g, b, w] = [0, 2, 4, 6].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const shown = [r, g, b].map((c) => Math.round(255 * (Math.min(255, c + w) / 255) ** 0.55));
  return `rgb(${shown[0]}, ${shown[1]}, ${shown[2]})`;
}

const same = (a: Colours, b: Colours): boolean => COLOUR_GROUPS.every(([key]) => a[key]?.toLowerCase() === b[key]?.toLowerCase());

/** The title of the built-in or saved theme these colours are exactly, else "Custom". */
export function themeTitleOf(colours: Colours, saved: Record<string, Colours> = {}): string {
  const builtIn = THEMES.find((t) => same(colours, t.colours));
  if (builtIn) return builtIn.title;
  const own = Object.entries(saved).find(([, c]) => same(colours, c));
  return own ? own[0] : CUSTOM;
}

/** The colours the clock reports in its settings (missing ones: factory). */
export function coloursOfSettings(settings: Record<string, any> | null): Colours {
  const out: Colours = {};
  for (const [key] of COLOUR_GROUPS) {
    try {
      out[key] = normaliseColour(String(settings?.[key] ?? DEFAULT_COLOURS[key]));
    } catch {
      out[key] = DEFAULT_COLOURS[key];
    }
  }
  return out;
}

/** The name as it will be kept; throws Error with a message fit to show. */
export function checkThemeName(name: string): string {
  const clean = name.split(/\s+/).filter(Boolean).join(" ");
  if (!clean) throw new Error("give the theme a name");
  if (clean.length > NAME_MAX) throw new Error(`a theme name has at most ${NAME_MAX} characters`);
  const lower = clean.toLowerCase();
  if (lower === CUSTOM.toLowerCase() || THEMES.some((t) => t.title.toLowerCase() === lower || t.title.split(" (")[0].toLowerCase() === lower)) {
    throw new Error(`"${clean}" is the name of a built-in theme: choose another`);
  }
  return clean;
}
