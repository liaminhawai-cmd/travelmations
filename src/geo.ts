export const RAD = Math.PI / 180;
export const EARTH_KM = 6371;
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Great-circle angle in radians. */
export function angle(aLat: number, aLon: number, bLat: number, bLon: number) {
  const s1 = Math.sin(((bLat - aLat) * RAD) / 2);
  const s2 = Math.sin(((bLon - aLon) * RAD) / 2);
  return 2 * Math.asin(Math.min(1, Math.sqrt(s1 * s1 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * s2 * s2)));
}
type LL = { lat: number; lon: number };
export const km = (a: LL, b: LL) => angle(a.lat, a.lon, b.lat, b.lon) * EARTH_KM;

/** Mean position on the sphere, safe across the date line. */
export function centre(points: LL[]): LL {
  let x = 0, y = 0, z = 0;
  for (const p of points) {
    const c = Math.cos(p.lat * RAD);
    x += c * Math.cos(p.lon * RAD);
    y += c * Math.sin(p.lon * RAD);
    z += Math.sin(p.lat * RAD);
  }
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD };
}
