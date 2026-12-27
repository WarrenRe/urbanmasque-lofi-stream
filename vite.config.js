import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so GitHub Pages works under any repo subpath (/<repo>/) or custom domain
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ['**/raw_assets/**'],
    },
  },
});
