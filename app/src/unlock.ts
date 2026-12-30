import { h } from './dom';
import type { Edits } from './types';

/** Fingerprints of names that open a password box when typed on the front page, so the names are not in the code. */
const NAMES = ['d0525222a01d7bda'];
export async function isName(word: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('travelmations ' + word.toLowerCase())));
  return NAMES.includes([...d.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join(''));
}

/** Asks for a name and password, and hands over the journey they open. */
export function askName(dialog: HTMLDialogElement, name: string, done: (journey: Partial<Edits>) => void) {
  const who = h('input', { id: 'op-name', type: 'text', value: name, autocomplete: 'username', autocapitalize: 'off', required: true });
  const pass = h('input', { id: 'op-pass', type: 'password', autocomplete: 'current-password', required: true });
  const problem = h('p', { className: 'problem', role: 'alert' }), go = h('button', { type: 'submit', id: 'op-go', className: 'main' }, 'Open');
  dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: async (e: Event) => {
    e.preventDefault();
    go.disabled = true; go.textContent = 'Checking'; problem.textContent = '';
    try {
      const { unseal } = await import('./vault'), r = await fetch('./earth/private.bin');
      if (!r.ok) throw new Error(String(r.status));
      const got = await unseal<Partial<Edits>>(new Uint8Array(await r.arrayBuffer()), who.value, pass.value);
      if (got) { dialog.close(); done(got); return; }
      problem.textContent = 'That name and password do not open anything.'; pass.select();
    } catch (err) { console.error(err); problem.textContent = 'Could not load it. Check the connection and try again.'; }
    go.disabled = false; go.textContent = 'Open';
  } }, h('h2', { id: 'open-title' }, 'Open a saved journey'), h('label', {}, 'Name', who), h('label', {}, 'Password', pass), problem,
    h('div', { className: 'end' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'), go)));
  dialog.showModal();
  (name ? pass : who).focus();
}
