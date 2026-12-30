// Finds the beat in a song, the way DJ software does: where new sound starts, how regularly, then the best chain of beats.

export interface Beat {
  /** Seconds from the start. */
  t: number;
  /** First beat of a bar. */
  bar: boolean;
  /** Only keeping count, with no song playing. */
  quiet?: boolean;
  /** Loudness around here, 0 to 1 within the song. */
  energy: number;
  /** How much the song lifts here: high at a drop or a chorus. */
  lift: number;
}
/** Which songs play, in order, and where in that order it goes back to at the end. Null: it stops. */
export interface Plan { order: number[]; back: number | null }
export interface Analysis { duration: number; bpm: number; beats: Beat[] }

const N = 1024, HOP = 256, BANDS = 24;

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
      }
    }
  }
}

/** How much new sound arrives in each frame, overall and in the bass, plus loudness. */
function onsets(x: Float32Array, rate: number) {
  const frames = Math.max(1, Math.floor((x.length - N) / HOP) + 1);
  const all = new Float32Array(frames), bass = new Float32Array(frames), loud = new Float32Array(frames);
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const top = Math.min(rate / 2, 8000), edge = Array.from({ length: BANDS + 1 }, (_, b) => Math.max(b + 1, Math.round(((40 * (top / 40) ** (b / BANDS)) * N) / rate)));
  const re = new Float32Array(N), im = new Float32Array(N);
  let last = new Float32Array(BANDS), now = new Float32Array(BANDS);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = 0; i < N; i++) { const v = x[f * HOP + i] || 0; sum += v * v; re[i] = v * win[i]; im[i] = 0; }
    loud[f] = Math.sqrt(sum / N);
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = edge[b]; k < Math.max(edge[b] + 1, edge[b + 1]); k++) e += Math.hypot(re[k], im[k]);
      now[b] = Math.log1p(8 * e);
      const up = f ? Math.max(0, now[b] - last[b]) : 0;
      all[f] += up;
      if (b < 7) bass[f] += up;
    }
    [last, now] = [now, last];
  }
  return { all, bass, loud };
}

/** Takes away the slow drift and evens out the scale, so quiet and loud songs look alike. */
function sharpen(v: Float32Array, half: number) {
  const out = new Float32Array(v.length), sums = new Float64Array(v.length + 1);
  for (let i = 0; i < v.length; i++) sums[i + 1] = sums[i] + v[i];
  let sq = 0;
  for (let i = 0; i < v.length; i++) {
    const a = Math.max(0, i - half), b = Math.min(v.length, i + half + 1);
    out[i] = Math.max(0, v[i] - (sums[b] - sums[a]) / (b - a));
    sq += out[i] * out[i];
  }
  const k = 1 / (Math.sqrt(sq / v.length) || 1);
  for (let i = 0; i < v.length; i++) out[i] *= k;
  return out;
}

/** Frames per beat: the lag at which the song best matches itself, leaning towards tempos people tap at. */
function period(env: Float32Array, fps: number) {
  const lo = Math.floor((60 / 200) * fps), hi = Math.ceil((60 / 55) * fps), r = new Float64Array(hi * 2 + 2);
  for (let l = lo - 1; l < r.length; l++) { let s = 0; for (let i = l; i < env.length; i++) s += env[i] * env[i - l]; r[l] = s / Math.max(1, env.length - l); }
  let best = Math.round(fps / 2), top = -1;
  for (let l = lo; l <= hi; l++) {
    const octaves = Math.log2((60 * fps) / l / 118);
    const s = (r[l] + 0.5 * Math.max(r[2 * l], r[2 * l - 1], r[2 * l + 1])) * Math.exp(-0.5 * (octaves / 0.75) ** 2);
    if (s > top) { top = s; best = l; }
  }
  const [a, b, c] = [r[best - 1], r[best], r[best + 1]], d = a - 2 * b + c;
  return best + (d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0);
}

