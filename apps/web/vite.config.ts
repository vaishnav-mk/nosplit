import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In dev, /irc goes to the local Ergo (dev/ergo.sh), so the same-origin default works.
const ergo = { "/irc": { target: "ws://localhost:18097", ws: true } };

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist", emptyOutDir: true },
  server: { proxy: ergo },
  preview: { proxy: ergo },
});
