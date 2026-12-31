import { DAY, roughDate } from './dates';
import { moveIn, type When } from './home';
import { countries, countryName, fold, mainTown, placeLabel, search, type Place } from './places';
import type { Person } from './people';
import type { Edits, Precision, Stay } from './types';

/** For relatives to fill in with any spreadsheet program. Rows about people whose name starts with "Example" are skipped. */
export const TEMPLATE = '\ufeff' + [
  ['Person', 'What', 'Place', 'State or country', 'When', 'Until (trips only)'],
  ['Example Nan', 'Born', 'Ballarat', 'Victoria', '14 March 1938', ''],
  ['Example Nan', 'Home', 'Geelong', 'Victoria', '1956', ''],
  ['Example Nan', 'Trip', 'Rome', 'Italy', 'May 1972', 'June 1972'],
  ['Example Nan', 'Home', 'Cairns', 'Queensland', '1990', ''],
  ['Example Nan', 'Died', '', '', '2015', ''],
  ['Example: write your own rows underneath. One row for each place lived or trip taken. There is no need to say when a home was left. A year is enough for any date. These example rows are ignored.', '', '', '', '', ''],
].map(r => r.map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n') + '\r\n';

export function parseCsv(text: string): string[][] {
  text = text.replace(/^\ufeff/, '');
  const line = text.split('\n', 1)[0], count = (c: string) => line.split(c).length, sep = [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const end = () => { rows.at(-1)!.push(cell.trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) end();
    else if (c === '\n') { end(); rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  end();
  return rows.filter(r => r.some(Boolean));
}

const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export interface Said { year: number; month?: number; day?: number }
/** Dates however people write them, and however a spreadsheet mangles them. Day before month, unless that cannot be. */
export function parseWhen(raw: string, now = new Date().getFullYear()): Said | null {
  const s = raw.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/\b(about|around|circa|c\.?|early|mid|late|of)\b\.?|[~?']/g, ' ').trim();
  const full = (y: number) => (y >= 100 ? y : y + (2000 + y > now ? 1900 : 2000));
  const ok = (year: number, month?: number, day?: number): Said | null => (year < 1800 || year > now + 1 || (month !== undefined && (month < 1 || month > 12)) || (day !== undefined && (day < 1 || day > new Date(Date.UTC(year, month!, 0)).getUTCDate())) ? null : { year, month, day });
  let m = s.match(/^(\d{4})s?$/);
  if (m) return ok(+m[1]);
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?:[t ].*)?$/))) return ok(+m[1], +m[2], m[3] ? +m[3] : undefined);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/))) return ok(full(+m[3]), +m[2], +m[1]) ?? ok(full(+m[3]), +m[1], +m[2]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/))) return ok(+m[2], +m[1]);
  const w = s.match(/[a-z]{3,}/), month = w ? MONTH.indexOf(w[0].slice(0, 3)) + 1 : 0, n = s.match(/\d+/g)?.map(Number) ?? [];
  if (!month || !n.length || n.length > 2) return null;
  if (n.length === 1) return ok(full(n[0]), month);
  return n[0] > 31 ? ok(full(n[0]), month, n[1]) : ok(full(n[1]), month, n[0]);
}

const ALIAS: Record<string, string> = { uk: 'united kingdom', gb: 'united kingdom', 'great britain': 'united kingdom', britain: 'united kingdom', england: 'united kingdom', scotland: 'united kingdom', wales: 'united kingdom', 'northern ireland': 'united kingdom', usa: 'united states', us: 'united states', america: 'united states', 'u.s.a.': 'united states', holland: 'netherlands', nz: 'new zealand', uae: 'united arab emirates', vic: 'victoria', nsw: 'new south wales', qld: 'queensland', tas: 'tasmania', sa: 'south australia', wa: 'western australia', nt: 'northern territory', act: 'australian capital territory', aus: 'australia', oz: 'australia' };
const plain = (s: string) => { const f = fold(s).trim().replace(/\s+/g, ' '); return ALIAS[f] ?? f; };
/** Places people name that are not towns, and the town that stands for them. */
const STANDS: Record<string, string> = { bali: 'Denpasar', hawaii: 'Honolulu', tuscany: 'Florence', sicily: 'Palermo', crete: 'Heraklion', majorca: 'Palma', mallorca: 'Palma' };
export interface Spot { lat: number; lon: number; label: string }
const spot = (p: Place): Spot => ({ lat: p.lat, lon: p.lon, label: placeLabel(p) });

