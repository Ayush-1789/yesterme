import { defineConfig } from 'vite';

/** Only the page for playing with friends, which the server in server/ also hands out itself. */
export default defineConfig({
  base: './',
  publicDir: false,
  build: { target: 'es2022', outDir: 'dist-online', rollupOptions: { input: 'online.html' } },
});
