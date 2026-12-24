import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative paths, so the build works from any folder (itch.io etc.)
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
});
