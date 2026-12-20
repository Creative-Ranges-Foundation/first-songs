import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  publicDir: "./node_modules/pepperscore-sounds-core",
  vite: {
    envDir: false,
    experimental: {
      renderBuiltUrl: () => ({ relative: true }),
    },
  },
});
