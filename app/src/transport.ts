import { HOUR } from './dates';
import { km } from './geo';
import { landmass } from './geography';
import type { Mode, Visit } from './types';

export const MODES: Record<Mode, { label: string; verb: string; colour: string; /** On the simple map. */ simple?: string; dash?: number[] }> = {
  plane: { label: 'Plane', verb: 'Flying to', colour: '#ff4b33', simple: '#ffb347' },
  car: { label: 'Car', verb: 'Driving to', colour: '#ffc233', simple: '#d79bff' },
  train: { label: 'Train', verb: 'Train to', colour: '#c58bff', simple: '#ff6b6b' },
  bus: { label: 'Bus', verb: 'Bus to', colour: '#5fd38a', simple: '#8ee36b' },
  ferry: { label: 'Ferry', verb: 'Ferry to', colour: '#48d3ff', simple: '#4fd1ff', dash: [7, 6] },
  bike: { label: 'Bicycle', verb: 'Riding to', colour: '#ff9bd0', dash: [2, 6] },
  walk: { label: 'On foot', verb: 'Walking to', colour: '#ffffff', dash: [2, 6] },
  none: { label: 'No line', verb: 'Next,', colour: 'transparent' },
};

/**
 * A plane for another country, a long way, or a trip too quick for the road; a car otherwise.
 * A short hop over water is a ferry.
 */
export function guessMode(a: Visit, b: Visit, abroad: boolean): Mode {
  const d = km(a, b), last = a.photos.at(-1), first = b.photos[0];
  const hours = last?.precision === 'exact' && first?.precision === 'exact' ? (first.t! - last.t!) / HOUR : Infinity;
  const la = landmass(a.lon, a.lat), lb = landmass(b.lon, b.lat);
  if (la && lb && la !== lb) return d < 120 ? 'ferry' : 'plane';
  if ((abroad && d > 100) || d > 600) return 'plane';
  return d > 150 && hours > 0 && d / hours > 130 ? 'plane' : 'car';
}

const P = {
  plane: 'M0-24c2.6 0 3.6 4 3.6 9v8L24 6v5L3.6 5.5 2.9 15l6 4.500V23L0 20.500-9 23v-3.500l6-4.500L-3.600 5.500-24 11V6L-3.600-7v-8c0-5 1-9 3.600-9z',
  hull: 'M0-23C7-15 8.500-7 8.500 2v17c0 2-2 3-4 3h-9c-2 0-4-1-4-3V2C-8.500-7-7-15 0-23z',
};
let shapes: Record<keyof typeof P, Path2D> | null = null;
const INK = '#0b1c33';

