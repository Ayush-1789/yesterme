/** Where the server in server/ runs, see render.yaml. GitHub Pages can only hand out files. */
const RENDER = 'yesterme.onrender.com';

/** Anywhere else, the page came from that server itself. */
const elsewhere = (): string | null => {
  if (location.hostname.endsWith('.github.io')) return `https://${RENDER}`;
  return import.meta.env.DEV ? `http://${location.hostname}:3000` : null;
};

export const serverAddress = (): string => (elsewhere() ?? location.origin).replace(/^http/, 'ws');

/** The free server sleeps when nobody plays and takes about a minute to wake up, so it is best called early. */
export function wakeServer(): void {
  const address = elsewhere();
  if (address) void fetch(`${address}/health`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
}
