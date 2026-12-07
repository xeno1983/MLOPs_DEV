import { createTheme, type MantineColorsTuple, type MantineThemeOverride } from "@mantine/core";

export type PaletteId = "field" | "harbor" | "volt" | "night";

export type PaletteDef = {
  id: PaletteId;
  label: string;
  blurb: string;
  /** CSS custom properties applied to :root */
  css: Record<string, string>;
  signal: MantineColorsTuple;
  steel: MantineColorsTuple;
  black: string;
  white: string;
};

function tuple(
  c0: string,
  c1: string,
  c2: string,
  c3: string,
  c4: string,
  c5: string,
  c6: string,
  c7: string,
  c8: string,
  c9: string,
): MantineColorsTuple {
  return [c0, c1, c2, c3, c4, c5, c6, c7, c8, c9];
}

/** Current field-ops look: steel chrome + safety orange */
const field: PaletteDef = {
  id: "field",
  label: "フィールド",
  blurb: "鋼色 × セーフティオレンジ",
  css: {
    "--canvas": "#dfe8ef",
    "--panel": "#f7fafc",
    "--ink": "#1f2d38",
    "--muted": "#5f7f96",
    "--line": "#b7c7d4",
    "--signal": "#e85d04",
    "--signal-2": "#f57d2a",
    "--signal-3": "#c44c03",
    "--steel": "#2f4250",
    "--steel-2": "#3b5263",
    "--ok": "#1f7a4c",
    "--wait": "#b45309",
    "--bad": "#b42318",
    "--panel-done": "#f2faf5",
    "--panel-next": "#fff8f2",
    "--chrome-fg": "#f4f7f9",
    "--wash-a": "rgba(47, 66, 80, 0.12)",
    "--wash-b": "rgba(232, 93, 4, 0.05)",
    "--grid": "rgba(47, 66, 80, 0.045)",
    "--bg-0": "#eaf1f6",
    "--bg-1": "#d5e0e9",
    "--bg-2": "#c9d6e2",
    "--scheme": "light",
  },
  signal: tuple("#fff4ec", "#ffe4d1", "#ffc49a", "#ffa162", "#f57d2a", "#e85d04", "#c44c03", "#9a3c04", "#7a3208", "#5c2608"),
  steel: tuple("#f3f6f8", "#e4ebf0", "#c5d3dd", "#a3b9c8", "#7f9baf", "#5f7f96", "#4a667a", "#3b5263", "#2f4250", "#1f2d38"),
  black: "#1f2d38",
  white: "#f4f7f9",
};

/** Cool maritime: slate + teal */
const harbor: PaletteDef = {
  id: "harbor",
  label: "ハーバー",
  blurb: "スレート × ティール",
  css: {
    "--canvas": "#d9e6ea",
    "--panel": "#f5fafb",
    "--ink": "#16303a",
    "--muted": "#4d7580",
    "--line": "#a8c2cb",
    "--signal": "#0d9488",
    "--signal-2": "#14b8a6",
    "--signal-3": "#0f766e",
    "--steel": "#1e3a44",
    "--steel-2": "#2a4f5c",
    "--ok": "#15803d",
    "--wait": "#b45309",
    "--bad": "#b42318",
    "--panel-done": "#eef8f1",
    "--panel-next": "#e6f7f5",
    "--chrome-fg": "#eef7f8",
    "--wash-a": "rgba(30, 58, 68, 0.14)",
    "--wash-b": "rgba(13, 148, 136, 0.07)",
    "--grid": "rgba(30, 58, 68, 0.05)",
    "--bg-0": "#e8f2f4",
    "--bg-1": "#d0e2e7",
    "--bg-2": "#bfd5db",
    "--scheme": "light",
  },
  signal: tuple("#f0fdfa", "#ccfbf1", "#99f6e4", "#5eead4", "#2dd4bf", "#0d9488", "#0f766e", "#115e59", "#134e4a", "#042f2e"),
  steel: tuple("#f1f6f8", "#dce8ec", "#b7ced6", "#8fb0bc", "#668e9d", "#4d7580", "#3b5d68", "#2a4f5c", "#1e3a44", "#122830"),
  black: "#16303a",
  white: "#eef7f8",
};

/** High-vis amber on graphite */
const volt: PaletteDef = {
  id: "volt",
  label: "ボルト",
  blurb: "グラファイト × アンバー",
  css: {
    "--canvas": "#e4e2dc",
    "--panel": "#f8f7f4",
    "--ink": "#24221e",
    "--muted": "#6f6a60",
    "--line": "#c5c0b5",
    "--signal": "#ca8a04",
    "--signal-2": "#eab308",
    "--signal-3": "#a16207",
    "--steel": "#3a3832",
    "--steel-2": "#4d4a42",
    "--ok": "#3f7a3a",
    "--wait": "#b45309",
    "--bad": "#b42318",
    "--panel-done": "#f1f7ef",
    "--panel-next": "#fffbeb",
    "--chrome-fg": "#f5f3ee",
    "--wash-a": "rgba(58, 56, 50, 0.12)",
    "--wash-b": "rgba(202, 138, 4, 0.08)",
    "--grid": "rgba(58, 56, 50, 0.05)",
    "--bg-0": "#eceae4",
    "--bg-1": "#ddd9d0",
    "--bg-2": "#d0cbc0",
    "--scheme": "light",
  },
  signal: tuple("#fefce8", "#fef9c3", "#fef08a", "#fde047", "#facc15", "#ca8a04", "#a16207", "#854d0e", "#713f12", "#422006"),
  steel: tuple("#f5f4f1", "#e7e5df", "#cdc8bc", "#aea89a", "#8f8878", "#6f6a60", "#565248", "#4d4a42", "#3a3832", "#24221e"),
  black: "#24221e",
  white: "#f5f3ee",
};

