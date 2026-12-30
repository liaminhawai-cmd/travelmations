import { easeCubicIn, easeCubicInOut, easeCubicOut } from 'd3-ease';
import { geoGraticule10, geoInterpolate, geoOrthographic, geoPath, geoCentroid, geoDistance } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import { cameraAt, flight, layout, project, stopZooms, type Layout } from './camera';
import { collage, type Rect } from './collage';
import { Earth, type Camera } from './earth';
import { EARTH_KM, angle, clamp } from './geo';
import { LEAVE, SETTLE, STAGGER, WEIGHT, segAt, type Seg, type Spread, type Timeline } from './timeline';
import type { Photo, Stop } from './types';

const RED = '#ff4b33', INK = '#0b1c33';
const FONT = '"Overpass Variable", "Overpass", system-ui, sans-serif';
const PLANE = new Path2D('M0-24c2.6 0 3.6 4 3.6 9v8L24 6v5L3.6 5.500 2.900 15l6 4.500V23L0 20.500-9 23v-3.500l6-4.500L-3.600 5.500-24 11V6L-3.600-7v-8c0-5 1-9 3.600-9z');

interface Leg { pts: { lat: number; lon: number; h: number }[] }
interface Shape { coords: number[][][] | number[][]; c: [number, number]; r: number }

function leg(a: Stop, b: Stop): Leg {
  const at = geoInterpolate([a.lon, a.lat], [b.lon, b.lat]), d = angle(a.lat, a.lon, b.lat, b.lon), top = Math.min(0.13, d * 0.16), n = 72;
  return { pts: Array.from({ length: n + 1 }, (_, i) => { const p = at(i / n); return { lon: p[0], lat: p[1], h: Math.sin((Math.PI * i) / n) * top }; }) };
}
const bound = (pts: number[][]): Pick<Shape, 'c' | 'r'> => {
  const c = geoCentroid({ type: 'MultiPoint', coordinates: pts });
  return { c, r: Math.max(...pts.map(p => geoDistance(c, p as [number, number]))) };
};

export class Player {
  stops: Stop[] = [];
  tl: Timeline = { segs: [], dur: 0 };
  title = '';
  time = 0;
  playing = false;
  /** 'landing' flies the route with no photos, behind the drop target. */
  mode: 'landing' | 'trip' = 'trip';
  bottom = 0;
  selected: string | null = null;
  look = { lat: 0, lon: 0, z: 1 };
  plain = false;
  speed = 1;
  /** Screensaver: start again at the end, after onLap has had a chance to change the photos. */
  loop = false;
  onLap = () => {};
  onTick = () => {};

  private legs: Leg[] = [];
  private zooms: number[] = [];
  private x: CanvasRenderingContext2D;
  private earth: Earth;
  private L!: Layout;
  private w = 0; private h = 0; private dpr = 1;
  private last = 0;
  private dirty = true;
  private boxes = new Map<Spread, { key: string; rects: Rect[] }>();
  private drawn: { photo: Photo; r: Rect }[] = [];
  private big = new Map<string, ImageBitmap | null>();
  private small = new Map<string, ImageBitmap | null>();
  private borders: Shape[] = []; private land: Shape[] = [];
  private bordersLo: any; private landLo: any;

  private pending = new Set<Promise<unknown>>();
  private wait<T>(p: Promise<T>) { this.pending.add(p); p.finally(() => this.pending.delete(p)); return p; }

