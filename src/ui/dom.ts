import { onLang } from './lang.ts';

type Kid = Node | string | number | null | undefined | false | (() => string);
type Props = Record<string, unknown>;
/** Tiny element builder: h('button.big', { onclick }, 'Text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, props?: Props | null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name) as HTMLElementTagNameMap[K];
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (typeof v === 'function') { const f = v as () => string; const set = () => assign(e, k, f()); set(); onLang(set); }
    else assign(e, k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) {
    if (typeof c === 'function') { const n = document.createTextNode(c()); onLang(() => { n.data = c(); }); e.append(n); } else e.append(c instanceof Node ? c : String(c));
  }
  return e;
}
function assign(e: HTMLElement, k: string, v: unknown) {
  if (k === 'style') e.style.cssText = String(v);
  else if (k in e && !k.startsWith('aria')) (e as unknown as Props)[k] = v;
  else e.setAttribute(k, v === true ? '' : String(v));
}
/** Set text only when it changed, to keep layout quiet. */
export const put = (e: HTMLElement, s: string) => { if (e.textContent !== s) e.textContent = s; };

const P: Record<string, string> = {
  cargo: 'M4 5h16v9H4zM12 5v9M12 16v5M9 18.500l3 3 3-3',
  lamps: 'M12 9a4 4 0 1 0 0 7a4 4 0 1 0 0-7M12 2v3M5 5l2 2M19 5l-2 2M3 12.500h2M19 12.500h2M9 20h6',
  flaps: 'M3 10c4-4 10-4 14-2M17 8l4 7M3 10h11',
  skegs: 'M4 9h16M16 9v9h4V9M4 6h16',
  power: 'M8 21L12 8M12 3v10M9.500 3.500h5M5 21h14M3 8h2M19 8h2',
  wheel: 'M12 20a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 15.500v-1M4 5h16M12 5v5',
  kite: 'M12 3c5 3 7 8 6 13-3 2-9 2-12 0C5 11 7 6 12 3zM12 3v18M6 16l6 5 6-5',
  reef: 'M8 3v18M8 4c6 4 9 9 10 14H8M8 13h8M8 9.500h5',
  flat: 'M7 3v18M7 4c3 5 5 9 6 15H7M16 8l4 4-4 4',
  auto: 'M4 18L12 4l8 14M7 13h10',
  hold: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 1 0 0-7',
  motor: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c-2-3-1-6 1-7 2 2 1 5-1 7M14 13c3 0 6 2 5 5-3 0-5-2-5-5M10 13c0 3-2 5-5 5-1-3 2-5 5-5',
  astern: 'M12 3v13M6 11l6 6 6-6M5 21h14',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.500 3.500 0 1 0 0 7a3.500 3.500 0 1 0 0-7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  right: 'M4 14a8 8 0 0 1 14-5M18 4v5h-5M5 19h14',
  guide: 'M6 21v-5a4 4 0 0 1 4-4h4a4 4 0 0 0 4-4V4M14 7l4-4 4 4M5 5h4v4H5z',
  fast: 'M4 6l7 6-7 6zM12 6l7 6-7 6z',
  hike: 'M4 18l16-4M8 15l-3-6M5 9a2 2 0 1 0-.1 0',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4M8.500 21h7',
  crew: 'M8 4.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M3 20c0-5 2-8 5-8s5 3 5 8M16.500 6.500a2 2 0 1 0 0 4a2 2 0 1 0 0-4M15.500 13c3 0 5 2.500 5 7',
  close: 'M6 6l12 12M18 6L6 18', back: 'M14 5l-7 7 7 7',
};
export function icon(name: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name]); s.append(p); return s;
}
