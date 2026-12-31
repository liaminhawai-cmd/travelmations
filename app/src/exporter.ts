import { h, plural } from './dom';
import { makePage, makeVideo, pageMb, schedule, shownCount, type Look, type Made } from './export';
import { QUALITY, frameSize, plan, type Quality, type Shape } from './presets';
import type { Cast } from './people';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const mb = (n: number) => (n < 1 ? 'under 1 MB' : `about ${Math.round(n)} MB`);

export function askExport(dialog: HTMLDialogElement, o: Look & { /** Keeps the name given here. */ named(name: string): void; me?: Cast }) {
  const { seconds, runs: turns } = schedule(o), shown = shownCount(turns.map(r => r.p)), all = o.watch === 'all' && o.everyone.length > 1, others = o.everyone.length > 1;
  const stop = new AbortController();
  dialog.oncancel = () => stop.abort();
  const close = () => { stop.abort(); dialog.close(); };
  const option = (value: string, label: string, size: string, checked = false) => h('label', {}, h('input', { type: 'radio', name: 'kind', id: 'out-' + value, value, checked }), label, h('span', {}, size));
  const shape = h('select', { id: 'out-shape' }, h('option', { value: 'wide' }, 'Wide, for TVs and computers'), h('option', { value: 'tall' }, 'Tall, for phones'), h('option', { value: 'square' }, 'Square'));
  const yours = h('input', { id: 'out-name', type: 'text', value: o.me?.name ?? '', autocomplete: 'given-name', placeholder: 'Leave empty if you like' });
  const form = h('form', { method: 'dialog', onsubmit: (e: Event) => { e.preventDefault(); if (o.me && yours.isConnected && yours.value.trim() !== o.me.name) { o.me.name = yours.value.trim(); o.named(o.me.name); } run((form.elements.namedItem('kind') as RadioNodeList).value); } },
    h('h2', { id: 'out-title' }, 'Export'),
    h('p', { className: 'note' }, `Runs ${clock(seconds)} at ${o.speed}× with ${plural(shown, 'photo')}${o.songs.length ? ' and your music' : ''}${turns.length > 1 ? `, following ${plural(turns.length, 'person').replace('persons', 'people')} in turn` : all ? ', following everyone' : ''}. Only photos in the animation go in, so the size stays the same however many you loaded.`),
    o.songs.length > 0 && h('p', { className: 'note' }, 'If you post it online, sites like YouTube and Instagram may mute or block songs you do not hold the rights to.'),
    h('fieldset', {}, h('legend', {}, 'Video'), h('div', { className: 'pick' }, (Object.keys(QUALITY) as Quality[]).map(q => option(q, QUALITY[q].label, mb(plan(seconds, q, o.songs.length > 0).mb), q === 'standard'))),
      h('label', { htmlFor: 'out-shape' }, 'Shape', shape),
      seconds > 300 && h('p', { className: 'note' }, 'A long video takes about as long to make as to watch, and longer on a laptop with no graphics card. 720p, a faster speed under Feel, or one person instead of everyone all make it quicker.'),
      h('p', { className: 'note' }, 'Plays on TVs, phones and in slideshows. Photos are kept at 1440 pixels, so 4K mostly sharpens the globe and text.')),
    h('fieldset', {}, h('legend', {}, 'Web page'), h('div', { className: 'pick' }, option('page', 'One file that loops for ever', 'up to ' + Math.ceil(pageMb(o.everyone, o.songs)) + ' MB')),
      h('p', { className: 'note' }, 'Opens in any computer browser, with no internet needed. Sharp at every screen size. For somebody’s phone, send a video: iPhones only show a still preview of a page like this. Anyone you send it to can see the place names and dates' + (others ? ', and the names, faces, birth years and moves of everyone on the map.' : '.')),
      !others && o.me && h('label', { htmlFor: 'out-name' }, 'Your name, so it can be put together with other people’s later', yours)),
    h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: close }, 'Cancel'), h('button', { type: 'submit', className: 'main', id: 'out-go' }, 'Make the file')));

  async function run(kind: string) {
    const bar = h('progress', { max: 1, value: 0 }), note = h('p', { className: 'note' }, 'Starting'), began = performance.now(), lately: [number, number][] = [];
    dialog.replaceChildren(h('form', { onsubmit: (e: Event) => e.preventDefault() }, h('h2', { id: 'out-title' }, 'Making your file'), bar, note, h('p', { className: 'note' }, 'Keep this tab in front. It slows right down in the background.'), h('div', { className: 'end' }, h('button', { type: 'button', onclick: close }, 'Cancel'))));
    const progress = (k: number) => {
      bar.value = k;
      // Going by the last stretch only: getting started is slow, and some parts have more to draw than others.
      const t = performance.now() / 1000, gone = t - began / 1000;
      lately.push([t, k]);
      while (lately.length > 2 && t - lately[1][0] > 20) lately.shift();
      const [t0, k0] = lately[0], left = ((t - t0) / (k - k0)) * (1 - k);
      note.textContent = gone < 4 || !isFinite(left) ? `${Math.round(k * 100)}%` : `${Math.round(k * 100)}%, about ${left < 60 ? plural(Math.max(1, Math.round(left)), 'second') : plural(Math.round(left / 60), 'minute')} left`;
    };
    let body: (Node | null)[];
    try {
      const made: Made = kind === 'page' ? await makePage(o, progress, stop.signal) : await makeVideo({ ...o, quality: kind as Quality, shape: shape.value as Shape }, progress, stop.signal);
      const url = URL.createObjectURL(made.blob), link = h('a', { href: url, download: made.name, id: 'out-link' }, 'Save it again');
      dialog.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60_000), { once: true });
      const { width, height } = frameSize((kind === 'page' ? 'small' : kind) as Quality, shape.value as Shape);
      body = [h('h2', { id: 'out-title' }, 'Done'), h('p', {}, `${made.name}, ${(made.blob.size / 1e6).toFixed(1)} MB${kind === 'page' ? '' : `, ${width} by ${height}`}. It is in your downloads.`),
        made.name.endsWith('.webm') ? h('p', { className: 'note' }, 'This browser can only make WebM video, which some TVs and iPhones will not play. Chrome, Edge or Safari on a computer will make an MP4.') : null, h('p', {}, link)];
      link.click();
    } catch (e) {
      if (stop.signal.aborted) return;
      console.error(e);
      body = [h('h2', { id: 'out-title' }, 'That did not work'), h('p', {}, e instanceof Error ? e.message : 'Something went wrong making the file.')];
    }
    dialog.replaceChildren(h('form', { onsubmit: (e: Event) => e.preventDefault() }, body, h('div', { className: 'end' }, h('button', { type: 'button', className: 'main', id: 'out-done', onclick: close }, 'Close'))));
  }
  dialog.replaceChildren(form);
  dialog.showModal();
}
