/** Each person's own colour, for the ring round their face and the line they leave. */
export const NAMED: Record<string, string> = { '#ff4b33': 'Red', '#3d9bff': 'Blue', '#ffd02e': 'Yellow', '#3ecf6b': 'Green', '#b06cf0': 'Purple', '#ff7cc0': 'Pink', '#1fd0c8': 'Teal', '#ff962e': 'Orange', '#b7dd3a': 'Lime', '#9fb2d8': 'Slate' };
export const COLOURS = Object.keys(NAMED);
export const isColour = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);

/** Whatever was chosen, and for the rest the first ones nobody has. */
export function coloursOf(all: { colour?: string }[]): string[] {
  const free = COLOURS.filter(c => !all.some(p => p.colour?.toLowerCase() === c));
  let n = 0;
  return all.map(p => p.colour ?? (n < free.length ? free[n++] : COLOURS[n++ % COLOURS.length]));
}
/** Where a colour comes in a rainbow, 0 to 360. */
export function hue(c: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), top = Math.max(r, g, b), d = top - Math.min(r, g, b);
  if (!d) return 360;
  return (((top === r ? (g - b) / d : top === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60) + 360) % 360;
}
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0].toUpperCase()).join('') || '?';
