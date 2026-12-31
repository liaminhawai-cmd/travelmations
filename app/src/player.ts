import { easeCubicIn, easeCubicInOut, easeCubicOut } from 'd3-ease';
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath, geoProjection } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import { cameraAt, edge, flight, layout, project, stopZooms, type Fit, type Layout } from './camera';
import { collage, type Rect } from './collage';
import { Earth, type Camera } from './earth';
import { thin, type Area } from './areas';
import { bound, countriesOf, findCountry, landOf, loadWorld, type Country, type Shape } from './geography';
import { evenly, lineKm } from './network';
import { outline } from './outline';
import { MODES, drawHouse, drawVehicle, turns } from './transport';
import { clockOf, spread, trackOf, along, whereAt, type Bubble, type Track } from './crowd';
import { coloursOf, hue, initials } from './faces';
import { blobOf, type Cast } from './people';
import { EARTH_KM, angle, clamp } from './geo';
import { drift } from './drift';
import type { Soundtrack } from './soundtrack';
import { WEIGHT, segAt, type Seg, type Spread, type Timeline } from './timeline';
import type { Mode, Photo, Stop } from './types';

const RED = '#ff4b33', INK = '#0b1c33';
const FONT = '"Overpass Variable", "Overpass", system-ui, sans-serif';

/** `far` is how far it strays from its start, and `gap` the usual distance between points, in radians. */
interface Leg { by: Mode; pts: { lat: number; lon: number; h: number }[]; far: number; gap: number }
function leg(a: Stop, b: Stop): Leg {
  const { by, pts } = way(a, b), far = pts.reduce((m, p) => Math.max(m, angle(pts[0].lat, pts[0].lon, p.lat, p.lon)), 0);
  return { by, pts, far, gap: pts.slice(1).reduce((t, p, i) => t + angle(pts[i].lat, pts[i].lon, p.lat, p.lon), 0) / Math.max(1, pts.length - 1) };
}
function way(a: Stop, b: Stop): Pick<Leg, 'by' | 'pts'> {
  if (b.path && b.path.length > 2) return { by: b.by, pts: evenly(b.path, Math.round(clamp(lineKm(b.path) / 1.5, 120, 900))).map(p => ({ ...p, h: 0 })) };
  const at = geoInterpolate([a.lon, a.lat], [b.lon, b.lat]), d = angle(a.lat, a.lon, b.lat, b.lon), by = b.by ?? 'plane', top = by === 'plane' ? Math.min(0.13, d * 0.16) : 0, n = 72;
  return { by, pts: Array.from({ length: n + 1 }, (_, i) => { const p = at(i / n); return { lon: p[0], lat: p[1], h: Math.sin((Math.PI * i) / n) * top }; }) };
}
/** Room for any vehicle, in its own units. */
const SHADE = 120;
export class Player {
  stops: Stop[] = [];
  tl: Timeline = { segs: [], dur: 0, beats: [], sync: 0 };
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
  /** Somebody else's run comes after this one. */
  next = false;
  onLap = () => {};
  /** About to play from the very beginning. */
  onStart = (_over: boolean) => {};
  /** Everyone, in a fixed order so colours stay put, and which of them this run is about. */
  private everyone: Cast[] = []; private lead = -1;
  private tracks: (Track | null)[] = [];
  onTick = () => {};

  sound: Soundtrack | null = null;

  private legs: Leg[] = [];
  /** Countries, near and far versions, and which one each stop is in. */
  private near: Country[] = []; private far = new Map<string, Shape[]>();
  private visits: (Country | null)[] = [];
  /** Countries gone through to reach each stop, and how far along they begin. */
  private through: { c: Country; at: number }[][] = [];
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
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private bordersLo: Shape[] = []; private landLo: Shape[] = [];

  private pending = new Set<Promise<unknown>>();
  private wait<T>(p: Promise<T>) { this.pending.add(p); p.finally(() => this.pending.delete(p)); return p; }

  /** With a fixed size it draws only when asked, frame by frame, for export. */
  constructor(private canvas: HTMLCanvasElement, private fixed?: { w: number; h: number; dpr: number }) {
    this.x = canvas.getContext('2d')!;
    this.earth = new Earth(document.createElement('canvas'), () => this.draw(), !fixed);
    if (!fixed) new ResizeObserver(() => this.draw()).observe(canvas);
    this.wait(import('world-atlas/countries-110m.json').then(m => {
      const w = m.default as any;
      this.bordersLo = (mesh(w, w.objects.countries, (a, b) => a !== b) as any).coordinates.map((l: number[][]) => ({ coords: l, ...bound(l) }));
      this.landLo = landOf(feature(w, w.objects.land)).map(p => ({ coords: p, ...bound(p[0]) }));
      for (const c of countriesOf(w)) this.far.set(c.id, c.shapes);
      this.draw();
    }));
    this.wait(loadWorld().then(w => {
      this.borders = w.borders; this.land = w.land; this.near = w.countries;
      this.locate();
      this.draw();
    }));
    if (!fixed) requestAnimationFrame(this.frame);
  }

