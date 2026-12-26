import { defineConfig } from 'vite';

/** The online test: a page of its own that the server in server/ hands out. The game itself is not in it. */
export default defineConfig({
  base: './',
  publicDir: false,
  build: { target: 'es2022', outDir: 'dist-online', rollupOptions: { input: 'online.html' } },
});
