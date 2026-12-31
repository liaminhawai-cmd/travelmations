// The satellite globe: one shader that turns each pixel back into a latitude and longitude.
// NASA Blue Marble throughout: a 4096-wide map for the whole sphere, plus a sharper patch around each stop.

import { SoftEarth, pixels, type Near, type Pixels } from './softearth';

export interface Camera { lat: number; lon: number; /** Globe radius and centre, CSS px. */ R: number; cx: number; cy: number; /** 0 a globe, 1 a flat map, or on the way between. */ flat?: number }

const TILES = 16, TILE = 1024, SPAN = 3;
const RAD = Math.PI / 180;
export const mercX = (lon: number) => lon / 360 + 0.5;
export const mercY = (lat: number) => (1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, lat)) * RAD)) / Math.PI) / 2;

const corner = (lat: number, lon: number) => [Math.round(mercX(lon) * TILES - SPAN / 2), Math.max(0, Math.min(TILES - SPAN, Math.round(mercY(lat) * TILES - SPAN / 2)))];
/** Names of the close-up tiles a stop needs. */
export function tilesFor(lat: number, lon: number): string[] {
  const [x, y] = corner(lat, lon);
  return Array.from({ length: SPAN * SPAN }, (_, i) => `${y + Math.floor(i / SPAN)}-${(x + (i % SPAN) + TILES) % TILES}`);
}

