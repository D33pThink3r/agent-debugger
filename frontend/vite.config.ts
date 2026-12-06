import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // The ports come from the repo root's .env, which docker compose reads too.
  const env = loadEnv(mode, "..");
  return {
    plugins: [react()],
    server: {
      host: true,
      port: Number(env.VITE_FRONTEND_PORT || 3000),
      strictPort: true,
    },
    envDir: "..",
  };
});
