import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // Libera o acesso na rede
    allowedHosts: true, // Libera o acesso pelo Cloudflare
  },
});
