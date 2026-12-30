export type Quality = 'small' | 'standard' | 'large' | 'uhd';
export const SOUND_RATE = 160_000;
export type Shape = 'wide' | 'tall' | 'square';
/** Short side in pixels, bits per second, and a ceiling in MB that a long trip is squeezed to fit. */
export const QUALITY: Record<Quality, { label: string; lines: number; rate: number; cap: number }> = {
  small: { label: 'Small, 720p', lines: 720, rate: 1.6e6, cap: 30 },
  standard: { label: 'Standard, 1080p', lines: 1080, rate: 4e6, cap: 90 },
  large: { label: 'Large, 1440p', lines: 1440, rate: 8e6, cap: 180 },
  uhd: { label: '4K, 2160p', lines: 2160, rate: 18e6, cap: 450 },
};
const SHAPE: Record<Shape, [number, number]> = { wide: [16, 9], tall: [9, 16], square: [1, 1] };
/** Bitrate follows running time, never the number of photos, so 20,000 photos cost no more than 200. */
export function plan(seconds: number, q: Quality, sound = false) {
  const { rate, cap } = QUALITY[q], bitrate = Math.round(Math.min(rate, (cap * 8e6) / Math.max(1, seconds)));
  return { bitrate, mb: ((bitrate + (sound ? SOUND_RATE : 0)) * seconds) / 8e6 };
}
export function frameSize(q: Quality, s: Shape) {
  const [a, b] = SHAPE[s], k = QUALITY[q].lines / Math.min(a, b), even = (n: number) => Math.round(n / 2) * 2;
  return { width: even(a * k), height: even(b * k) };
}