/** The town meant, and whether that is safe to go by without asking. */
export function findPlace(place: string, region: string, used: Spot[] = []): { at?: Spot; sure: boolean } {
  const [first, ...rest] = place.split(','), head = STANDS[plain(first)] ?? first, parts = [...rest, ...region.split(/[,/]/)].map(plain).filter(Boolean), name = plain(head);
  const lands = countries(), land = lands.find(c => plain(c.name) === name);
  const within = (p: Place) => parts.every(x => [countryName(p.cc), p.state ?? ''].some(y => y && (plain(y).startsWith(x) || fold(y) === x)));
  // Search knows no states outside a few countries, so a county or province it has never heard of should not rule a town out.
  const hits = search(head, '', 60, used), exact = hits.filter(p => p.key === fold(head.trim())), right = exact.filter(within);
  if (right.length) return { at: spot(right[0]), sure: parts.length > 0 || right.length === 1 || right[0].pop > 15 * right[1].pop };
  if (land && !exact.length) { const t = mainTown(land.cc)!; return { at: { lat: t.lat, lon: t.lon, label: land.name }, sure: true }; }
  // A town that only starts the same way is a worse guess than none.
  const best = exact[0];
  return { at: best && spot(best), sure: false };
}

export interface Row { person: string; what: 'born' | 'home' | 'trip' | 'died'; place: string; region: string; when: Said | null; until: Said | null; line: number }
export interface Sheet { rows: Row[]; problems: string[] }
const KIND: [Row['what'], RegExp][] = [['born', /^b(orn|irth)/], ['died', /^(d(ied|eath|eceased)|passed)/], ['trip', /^(t(rip|ravel)|visit|holiday|vacation|tour)/], ['home', /^(h(ome|ouse)|live|move)/]];

export function readSheet(text: string): Sheet {
  const rows = parseCsv(text), head = rows.shift()?.map(fold) ?? [], problems: string[] = [];
  const col = (re: RegExp) => head.findIndex(x => re.test(x)), C = { person: col(/person|name|who/), what: col(/^what|type|event/), place: col(/^place|town|city|suburb/), region: col(/state|country/), when: col(/^(when|date|from|year|start)/), until: col(/until|^to\b|^end/) };
  if (C.person < 0 || C.place < 0 || C.when < 0) throw new Error('The first row should have the headings Person, What, Place, State or country, When.');
  let person = '';
  const out: Row[] = [];
  rows.forEach((r, i) => {
    const get = (c: number) => (c < 0 ? '' : r[c] ?? ''), line = i + 2;
    // Leaving the name out means the same person as the row above.
    person = get(C.person) || person;
    if (!person || /^example/i.test(person)) return;
    const place = get(C.place), region = get(C.region), w = fold(get(C.what)), until = parseWhen(get(C.until)), when = parseWhen(get(C.when));
    if (!place && !region && !get(C.when)) return;
    const what = KIND.find(k => k[1].test(w))?.[0] ?? (until ? 'trip' : 'home');
    if (!when) { problems.push(`Row ${line}, ${person}: ${get(C.when) ? `could not read the date "${get(C.when)}"` : 'no date'}.`); return; }
    if (!place && !region && (what === 'home' || what === 'trip')) { problems.push(`Row ${line}, ${person}: no place.`); return; }
    out.push({ person, what, place: place || region, region: place ? region : '', when, until, line });
  });
  return { rows: out, problems };
}