  /** Everybody's colour, and the colours to draw each leg in: one for each person on it, in rainbow order. Empty for a journey alone, whose lines show how it was travelled. */
  private dyes: string[] = [];
  private bands: string[][] = [];
  private get many() { return this.everyone.filter(p => p.stops.length).length > 1; }
  /** Whose colour a place is marked in. */
  private mark(i: number) { return (this.many && this.dyes[this.lead >= 0 ? this.lead : this.everyone.findIndex(p => p.id === this.stops[i].who)]) || RED; }
  /** Where the others are at each moment of this run. */
  private follows() {
    const clock = this.everyone.length > 1 ? clockOf(this.stops, this.tl) : [];
    this.tracks = this.everyone.map((p, i) => (i === this.lead ? null : trackOf(p, clock, { stops: this.stops, tl: this.tl })));
    this.dyes = coloursOf(this.everyone);
    this.bands = !this.many ? [] : this.stops.slice(1).map((s, i) => {
      const on = this.everyone.flatMap((p, j) => (s.crew ? s.crew.includes(p.id) : j === this.lead || this.tracks[j]?.aboard.includes(i)) ? [this.dyes[j]] : []);
      return on.sort((a, b) => hue(a) - hue(b));
    });
  }
  set(stops: Stop[], tl: Timeline, title: string, everyone: Cast[] = [], lead = -1) {
    this.everyone = everyone; this.lead = lead;
    this.stops = stops; this.tl = tl; this.title = title;
    this.legs = stops.slice(1).map((s, i) => leg(stops[i], s));
    this.fits.clear();
    this.zooms = stopZooms(stops, tl.quick, i => this.legs[i].far, tl.tune);
    this.follows();
    this.locate();
    this.boxes.clear();
    this.time = Math.min(this.time, tl.dur);
    this.draw();
  }
  /** The same trip at another pace. */
  retime(tl: Timeline) { this.tl = tl; this.zooms = stopZooms(this.stops, tl.quick, i => this.legs[i].far, tl.tune); this.follows(); this.boxes.clear(); this.draw(); }
  /** Roads and rails arrive a moment after the trip does. */
  reroute() { this.legs = this.stops.slice(1).map((s, i) => leg(this.stops[i], s)); this.locate(); this.draw(); }
  /** Where the camera looks on a leg that follows a road: the vehicle, with the bends averaged out. */
  private follow = (i: number, u: number) => {
    const l = this.legs[i];
    if (!l || !this.stops[i + 1]?.path) return null;
    const n = l.pts.length - 1, half = 0.09 * Math.sin(Math.PI * clamp(u, 0, 1));
    let lat = 0, lon = 0;
    const base = l.pts[Math.round(clamp(u, 0, 1) * n)].lon;
    for (let j = -6; j <= 6; j++) { const f = clamp(u + (j / 6) * half, 0, 1) * n, k = Math.min(n - 1, Math.floor(f)), a = l.pts[k], b = l.pts[k + 1], g = f - k; lat += a.lat + (b.lat - a.lat) * g; lon += (((a.lon - base + 540) % 360) - 180) + (((b.lon - a.lon + 540) % 360) - 180) * g; }
    return { lat: lat / 13, lon: base + lon / 13 };
  };
  private fits = new Map<number, Fit>();
  /** The part of the world covered by the trip so far. */
  private fit(upTo: number): Fit {
    const key = upTo * 2 + +this.plain;
    if (!this.fits.has(key)) {
      const at = [this.stops[0], ...this.legs.slice(0, upTo).flatMap(l => l.pts.filter((_, i) => i % 6 === 0 || i === l.pts.length - 1))], lon = at.map(p => (p.lon + 360) % 360).sort((a, b) => a - b), lat = at.map(p => p.lat).sort((a, b) => a - b);
      // The widest stretch nobody went to is where to cut the globe open.
      let gap = lon[0] + 360 - lon.at(-1)!, from = lon[0];
      for (let i = 1; i < lon.length; i++) if (lon[i] - lon[i - 1] > gap) { gap = lon[i] - lon[i - 1]; from = lon[i]; }
      // Satellite ground is too soft to show much closer than a country.
      const span = 360 - gap, all = span > 300, least = this.plain ? 8 : 44, up = lat[0], down = lat.at(-1)!;
      this.fits.set(key, { lon: all ? ((((from - gap / 2 + 180) % 360) + 540) % 360) - 180 : ((from + span / 2 + 540) % 360) - 180, lat: (up + down) / 2, x: all ? 360 : Math.min(360, Math.max(least, span * 1.1)), y: Math.max(least * 0.7, (down - up) * 1.15) });
    }
    return this.fits.get(key)!;
  }
  private locate() {
    this.held = null; this.visits = this.near.length ? this.stops.map(s => findCountry(this.near, s.lon, s.lat)) : [];
    this.through = this.near.length ? this.stops.map(s => (s.over ?? []).flatMap(p => { const c = p.town ? null : findCountry(this.near, p.lon, p.lat); return c ? [{ c, at: p.at }] : []; })) : [];
  }
  /** 1 on the beat, falling away before the next. */
  private pulse() {
    const { beats, sync } = this.tl;
    if (!sync || this.calm) return 0;
    let lo = 0, hi = beats.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (beats[m].t <= this.time) lo = m + 1; else hi = m; }
    const b = beats[lo - 1];
    return b && !b.quiet ? sync * 2 * (this.tl.tune?.bounce ?? 0.5) * (0.35 + 0.65 * b.energy) * (b.bar ? 1 : 0.7) * Math.exp(-(this.time - b.t) / 0.16) : 0;
  }
  draw() { this.dirty = true; }
  /** Drops the loaded copy of a picture that has been remade. */
  refresh(id: string) { this.big.get(id)?.close(); this.big.delete(id); this.boxes.clear(); this.draw(); }
  seek(t: number) { if (this.sound) this.sound.moved = true; this.time = clamp(t, 0, this.tl.dur); this.look = { lat: 0, lon: 0, z: 1 }; this.draw(); this.onTick(); }
  play() { if (!this.tl.dur) return; const over = this.time >= this.tl.dur - 0.05; if (over) this.time = 0; if (!this.time) this.onStart(over); this.look = { lat: 0, lon: 0, z: 1 }; this.playing = true; this.selected = null; this.draw(); this.onTick(); }
  pause() { this.playing = false; this.draw(); this.onTick(); }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  forget() { for (const m of [this.big, this.small]) { m.forEach(b => b?.close()); m.clear(); } this.time = 0; this.selected = null; }

  /** Paints the given moment with every picture and map tile it needs in place. */
  async still(t: number) {
    this.time = t;
    this.paint();
    while (this.pending.size || this.earth.pending.size) { await Promise.all([...this.pending, ...this.earth.pending]); this.paint(); }
  }
  /** Whether the satellite map is up. Asking has it try again if not. */
  satellite() { this.earth.again(); return this.earth.ok; }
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
    // A song goes on through a slow moment, so the pictures must too.
    const dt = Math.min(this.sound?.on && this.mode === 'trip' ? 1 : 0.1, (now - this.last) / 1000);
    const gap = now - this.last;
    this.last = now;
    if (this.playing) {
      this.pace(gap);
      this.time += dt * (this.mode === 'landing' ? 1 : this.speed);
      if (this.sound?.on && this.mode === 'trip') {
        const left = (this.tl.dur - this.time) / this.speed;
        const ahead = this.sound.follow(this.time / this.speed, this.loop || this.next ? 1 : clamp(left / 2.5, 0, 1));
        if (ahead !== null) this.time = Math.max(0, this.time + drift(ahead, dt) * this.speed);
      }
      if (this.time >= this.tl.dur) { if (this.mode === 'landing') this.time = 0; else if (this.loop || this.next) { this.time = 0; this.onLap(); } else { this.time = this.tl.dur; this.playing = false; } }
      this.dirty = true;
      this.onTick();
    }
    if (!this.playing || this.mode !== 'trip') this.sound?.hold();
    if (this.dirty) { this.dirty = false; this.paint(); }
    requestAnimationFrame(this.frame);
  };

  /** How finely the satellite map is drawn while it plays, 1 being every dot of the screen. Eased down on computers that cannot keep up. */
  private detail = 1;
  private lag = 16; private since = 0;
  private pace(gap: number) {
    // A tab that was away is not a slow computer.
    if (this.plain || gap > 1000) { this.since = 0; return; }
    this.lag += (gap - this.lag) * 0.15; this.since += gap;
    if (this.since < 700) return;
    if (this.lag > 36 && this.detail > 0.3) { this.detail = Math.max(0.3, this.detail * (this.lag > 90 ? 0.5 : 0.75)); this.since = 0; this.lag = 25; }
    else if (this.lag < 18 && this.detail < 1 && this.since > 20000) { this.detail = Math.min(1, this.detail * 1.2); this.since = 0; }
  }

  private load(map: Map<string, ImageBitmap | null>, p: Photo, blob?: Blob) {
    if (map.has(p.id)) return map.get(p.id);
    if (!blob) return null;
    map.set(p.id, null);
    // Where the small copy is really the big one, shrink it on the way in.
    const how: ImageBitmapOptions | undefined = map === this.small && blob === p.view ? { resizeWidth: 320, resizeQuality: 'medium' } : undefined;
    this.wait(createImageBitmap(blob, how).then(b => { if (map.has(p.id)) map.set(p.id, b); else b.close(); this.draw(); }).catch(() => {}));
    return null;
  }
  /** Full-size pictures for this stop and the next only: a trip of them would not fit in a phone's memory. */
  private stock(seg: Seg) {
    const i = seg.kind === 'stop' || seg.kind === 'unfold' ? seg.stop : seg.kind === 'fly' ? seg.to : seg.kind === 'intro' ? 0 : this.stops.length - 1;
    const want = new Map<string, Photo>();
    for (const s of [this.stops[i], this.stops[i + 1]]) s?.shown.forEach(({ photo }) => want.set(photo.id, photo));
    for (const [id, b] of this.big) if (!want.has(id)) { b?.close(); this.big.delete(id); }
    want.forEach(p => this.load(this.big, p, p.view));
  }

  private camera(): Camera {
    if (this.mode === 'landing') {
      const n = this.legs.length, u = (this.time / this.tl.dur) * n, i = Math.min(n - 1, Math.floor(u)), p = this.legs[i].pts[Math.round((u - i) * (this.legs[i].pts.length - 1))];
      const L = this.L;
      return { lat: clamp(p.lat * 0.7 - 31, -60, 30), lon: p.lon - 6, R: Math.min(Math.max(L.w * 0.42, L.h * 0.42), L.h * 0.62), cx: L.w / 2, cy: L.h * 0.54 };
    }
    const c = cameraAt(this.stops, this.zooms, this.tl, this.time, this.L, { follow: this.follow, stray: i => this.legs[i].far, fit: i => this.fit(i) }), flat = c.flat ?? 0;
    // Set hard enough, the whole globe kicks.
    c.R *= 1 + 0.05 * Math.max(0, 2 * (this.tl.tune?.bounce ?? 0.5) - 1) * this.pulse();
    if (flat) return { ...c, lat: clamp(c.lat + this.look.lat * (1 - flat), -85, 85), lon: c.lon + this.look.lon, cy: c.cy + this.look.lat * flat * c.R * Math.PI / 180, R: c.R * this.look.z };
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
      const ahead = seg.kind === 'fly' ? [seg.from, seg.to] : seg.kind === 'stop' || seg.kind === 'unfold' ? [seg.stop, seg.stop + 1] : seg.kind === 'intro' ? [0] : [this.stops.length - 1];
      if (!this.plain) for (const i of ahead) if (this.stops[i]) near.push(this.earth.prepare(this.stops[i].lat, this.stops[i].lon));
      if (seg.kind === 'stop') near.length = 1;
      this.stock(seg);
    }
    const drawn = this.plain || !this.earth.ok || (!!cam.flat && !this.earth.canFlat);
    // At a stop, once everything there is lit, the map and the lines stay as they are until the camera moves.
    const settled = this.mode === 'trip' && seg.kind === 'stop' && this.time > seg.t0 + Math.min(1.9, seg.dur * 0.9);
    const key = settled ? [seg.stop, drawn, w, h, dpr, this.playing ? this.detail : 1, near.join(), Object.values(cam).join()].join('|') : '';
    if (settled && this.held?.key === key && this.held.of === this.stops && this.held.bands === this.bands) x.drawImage(this.held.c, 0, 0, w, h);
    else {
      let busy = false;
      if (!drawn) {
        busy = this.earth.render(cam, w, h, dpr * (this.playing ? this.detail : 1), near);
        if (busy) this.dirty = true;
        // Copied rather than stacked underneath: browsers clip a WebGL layer that sits behind the opaque bar.
        x.drawImage(this.earth.canvas, 0, 0, w, h);
      }
      this.ground(cam, drawn, seg);
      if (this.mode === 'landing') { this.landing(cam); return; }
      if (seg.kind === 'stop') for (let i = 0; i < Math.min(this.legs.length, seg.stop); i++) this.route(cam, this.legs[i], 1, this.bands[i]);
      if (settled && key === this.rest && !busy && !this.pending.size && !this.earth.pending.size) this.hold(key);
      this.rest = key;
    }
    const here = seg.kind === 'stop' || seg.kind === 'unfold' ? seg.stop : seg.kind === 'fly' ? seg.from : seg.kind === 'intro' ? -1 : this.stops.length - 1;
    const k = clamp((this.time - seg.t0) / seg.dur, 0, 1);
    if (seg.kind !== 'stop') for (let i = 0; i < Math.min(this.legs.length, here); i++) this.route(cam, this.legs[i], 1, this.bands[i]);
    if (seg.kind === 'fly') this.route(cam, this.legs[seg.from], flight(k, this.tl.tune?.snap), this.bands[seg.from]);
    this.pins(cam, seg, here);
    const moving = seg.kind === 'fly' ? this.vehicle(cam, this.legs[seg.from], flight(k, this.tl.tune?.snap)) : null;
    this.crowd(cam, seg, moving ?? null, k);
    if (seg.kind === 'fly') this.caption(this.stops[seg.to], clamp((this.time - seg.t0) / 0.25, 0, 1)); else if (seg.kind === 'stop') this.caption(this.stops[seg.stop], 1);
    if (seg.kind === 'unfold') { const a = cam.flat ?? 0; if (seg.last) this.words(1, true); else this.words(a, false, seg.words); }
    this.year(seg, k);
    if (seg.kind === 'stop') { if (!this.tl.quick || this.stops[seg.stop].shown.length) this.label(cam, seg); this.photos(cam, seg); }
    if (seg.kind === 'intro') this.words(1 - easeCubicIn(clamp((k - 0.5) / 0.3, 0, 1)), false);
    if (seg.kind === 'outro') this.words(easeCubicOut(clamp((k - 0.35) / 0.3, 0, 1)), true);
  }

  /** The map and lines as they were last drawn at rest. */
  private held: { key: string; c: HTMLCanvasElement; of: Stop[]; bands: string[][] } | null = null;
  private rest = '';
  private hold(key: string) {
    const c = this.held?.c ?? document.createElement('canvas');
    if (c.width !== this.canvas.width || c.height !== this.canvas.height) { c.width = this.canvas.width; c.height = this.canvas.height; }
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, c.width, c.height); x.drawImage(this.canvas, 0, 0);
    this.held = { key, c, of: this.stops, bands: this.bands };
  }

  private ground(cam: Camera, drawn: boolean, seg: Seg) {
    const x = this.x, { w, h } = this;
    const a = cam.flat ?? 0, round = (edge(a) * 180) / Math.PI;
    const P = (a > 0.001 ? geoProjection((l, f) => [(1 - a) * Math.cos(f) * Math.sin(l) + a * l, (1 - a) * Math.sin(f) + a * f]).clipAngle(round < 179 ? round : 0) : geoOrthographic().clipAngle(90)).precision(0.5).rotate([-cam.lon, -cam.lat]).translate([cam.cx, cam.cy]).scale(cam.R).clipExtent([[-2, -2], [w + 2, h + 2]]);
    const G = geoPath(P, x), close = cam.R > 520 && this.borders.length > 0;
    const reach = Math.asin(Math.min(1, Math.hypot(Math.max(cam.cx, w - cam.cx), Math.max(cam.cy, h - cam.cy)) / cam.R)) + 0.03, wide = a > 0.001 ? Math.max(reach, Math.hypot(w, h) / cam.R) : reach;
    const mid: [number, number] = [cam.lon, clamp(cam.lat + (a > 0.5 ? ((cam.cy - h / 2) / cam.R) * (180 / Math.PI) : 0), -89, 89)];
    const inView = (s: Shape) => geoDistance(mid, s.c) - s.r < wide;
    /** Puts outlines in the path: the quick way for those with no part over the edge of the globe. */
    const put = (shapes: Shape[], type: 'MultiPolygon' | 'MultiLineString') => {
      const slow = shapes.filter(s => { if (a > 0.001 || geoDistance(mid, s.c) + s.r > 1.55) return true; outline(x, s, cam); return false; });
      if (slow.length) G({ type, coordinates: slow.map(s => s.coords) } as any);
    };
    const lines = () => put((close ? this.borders : this.bordersLo).filter(inView), 'MultiLineString');
    if (drawn) {
      x.fillStyle = '#030a14'; x.fillRect(0, 0, w, h);
      x.beginPath(); G({ type: 'Sphere' }); x.fillStyle = '#0b2740'; x.fill();
      x.beginPath(); G(geoGraticule10()); x.strokeStyle = '#1c4264'; x.lineWidth = 1; x.stroke();
      if (this.landLo.length) {
        x.beginPath();
        put((close ? this.land : this.landLo).filter(inView), 'MultiPolygon');
        x.fillStyle = '#5f7052'; x.fill();
      }
    }
    this.visited(cam, shapes => put(shapes, 'MultiPolygon'), inView, close, drawn, seg);
    if (this.bordersLo.length) { x.beginPath(); lines(); x.strokeStyle = drawn ? '#10180f' : 'rgba(255,255,255,.34)'; x.lineWidth = 0.8; x.stroke(); }
  }

  /**
   * Where you have been, lit at three scales, each a part of the last and brighter than it: the country a
   * little, the state more, the town most. It spreads outwards from the town as you arrive, and stays.
   */
  private visited(cam: Camera, put: (shapes: Shape[]) => void, inView: (s: Shape) => boolean, close: boolean, drawn: boolean, seg: Seg) {
    const x = this.x, countries = new Map<Country, number>(), states = new Map<Area, number>(), towns = new Map<string, { stop: Stop; k: number }>();
    const landing = this.mode === 'landing', u = landing ? (this.time / this.tl.dur) * this.legs.length : 0;
    /** How lit something is that starts `wait` seconds after landing at stop i. A very short stop hurries it along. */
    const glow = (i: number, wait: number, takes: number) => {
      if (landing) return clamp((u - i) * 6 + (i ? 0 : 1), 0, 1);
      if (seg.kind === 'intro') return 0;
      if (seg.kind === 'fly') return i <= seg.from ? 1 : 0;
      if (seg.kind === 'unfold') return i <= seg.stop ? 1 : 0;
      if (seg.kind !== 'stop' || i < seg.stop) return 1;
      const rush = Math.min(1, (seg.dur * 0.9) / 1.9);
      return i > seg.stop ? 0 : easeCubicOut(clamp((this.time - seg.t0 - wait * rush) / (takes * rush), 0, 1));
    };
    /** The same for somewhere on the way to stop i, which lights as the vehicle gets there. */
    const passing = (i: number, at: number) => {
      const reached = (f: number) => clamp((f - at) / Math.min(0.06, 1 - Math.min(at, 0.98)), 0, 1);
      if (landing) return reached(u - i + 1);
      if (seg.kind === 'intro') return 0;
      if (seg.kind === 'fly') return i <= seg.from ? 1 : i === seg.to ? reached(flight((this.time - seg.t0) / seg.dur, this.tl.tune?.snap)) : 0;
      return seg.kind === 'stop' || seg.kind === 'unfold' ? +(i <= seg.stop) : 1;
    };
    const crossedTowns = new Map<Area, number>();
    const most = <T>(m: Map<T, number>, key: T | null | undefined, k: number) => { if (key && k > (m.get(key) ?? 0)) m.set(key, k); };
    this.stops.forEach((s, i) => {
      most(countries, this.visits[i], glow(i, 1, 0.9));
      most(states, s.within?.state, glow(i, 0.45, 0.8));
      for (const p of this.through[i] ?? []) most(countries, p.c, passing(i, p.at));
      // The towns at either end have their own moment, on arrival.
      for (const p of s.over ?? []) if (!p.town) most(states, p.area, passing(i, p.at)); else if (!landing && p.area !== s.within?.town) most(crossedTowns, p.area, passing(i, p.at));
      const k = landing ? 0 : glow(i, 0, 0.6), key = `${s.lat.toFixed(2)},${s.lon.toFixed(2)}`;
      if (k > (towns.get(key)?.k ?? 0)) towns.set(key, { stop: s, k });
    });
    x.save();
    const light = (shapes: Shape[], k: number, fill: string, plain: string, edge: string, width: number) => {
      const seen = shapes.filter(inView);
      if (!seen.length || k <= 0) return;
      x.beginPath(); put(seen);
      x.globalAlpha = k;
      // Screen lifts the dark forests most, so the ground still shows through.
      if (!drawn) x.globalCompositeOperation = 'screen';
      x.fillStyle = drawn ? plain : fill; x.fill();
      x.globalCompositeOperation = 'source-over';
      if (width) { x.strokeStyle = edge; x.lineWidth = width; x.stroke(); }
    };
    for (const [c, k] of countries) light((!close && this.far.get(c.id)) || c.shapes, k, 'rgb(50,48,36)', '#83966f', drawn ? '#10180f' : 'rgba(255,252,235,.6)', drawn ? 0.8 : 1);
    for (const [a, k] of states) light(this.shapesOf(a, cam.R > 2200), k, 'rgb(74,69,51)', '#a9bd92', drawn ? 'rgba(16,24,15,.75)' : 'rgba(255,252,235,.85)', drawn ? 0.8 : 1.1);
    // Specks from far out, so not worth drawing there.
    if (cam.R > 1400) for (const [a, k] of crossedTowns) light(this.shapesOf(a, true), k * clamp((cam.R - 1400) / 600, 0, 1), 'rgb(120,113,90)', '#d5e3bf', '', 0);
    for (const { stop, k } of towns.values()) {
      const p = project(cam, stop.lat, stop.lon);
      if (p.z < 0.05) continue;
      if (stop.within?.town) light(this.shapesOf(stop.within.town, true), k, 'rgb(150,142,114)', '#e9f3d6', '', 0);
      // A soft pool of light as well, so a town still shows when its outline is a speck.
      const r = Math.max(clamp(cam.R / 45, 6, 13), (cam.R * 13) / EARTH_KM), g = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, 'rgba(255,250,225,.85)'); g.addColorStop(0.45, 'rgba(255,248,215,.4)'); g.addColorStop(1, 'rgba(255,248,215,0)');
      x.globalAlpha = k; x.fillStyle = g; x.beginPath(); x.arc(p.x, p.y, r, 0, 7); x.fill();
    }
    x.restore();
  }
  private outlines = new WeakMap<Area, { near: Shape[]; far: Shape[] }>();
  private shapesOf(a: Area, near: boolean): Shape[] {
    let o = this.outlines.get(a);
    if (!o) { const of = (polys: number[][][][]) => polys.map(p => ({ coords: p, ...bound(p[0]) })); this.outlines.set(a, (o = { near: of(a.polys), far: of(thin(a.polys, 0.09)) })); }
    return near ? o.near : o.far;
  }

  private route(cam: Camera, l: Leg, k: number, bands: string[] = []) {
    if (l.by === 'none' || (this.legs.length > 40 && !this.onScreen(cam, l))) return;
    const { simple, dash } = MODES[l.by], pale = this.plain || !this.earth.ok, dyes = bands.length ? bands : [(pale && simple) || MODES[l.by].colour], skip = k < 1 ? 1 : clamp(Math.floor(2.5 / (l.gap * cam.R)), 1, 40);
    const x = this.x, n = l.pts.length - 1, end = k * n;
    /** The line on the screen, in as many pieces as can be seen of it. */
    const trace = (lift: number) => {
      const out: { x: number; y: number }[][] = [];
      let down = false, was = 0;
      const last = Math.ceil(end);
      for (let i = 0; i <= last; i = i < last ? Math.min(last, i + skip) : i + 1) {
        const a = l.pts[Math.min(i, n)], b = l.pts[Math.max(0, Math.min(i, n) - 1)], f = i > end ? end - (i - 1) : 1;
        // Cross the date line the short way.
        const dl = ((a.lon - b.lon + 540) % 360) - 180;
        const p = project(cam, b.lat + (a.lat - b.lat) * f, b.lon + dl * f, (b.h + (a.h - b.h) * f) * lift);
        if (!p.seen) { down = false; continue; }
        // On a flat map a line can leave one side and come back on the other.
        if (down && !(cam.flat && Math.abs(p.x - was) > cam.R)) out.at(-1)!.push({ x: p.x, y: p.y }); else out.push([{ x: p.x, y: p.y }]);
        down = true; was = p.x;
      }
      return out;
    };
    const lay = (line: { x: number; y: number }[][], off = 0) => {
      x.beginPath();
      const first = line[0]?.[0], tip = line.at(-1)?.at(-1);
      for (const run of line) run.forEach((p, i) => {
        let px = p.x, py = p.y;
        if (off) {
          // Side by side, coming together at each end. Bends are smoothed, or tight ones would tie knots.
          const a = run[Math.max(0, i - 3)], b = run[Math.min(run.length - 1, i + 3)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, by = off * Math.min(1, Math.hypot(p.x - first!.x, p.y - first!.y) / 18, Math.hypot(p.x - tip!.x, p.y - tip!.y) / 18);
          px -= ((b.y - a.y) / d) * by; py += ((b.x - a.x) / d) * by;
        }
        if (i) x.lineTo(px, py); else x.moveTo(px, py);
      });
    };
    x.lineCap = x.lineJoin = 'round';
    const fly = l.by === 'plane', wide = dyes.length > 1 ? 2.8 : fly ? 2.6 : 3, rim = pale ? 1 : fly ? 0.95 : 1.25;
    // There and back again keeps everyone on the same side.
    const way = l.pts[0].lon + l.pts[0].lat / 1e3 > l.pts[n].lon + l.pts[n].lat / 1e3 ? -1 : 1, side = (i: number) => (i - (dyes.length - 1) / 2) * wide * way;
    if (fly) { lay(trace(0)); x.strokeStyle = 'rgba(5,15,30,.28)'; x.lineWidth = 3; x.stroke(); }
    const line = trace(1);
    // Air is white-edged and high; on the ground a dark edge keeps pale colours clear of pale land.
    x.strokeStyle = fly && !pale ? '#fff' : pale ? '#000' : 'rgb(8,20,40)'; x.lineWidth = wide + rim * 2;
    dyes.forEach((_, i) => { lay(line, side(i)); x.stroke(); });
    if (dash) x.setLineDash(dash);
    x.lineWidth = wide;
    dyes.forEach((c, i) => { lay(line, side(i)); x.strokeStyle = c; x.stroke(); });
    x.setLineDash([]);
  }

  /** Whether any of a leg could be on screen. There can be hundreds of them. */
  private onScreen(cam: Camera, l: Leg) {
    if (cam.flat || cam.R < this.w) return true;
    return geoDistance([cam.lon, cam.lat], [l.pts[0].lon, l.pts[0].lat]) - l.far < Math.asin(Math.min(1, Math.hypot(this.w, this.h) / cam.R)) + 0.05;
  }

  private pictures = new Map<string, Blob>();
  private face(p: Cast, colour: string, px: number, py: number, r: number, a: number, name: string, tail?: { x: number; y: number }) {
    const x = this.x;
    x.save();
    x.globalAlpha = a;
    if (tail && Math.hypot(tail.x - px, tail.y - py) > r) {
      // A pointer down to the spot, thin where it lands.
      const d = Math.hypot(tail.x - px, tail.y - py), nx = -(tail.y - py) / d, ny = (tail.x - px) / d, w = r * 0.42;
      x.beginPath(); x.moveTo(px + nx * w, py + ny * w); x.lineTo(tail.x, tail.y); x.lineTo(px - nx * w, py - ny * w); x.closePath(); x.fillStyle = colour; x.fill();
    }
    x.shadowColor = 'rgba(3,12,28,.5)'; x.shadowBlur = 8 * this.dpr;
    x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = colour; x.fill();
    x.shadowColor = 'transparent';
    let im: ImageBitmap | null | undefined;
    if (p.face) {
      if (!this.pictures.has(p.face)) this.pictures.set(p.face, blobOf(p.face));
      im = this.load(this.small, { id: 'face:' + p.id + p.face.length + p.face.slice(-24) } as Photo, this.pictures.get(p.face));
    }
    const s = r * 0.88;
    if (im) { x.save(); x.beginPath(); x.arc(px, py, s, 0, 7); x.clip(); x.drawImage(im, px - s, py - s, s * 2, s * 2); x.restore(); }
    else { x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; this.shrinkTo(initials(p.name), r * 0.95, 750, r * 1.5); x.fillText(initials(p.name), px, py + r * 0.06); }
    if (name) {
      this.shrinkTo(name, clamp(r * 0.62, 11, 15), 700, r * 3.2);
      x.textAlign = 'center'; x.textBaseline = 'top'; x.lineJoin = 'round'; x.lineWidth = 4; x.strokeStyle = 'rgba(8,20,40,.85)';
      x.strokeText(name, px, py + r * 0.72); x.fillStyle = '#fff'; x.fillText(name, px, py + r * 0.72);
    }
    x.restore();
  }
  /** Everybody's face, where they are on this date. The one being followed is bigger, and rides with the vehicle. */
  private crowd(cam: Camera, seg: Seg, moving: { x: number; y: number } | null, k: number) {
    const lead = this.everyone[this.lead], x = this.x, r = clamp(this.L.R * 0.052, 13, 22), many = this.everyone.length > 1;
    const who: { p: Cast; i: number; at: { x: number; y: number }; a: number }[] = [], bubbles: Bubble[] = [];
    if (lead && (lead.name || lead.face)) {
      const i = seg.kind === 'stop' || seg.kind === 'unfold' ? seg.stop : seg.kind === 'intro' ? 0 : this.stops.length - 1, s = this.stops[i], q = project(cam, s.lat, s.lon);
      const at = moving ?? (seg.kind !== 'fly' && q.seen && q.z > 0.05 ? q : null), a = seg.kind === 'intro' ? clamp((k - 0.5) / 0.3, 0, 1) : 1, R = r * 1.45;
      if (at && a > 0) { who.push({ p: lead, i: this.lead, at, a }); bubbles.push({ x: at.x, y: at.y - R - (moving ? 24 : 13), r: R, fixed: true }); }
    }
    if (many) this.everyone.forEach((p, i) => {
      const t = this.tracks[i];
      if (!t) return;
      const w = whereAt(t, this.time);
      if (w.here <= 0) return;
      const riding = w.ride && w.u < 1 && moving, u = easeCubicInOut(w.u), at = along(w.way, u), q = riding ? { ...moving, seen: true, z: 1 } : project(cam, at.lat, at.lon);
      // The way they came, fading once they are there.
      const trail = w.a === w.b || w.ride ? 0 : 1 - clamp(w.since / 0.9, 0, 1);
      if (trail > 0) {
        x.beginPath();
        let down = false, was = 0;
        const n = 18 + 6 * w.way.length;
        for (let j = 0; j <= n; j++) { const g = along(w.way, (u * j) / n), v = project(cam, g.lat, g.lon); if (!v.seen) { down = false; continue; } if (down && !(cam.flat && Math.abs(v.x - was) > cam.R)) x.lineTo(v.x, v.y); else x.moveTo(v.x, v.y); down = true; was = v.x; }
        x.globalAlpha = trail * w.here * 0.85; x.strokeStyle = this.dyes[i]; x.lineWidth = 2.5; x.lineCap = 'round'; x.stroke(); x.globalAlpha = 1;
      }
      if (!q.seen || q.z < 0.05 || q.x < -r || q.x > this.w + r || q.y < -r || q.y > this.h + r * 3) return;
      const grow = r * (0.4 + 0.6 * w.here);
      who.push({ p, i, at: q, a: w.here * clamp((q.z - 0.05) / 0.1, 0, 1) }); bubbles.push({ x: q.x, y: q.y - grow - 8, r: grow });
    });
    const placed = spread(bubbles), named = who.length <= 9;
    // The one being followed goes on last, so nobody covers them.
    for (let j = who.length - 1; j >= 0; j--) { const o = who[j], b = placed[j]; this.face(o.p, this.dyes[o.i], b.x, b.y, b.r, o.a, many && named ? o.p.name.split(/\s+/)[0] : '', o.at); }
  }

  /** The shape of a vehicle in black. Made once: having the canvas darken it each time costs more than the rest of the picture. */
  private shades = new Map<string, HTMLCanvasElement>();
  private shade(by: Leg['by']) {
    let c = this.shades.get(by);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = SHADE * 2;
      const x = c.getContext('2d')!;
      x.setTransform(2, 0, 0, 2, SHADE, SHADE); drawVehicle(x, by);
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
      this.shades.set(by, c);
    }
    return c;
  }

  private vehicle(cam: Camera, l: Leg, k: number) {
    if (l.by === 'none') return;
    const x = this.x, n = l.pts.length - 1;
    const at = (u: number) => {
      const f = clamp(u, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), a = l.pts[i], b = l.pts[i + 1];
      return { lat: a.lat + (b.lat - a.lat) * (f - i), lon: a.lon + (((b.lon - a.lon + 540) % 360) - 180) * (f - i), h: a.h + (b.h - a.h) * (f - i) };
    };
    const c = at(k), d = n > 72 ? 0.006 : 0.012, p0 = at(k - d), p1 = at(k + d);
    const q = project(cam, c.lat, c.lon, c.h), a = project(cam, p0.lat, p0.lon, p0.h), b = project(cam, p1.lat, p1.lon, p1.h), s = project(cam, c.lat, c.lon);
    if (!q.seen) return;
    const fly = l.by === 'plane', turn = turns(l.by) ? Math.atan2(b.x - a.x, a.y - b.y) : 0, away = Math.sin(Math.PI * clamp(k, 0, 1)) ** 0.5;
    const size = (fly ? 0.35 + 0.75 * away : 0.45 + 0.4 * away) * clamp(this.w / 900, 0.75, 1.15);
    const put = (px: number, py: number, k2: number) => { x.save(); x.translate(px, py); x.rotate(turn); x.scale(k2, k2); drawVehicle(x, l.by); x.restore(); };
    if (fly && s.seen) { const im = this.shade(l.by), z = SHADE * size * 0.8; x.save(); x.globalAlpha = 0.35; x.translate(s.x + 3, s.y + 5); x.rotate(turn); x.drawImage(im, -z / 2, -z / 2, z, z); x.restore(); }
    put(q.x, q.y, size);
    return { x: q.x, y: q.y };
  }

  /** Every place visited keeps a small print standing on the globe. */
  private pins(cam: Camera, seg: Seg, here: number) {
    const x = this.x, size = clamp(this.L.R * 0.13, 26, 46), used: { x: number; y: number }[] = [];
    const now = seg.kind === 'stop' ? seg.stop : -1;
    for (let i = this.stops.length - 1; i >= 0; i--) {
      const s = this.stops[i], p = project(cam, s.lat, s.lon);
      if (p.z < 0.06) continue;
      const been = i <= here && i !== now;
      if (!been && i !== now && this.tl.quick) continue;
      if (i !== now) {
        x.beginPath(); x.arc(p.x, p.y, been ? 3.5 : 3, 0, 7); x.fillStyle = been ? this.mark(i) : '#fff'; x.fill();
        if (been) { x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke(); }
      }
      if (!been || (!s.home && !s.shown.length) || used.some(u => Math.hypot(u.x - p.x, u.y - p.y) < size * 0.95)) continue;
      used.push(p);
      if (s.home) { x.save(); x.translate(p.x, p.y - 20); x.scale(size / 54, size / 54); drawHouse(x); x.restore(); continue; }
      const best = s.shown.reduce((a, b) => (b.size > a.size ? b : a)).photo, im = this.load(this.small, best, best.thumb);
      const top = p.y - size - 12;
      x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(p.x, p.y - 4); x.lineTo(p.x, top + size); x.stroke();
      this.print(im ?? null, { x: p.x - size / 2, y: top, w: size, h: size }, 1, 2.5);
    }
    if (now >= 0) {
      const s = this.stops[now], p = project(cam, s.lat, s.lon);
      x.beginPath(); x.arc(p.x, p.y, 13 + 9 * this.pulse(), 0, 7); x.fillStyle = this.mark(now) + '47'; x.fill();
      x.beginPath(); x.arc(p.x, p.y, 6.5, 0, 7); x.fillStyle = this.mark(now); x.fill(); x.lineWidth = 2.5; x.strokeStyle = '#fff'; x.stroke();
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
    const stop = this.stops[seg.stop], from = project(cam, stop.lat, stop.lon), { stage } = this.L, gap = this.L.wide ? 7 : 4, beat = this.pulse();
    for (const s of seg.spreads) {
      const u = this.time - s.t0;
      if (u < 0 || u > s.dur) continue;
      const key = `${stage.w}x${stage.h}`;
      let box = this.boxes.get(s);
      if (box?.key !== key) this.boxes.set(s, (box = { key, rects: collage(s.items.map(i => ({ aspect: i.photo.aspect, weight: WEIGHT[i.size] })), stage.w, stage.h) }));
      s.items.forEach(({ photo }, i) => {
        const c = box!.rects[i], r = { x: stage.x + c.x + gap, y: stage.y + c.y + gap, w: c.w - gap * 2, h: c.h - gap * 2 };
        // In from the pin, one after another; back into it together.
        const enter = easeCubicOut(clamp((u - s.enter[i]) / s.settle, 0, 1));
        const leave = easeCubicInOut(clamp((u - (s.dur - s.leave)) / s.leave, 0, 1));
        const k = enter * (1 - leave * 0.92), scale = (0.06 + 0.94 * k) * (1 + 0.022 * beat * k);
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

  private shrinkTo(text: string, size: number, weight: number, max: number) {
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
    if (this.shrinkTo(s.dates, 15, 450, max - 28) < 11) rows.pop();
    const sizes = rows.map(r => this.shrinkTo(r[0], r[1], r[2], max - 28));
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

  /** A line of the story, in the colour of how you travelled, unless colours stand for people. */
  private caption(s: Stop, a: number) {
    if (!s.note || a <= 0) return;
    const x = this.x, size = this.shrinkTo(s.note, clamp(Math.min(this.w, this.h) * 0.04, 18, 40), 600, this.w - 32);
    x.save();
    x.globalAlpha = a; x.font = `600 ${size}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.lineJoin = 'round';
    x.lineWidth = 6; x.strokeStyle = 'rgba(3,10,20,.85)'; x.strokeText(s.note, this.w / 2, this.h - this.bottom - 26);
    x.fillStyle = s.by === 'none' || this.many ? '#fff' : MODES[s.by].simple ?? MODES[s.by].colour; x.fillText(s.note, this.w / 2, this.h - this.bottom - 26);
    x.restore();
  }

  /** The year, ticking over in the corner, when the story covers more than one or two. */
  private year(seg: Seg, k: number) {
    const s = this.stops, a = s[0]?.span, z = s.at(-1)?.span;
    if (!a || !z || z[1] - a[0] < 2 * 365 * 86_400_000 || (seg.kind !== 'stop' && seg.kind !== 'fly')) return;
    const [from, to] = seg.kind === 'stop' ? s[seg.stop].span! : [s[seg.from].span![1], s[seg.to].span![0]];
    const x = this.x, text = String(new Date(from + (Math.max(from, to) - from) * k).getUTCFullYear()), size = clamp(this.w * 0.05, 30, 60);
    x.save();
    x.font = `800 ${size}px ${FONT}`; x.textAlign = 'left'; x.textBaseline = 'top'; x.lineJoin = 'round';
    x.lineWidth = 6; x.strokeStyle = 'rgba(8,20,40,.7)'; x.strokeText(text, 20, 18); x.fillStyle = '#fff'; x.fillText(text, 20, 18);
    x.restore();
  }

  private words(a: number, end: boolean, title = this.title) {
    if (a <= 0) return;
    const x = this.x, s = this.stops, H = this.h - this.bottom, stopsAway = s.filter(o => !o.home).length || s.length;
    const dist = s.slice(1).reduce((t, b, i) => t + (b.path ? lineKm(b.path) : angle(s[i].lat, s[i].lon, b.lat, b.lon) * EARTH_KM), 0);
    const count = s.reduce((t, b) => t + b.photos.length, 0), many = (n: number, w: string) => `${n.toLocaleString('en-AU')} ${w}${n === 1 ? '' : 's'}`;
    const sub = end ? `${many(stopsAway, 'stop')}, ${Math.round(dist).toLocaleString('en-AU')} km` : `${count ? `${many(count, 'photo')}, ` : ''}${many(count ? stopsAway : new Set(s.map(o => o.name)).size, count ? 'stop' : 'place')}`;
    x.save();
    x.globalAlpha = a; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = '#fff';
    x.shadowColor = 'rgba(3,12,28,.85)'; x.shadowBlur = 26 * this.dpr;
    const y = end ? H - 66 : title === this.title ? H * 0.52 : H - 40, big = this.shrinkTo(title, clamp(this.w * (title === this.title ? 0.075 : 0.05), 34, title === this.title ? 84 : 56), 800, this.w - 48);
    const pale = this.plain || !this.earth.ok;
    x.lineJoin = 'round'; x.lineWidth = 9; x.strokeStyle = INK;
    if (pale) x.strokeText(title, this.w / 2, y);
    x.fillText(title, this.w / 2, y);
    if (title !== this.title) { x.restore(); return; }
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
    this.vehicle(cam, this.legs[i], u - i);
  }
}
