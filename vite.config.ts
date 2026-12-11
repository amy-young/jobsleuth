import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the UI runs on Vite (5173) and calls the API server on PORT (3000).
// changeOrigin stays off so the API sees the address the browser asked for: it refuses one that isn't local, and one
// that differs from the page's own (src/server/ownPage.ts). Vite's short form, a bare string, would rewrite it.
const api = { target: `http://127.0.0.1:${process.env.PORT ?? 3000}`, changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": api,
      "/health": api,
    },
  },
});
