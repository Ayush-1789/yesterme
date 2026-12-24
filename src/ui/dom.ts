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