const VERT = `#version 300 es
in vec2 p; void main(){gl_Position=vec4(p,0.,1.);}`;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 size, centre; uniform float R, flat_; uniform vec2 view;
uniform sampler2D world, near0, near1; uniform vec3 box0, box1; uniform vec2 mixN;
out vec4 o;
const float PI=3.14159265359;
vec3 patchOf(sampler2D s, vec3 box, float k, float lon, float lat, vec3 base){
  if(k<=0.||abs(lat)>1.48) return base;
  vec2 m=vec2(lon/(2.*PI)+.5,(1.-log(tan(lat)+1./cos(lat))/PI)/2.);
  vec2 u=vec2(fract(m.x-box.x),m.y-box.y)/box.z;
  if(u.x>1.||u.y<0.||u.y>1.) return base;
  vec2 e=min(u,1.-u);
  return mix(base,texture(s,u).rgb,k*smoothstep(0.,.12,min(e.x,e.y)));
}
// Undoes (1-a)*c*sin(t)+a*t, which only ever goes up between the edges.
float undo(float v, float c, float a, float hi){
  float lo=-hi, t=0.;
  for(int i=0;i<9;i++){ t=(lo+hi)*.5; if((1.-a)*c*sin(t)+a*t<v) lo=t; else hi=t; }
  t=(lo+hi)*.5;
  for(int i=0;i<3;i++) t=clamp(t-((1.-a)*c*sin(t)+a*t-v)/max(.02,(1.-a)*c*cos(t)+a),lo,hi);
  return t;
}
void main(){
  vec2 q=(vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-centre)/R; q.y=-q.y;
  float r=length(q), px=1.5/R;
  vec3 sky=mix(vec3(.030,.075,.165),vec3(.085,.235,.42),smoothstep(1.,.0,gl_FragCoord.y/size.y));
  float h=max(0.,r-1.);
  float a=flat_; vec3 halo=(1.-a)*vec3(.42,.72,1.)*(.62*exp(-h*22.)+.22*exp(-h*5.))*(.72+.4*dot(normalize(q+1e-5),normalize(vec2(-.5,.8))));
  vec3 col=sky+halo;
  float z=0., in_=0.;
  if(a>.001){
    float top=(1.-a)+a*PI*.5;
    if(abs(q.y)<top){
      float f=undo(q.y,1.,a,PI*.5), cf=max(1e-5,cos(f)), e=a/max(1e-6,(1.-a)*cf), m=e>=1.?PI:acos(-e), wide=(1.-a)*cf*sin(m)+a*m;
      if(abs(q.x)<wide){ float l=undo(q.x,cf,a,m); q=vec2(cf*sin(l),sin(f)); z=cf*cos(l); in_=1.; }
    }
  } else if(r<1.){ z=sqrt(1.-r*r); in_=1.; }
  if(in_>0.){
    float c=cos(view.y), s=sin(view.y);
    float y=q.y*c+z*s, zz=z*c-q.y*s;
    float lat=asin(clamp(y,-1.,1.)), lon=view.x+atan(q.x,zz);
    lon=mod(lon+PI,2.*PI)-PI;
    vec3 g=textureLod(world,vec2(lon/(2.*PI)+.5,.5-lat/PI),0.).rgb;
    g=patchOf(near0,box0,mixN.x,lon,lat,g);
    g=patchOf(near1,box1,mixN.y,lon,lat,g);
    g=pow(g,vec3(.80))*1.10;
    float l=max(0.,dot(vec3(q,z),normalize(vec3(-.45,.5,.95))));
    g*=mix(.38+.74*l,.98,a);
    g+=(1.-a)*vec3(.35,.62,.95)*pow(1.-max(z,0.),3.)*.75;
    col=a>.001?g:mix(g,col,smoothstep(1.-px,1.,r));
  }
  o=vec4(col,1.);
}`;

interface Patch { tex: WebGLTexture | null; pix?: Pixels; x: number; y: number; ready: number }

export class Earth {
  private gl: WebGL2RenderingContext | null = null;
  /** Doing it without the graphics card. */
  soft = false;
  private hand: SoftEarth | null = null;
  private over = false; private tries = 0; private timer = 0;
  /** Older graphics may manage the globe but not laying it out flat. */
  canFlat = true;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private world: WebGLTexture | null = null;
  private patches = new Map<string, Patch>();
  private tiles = new Map<string, Promise<ImageBitmap | null>>();
  ok = false;
  /** Image loads still on their way: an export waits for these before it takes a frame. */
  readonly pending = new Set<Promise<unknown>>();
  /** Where the imagery comes from. The exported page swaps in its own copies. */
  static source = (name: string): Promise<Blob> => fetch(`./earth/${name}.jpg`).then(r => (r.ok ? r.blob() : Promise.reject(new Error(name))));

  constructor(public canvas: HTMLCanvasElement, private changed: () => void, private fade = true) { this.start(); }

  /** Graphics cards drop their work when they run short or the device sleeps. Starts afresh, a few times over. */
  private revive() {
    if (this.over) return;
    // A couple of goes at the graphics card is plenty. After that it is done without.
    if (++this.tries > 2 && !this.soft) this.soft = true;
    const wait = [0, 300, 1000, 300, 1500, 5000, 15000][this.tries];
    if (wait === undefined) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.canvas = document.createElement('canvas'); this.start(); }, wait);
  }
  /** Has another go now, if it is not running. */
  again() { if (!this.ok && !this.over) { this.tries = this.soft ? 2 : 0; this.revive(); } }

  private start() {
    const canvas = this.canvas;
    this.patches.clear(); this.world = null; this.ok = false;
    if (this.soft) { this.byHand(canvas); return; }
    // The fast card on a computer with two is not always there to be had.
    const gl = (this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, ...(this.tries ? {} : { powerPreference: 'high-performance' as const }) }));
    if (!gl) { this.soft = true; this.start(); return; }
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const build = (code: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s; console.warn(gl.getShaderInfoLog(s)); return null; };
      let s = build(src);
      if (!s && src === FRAG && !gl.isContextLost()) { this.canFlat = false; s = build(FRAG.replace(/  if\(a>\.001\)\{\n[\s\S]*?\n  \} else if/, '  if')); }
      if (!s) { this.revive(); return; }
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); this.revive(); return; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['size', 'centre', 'R', 'flat_', 'view', 'world', 'near0', 'near1', 'box0', 'box1', 'mixN']) this.u[n] = gl.getUniformLocation(prog, n);
    canvas.addEventListener('webglcontextlost', () => { if (canvas !== this.canvas || this.over) return; this.ok = false; this.patches.clear(); this.changed(); this.revive(); });
    this.fetchImage('world').then(b => {
      if (canvas !== this.canvas || gl.isContextLost()) { b?.close(); return; }
      if (!b) { this.revive(); return; }
      this.world = this.texture(b); b.close(); this.ok = true; this.changed();
      // Running well for a while earns a fresh set of tries.
      setTimeout(() => { if (this.ok && canvas === this.canvas) this.tries = 0; }, 20000);
    });
  }

  private byHand(canvas: HTMLCanvasElement) {
    this.gl = null; this.canFlat = false;
    this.fetchImage('world').then(b => {
      if (canvas !== this.canvas) { b?.close(); return; }
      if (!b) { this.revive(); return; }
      this.hand = new SoftEarth(canvas, pixels(b, b.width, b.height)); b.close(); this.ok = true; this.changed();
    });
  }

  private track<T>(p: Promise<T>) { this.pending.add(p); p.finally(() => this.pending.delete(p)); return p; }
  private fetchImage(name: string): Promise<ImageBitmap | null> {
    return this.track(Earth.source(name).then(b => createImageBitmap(b)).catch(() => null));
  }
  private texture(src: TexImageSource) {
    const gl = this.gl!, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, src);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  /** Fetches the sharper ground around a stop. Call ahead of arrival; keeps the last few. */
  prepare(lat: number, lon: number): string {
    const [x, y] = corner(lat, lon);
    const key = `${x},${y}`;
    if ((this.gl || this.soft) && !this.patches.has(key)) {
      const p: Patch = { tex: null, x, y, ready: 0 };
      this.patches.set(key, p);
      this.track(this.build(p, key).catch(() => { setTimeout(() => { if (this.patches.get(key) === p) this.patches.delete(key); }, 4000); }));
      while (this.patches.size > 4) {
        const [old, q] = this.patches.entries().next().value!;
        if (q.tex) this.gl?.deleteTexture(q.tex);
        this.patches.delete(old);
      }
    }
    return key;
  }
  private async build(p: Patch, key: string) {
    const size = this.soft ? SPAN * 512 : Math.min(SPAN * (this.fade && matchMedia('(max-width: 820px)').matches ? 683 : TILE), this.gl!.getParameter(this.gl!.MAX_TEXTURE_SIZE)), step = size / SPAN;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d')!;
    await Promise.all(Array.from({ length: SPAN * SPAN }, async (_, i) => {
      const cx = i % SPAN, cy = Math.floor(i / SPAN), name = `${p.y + cy}-${(p.x + cx + TILES) % TILES}`;
      if (!this.tiles.has(name)) this.tiles.set(name, this.fetchImage(name));
      const b = await this.tiles.get(name);
      if (!b) this.tiles.delete(name);
      if (!b) throw new Error('tile ' + name);
      x.drawImage(b, cx * step, cy * step, step, step);
    }));
    // Keep a dozen or so decoded tiles: neighbouring stops share them.
    while (this.tiles.size > 18) { const [k, b] = this.tiles.entries().next().value!; b.then(b => setTimeout(() => b?.close(), 4000)); this.tiles.delete(k); }
    // Moved on before it was ready. Handing it to the graphics card now would leave it there for good.
    if (this.patches.get(key) !== p) return;
    if (this.soft) p.pix = pixels(c, size, size); else p.tex = this.texture(c);
    p.ready = performance.now();
    this.changed();
  }

  dispose() { this.over = true; clearTimeout(this.timer); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); }

  /** True while a patch is still fading in, so the caller keeps drawing. */
  render(cam: Camera, w: number, h: number, dpr: number, near: string[]): boolean {
    const gl = this.gl;
    if (this.hand && this.ok) {
      let fading = false;
      const now = performance.now(), on = near.flatMap((k): Near[] => {
        const p = this.patches.get(k);
        if (!p?.pix) return [];
        const mix = this.fade ? Math.min(1, (now - p.ready) / 500) : 1;
        if (mix < 1) fading = true;
        return [{ pix: p.pix, box: [(((p.x % TILES) + TILES) % TILES) / TILES, p.y / TILES, SPAN / TILES], mix }];
      });
      return this.hand.render(cam, w, h, dpr, on, !this.fade) || fading;
    }
    if (!gl || !this.ok) return false;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const u = this.u;
    gl.uniform2f(u.size, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.centre, cam.cx * dpr, cam.cy * dpr);
    gl.uniform1f(u.R, cam.R * dpr); gl.uniform1f(u.flat_, cam.flat ?? 0);
    gl.uniform2f(u.view, cam.lon * RAD, cam.lat * RAD);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.world); gl.uniform1i(u.world, 0);
    const mix = [0, 0];
    let fading = false;
    for (let i = 0; i < 2; i++) {
      const p = near[i] ? this.patches.get(near[i]) : undefined;
      gl.uniform1i(u['near' + i], i + 1);
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, p?.tex ?? this.world);
      if (!p?.ready) continue;
      mix[i] = !this.fade ? 1 : Math.min(1, (performance.now() - p.ready) / 500);
      if (mix[i] < 1) fading = true;
      gl.uniform3f(u['box' + i], ((p.x % TILES) + TILES) % TILES / TILES, p.y / TILES, SPAN / TILES);
    }
    gl.uniform2f(u.mixN, mix[0], mix[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return fading;
  }
}
