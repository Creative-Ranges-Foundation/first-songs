import order from "./order.js";
import { defineConfig, loadEnv } from "vite";
import comments from "./comments.js";

// Extra hostnames for the dev server: ALLOWED_HOSTS=one.example,two.example in .env.local
const { ALLOWED_HOSTS = "" } = loadEnv("development", import.meta.dirname, "ALLOWED_HOSTS");

export default defineConfig({
  plugins: [comments, order],
  server: {
    allowedHosts: ALLOWED_HOSTS.split(",").filter(Boolean),
    watch: { ignored: ["**/.comments/**"] },
  },
  publicDir: "node_modules/pepperscore-sounds-core",
  envDir: false,
  optimizeDeps: {
    include: [
      "pepperscore > abcjs",
      "pepperscore > @tonejs/midi",
      "pepperscore > soundfont2",
    ],
  },
});
