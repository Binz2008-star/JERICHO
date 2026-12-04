import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/runs": "http://127.0.0.1:8787", "/projects": "http://127.0.0.1:8787", "/api/auth": "http://127.0.0.1:8787" } },
});
