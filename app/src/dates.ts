import type { Precision } from './types';

export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
/** Photos carry local clock time; longitude gives the zone to within an hour or two. */
export const zoneFromLon = (lon: number) => Math.round(lon / 15) * HOUR;

function clock(y: number, mo: number, d: number, h = 12, mi = 0, s = 0): number | null {
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi, s);
  return new Date(t).getUTCDate() === d ? t : null;
}

/** EXIF "2024:05:03 10:22:11". Cameras with an unset clock write zeros. */
export function parseExifDate(v: unknown): number | null {
  if (v instanceof Date) return isNaN(+v) ? null : Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds());
  const m = typeof v === 'string' && v.match(/^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/);
  return m ? clock(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)) : null;
}

export function parseOffset(v: unknown): number | null {
  const m = typeof v === 'string' && v.match(/^([+-])(\d\d):?(\d\d)/);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * HOUR + +m[3] * 60_000) : null;
}

/** IMG_20240503_102211, PXL_20240503..., IMG-20240503-WA0007, "Screenshot 2024-05-03 at 10.22.11". */
export function parseFilename(name: string): { wall: number; precision: Precision } | null {
  const m = name.match(/(?<!\d)((?:19|20)\d\d)[-_.]?(\d\d)[-_.]?(\d\d)(?:(?:[-_ T]|\sat\s)+(\d\d)[-_.:]?(\d\d)[-_.:]?(\d\d))?(?!\d{5})/);
  if (!m) return null;
  if (m[4] !== undefined) {
    const wall = clock(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]);
    if (wall !== null) return { wall, precision: 'exact' };
  }
  const wall = clock(+m[1], +m[2], +m[3]);
  return wall === null ? null : { wall, precision: 'day' };
}

/** A rough date typed by hand. Unknown parts land in the middle of the span they leave open. */
export function roughDate(year: number, month?: number, day?: number, hour?: number): { wall: number; precision: Precision } {
  if (!month) return { wall: Date.UTC(year, 6, 1, 12), precision: 'year' };
  if (!day) return { wall: Date.UTC(year, month - 1, 15, 12), precision: 'month' };
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { wall: Date.UTC(year, month - 1, Math.min(day, last), hour ?? 12), precision: hour === undefined ? 'day' : 'exact' };
}

/** Half the span a precision leaves open. */
export const slack: Record<Precision, number> = { exact: 0, day: DAY / 2, month: 16 * DAY, year: 184 * DAY };

const fmt = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', ...o });
  return (t: number) => f.format(t);
};
const full = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
const dayMonth = fmt({ day: 'numeric', month: 'long' });
const month = fmt({ month: 'long' });
const monthYear = fmt({ month: 'long', year: 'numeric' });
const year = fmt({ year: 'numeric' });

export function dateRange(a: number, b: number, precision: Precision = 'day'): string {
  if (precision === 'year') return year(a) === year(b) ? year(a) : `${year(a)} to ${year(b)}`;
  if (precision === 'month') return monthYear(a) === monthYear(b) ? monthYear(a) : year(a) === year(b) ? `${month(a)} to ${monthYear(b)}` : `${monthYear(a)} to ${monthYear(b)}`;
  if (full(a) === full(b)) return full(a);
  if (monthYear(a) === monthYear(b)) return `${new Date(a).getUTCDate()} to ${full(b)}`;
  return year(a) === year(b) ? `${dayMonth(a)} to ${full(b)}` : `${full(a)} to ${full(b)}`;
}
