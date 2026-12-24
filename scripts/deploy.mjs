// Publishes dist/ to the gh-pages branch, which GitHub Pages serves.
// Run it with "npm run deploy", which tests and builds first.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const index = resolve('.git/pages-index'); // a scratch index, so your staged changes are untouched
const git = (...args) =>
  execFileSync('git', args, {
    env: { ...process.env, GIT_INDEX_FILE: index, TZ: 'UTC' },
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
  }).trim();

const source = git('rev-parse', '--short', 'HEAD');
writeFileSync('dist/.nojekyll', ''); // serve the files exactly as they are
rmSync(index, { force: true });
try {
  git('-c', 'core.autocrlf=false', '--work-tree=dist', 'add', '--all', '--force', '.');
  const commit = git('commit-tree', git('write-tree'), '-m', `Publish built game from ${source}`);
  // The branch only ever holds the latest build, so it never grows.
  git('push', '--force', 'origin', `${commit}:refs/heads/gh-pages`);
} finally {
  rmSync(index, { force: true });
}
console.log('Published. The site updates in about a minute: https://ayush-1789.github.io/yesterme/');
