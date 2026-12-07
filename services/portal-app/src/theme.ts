/** @deprecated Prefer `@/theme/palettes` + `PaletteProvider`. Kept for import compatibility. */
export { createUgvTheme as createThemeFromPalette, DEFAULT_PALETTE, PALETTES } from "./theme/palettes";
export { createUgvTheme } from "./theme/palettes";

import { createUgvTheme, DEFAULT_PALETTE } from "./theme/palettes";

export const theme = createUgvTheme(DEFAULT_PALETTE);
