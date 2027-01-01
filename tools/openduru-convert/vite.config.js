import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  clearScreen: false,
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
  optimizeDeps: { exclude: ['@rhwp/core'] },
});
