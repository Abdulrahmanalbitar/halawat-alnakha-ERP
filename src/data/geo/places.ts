import { MAP_BOUNDS } from './region';

const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const K = MAP_BOUNDS.w / ((MAP_BOUNDS.lon1 - MAP_BOUNDS.lon0) * Math.PI / 180);
/** Same Mercator projection the region paths were generated with. */
export const project = (lon: number, lat: number): [number, number] => [((lon - MAP_BOUNDS.lon0) * Math.PI / 180) * K, (merc(MAP_BOUNDS.lat1) - merc(lat)) * K];

export interface Place { name: string; lon: number; lat: number; kind: 'capital' | 'city' | 'border' | 'hub'; country: string; dx?: number; dy?: number }
export const PLACES: Place[] = [
  { name: 'حلب', lon: 37.16, lat: 36.2, kind: 'city', country: 'SYR' },
  { name: 'حماة', lon: 36.75, lat: 35.13, kind: 'city', country: 'SYR' },
  { name: 'حمص', lon: 36.72, lat: 34.73, kind: 'city', country: 'SYR' },
  { name: 'دمشق', lon: 36.29, lat: 33.51, kind: 'capital', country: 'SYR' },
  { name: 'اللاذقية', lon: 35.78, lat: 35.52, kind: 'city', country: 'SYR' },
  { name: 'عمّان', lon: 35.93, lat: 31.95, kind: 'capital', country: 'JOR' },
  { name: 'الزرقاء', lon: 36.09, lat: 32.07, kind: 'city', country: 'JOR' },
  { name: 'بيروت', lon: 35.5, lat: 33.89, kind: 'capital', country: 'LBN' },
  { name: 'بغداد', lon: 44.37, lat: 33.31, kind: 'capital', country: 'IRQ' },
  { name: 'الرياض', lon: 46.72, lat: 24.71, kind: 'capital', country: 'SAU' },
  { name: 'القريات', lon: 37.34, lat: 31.33, kind: 'city', country: 'SAU' },
  { name: 'سكاكا', lon: 40.21, lat: 29.97, kind: 'city', country: 'SAU' },
  { name: 'حائل', lon: 41.69, lat: 27.52, kind: 'city', country: 'SAU' },
  { name: 'بريدة', lon: 43.97, lat: 26.33, kind: 'city', country: 'SAU' },
  { name: 'تبوك', lon: 36.57, lat: 28.38, kind: 'city', country: 'SAU' },
  { name: 'المدينة المنورة', lon: 39.61, lat: 24.47, kind: 'city', country: 'SAU' },
  { name: 'جدة', lon: 39.17, lat: 21.54, kind: 'city', country: 'SAU' },
  { name: 'الدمام', lon: 50.1, lat: 26.43, kind: 'city', country: 'SAU' },
  { name: 'الكويت', lon: 47.98, lat: 29.37, kind: 'capital', country: 'KWT' },
];
export const BORDERS = [
  { key: 'nasib', name: 'معبر نصيب', lon: 36.205, lat: 32.53, side: 'سوريا' },
  { key: 'jaber', name: 'معبر جابر', lon: 36.21, lat: 32.49, side: 'الأردن' },
  { key: 'omari', name: 'معبر العمري', lon: 37.0, lat: 31.54, side: 'الأردن' },
  { key: 'haditha', name: 'منفذ الحديثة', lon: 37.12, lat: 31.45, side: 'السعودية' },
];
/** Truck route Aleppo → Riyadh. Each point carries the index of the shipment stage it belongs to. */
export const ROUTE: { lon: number; lat: number; stage: number; label?: string }[] = [
  { lon: 37.25, lat: 36.27, stage: 0, label: 'الشيخ نجار' }, { lon: 37.0, lat: 35.85, stage: 1 }, { lon: 36.75, lat: 35.13, stage: 1 }, { lon: 36.72, lat: 34.73, stage: 1 },
  { lon: 36.55, lat: 34.2, stage: 1 }, { lon: 36.29, lat: 33.51, stage: 1 }, { lon: 36.2, lat: 33.0, stage: 1 }, { lon: 36.205, lat: 32.53, stage: 1, label: 'نصيب' },
  { lon: 36.205, lat: 32.53, stage: 2 }, { lon: 36.21, lat: 32.49, stage: 3, label: 'جابر' }, { lon: 36.21, lat: 32.34, stage: 4 }, { lon: 36.45, lat: 32.15, stage: 4 },
  { lon: 36.82, lat: 31.83, stage: 4, label: 'الأزرق' }, { lon: 36.95, lat: 31.65, stage: 4 }, { lon: 37.0, lat: 31.54, stage: 5, label: 'العمري' }, { lon: 37.12, lat: 31.45, stage: 6, label: 'الحديثة' },
  { lon: 37.34, lat: 31.33, stage: 7 }, { lon: 38.23, lat: 30.5, stage: 7 }, { lon: 39.2, lat: 30.2, stage: 7 }, { lon: 40.21, lat: 29.97, stage: 7 },
  { lon: 40.9, lat: 28.75, stage: 7 }, { lon: 41.69, lat: 27.52, stage: 7 }, { lon: 42.9, lat: 26.9, stage: 7 }, { lon: 43.97, lat: 26.33, stage: 7 },
  { lon: 45.3, lat: 25.6, stage: 7 }, { lon: 46.72, lat: 24.71, stage: 8, label: 'المستودع' },
];
/** Cumulative distance (km) along the route, for progress and ETA maths. */
const hav = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLon = (b.lon - a.lon) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s)) * 1.18; // road factor
};
export const ROUTE_KM: number[] = ROUTE.reduce<number[]>((acc, p, i) => { acc.push(i ? acc[i - 1] + hav(ROUTE[i - 1], p) : 0); return acc; }, []);
export const TOTAL_KM = ROUTE_KM[ROUTE_KM.length - 1];
export function pointAt(progress: number) {
  const target = progress * TOTAL_KM;
  for (let i = 1; i < ROUTE.length; i++) {
    if (ROUTE_KM[i] >= target) {
      const seg = ROUTE_KM[i] - ROUTE_KM[i - 1] || 1, t = (target - ROUTE_KM[i - 1]) / seg;
      return { lon: ROUTE[i - 1].lon + (ROUTE[i].lon - ROUTE[i - 1].lon) * t, lat: ROUTE[i - 1].lat + (ROUTE[i].lat - ROUTE[i - 1].lat) * t, idx: i };
    }
  }
  const l = ROUTE[ROUTE.length - 1];
  return { lon: l.lon, lat: l.lat, idx: ROUTE.length - 1 };
}
/** Route progress (0..1) at the start of each stage. */
export const STAGE_PROGRESS: number[] = Array.from({ length: 9 }, (_, s) => { const i = ROUTE.findIndex(p => p.stage === s); return i < 0 ? 1 : ROUTE_KM[i] / TOTAL_KM; });
