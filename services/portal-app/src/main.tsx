import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import { PaletteProvider } from "./theme/PaletteProvider";
import { applyPaletteCss, DEFAULT_PALETTE, isPaletteId, PALETTE_STORAGE_KEY } from "./theme/palettes";
import App from "./App";
import "./index.css";

try {
  const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
  applyPaletteCss(isPaletteId(raw) ? raw : DEFAULT_PALETTE);
} catch {
  applyPaletteCss(DEFAULT_PALETTE);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PaletteProvider>
      <App />
    </PaletteProvider>
  </StrictMode>,
);