export function analyse(x: Float32Array, rate: number): Analysis {
  const duration = x.length / rate, fps = rate / HOP;
  const { all, bass, loud } = onsets(x, rate), env = sharpen(all, Math.round(fps * 0.4)), low = sharpen(bass, Math.round(fps * 0.4));
  const P = period(env, fps), n = env.length;

  // Best chain of beats: each wants to sit on an onset, one period after the one before.
  const score = new Float64Array(n), back = new Int32Array(n).fill(-1);
  const from = Math.round(P * 0.5), to = Math.round(P * 2);
  const cost = Float64Array.from({ length: to + 1 }, (_, d) => (d ? -90 * Math.log(d / P) ** 2 : 0));
  for (let i = 0; i < n; i++) {
    let best = 0, at = -1;
    for (let d = from; d <= to && d <= i; d++) { const s = score[i - d] + cost[d]; if (s > best) { best = s; at = i - d; } }
    score[i] = env[i] + best; back[i] = at;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - to); i < n; i++) if (score[i] > score[end]) end = i;
  const marks: number[] = [];
  for (let i = end; i >= 0; i = back[i]) marks.push(i);
  marks.reverse();
  // The window sees an onset a little before its middle reaches it.
  const at = (f: number) => (f * HOP + N * 0.62) / rate, step = P / fps;
  let times = marks.map(at);
  while (times[0] > step * 1.02) times.unshift(times[0] - step);
  while (times.at(-1)! < duration - step * 1.02) times.push(times.at(-1)! + step);
  times = times.filter(t => t >= 0 && t < duration);

  // Bars of four: the beat the bass leans on starts them.
  const near = (t: number, v: Float32Array) => { const f = Math.round((t * rate - N * 0.62) / HOP); let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, v[f + k] || 0); return m; };
  const lean = [0, 0, 0, 0];
  times.forEach((t, i) => { lean[i % 4] += near(t, low) + 0.3 * near(t, env); });
  const one = lean.indexOf(Math.max(...lean));

  const level = times.map((t, i) => {
    const a = Math.floor(t * fps), b = Math.max(a + 1, Math.floor((times[i + 1] ?? duration) * fps));
    let s = 0; for (let f = a; f < b; f++) s += loud[Math.min(n - 1, f)];
    return s / (b - a);
  });
  const sorted = [...level].sort((a, b) => a - b), q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))] ?? 0, base = q(0.05), range = Math.max(1e-6, q(0.95) - base);
  const mean = (a: number, b: number) => { const s = level.slice(Math.max(0, a), b); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : 0; };
  const beats = times.map((t, i) => ({
    t: +t.toFixed(3), bar: (i - one + 4) % 4 === 0,
    energy: +Math.max(0, Math.min(1, (mean(i - 1, i + 3) - base) / range)).toFixed(2),
    // The opening is not a drop: there has to be something before it to rise from.
    lift: i < 8 ? 0 : +Math.max(0, Math.min(1, (mean(i, i + 8) - mean(i - 8, i)) / range)).toFixed(2),
  }));
  return { duration, bpm: Math.round((60 / step) * 10) / 10, beats };
}

/** Count twice as fast or half as fast, for when the tempo found is not the one you would tap. */
export function atFeel(a: Analysis, feel: 0.5 | 1 | 2): Beat[] {
  if (feel === 2) return a.beats.flatMap((b, i) => { const n = a.beats[i + 1]; const bar = b.bar || a.beats[i - 2]?.bar === true; return n ? [{ ...b, bar }, { ...b, t: (b.t + n.t) / 2, bar: false, lift: 0 }] : [{ ...b, bar }]; });
  if (feel === 0.5) { const one = Math.max(0, a.beats.findIndex(b => b.bar)) % 2; let k = 0; return a.beats.filter((_, i) => i % 2 === one).map(b => ({ ...b, bar: k++ % 4 === 0 })); }
  return a.beats;
}

/** A playlist as one run of beats. */
export interface Score { length: number; beats: Beat[]; /** Seconds it goes back to at the end, 0 if not given. Null: it stops. */ back?: number | null }
/** Where in the songs a time falls, once going round is taken out. Null when they have finished. */
export function inSongs({ length, back = 0 }: Pick<Score, 'length' | 'back'>, t: number): number | null {
  return t < length ? t : back === null ? null : back + ((t - back) % Math.max(0.01, length - back));
}
export function join(parts: { duration: number; beats: Beat[] }[]): Score {
  let length = 0;
  const beats: Beat[] = [];
  for (const p of parts) { for (const b of p.beats) beats.push({ ...b, t: b.t + length }); length += p.duration; }
  return { length, beats };
}
