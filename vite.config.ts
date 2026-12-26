import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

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
    const extras = readdirSync('public').sort();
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
  build: { target: 'es2022', rolldownOptions: { input: ['index.html', 'online.html'] } },
  plugins: [offline()],
  test: { include: ['tests/**/*.test.ts'] },
});
