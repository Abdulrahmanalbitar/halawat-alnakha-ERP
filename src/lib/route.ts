/** Visit-route helpers for the reps' map. Distances are straight-line with a road factor (no routing service in the demo). */
export interface GeoPt {
  lat: number;
  lon: number;
}
/** How much longer the road is than the straight line. */
export const ROAD = 1.32;
export const km = (a: GeoPt, b: GeoPt) => {
  const dLat = (b.lat - a.lat) * 111.2,
    dLon = (b.lon - a.lon) * 111.2 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dLat, dLon) * ROAD;
};
export const routeKm = (start: GeoPt, stops: GeoPt[]) => stops.reduce((s, p, i) => s + km(i ? stops[i - 1] : start, p), 0);
/** Nearest-neighbour order improved with 2-opt swaps: small daily routes reach the best order almost always. */
export function bestOrder<T extends GeoPt>(start: GeoPt, stops: T[]): T[] {
  const left = [...stops],
    out: T[] = [];
  let cur: GeoPt = start;
  while (left.length) {
    left.sort((a, b) => km(cur, a) - km(cur, b));
    const n = left.shift()!;
    out.push(n);
    cur = n;
  }
  for (let pass = 0, better = true; better && pass < 20; pass++) {
    better = false;
    for (let i = 0; i < out.length - 1; i++)
      for (let j = i + 1; j < out.length; j++) {
        const t = [...out.slice(0, i), ...out.slice(i, j + 1).reverse(), ...out.slice(j + 1)];
        if (routeKm(start, t) + 0.01 < routeKm(start, out)) {
          out.splice(0, out.length, ...t);
          better = true;
        }
      }
  }
  return routeKm(start, out) <= routeKm(start, stops) ? out : [...stops];
}