/** Night ops console */
const night: PaletteDef = {
  id: "night",
  label: "ナイト",
  blurb: "暗所管制 × シアン",
  css: {
    "--canvas": "#12181e",
    "--panel": "#1a232c",
    "--ink": "#e6eef4",
    "--muted": "#8fa3b3",
    "--line": "#314352",
    "--signal": "#22d3ee",
    "--signal-2": "#67e8f9",
    "--signal-3": "#0891b2",
    "--steel": "#0f171d",
    "--steel-2": "#1c2a35",
    "--ok": "#34d399",
    "--wait": "#fbbf24",
    "--bad": "#f87171",
    "--panel-done": "#142820",
    "--panel-next": "#132830",
    "--chrome-fg": "#e6eef4",
    "--wash-a": "rgba(34, 211, 238, 0.06)",
    "--wash-b": "rgba(34, 211, 238, 0.04)",
    "--grid": "rgba(143, 163, 179, 0.06)",
    "--bg-0": "#10161c",
    "--bg-1": "#151d25",
    "--bg-2": "#1a242e",
    "--scheme": "dark",
  },
  signal: tuple("#ecfeff", "#cffafe", "#a5f3fc", "#67e8f9", "#22d3ee", "#06b6d4", "#0891b2", "#0e7490", "#155e75", "#164e63"),
  steel: tuple("#e8eef3", "#c5d1db", "#8fa3b3", "#5f778a", "#3f5566", "#314352", "#243441", "#1c2a35", "#152028", "#0f171d"),
  black: "#e6eef4",
  white: "#0f171d",
};

export const PALETTES: Record<PaletteId, PaletteDef> = { field, harbor, volt, night };

export const PALETTE_LIST: PaletteDef[] = [field, harbor, volt, night];

export const DEFAULT_PALETTE: PaletteId = "field";
export const PALETTE_STORAGE_KEY = "ugv-portal-palette";

export function isPaletteId(v: string | null | undefined): v is PaletteId {
  return Boolean(v && v in PALETTES);
}

export function applyPaletteCss(id: PaletteId) {
  const p = PALETTES[id];
  const root = document.documentElement;
  root.dataset.palette = id;
  root.style.colorScheme = p.css["--scheme"] === "dark" ? "dark" : "light";
  for (const [key, value] of Object.entries(p.css)) {
    root.style.setProperty(key, value);
  }
}

export function createUgvTheme(id: PaletteId): MantineThemeOverride {
  const p = PALETTES[id];
  return createTheme({
    primaryColor: "signal",
    colors: {
      signal: p.signal,
      steel: p.steel,
    },
    fontFamily: '"IBM Plex Sans", "Yu Gothic UI", sans-serif',
    fontFamilyMonospace: '"IBM Plex Sans", ui-monospace, monospace',
    headings: {
      fontFamily: '"Barlow Condensed", "IBM Plex Sans", sans-serif',
      fontWeight: "700",
      sizes: {
        h1: { fontSize: "2.4rem", lineHeight: "1.05", fontWeight: "700" },
        h2: { fontSize: "1.55rem", lineHeight: "1.15", fontWeight: "700" },
        h3: { fontSize: "1.2rem", lineHeight: "1.2", fontWeight: "650" },
      },
    },
    defaultRadius: "sm",
    black: p.black,
    white: p.white,
    other: {
      canvas: p.css["--canvas"],
      panel: p.css["--panel"],
      line: p.css["--line"],
      muted: p.css["--muted"],
      ink: p.css["--ink"],
      ok: p.css["--ok"],
      wait: p.css["--wait"],
      bad: p.css["--bad"],
      fieldBand: p.css["--steel"],
      paletteId: id,
    },
    components: {
      Button: {
        defaultProps: { radius: "sm" },
        styles: {
          root: {
            fontFamily: '"Barlow Condensed", sans-serif',
            fontWeight: 650,
            letterSpacing: "0.04em",
            textTransform: "uppercase" as const,
          },
        },
      },
      Badge: {
        defaultProps: { radius: "sm" },
        styles: {
          root: {
            textTransform: "none" as const,
            fontWeight: 600,
          },
        },
      },
      Card: {
        defaultProps: { radius: "sm", withBorder: true },
        styles: {
          root: {
            background: p.css["--panel"],
            borderColor: p.css["--line"],
          },
        },
      },
      Tabs: {
        styles: {
          tab: {
            fontFamily: '"Barlow Condensed", sans-serif',
            fontWeight: 650,
            letterSpacing: "0.06em",
            textTransform: "uppercase" as const,
            fontSize: "1rem",
            paddingTop: 10,
            paddingBottom: 10,
          },
          tabLabel: {
            fontSize: "1rem",
          },
        },
      },
      Select: {
        defaultProps: { size: "md" },
      },
      TextInput: {
        defaultProps: { size: "md" },
      },
      Alert: {
        styles: {
          title: { fontWeight: 700 },
        },
      },
    },
  });
}
