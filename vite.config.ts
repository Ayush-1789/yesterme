import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Where the game lives. Render names its own address while it builds, and SITE_URL wins over both. */
const site = (process.env.SITE_URL ?? process.env.RENDER_EXTERNAL_URL ?? 'https://ayush-1789.github.io/yesterme').replace(/\/*$/, '/');

/** A link preview needs full addresses. */
const preview = (): Plugin => ({
  name: 'preview',
  transformIndexHtml: (html) => html.replaceAll('__SITE__', site),
});

const version = (): string => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? 'unknown';
  }
};

/** Writes sw.js with the names of all files of this build, and a version that changes with them. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  enforce: 'post', // the page itself has to be there already
  generateBundle(_, bundle) {
    const worker = readFileSync('scripts/sw.js', 'utf8');
    const hash = createHash('sha256').update(worker);
    for (const name of Object.keys(bundle).sort()) {
      const file = bundle[name]!;
      hash.update(name).update(file.type === 'chunk' ? file.code : file.source);
    }
    const extras = readdirSync('public').filter((n) => n !== 'preview.jpg').sort(); // players never see that one
    for (const name of extras) hash.update(readFileSync(`public/${name}`));
    const files = ['./', ...Object.keys(bundle).filter((n) => n !== 'index.html' && !n.endsWith('.map')), ...extras];
    this.emitFile({
      type: 'asset', fileName: 'sw.js',
      source: worker.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)),
    });
  },
});

export default defineConfig({
  base: './', // relative paths, so the build works from any folder (itch.io etc.)
  build: { target: 'es2022' },
  define: { __VERSION__: JSON.stringify(version()) },
  plugins: [preview(), offline()],
  // Some tests play whole runs, which takes a while when all files run at once.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
