import { TICK_RATE } from '../config/balance';
import { ICONS, ICON_SIZE, type IconId } from '../render/icons';

/** Small helpers shared by the screens. */
export const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function make(tag: string, className = '', ...content: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...content);
  return e;
}

export function svg(viewBox: string, d: string, className = ''): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const picture = document.createElementNS(ns, 'svg');
  picture.setAttribute('viewBox', viewBox);
  picture.setAttribute('aria-hidden', 'true');
  if (className) picture.setAttribute('class', className);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  picture.append(path);
  return picture;
}

/** One of the filled icons, in the colour of the text around it. */
export const icon = (id: IconId, className = ''): SVGSVGElement => svg(`0 0 ${ICON_SIZE} ${ICON_SIZE}`, ICONS[id], `icon ${className}`.trim());

export const points = (n: number): string => n.toLocaleString('en-US');
/** Ticks as 3:21.4. */
export function clockText(ticks: number, tenths = true): string {
  const all = Math.floor((ticks / TICK_RATE) * 10);
  const seconds = String(Math.floor(all / 10) % 60).padStart(2, '0');
  return `${Math.floor(all / 600)}:${seconds}${tenths ? `.${all % 10}` : ''}`;
}
export const plural = (n: number, one: string): string => `${points(n)} ${one}${n === 1 ? '' : 's'}`;

/** An amount of credits with its sign, so it never looks like points. */
export const creditsChip = (credits: number): HTMLElement =>
  make('span', 'credits', icon('two-coins'), plural(credits, 'credit'));

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Embedded pages are often denied the clipboard API, but not this older way.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