/** Draws a vehicle seen from above, nose up, about 48 units long. Walkers and riders get an upright badge instead. */
export function drawVehicle(x: CanvasRenderingContext2D, mode: Mode, colour = MODES[mode].colour) {
  shapes ??= { plane: new Path2D(P.plane), hull: new Path2D(P.hull) };
  x.lineJoin = x.lineCap = 'round'; x.strokeStyle = INK; x.lineWidth = 3.4;
  const box = (l: number, t: number, w: number, h: number, r: number, fill: string, line = false) => { x.beginPath(); x.roundRect(l, t, w, h, r); if (line) x.stroke(); x.fillStyle = fill; x.fill(); };
  if (mode === 'plane') {
    x.stroke(shapes.plane); x.fillStyle = '#fff'; x.fill(shapes.plane);
    x.fillStyle = colour; x.beginPath(); x.moveTo(0, 7); x.lineTo(1.7, 19); x.lineTo(-1.7, 19); x.fill();
    x.fillRect(-19, 5.2, 4, 2.6); x.fillRect(15, 5.2, 4, 2.6);
  } else if (mode === 'car') {
    box(-12, -13, 24, 7, 2, INK); box(-12, 8, 24, 7, 2, INK);
    box(-10, -20, 20, 40, 7, colour, true);
    box(-7.5, -10, 15, 7, 2.500, INK); box(-7.5, 10, 15, 5, 2, INK); box(-6.5, -1, 13, 9, 2, '#fff');
    box(-8, -19, 4, 3, 1, '#fff'); box(4, -19, 4, 3, 1, '#fff');
  } else if (mode === 'bus') {
    box(-10, -24, 20, 48, 4, colour, true);
    box(-8, -22, 16, 6, 2, INK);
    for (const y of [-11, 0, 11]) box(-6, y, 12, 7, 1.500, '#fff');
  } else if (mode === 'train') {
    box(-8, -24, 16, 23, 6, colour, true); box(-8, 2, 16, 22, 3, colour, true);
    box(-5, -19, 10, 5, 2, INK); box(-2, -11, 4, 8, 1, '#fff'); box(-2, 5, 4, 16, 1, '#fff');
  } else if (mode === 'ferry') {
    x.stroke(shapes.hull); x.fillStyle = '#fff'; x.fill(shapes.hull);
    box(-5.5, -6, 11, 22, 2, colour); box(-5.5, -6, 11, 5, 2, INK); x.beginPath(); x.arc(0, 8, 3, 0, 7); x.fillStyle = INK; x.fill();
  } else if (mode === 'none') {
    x.setLineDash([1, 9]); x.lineWidth = 4; x.beginPath(); x.moveTo(-18, 0); x.lineTo(18, 0); x.stroke(); x.setLineDash([]);
  } else {
    x.beginPath(); x.arc(0, 0, 21, 0, 7); x.lineWidth = 4; x.stroke(); x.fillStyle = colour; x.fill();
    x.lineWidth = 3; x.beginPath();
    if (mode === 'bike') {
      x.moveTo(-5, 5); x.arc(-10, 5, 5.500, 0, 7); x.moveTo(15.5, 5); x.arc(10, 5, 5.500, 0, 7);
      x.moveTo(-10, 5); x.lineTo(-4, -5); x.lineTo(6, -5); x.lineTo(0, 5); x.lineTo(-10, 5); x.moveTo(0, 5); x.lineTo(-5, -8); x.moveTo(10, 5); x.lineTo(5, -9); x.lineTo(9, -10);
      x.stroke();
    } else {
      x.moveTo(1, -6); x.lineTo(-1, 3); x.lineTo(-6, 12); x.moveTo(-1, 3); x.lineTo(4, 6); x.lineTo(5, 13); x.moveTo(-7, 1); x.lineTo(-4, -4); x.lineTo(1, -6); x.lineTo(5, -1); x.lineTo(9, 0);
      x.stroke(); x.beginPath(); x.arc(2.5, -12, 3.600, 0, 7); x.fillStyle = INK; x.fill();
    }
  }
}
/** Whether it turns to face the way it is going. */
export const turns = (m: Mode) => m !== 'bike' && m !== 'walk';

/** A little house, for home. */
export function drawHouse(x: CanvasRenderingContext2D) {
  x.lineJoin = 'round'; x.strokeStyle = INK; x.lineWidth = 3.4;
  const path = () => { x.beginPath(); x.moveTo(0, -20); x.lineTo(21, -1); x.lineTo(14, -1); x.lineTo(14, 18); x.lineTo(-14, 18); x.lineTo(-14, -1); x.lineTo(-21, -1); x.closePath(); };
  path(); x.stroke(); x.fillStyle = '#ffc233'; x.fill();
  x.fillStyle = INK; x.fillRect(-4.5, 4, 9, 14);
}

/** A map pin, for somewhere with no photos. */
function drawPin(x: CanvasRenderingContext2D) {
  x.lineJoin = 'round'; x.strokeStyle = INK; x.lineWidth = 3.4;
  x.beginPath(); x.moveTo(0, 22); x.bezierCurveTo(-6, 11, -15, 4, -15, -7); x.arc(0, -7, 15, Math.PI, 0); x.bezierCurveTo(15, 4, 6, 11, 0, 22); x.closePath();
  x.stroke(); x.fillStyle = '#ff4b33'; x.fill(); x.beginPath(); x.arc(0, -7, 5.500, 0, 7); x.fillStyle = '#fff'; x.fill();
}

export function vehicleIcon(mode: Mode | 'home' | 'place', size = 30): HTMLCanvasElement {
  const c = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1);
  c.width = c.height = size * d; c.style.width = c.style.height = size + 'px'; c.setAttribute('aria-hidden', 'true');
  const x = c.getContext('2d')!;
  x.translate(c.width / 2, c.height / 2); x.scale((size * d) / 54, (size * d) / 54);
  if (mode === 'home') { drawHouse(x); return c; }
  if (mode === 'place') { drawPin(x); return c; }
  if (turns(mode) && mode !== 'none') x.rotate(Math.PI / 4);
  drawVehicle(x, mode);
  return c;
}
