import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Build lands under nginx root as /react/ so the legacy index.html keeps working.
export default defineConfig({
  plugins: [react()],
  base: "/react/",
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
  build: {
    outDir: path.resolve(rootDir, "../portal/react"),
    emptyOutDir: true,
    sourcemap: true,
  },
});
