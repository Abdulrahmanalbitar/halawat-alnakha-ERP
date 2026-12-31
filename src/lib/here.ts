import type { Spot } from '../data/types';

const WAIT = 7000,
  /** Long enough to read the browser's question and answer it. */
  ASKED = 30000;
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** What this phone answers when it is asked for its place: `ask` puts the question to the person first. */
export type Leave = 'yes' | 'no' | 'ask';
export async function placeLeave(): Promise<Leave> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'no';
  try {
    const { state } = await navigator.permissions.query({ name: 'geolocation' });
    return state === 'granted' ? 'yes' : state === 'denied' ? 'no' : 'ask';
  } catch {
    return 'ask';
  }
}
/** Where the phone is at this moment, asked once. Nothing when the person says no, or when it takes too long: the work goes on. */
export async function hereNow(): Promise<Spot | undefined> {
  const leave = await placeLeave();
  if (leave === 'no') return;
  const wait = leave === 'ask' ? ASKED : WAIT;
  return new Promise(done => {
    const late = setTimeout(() => done(undefined), wait),
      say = (s?: Spot) => {
        clearTimeout(late);
        done(s);
      };
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => say({ lat: round(c.latitude), lon: round(c.longitude), m: Math.min(1e6, Math.round(c.accuracy)) }),
      () => say(),
      { enableHighAccuracy: true, timeout: WAIT, maximumAge: 20000 },
    );
  });
}
