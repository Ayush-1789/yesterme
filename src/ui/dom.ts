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

export const points = (n: number): string => n.toLocaleString('en-US');
export const plural = (n: number, one: string): string => `${points(n)} ${one}${n === 1 ? '' : 's'}`;

/** An amount of credits with its sign, so it never looks like points. */
export const creditsChip = (credits: number): HTMLElement =>
  make('span', 'credits', svg('0 0 24 24', 'M12 2.5 21.5 12 12 21.5 2.5 12ZM12 8l4 4-4 4-4-4Z'), plural(credits, 'credit'));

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
