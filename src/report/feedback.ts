import { OUTSIDE } from '../config/outside';
import { el } from '../ui/dom';
import { counting, latestCrash } from './counter';

const PARTS = ['rating', 'message', 'details'] as const;
type Part = (typeof PARTS)[number];

export interface Form {
  url: string;
  /** The name Google gave each question. */
  fields: Record<Part, string>;
}

/** Reads the pre-filled link described in config/outside.ts. Null if it is not one. */
export function parseForm(link: string): Form | null {
  const [address, search] = link.trim().split('?');
  const base = /^(https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+)\/viewform$/.exec(address ?? '')?.[1];
  if (!base) return null;
  const names = new Map([...new URLSearchParams(search)].map(([name, answer]) => [answer.trim().toLowerCase(), name]));
  const fields = Object.fromEntries(PARTS.map((p) => [p, names.get(p) ?? ''])) as Record<Part, string>;
  return PARTS.every((p) => /^entry\.\d+$/.test(fields[p])) ? { url: `${base}/formResponse`, fields } : null;
}

let played = 'Nothing yet';
/** What the player was last doing, for whoever reads the report. */
export const nowPlaying = (what: string): void => void (played = what);

const details = (): string => [
  `Playing: ${played}`,
  `Version: ${__VERSION__} on ${location.host}`,
  `Screen: ${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
  `Device: ${navigator.userAgent}`,
  ...(latestCrash() ? [`Crash: ${latestCrash()}`] : []),
].join('\n');

/** The page in the settings where players can write to us. */
export function bindFeedback(): void {
  const form = parseForm(OUTSIDE.feedbackForm);
  for (const id of ['open-feedback', 'tab-feedback']) el(id).hidden = !form;
  if (!form) return;
  el('counts-note').hidden = !counting();

  const message = el<HTMLTextAreaElement>('feedback-message');
  const page = el<HTMLFormElement>('page-feedback');
  const button = el<HTMLButtonElement>('feedback-send');
  const status = el('feedback-status');
  // M is a letter here, not the mute key.
  message.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());

  page.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rating = page.querySelector<HTMLInputElement>('input:checked')?.value ?? '';
    // Either one is worth having.
    if (!rating && !message.value.trim()) {
      status.textContent = 'Pick a star first.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Sending…';
    const { fields, url } = form;
    try {
      // Google does not let other sites read its answer. All we can tell is whether it got there.
      await fetch(url, {
        method: 'POST', mode: 'no-cors',
        body: new URLSearchParams({
          [fields.rating]: rating, [fields.message]: message.value.trim(), [fields.details]: details(),
        }),
      });
      page.reset();
      status.textContent = 'Sent. Thank you!';
    } catch {
      status.textContent = 'Could not send it. Check your connection and try again.';
    }
    button.disabled = false;
  });
  page.addEventListener('input', () => (status.textContent = ''));
}
