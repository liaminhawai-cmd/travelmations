export interface Rect { x: number; y: number; w: number; h: number }
export interface Item { aspect: number; weight: number }
type Tree = { leaf: number } | { row: boolean; a: Tree; b: Tree };

/** Never cut more than about a quarter off a photo. */
const MAX_CROP = 0.34;
const cache = new Map<number, Tree[]>();
/** Every way to cut a rectangle into n ordered pieces. */
function trees(n: number, from = 0): Tree[] {
  if (n === 1) return [{ leaf: from }];
  const key = n * 100 + from;
  const hit = cache.get(key);
  if (hit) return hit;
  const out: Tree[] = [];
  for (let k = 1; k < n; k++)
    for (const a of trees(k, from)) for (const b of trees(n - k, from + k)) out.push({ row: true, a, b }, { row: false, a, b });
  cache.set(key, out);
  return out;
}

/** Side by side, aspect ratios add; stacked, their inverses do. So photos fit exactly, uncropped. */
function aspectOf(t: Tree, order: number[], items: Item[]): number {
  if ('leaf' in t) return items[order[t.leaf]].aspect;
  const a = aspectOf(t.a, order, items), b = aspectOf(t.b, order, items);
  return t.row ? a + b : 1 / (1 / a + 1 / b);
}
const weightOf = (t: Tree, order: number[], items: Item[]): number =>
  'leaf' in t ? items[order[t.leaf]].weight : weightOf(t.a, order, items) + weightOf(t.b, order, items);

/** flex 0 honours the shapes exactly; flex 1 honours the weights and leaves the photos to be cropped to fit. */
function place(t: Tree, order: number[], items: Item[], r: Rect, flex: number, out: Rect[]) {
  if ('leaf' in t) { out[order[t.leaf]] = r; return; }
  const a = aspectOf(t.a, order, items), b = aspectOf(t.b, order, items);
  const wa = weightOf(t.a, order, items), wb = weightOf(t.b, order, items);
  const share = (t.row ? a : b) / (a + b) * (1 - flex) + (wa / (wa + wb)) * flex;
  if (t.row) {
    const w = r.w * share;
    place(t.a, order, items, { ...r, w }, flex, out);
    place(t.b, order, items, { ...r, x: r.x + w, w: r.w - w }, flex, out);
  } else {
    const h = r.h * share;
    place(t.a, order, items, { ...r, h }, flex, out);
    place(t.b, order, items, { ...r, y: r.y + h, h: r.h - h }, flex, out);
  }
}

/**
 * Packs photos into a W by H box: no gaps, little cropping, areas as close to the weights as the shapes allow.
 * Tries every cut for a few reading orders and keeps the best.
 */
export function collage(items: Item[], W: number, H: number): Rect[] {
  const n = items.length;
  if (!n || W <= 0 || H <= 0) return [];
  const total = items.reduce((s, i) => s + i.weight, 0);
  const base = items.map((_, i) => i);
  const orders = [base];
  for (let i = 1; i < n; i++) orders.push([...base.slice(i), ...base.slice(0, i)]);
  if (n > 2) orders.push([...base].reverse());

  if (n > 5) orders.length = 4;

  let best: Rect[] = [], bestCost = Infinity;
  for (const [o, order] of orders.entries()) for (const t of trees(n)) {
    const a = aspectOf(t, order, items);
    // Exact shapes first, then the whole block stretched towards the shape of the box.
    for (const box of [a, Math.max(a * Math.exp(-MAX_CROP), Math.min(a * Math.exp(MAX_CROP), W / H))]) {
      const w = Math.min(W, H * box), h = w / box;
      const cover = -1.6 * Math.log((w * h) / (W * H)) + (o ? 0.12 : 0);
      if (cover > bestCost) continue;
      for (const flex of [0, 0.35, 0.7]) {
        const rects: Rect[] = [];
        place(t, order, items, { x: (W - w) / 2, y: (H - h) / 2, w, h }, flex, rects);
        let off = 0, crop = 0;
        for (let i = 0; i < n; i++) {
          off += Math.log((rects[i].w * rects[i].h) / (w * h) / (items[i].weight / total)) ** 2;
          crop = Math.max(crop, Math.abs(Math.log(rects[i].w / rects[i].h / items[i].aspect)));
        }
        if (crop > MAX_CROP + 1e-9) continue;
        const cost = cover + (off / n) * 3 + crop * 0.9;
        if (cost < bestCost) { bestCost = cost; best = rects; }
      }
    }
  }
  return best;
}
