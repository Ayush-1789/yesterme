import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

export interface Page {
  body: Buffer;
  type: string;
  /** Files with a hash in their name never change. */
  forever: boolean;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json',
};

/** Reads the built game into memory, zipped. Only what is in this list can ever be asked for. */
export function loadFiles(folder: string): Map<string, Page> {
  const files = new Map<string, Page>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative(folder, path).split(sep).join('/');
    files.set(name === 'index.html' ? '/' : `/${name}`, {
      body: gzipSync(readFileSync(path)),
      type: TYPES[extname(name)] ?? 'application/octet-stream',
      forever: name.startsWith('assets/'),
    });
  }
  return files;
}
