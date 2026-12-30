type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Builds an element. Text is always text, so file names can hold anything. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && k !== 'list' && !k.includes('-')) (e as any)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...(kids.flat().filter(k => k || k === '') as (Node | string)[]));
  return e;
}
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const plural = (n: number, w: string) => `${n.toLocaleString('en-AU')} ${w}${n === 1 ? '' : 's'}`;
