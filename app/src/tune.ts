import { h } from './dom';
import { syncWords } from './music';

/** How it moves. Each runs from 0 to 1, and a half is the way it was made. */
export interface Tune {
  /** How far in it goes at each stop. */ close: number;
  /** How far it backs out on the way. */ pull: number;
  /** How quickly it gets there. */ travel: number;
  /** How suddenly things start and stop. */ snap: number;
  /** How long photos stay up. */ hold: number;
  /** How hard things kick on the beat. */ bounce: number;
}
export const NORMAL: Tune = { close: 0.5, pull: 0.5, travel: 0.5, snap: 0.5, hold: 0.5, bounce: 0.5 };
/** Turns a slider into a multiplier: 1 in the middle, `most` at the top, 1/most at the bottom. */
export const times = (v: number, most: number) => most ** (2 * v - 1);

/** Everything set from the one slider. Punchy means photos stay up for less time, not more. */
export const allAt = (v: number): Tune => ({ close: v, pull: v, travel: v, snap: v, hold: 1 - v, bounce: v });
/** Peaceful still follows the music, only on the slow beats. */
export const syncAt = (v: number) => (v < 0.5 ? 0.1 + 0.8 * v : v);
export const overall = (t: Tune) => (t.close + t.pull + t.travel + t.snap + 1 - t.hold + t.bounce) / 6;

export interface TuneHost {
  tune(): Tune; sync(): number; speed(): number; quick(): boolean; music(): boolean;
  /** Called as a slider moves, then once more with `done` when it is let go. */
  set(t: Partial<Tune>, sync: number | undefined, done: boolean): void;
  setSpeed(v: number): void; setQuick(on: boolean): void;
  show(): void; reset(): void; close(): void;
}
const FEELS: [keyof Tune, string, string, string][] = [
  ['close', 'Zoom in at each stop', 'A little', 'Right in'],
  ['pull', 'Zoom out on the way', 'Hardly', 'Right back'],
  ['travel', 'Travel between stops', 'Slow', 'Fast'],
  ['snap', 'Movement', 'Smooth', 'Snappy'],
  ['hold', 'Time on photos', 'Brief', 'Long'],
];

export function drawTune(panel: HTMLElement, host: TuneHost) {
  if (panel.hidden) return;
  const focus = document.activeElement?.id, all: { el: HTMLInputElement; get: () => number }[] = [];
  // The others follow along while one is moved, without being rebuilt under the finger.
  const follow = (moved: HTMLInputElement) => { for (const { el, get } of all) if (el !== moved) el.value = String(Math.round(get() * 100)); };
  const slide = (id: string, label: string, low: string, high: string, get: () => number, put: (v: number, done: boolean) => void, off = false) => {
    const el = h('input', { id: 'tu-' + id, type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(get() * 100)), disabled: off,
      oninput: () => { put(+el.value / 100, false); follow(el); }, onchange: () => { put(+el.value / 100, true); follow(el); } });
    all.push({ el, get });
    return h('div', { className: 'knob' + (off ? ' off' : '') }, h('label', { htmlFor: 'tu-' + id }, label), h('span', {}, low), el, h('span', { className: 'high' }, high));
  };
  const speed = h('select', { id: 'tu-speed', onchange: () => host.setSpeed(+speed.value) }, [0.5, 0.75, 1, 1.5, 2, 4].map(v => h('option', { value: String(v), selected: v === host.speed() }, `${v}×`)));
  const none = !host.music();
  panel.replaceChildren(
    h('header', {}, h('h2', {}, 'Feel'), h('button', { id: 'tu-done', onclick: host.close }, 'Done')),
    slide('all', 'Everything at once', 'Peaceful', 'Punchy', () => overall(host.tune()), (v, done) => host.set(allAt(v), syncAt(v), done)),
    h('div', { className: 'row' }, h('button', { id: 'tu-show', className: 'main', onclick: host.show }, 'Show me'), h('button', { id: 'tu-reset', onclick: host.reset }, 'Back to normal')),
    ...FEELS.map(([k, label, low, high]) => slide(k, label, low, high, () => host.tune()[k], (v, done) => host.set({ [k]: v }, undefined, done))),
    slide('sync', 'Follow the music', 'Not at all', syncWords(1)[0], host.sync, (v, done) => host.set({}, v, done), none),
    slide('bounce', 'Kick on the beat', 'Still', 'Hard', () => host.tune().bounce, (v, done) => host.set({ bounce: v }, undefined, done), none),
    ...(none ? [h('p', { className: 'note' }, 'Those two work once you add songs under Music.')] : []),
    h('label', { className: 'pace', htmlFor: 'tu-speed' }, 'Speed of the whole thing', speed),
    h('label', { className: 'tick' }, h('input', { id: 'tu-quick', type: 'checkbox', checked: host.quick(), onchange: (e: Event) => host.setQuick((e.target as HTMLInputElement).checked) }), 'Quick hops, with no pause where there are no photos'));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
