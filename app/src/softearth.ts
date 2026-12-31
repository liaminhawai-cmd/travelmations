import type { Camera } from './earth';

/** A picture as plain bytes. */
export interface Pixels { data: Uint8ClampedArray; w: number; h: number }
/** A square of sharper ground, on a web map running from 0 to 1 each way. */
export interface Near { pix: Pixels; box: [x: number, y: number, size: number]; mix: number }

export function pixels(src: CanvasImageSource, w: number, h: number): Pixels {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, w, h);
  return { data: x.getImageData(0, 0, w, h).data, w, h };
}

const TAU = 2 * Math.PI, RAD = Math.PI / 180, MOST = 900_000, LEAST = 40_000;
const bright = Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * 1.1 * (i / 255) ** 0.8);
const [LX, LY, LZ] = [-0.45, 0.5, 0.95].map(v => v / Math.hypot(0.45, 0.5, 0.95)), GLOW = 1.6;
/** How the glow outside the globe fades with distance. */
const halo = Float32Array.from({ length: 512 }, (_, i) => { const h = (i / 511) * GLOW; return 0.62 * Math.exp(-h * 22) + 0.22 * Math.exp(-h * 5); });

/** The satellite globe worked out here, a dot at a time, for browsers that will not hand over the graphics card. Coarser while it moves, sharp when it stops. */
export class SoftEarth {
  private x: CanvasRenderingContext2D;
  private room = 160_000;
  private last = '';
  private out: ImageData | null = null;
  constructor(private canvas: HTMLCanvasElement, private world: Pixels) { this.x = canvas.getContext('2d')!; }

  /** Returns whether it could do with drawing again, now that nothing is moving. */
  render(cam: Camera, w: number, h: number, dpr: number, near: Near[], best = false): boolean {
    const now = [cam.lat, cam.lon, cam.R, cam.cx, cam.cy, w, h, near.map(n => n.box.join()).join()].join(), still = best || now === this.last;
    this.last = now;
    const k = Math.min(dpr, Math.sqrt((still ? MOST : this.room) / (w * h))), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), t = performance.now();
    if (this.canvas.width !== W || this.canvas.height !== H || !this.out) { this.canvas.width = W; this.canvas.height = H; this.out = this.x.createImageData(W, H); }
    paint(this.out, this.world, near, { ...cam, R: (cam.R * W) / w, cx: (cam.cx * W) / w, cy: (cam.cy * H) / h });
    this.x.putImageData(this.out, 0, 0);
    // As many dots as this computer can manage smoothly.
    if (!still) { const took = performance.now() - t; this.room = Math.max(LEAST, Math.min(400_000, this.room * Math.max(0.7, Math.min(1.1, 14 / Math.max(1, took))))); }
    return !still;
  }
}

export function paint(out: ImageData | { data: Uint8ClampedArray; width: number; height: number }, world: Pixels, near: Near[], cam: Camera) {
  const { data: d, width: W, height: H } = out, { R, cx, cy } = cam, c = Math.cos(cam.lat * RAD), s = Math.sin(cam.lat * RAD), lon0 = cam.lon / 360 + 0.5, hd = Math.hypot(0.5, 0.8), px = 1.5 / R;
  let r = 0, g = 0, b = 0;
  /** Blends the four dots around a point. */
  const take = (p: Pixels, u: number, v: number, round: boolean) => {
    const fx = u * p.w - 0.5, fy = Math.max(0, Math.min(p.h - 1, v * p.h - 0.5)), x0 = Math.floor(fx), y0 = fy | 0, ax = fx - x0, ay = fy - y0, y1 = y0 + 1 < p.h ? y0 + 1 : y0;
    const xa = round ? (x0 + p.w) % p.w : x0 < 0 ? 0 : x0, xb = round ? (x0 + 1 + p.w) % p.w : x0 + 1 < p.w ? x0 + 1 : p.w - 1;
    const i = (y0 * p.w + xa) * 4, j = (y0 * p.w + xb) * 4, k = (y1 * p.w + xa) * 4, l = (y1 * p.w + xb) * 4, wi = (1 - ax) * (1 - ay), wj = ax * (1 - ay), wk = (1 - ax) * ay, wl = ax * ay, D = p.data;
    r = D[i] * wi + D[j] * wj + D[k] * wk + D[l] * wl; g = D[i + 1] * wi + D[j + 1] * wj + D[k + 1] * wk + D[l + 1] * wl; b = D[i + 2] * wi + D[j + 2] * wj + D[k + 2] * wk + D[l + 2] * wl;
  };
  for (let y = 0, o = 0; y < H; y++) {
    const qy = (cy - y - 0.5) / R, up = 1 - (y + 0.5) / H, m = (1 - up) * (1 - up) * (1 + 2 * up), sr = 7.6 + 14.1 * m, sg = 19.1 + 40.8 * m, sb = 42.1 + 65 * m;
    for (let x = 0; x < W; x++, o += 4) {
      const qx = (x + 0.5 - cx) / R, rr = qx * qx + qy * qy;
      d[o + 3] = 255;
      const len = Math.sqrt(rr), edge = rr >= 1 ? 1 : len > 1 - px ? (len - 1 + px) / px : 0;
      if (edge) {
        const a = len - 1 < GLOW ? halo[(Math.max(0, len - 1) / GLOW * 511) | 0] * (0.72 + (0.4 * (-0.5 * qx + 0.8 * qy)) / (hd * len)) * 255 : 0;
        d[o] = sr + 0.42 * a; d[o + 1] = sg + 0.72 * a; d[o + 2] = sb + a;
        if (rr >= 1) continue;
      }
      const z = Math.sqrt(1 - rr), sin = qy * c + z * s, u = lon0 + Math.atan2(qx, z * c - qy * s) / TAU, uu = u - Math.floor(u);
      let done = false;
      if (near.length && sin < 0.99 && sin > -0.99) {
        const my = 0.5 - Math.log((1 + sin) / (1 - sin)) / (2 * TAU);
        for (let n = near.length - 1; n >= 0 && !done; n--) {
          const q = near[n], [bx, by, size] = q.box, v = (my - by) / size, across = uu - bx, h = (across - Math.floor(across)) / size;
          if (h >= 1 || v < 0 || v >= 1) continue;
          const e = Math.min(h, 1 - h, v, 1 - v) / 0.12, f = (e >= 1 ? 1 : e * e * (3 - 2 * e)) * q.mix;
          if (f <= 0) continue;
          take(q.pix, h, v, false); done = true;
          if (f < 1) { const pr = r, pg = g, pb = b; take(world, uu, 0.5 - Math.asin(sin) / Math.PI, true); r += (pr - r) * f; g += (pg - g) * f; b += (pb - b) * f; }
        }
      }
      if (!done) take(world, uu, 0.5 - Math.asin(sin > 1 ? 1 : sin < -1 ? -1 : sin) / Math.PI, true);
      const light = 0.38 + 0.74 * Math.max(0, qx * LX + qy * LY + z * LZ), rim = (1 - z) ** 3 * 191;
      const R0 = bright[r | 0] * light + 0.35 * rim, G0 = bright[g | 0] * light + 0.62 * rim, B0 = bright[b | 0] * light + 0.95 * rim;
      if (edge) { d[o] = R0 + (d[o] - R0) * edge; d[o + 1] = G0 + (d[o + 1] - G0) * edge; d[o + 2] = B0 + (d[o + 2] - B0) * edge; } else { d[o] = R0; d[o + 1] = G0; d[o + 2] = B0; }
    }
  }
}
