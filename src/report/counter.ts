import { OUTSIDE } from '../config/outside';

/** Counts visits, plays and crashes. No cookies, no names, nothing kept on the device. */
export const counting = (): boolean =>
  !!OUTSIDE.counter && import.meta.env.PROD && location.hostname !== 'localhost' && !navigator.webdriver;

export interface Hit {
  /** Which line of the list it adds one to. */
  path: string;
  /** Whether it is something that happened, rather than a page that was opened. */
  event: boolean;
  /** The page with the link that led here. */
  from?: string;
  /** Marks from the link itself, such as utm_source=reels. */
  campaign?: string;
}

export function hitUrl(counter: string, { path, event, from, campaign }: Hit): string {
  const q = new URLSearchParams({ p: path, ...(event && { e: 'true' }), ...(from && { r: from }), ...(campaign && { q: campaign }) });
  q.set('rnd', Math.random().toString(36).slice(2, 8)); // so that no cache answers in its place
  return `https://${counter}.goatcounter.com/count?${q}`;
}

function send(hit: Hit): void {
  if (!counting()) return;
  const url = hitUrl(OUTSIDE.counter, hit);
  // A beacon still leaves while the page is closing.
  if (!navigator.sendBeacon?.(url)) new Image().src = url;
}

export const count = (path: string): void => send({ path, event: true });

/** Only the marks of an advert. A room code or a challenge is nobody's business. */
export const campaignIn = (search: string): string =>
  new URLSearchParams([...new URLSearchParams(search)].filter(([k]) => k === 'ref' || k.startsWith('utm_'))).toString();

/** Once, when the game opens. */
export function countVisit(): void {
  const { referrer } = document;
  send({
    path: '/', event: false, campaign: campaignIn(location.search),
    ...(referrer && new URL(referrer).host !== location.host && { from: referrer }),
  });
}

/** A visit that goes wrong tends to go wrong every frame. */
const MOST_CRASHES = 5;
const crashes = new Set<string>();
let lastCrash = '';
export const latestCrash = (): string => lastCrash;

/** One short line, the same for everybody it happens to. */
export function crashText(error: unknown, at = ''): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  // Addresses can hold a room code, and differ with every version.
  const clean = (s: string) => s.replace(/\S+:\/\/\S*?([^/\s?#:]*)(?:[?#][^\s:]*)?((?::\d+)*)(?=[\s),]|$)/g, '$1$2');
  return clean(`${text}${at && ` at ${at}`}`).replace(/\s+/g, ' ').trim().slice(0, 160);
}

export function crashed(error: unknown, at = ''): void {
  const text = crashText(error, at);
  if (crashes.has(text) || crashes.size >= MOST_CRASHES) return;
  crashes.add(text);
  lastCrash = text;
  count(`crash: ${text}`);
}

/** Everything nobody else caught. */
export function watchForCrashes(): void {
  addEventListener('error', (e) => {
    // Files that fail to load have no message, and what extensions do is not ours.
    if (!e.message || !e.filename.startsWith(location.origin)) return;
    crashed(e.error ?? e.message, `${e.filename}:${e.lineno}:${e.colno}`);
  });
  addEventListener('unhandledrejection', (e) => crashed(e.reason));
  // The graphics card gave up on the game. This one does not bubble.
  addEventListener('webglcontextlost', () => crashed('Graphics lost'), true);
}