  /** With a fixed size it draws only when asked, frame by frame, for export. */
  constructor(private canvas: HTMLCanvasElement, private fixed?: { w: number; h: number; dpr: number }) {
    this.x = canvas.getContext('2d')!;
    this.earth = new Earth(document.createElement('canvas'), () => this.draw(), !fixed);
    if (!fixed) new ResizeObserver(() => this.draw()).observe(canvas);
    this.wait(import('world-atlas/countries-110m.json').then(m => {
      const w = m.default as any;
      this.bordersLo = mesh(w, w.objects.countries, (a, b) => a !== b);
      this.landLo = feature(w, w.objects.land);
      this.draw();
    }));
    this.wait(import('world-atlas/countries-50m.json').then(m => {
      const w = m.default as any;
      this.borders = (mesh(w, w.objects.countries, (a, b) => a !== b) as any).coordinates.map((l: number[][]) => ({ coords: l, ...bound(l) }));
      const g = feature(w, w.objects.land) as any;
      const polys = (g.features ?? [g]).flatMap((f: any) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates));
      this.land = polys.map((p: number[][][]) => ({ coords: p, ...bound(p[0]) }));
      this.draw();
    }));
    if (!fixed) requestAnimationFrame(this.frame);
  }

  set(stops: Stop[], tl: Timeline, title: string) {
    this.stops = stops; this.tl = tl; this.title = title;
    this.legs = stops.slice(1).map((s, i) => leg(stops[i], s));
    this.zooms = stopZooms(stops);
    this.boxes.clear();
    this.time = Math.min(this.time, tl.dur);
    this.draw();
  }
  draw() { this.dirty = true; }
  /** Drops the loaded copy of a picture that has been remade. */
  refresh(id: string) { this.big.get(id)?.close(); this.big.delete(id); this.boxes.clear(); this.draw(); }
  seek(t: number) { this.time = clamp(t, 0, this.tl.dur); this.look = { lat: 0, lon: 0, z: 1 }; this.draw(); this.onTick(); }
  play() { if (!this.tl.dur) return; if (this.time >= this.tl.dur - 0.05) this.time = 0; this.look = { lat: 0, lon: 0, z: 1 }; this.playing = true; this.selected = null; this.draw(); this.onTick(); }
  pause() { this.playing = false; this.draw(); this.onTick(); }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  forget() { for (const m of [this.big, this.small]) { m.forEach(b => b?.close()); m.clear(); } this.time = 0; this.selected = null; }

  /** Paints the given moment with every picture and map tile it needs in place. */
  async still(t: number) {
    this.time = t;
    this.paint();
    while (this.pending.size || this.earth.pending.size) { await Promise.all([...this.pending, ...this.earth.pending]); this.paint(); }
  }
  dispose() { this.forget(); this.earth.dispose(); }

  hit(px: number, py: number) { return [...this.drawn].reverse().find(d => px >= d.r.x && px <= d.r.x + d.r.w && py >= d.r.y && py <= d.r.y + d.r.h) ?? null; }
  boxOf(id: string) { return this.drawn.find(d => d.photo.id === id)?.r ?? null; }
  spin(dx: number, dy: number, dz = 1) {
    const cam = this.camera(), k = 180 / Math.PI / cam.R;
    this.look.lon -= dx * k; this.look.lat = clamp(this.look.lat + dy * k, -85 - cam.lat + this.look.lat, 85 - cam.lat + this.look.lat);
    this.look.z = clamp(this.look.z * dz, 0.15, 4);
    this.draw();
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.playing) {
      this.time += dt * (this.mode === 'landing' ? 1 : this.speed);
      if (this.time >= this.tl.dur) { if (this.mode === 'landing') this.time = 0; else if (this.loop) { this.time = 0; this.onLap(); } else { this.time = this.tl.dur; this.playing = false; } }
      this.dirty = true;
      this.onTick();
    }
    if (this.dirty) { this.dirty = false; this.paint(); }
    requestAnimationFrame(this.frame);
  };

  private load(map: Map<string, ImageBitmap | null>, p: Photo, blob?: Blob) {
    if (map.has(p.id)) return map.get(p.id);
    if (!blob) return null;
    map.set(p.id, null);
    this.wait(createImageBitmap(blob).then(b => { if (map.has(p.id)) map.set(p.id, b); else b.close(); this.draw(); }).catch(() => {}));
    return null;
  }
  /** Full-size pictures for this stop and the next only: a trip of them would not fit in a phone's memory. */
  private stock(seg: Seg) {
    const i = seg.kind === 'stop' ? seg.stop : seg.kind === 'fly' ? seg.to : seg.kind === 'intro' ? 0 : this.stops.length - 1;
    const want = new Map<string, Photo>();
    for (const s of [this.stops[i], this.stops[i + 1]]) s?.shown.forEach(({ photo }) => want.set(photo.id, photo));
    for (const [id, b] of this.big) if (!want.has(id)) { b?.close(); this.big.delete(id); }
    want.forEach(p => this.load(this.big, p, p.view));
  }

  private camera(): Camera {
    if (this.mode === 'landing') {
      const n = this.legs.length, u = (this.time / this.tl.dur) * n, i = Math.min(n - 1, Math.floor(u)), p = this.legs[i].pts[Math.round((u - i) * 72)];
      const L = this.L;
      return { lat: clamp(p.lat * 0.7 - 31, -60, 30), lon: p.lon - 6, R: Math.min(Math.max(L.w * 0.42, L.h * 0.42), L.h * 0.62), cx: L.w / 2, cy: L.h * 0.54 };
    }
    const c = cameraAt(this.stops, this.zooms, this.tl, this.time, this.L);
    return { ...c, lat: clamp(c.lat + this.look.lat, -85, 85), lon: c.lon + this.look.lon, R: Math.max(this.L.R * 0.6, c.R * this.look.z) };
  }

  private paint() {
    const { w, h, dpr } = this.fixed ?? { w: this.canvas.clientWidth, h: this.canvas.clientHeight, dpr: Math.min(2, devicePixelRatio || 1) };
    if (!w || !h) return;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) { this.w = w; this.h = h; this.dpr = dpr; this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    this.L = layout(w, h, this.bottom);
    const x = this.x;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    this.drawn = [];
    if (!this.stops.length) return;
    const seg = segAt(this.tl, this.time), cam = this.camera();

    const near: string[] = [];
    if (this.mode === 'trip') {
      const ahead = seg.kind === 'fly' ? [seg.from, seg.to] : seg.kind === 'stop' ? [seg.stop, seg.stop + 1] : seg.kind === 'intro' ? [0] : [this.stops.length - 1];
      for (const i of ahead) if (this.stops[i]) near.push(this.earth.prepare(this.stops[i].lat, this.stops[i].lon));
      if (seg.kind === 'stop') near.length = 1;
      this.stock(seg);
    }
    const drawn = this.plain || !this.earth.ok;
    if (!drawn) {
      if (this.earth.render(cam, w, h, dpr, near)) this.dirty = true;
      // Copied rather than stacked underneath: browsers clip a WebGL layer that sits behind the opaque bar.
      x.drawImage(this.earth.canvas, 0, 0, w, h);
    }
    this.ground(cam, drawn);

    if (this.mode === 'landing') { this.landing(cam); return; }
    const here = seg.kind === 'stop' ? seg.stop : seg.kind === 'fly' ? seg.from : seg.kind === 'intro' ? -1 : this.stops.length - 1;
    const k = clamp((this.time - seg.t0) / seg.dur, 0, 1);
    for (let i = 0; i < Math.min(this.legs.length, here); i++) this.route(cam, this.legs[i], 1);
    if (seg.kind === 'fly') this.route(cam, this.legs[seg.from], flight(k));
    this.pins(cam, seg, here);
    if (seg.kind === 'fly') this.plane(cam, this.legs[seg.from], flight(k));
    if (seg.kind === 'stop') { this.label(cam, seg); this.photos(cam, seg); }
    if (seg.kind === 'intro') this.words(1 - easeCubicIn(clamp((k - 0.5) / 0.3, 0, 1)), false);
    if (seg.kind === 'outro') this.words(easeCubicOut(clamp((k - 0.35) / 0.3, 0, 1)), true);
  }

  private ground(cam: Camera, drawn: boolean) {
    const x = this.x, { w, h } = this;
    const P = geoOrthographic().clipAngle(90).precision(0.5).rotate([-cam.lon, -cam.lat]).translate([cam.cx, cam.cy]).scale(cam.R).clipExtent([[-2, -2], [w + 2, h + 2]]);
    const G = geoPath(P, x), close = cam.R > 520 && this.borders.length > 0;
    const reach = Math.asin(Math.min(1, Math.hypot(Math.max(cam.cx, w - cam.cx), Math.max(cam.cy, h - cam.cy)) / cam.R)) + 0.03;
    const inView = (s: Shape) => geoDistance([cam.lon, cam.lat], s.c) - s.r < reach;
    const lines = () => (close ? { type: 'MultiLineString', coordinates: this.borders.filter(inView).map(s => s.coords) } : this.bordersLo) as any;
    if (drawn) {
      const sky = x.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0a1a38'); sky.addColorStop(1, '#1c4a7c');
      x.fillStyle = sky; x.fillRect(0, 0, w, h);
      x.beginPath(); x.arc(cam.cx, cam.cy, cam.R, 0, 7); x.fillStyle = '#bfe0e6'; x.fill();
      x.beginPath(); G(geoGraticule10()); x.strokeStyle = '#a5cfd8'; x.lineWidth = 1; x.stroke();
      if (this.landLo) {
        x.beginPath();
        G((close ? { type: 'MultiPolygon', coordinates: this.land.filter(inView).map(s => s.coords) } : this.landLo) as any);
        x.fillStyle = '#fbf6e6'; x.fill(); x.strokeStyle = '#7fb0bb'; x.lineWidth = 0.8; x.stroke();
      }
    }
    if (this.bordersLo) { x.beginPath(); G(lines()); x.strokeStyle = drawn ? '#b9ae8f' : 'rgba(255,255,255,.34)'; x.lineWidth = drawn ? 0.9 : 0.8; x.stroke(); }
  }

  private route(cam: Camera, l: Leg, k: number) {
    const x = this.x, n = l.pts.length - 1, end = k * n;
    const run = (lift: number) => {
      x.beginPath();
      let down = false;
      for (let i = 0; i <= Math.ceil(end); i++) {
        const a = l.pts[Math.min(i, n)], b = l.pts[Math.max(0, Math.min(i, n) - 1)], f = i > end ? end - (i - 1) : 1;
        // Cross the date line the short way.
        const dl = ((a.lon - b.lon + 540) % 360) - 180;
        const p = project(cam, b.lat + (a.lat - b.lat) * f, b.lon + dl * f, (b.h + (a.h - b.h) * f) * lift);
        if (!p.seen) { down = false; continue; }
        if (down) x.lineTo(p.x, p.y); else x.moveTo(p.x, p.y);
        down = true;
      }
    };
    x.lineCap = x.lineJoin = 'round';
    run(0); x.strokeStyle = 'rgba(5,15,30,.28)'; x.lineWidth = 3; x.stroke();
    run(1); x.strokeStyle = '#fff'; x.lineWidth = 4.5; x.stroke(); x.strokeStyle = RED; x.lineWidth = 2.6; x.stroke();
  }

  private plane(cam: Camera, l: Leg, k: number) {
    const x = this.x, n = l.pts.length - 1;
    const at = (u: number) => {
      const f = clamp(u, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), a = l.pts[i], b = l.pts[i + 1];
      return { lat: a.lat + (b.lat - a.lat) * (f - i), lon: a.lon + (((b.lon - a.lon + 540) % 360) - 180) * (f - i), h: a.h + (b.h - a.h) * (f - i) };
    };
    const c = at(k), p0 = at(k - 0.012), p1 = at(k + 0.012);
    const q = project(cam, c.lat, c.lon, c.h), a = project(cam, p0.lat, p0.lon, p0.h), b = project(cam, p1.lat, p1.lon, p1.h), s = project(cam, c.lat, c.lon);
    if (!q.seen) return;
    const turn = Math.atan2(b.x - a.x, a.y - b.y), size = (0.35 + 0.75 * Math.sin(Math.PI * clamp(k, 0, 1)) ** 0.5) * clamp(this.w / 900, 0.75, 1.15);
    const body = (px: number, py: number, k2: number, fill: string) => { x.save(); x.translate(px, py); x.rotate(turn); x.scale(k2, k2); x.fillStyle = fill; x.fill(PLANE); x.restore(); };
    if (s.seen) body(s.x + 3, s.y + 5, size * 0.85, 'rgba(5,15,30,.35)');
    x.save(); x.translate(q.x, q.y); x.rotate(turn); x.scale(size, size);
    x.lineJoin = 'round'; x.strokeStyle = INK; x.lineWidth = 3.4; x.stroke(PLANE); x.fillStyle = '#fff'; x.fill(PLANE);
    x.fillStyle = RED; x.beginPath(); x.moveTo(0, 7); x.lineTo(1.7, 19); x.lineTo(-1.7, 19); x.fill();
    x.fillRect(-19, 5.2, 4, 2.6); x.fillRect(15, 5.2, 4, 2.6);
    x.restore();
  }

  /** Every place visited keeps a small print standing on the globe. */
  private pins(cam: Camera, seg: Seg, here: number) {
    const x = this.x, size = clamp(this.L.R * 0.13, 26, 46), used: { x: number; y: number }[] = [];
    const now = seg.kind === 'stop' ? seg.stop : -1;
    for (let i = this.stops.length - 1; i >= 0; i--) {
      const s = this.stops[i], p = project(cam, s.lat, s.lon);
      if (p.z < 0.06) continue;
      const been = i <= here && i !== now;
      if (i !== now) {
        x.beginPath(); x.arc(p.x, p.y, been ? 3.5 : 3, 0, 7); x.fillStyle = been ? RED : '#fff'; x.fill();
        if (been) { x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke(); }
      }
      if (!been || used.some(u => Math.hypot(u.x - p.x, u.y - p.y) < size * 0.95)) continue;
      used.push(p);
      const best = s.shown.reduce((a, b) => (b.size > a.size ? b : a)).photo, im = this.load(this.small, best, best.thumb);
      const top = p.y - size - 12;
      x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(p.x, p.y - 4); x.lineTo(p.x, top + size); x.stroke();
      this.print(im ?? null, { x: p.x - size / 2, y: top, w: size, h: size }, 1, 2.5);
    }
    if (now >= 0) {
      const s = this.stops[now], p = project(cam, s.lat, s.lon);
      x.beginPath(); x.arc(p.x, p.y, 13, 0, 7); x.fillStyle = 'rgba(255,75,51,.28)'; x.fill();
      x.beginPath(); x.arc(p.x, p.y, 6.5, 0, 7); x.fillStyle = RED; x.fill(); x.lineWidth = 2.5; x.strokeStyle = '#fff'; x.stroke();
    }
  }

  private print(im: ImageBitmap | null, r: Rect, alpha: number, border: number, zoom = 1) {
    if (alpha <= 0.01 || r.w < 2) return;
    const x = this.x;
    x.save();
    x.globalAlpha = alpha;
    x.shadowColor = 'rgba(3,12,28,.45)'; x.shadowBlur = Math.min(22, r.w * 0.1) * this.dpr; x.shadowOffsetY = Math.min(8, r.w * 0.03) * this.dpr;
    x.fillStyle = '#fff'; x.fillRect(r.x, r.y, r.w, r.h);
    x.shadowColor = 'transparent';
    const w = r.w - border * 2, h = r.h - border * 2;
    if (im && w > 0 && h > 0) {
      const k = Math.min(im.width / w, im.height / h) / zoom, sw = w * k, sh = h * k;
      x.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, r.x + border, r.y + border, w, h);
    } else { x.fillStyle = '#c9d6e2'; x.fillRect(r.x + border, r.y + border, w, h); }
    x.restore();
  }

  private photos(cam: Camera, seg: Extract<Seg, { kind: 'stop' }>) {
    const stop = this.stops[seg.stop], from = project(cam, stop.lat, stop.lon), { stage } = this.L, gap = this.L.wide ? 7 : 4;
    for (const s of seg.spreads) {
      const u = this.time - s.t0;
      if (u < 0 || u > s.dur) continue;
      const key = `${stage.w}x${stage.h}`;
      let box = this.boxes.get(s);
      if (box?.key !== key) this.boxes.set(s, (box = { key, rects: collage(s.items.map(i => ({ aspect: i.photo.aspect, weight: WEIGHT[i.size] })), stage.w, stage.h) }));
      s.items.forEach(({ photo }, i) => {
        const c = box!.rects[i], r = { x: stage.x + c.x + gap, y: stage.y + c.y + gap, w: c.w - gap * 2, h: c.h - gap * 2 };
        // In from the pin, one after another; back into it together.
        const enter = easeCubicOut(clamp((u - i * STAGGER) / SETTLE, 0, 1));
        const leave = easeCubicInOut(clamp((u - (s.dur - LEAVE)) / LEAVE, 0, 1));
        const k = enter * (1 - leave * 0.92), scale = 0.06 + 0.94 * k;
        const cx = from.x + (r.x + r.w / 2 - from.x) * k, cy = from.y + (r.y + r.h / 2 - from.y) * k - Math.sin(Math.PI * k) * 40;
        const at = { x: cx - (r.w * scale) / 2, y: cy - (r.h * scale) / 2, w: r.w * scale, h: r.h * scale };
        const im = this.load(this.big, photo, photo.view) ?? this.load(this.small, photo, photo.thumb) ?? null;
        this.print(im, at, Math.min(1, enter * 4) * (1 - leave ** 2), clamp(Math.min(at.w, at.h) * 0.02, 2, 6), 1 + 0.05 * clamp(u / s.dur, 0, 1));
        if (enter > 0.98 && leave < 0.02) {
          this.drawn.push({ photo, r });
          if (photo.id === this.selected) { this.x.strokeStyle = RED; this.x.lineWidth = 4; this.x.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4); }
        }
      });
    }
  }

  private fit(text: string, size: number, weight: number, max: number) {
    const x = this.x;
    x.font = `${weight} ${size}px ${FONT}`;
    const w = x.measureText(text).width;
    if (w > max) { size *= max / w; x.font = `${weight} ${size}px ${FONT}`; }
    return size;
  }
  private label(cam: Camera, seg: Extract<Seg, { kind: 'stop' }>) {
    const s = this.stops[seg.stop], x = this.x, p = project(cam, s.lat, s.lon), wide = this.L.wide;
    const a = Math.min(easeCubicOut(clamp((this.time - seg.t0) / 0.5, 0, 1)), 1 - clamp((this.time - seg.t0 - seg.dur + 0.35) / 0.35, 0, 1));
    if (a <= 0) return;
    const max = wide ? this.L.stage.x - 34 : this.w - 60, rows: [string, number, number, string][] = [[s.name, wide ? 30 : 24, 750, INK]];
    if (s.country && s.country !== s.name) rows.push([s.country, 16, 550, INK]);
    rows.push([s.dates, 15, 450, '#44566f']);
    if (this.fit(s.dates, 15, 450, max - 28) < 11) rows.pop();
    const sizes = rows.map(r => this.fit(r[0], r[1], r[2], max - 28));
    const w = Math.max(...rows.map((r, i) => { x.font = `${r[2]} ${sizes[i]}px ${FONT}`; return x.measureText(r[0]).width; })) + 28;
    const h = sizes.reduce((t, z) => t + z * 1.25, 0) + 18, left = clamp(p.x - w / 2, 10, Math.max(10, (wide ? this.L.stage.x : this.w) - w - 8)), top = p.y + 20 + (1 - a) * 10;
    x.save();
    x.globalAlpha = a; x.fillStyle = '#fff'; x.shadowColor = 'rgba(3,12,28,.4)'; x.shadowBlur = 16 * this.dpr;
    x.beginPath(); x.moveTo(p.x, p.y + 11); x.lineTo(p.x + 9, top + 1); x.lineTo(p.x - 9, top + 1); x.closePath(); x.roundRect(left, top, w, h, 5); x.fill();
    x.shadowColor = 'transparent'; x.textAlign = 'left'; x.textBaseline = 'top';
    let y = top + 11;
    rows.forEach((r, i) => { x.font = `${r[2]} ${sizes[i]}px ${FONT}`; x.fillStyle = r[3]; x.fillText(r[0], left + 14, y); y += sizes[i] * 1.25; });
    x.restore();
  }

  private words(a: number, end: boolean) {
    if (a <= 0) return;
    const x = this.x, s = this.stops, H = this.h - this.bottom;
    const dist = s.slice(1).reduce((t, b, i) => t + angle(s[i].lat, s[i].lon, b.lat, b.lon), 0) * EARTH_KM;
    const count = s.reduce((t, b) => t + b.photos.length, 0), many = (n: number, w: string) => `${n.toLocaleString('en-AU')} ${w}${n === 1 ? '' : 's'}`;
    const sub = end ? `${many(s.length, 'stop')}, ${Math.round(dist).toLocaleString('en-AU')} km` : `${many(count, 'photo')}, ${many(s.length, 'stop')}`;
    x.save();
    x.globalAlpha = a; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = '#fff';
    x.shadowColor = 'rgba(3,12,28,.85)'; x.shadowBlur = 26 * this.dpr;
    const y = end ? H - 66 : H * 0.52, big = this.fit(this.title, clamp(this.w * 0.075, 34, 84), 800, this.w - 48);
    const pale = this.plain || !this.earth.ok;
    x.lineJoin = 'round'; x.lineWidth = 9; x.strokeStyle = INK;
    if (pale) x.strokeText(this.title, this.w / 2, y);
    x.fillText(this.title, this.w / 2, y);
    x.font = `500 ${clamp(this.w * 0.022, 16, 24)}px ${FONT}`;
    if (pale) x.strokeText(sub, this.w / 2, y + Math.max(26, big * 0.5));
    x.fillText(sub, this.w / 2, y + Math.max(26, big * 0.5));
    x.restore();
  }

  private landing(cam: Camera) {
    const n = this.legs.length, u = (this.time / this.tl.dur) * n, i = Math.min(n - 1, Math.floor(u));
    for (let j = 0; j < i; j++) this.route(cam, this.legs[j], 1);
    this.route(cam, this.legs[i], u - i);
    for (const [j, s] of this.stops.entries()) {
      const p = project(cam, s.lat, s.lon);
      if (p.z < 0.05) continue;
      this.x.beginPath(); this.x.arc(p.x, p.y, 5, 0, 7); this.x.fillStyle = j <= i ? RED : '#fff'; this.x.fill();
    }
    this.plane(cam, this.legs[i], u - i);
  }
}