export const askAs = (r: Row) => [r.place, r.region].filter(Boolean).join(', ');
/** Every different place in a sheet, with the best guess at each. */
export function placesIn(s: Sheet): Map<string, { at?: Spot; sure: boolean }> {
  const out = new Map<string, { at?: Spot; sure: boolean }>(), todo = s.rows.filter(r => r.place);
  // The ones spelled out in full go first, to help with the rest.
  for (const r of [...todo].sort((a, b) => +!!b.region - +!!a.region)) if (!out.has(askAs(r))) out.set(askAs(r), findPlace(r.place, r.region, [...out.values()].filter(x => x.sure).map(x => x.at!)));
  return out;
}

const stamp = (d: Said) => ({ t: Date.UTC(d.year, (d.month ?? 1) - 1, d.day ?? 1), rough: d.month ? undefined : true }) as When;
/** People made from a sheet, once every place in it is settled. Rows about a place left blank are dropped. */
export function peopleFrom(s: Sheet, at: Map<string, Spot | undefined>): Person[] {
  const by = new Map<string, Row[]>();
  for (const r of s.rows) { const k = fold(r.person); by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by].flatMap(([key, rows]): Person[] => {
    const life: Edits = { pick: {}, size: {}, stops: {}, homes: [] }, birth = rows.find(r => r.what === 'born'), death = rows.find(r => r.what === 'died'), stays: Stay[] = [];
    if (birth) { life.born = stamp(birth.when!).t; life.bornAs = birth.when!.day ? 'day' : birth.when!.month ? 'month' : 'year'; }
    const homes = rows.filter(r => (r.what === 'home' || r.what === 'born') && at.get(askAs(r))).map((r, i) => ({ r, i, w: stamp(r.when!) })).sort((a, b) => a.w.t - b.w.t || +(b.r.what === 'born') - +(a.r.what === 'born') || a.i - b.i);
    let last = -Infinity;
    for (const { r, w } of homes) {
      const p = at.get(askAs(r))!, bits = p.label.split(', ');
      // Two moves in one year, with only the year known: keep them in the order they were written.
      const t = w.t > last ? w.t : last + 45 * DAY;
      last = t;
      life.homes = moveIn(life.homes!, null, { lat: p.lat, lon: p.lon, name: bits[0], country: bits.at(-1)! }, life.born !== undefined && t <= life.born ? null : { t, rough: w.rough }).homes ?? life.homes;
    }
    const same = new Map<number, number>();
    for (const r of rows) {
      const p = r.what === 'trip' && at.get(askAs(r));
      if (!p) continue;
      const a = roughDate(r.when!.year, r.when!.month, r.when!.day), b = r.until ? roughDate(r.until.year, r.until.month, r.until.day) : a, n = same.get(a.wall) ?? 0;
      same.set(a.wall, n + 1);
      const from = a.wall + n * (a.precision === 'year' ? 12 : 3) * DAY;
      stays.push({ id: '', lat: p.lat, lon: p.lon, label: p.label, from, to: Math.max(from, b.wall), precision: a.precision as Precision });
    }
    // The same row makes the same id next time, so a corrected sheet corrects what the first one said.
    const seen = new Map<string, number>(), told = (name: string, t: number | null) => { const k = `sh:${fold(name)}:${t === null ? '' : new Date(t).getUTCFullYear()}`, n = seen.get(k) ?? 0; seen.set(k, n + 1); return n ? `${k}:${n}` : k; };
    for (const h of life.homes!) h.id = told(h.name, h.from);
    for (const x of stays) x.id = told(x.label, x.from);
    if (stays.length) life.stays = stays;
    if (!life.homes!.length) delete life.homes;
    if (!life.homes && !stays.length) return [];
    const d = death?.when;
    const died = d ? Date.UTC(d.year, d.month ?? 12, d.month && d.day ? d.day - new Date(Date.UTC(d.year, d.month, 0)).getUTCDate() : 0) : undefined;
    return [{ life: { ...life, me: { id: 'sheet:' + key, name: rows[0].person, died, lead: false, changed: Date.now(), at: {} } }, photos: [] }];
  });
}
