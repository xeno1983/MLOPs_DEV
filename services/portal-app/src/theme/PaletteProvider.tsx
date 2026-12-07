import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import {
  applyPaletteCss,
  createUgvTheme,
  DEFAULT_PALETTE,
  isPaletteId,
  PALETTE_LIST,
  PALETTE_STORAGE_KEY,
  type PaletteId,
} from "./palettes";

type Ctx = {
  paletteId: PaletteId;
  setPaletteId: (id: PaletteId) => void;
  palettes: typeof PALETTE_LIST;
};

const PaletteContext = createContext<Ctx | null>(null);

function readStored(): PaletteId {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isPaletteId(raw)) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_PALETTE;
}

export function PaletteProvider({ children }: { children: ReactNode }) {
  const [paletteId, setPaletteIdState] = useState<PaletteId>(() => {
    if (typeof window === "undefined") return DEFAULT_PALETTE;
    const id = readStored();
    applyPaletteCss(id);
    return id;
  });

  const setPaletteId = useCallback((id: PaletteId) => {
    setPaletteIdState(id);
    applyPaletteCss(id);
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    applyPaletteCss(paletteId);
  }, [paletteId]);

  const theme = useMemo(() => createUgvTheme(paletteId), [paletteId]);
  const scheme = paletteId === "night" ? "dark" : "light";

  const value = useMemo(
    () => ({ paletteId, setPaletteId, palettes: PALETTE_LIST }),
    [paletteId, setPaletteId],
  );

  return (
    <PaletteContext.Provider value={value}>
      <MantineProvider theme={theme} forceColorScheme={scheme} defaultColorScheme={scheme}>
        <Notifications position="top-right" />
        {children}
      </MantineProvider>
    </PaletteContext.Provider>
  );
}

export function usePalette() {
  const ctx = useContext(PaletteContext);
  if (!ctx) throw new Error("usePalette must be used within PaletteProvider");
  return ctx;
}
