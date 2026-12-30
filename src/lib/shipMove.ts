import type { Shipment, StageKey, Truck } from '../data/types';
import type { Move } from '../data/shipOps';
import { TOWNS, originProgress, stopProgress } from '../data/geo/places';
import { fmtDateShort } from './dates';
import { STOPS, hoursAfter, hoursBetween } from './shipments';

/** A place on the road that a driver can name: a border, the open road after it, or a town. */
export interface Spot {
  id: string;
  label: string;
  leg: StageKey;
  progress: number;
  kind: 'border' | 'road' | 'town';
  country: 'سوريا' | 'الأردن' | 'السعودية';
  /** What the shipment's diary says when the truck gets there. */
  news: string;
}
const LAND: Record<StageKey, Spot['country']> = {
  loading: 'سوريا',
  nasib: 'سوريا',
  transship: 'سوريا',
  jaber: 'الأردن',
  transit: 'الأردن',
  omari: 'الأردن',
  haditha: 'السعودية',
  onroad: 'السعودية',
  warehouse: 'السعودية',
};
const WAY: Partial<Record<StageKey, { label: string; news: string }>> = {
  nasib: { label: 'معبر نصيب', news: 'وصلت الشاحنة إلى معبر نصيب' },
  transship: { label: 'ساحة المناقلة', news: 'بدأت المناقلة إلى الشاحنة الثانية في ساحة نصيب' },
  jaber: { label: 'معبر جابر', news: 'وصلت الشاحنة إلى معبر جابر' },
  transit: { label: 'خرجت من جابر', news: 'خرجت الشاحنة من معبر جابر لعبور الأردن' },
  omari: { label: 'معبر العمري', news: 'وصلت الشاحنة إلى معبر العمري' },
  haditha: { label: 'منفذ الحديثة', news: 'وصلت الشاحنة إلى منفذ الحديثة' },
  onroad: { label: 'خرجت من الحديثة', news: 'خرجت الشاحنة من منفذ الحديثة إلى المستودع' },
};
/** The name of a border on the way, such as «منفذ الحديثة». */
export const borderName = (key: StageKey) => WAY[key]?.label ?? 'المعبر';
/** Where the trip began on the drawn route. */
const startOf = (s: Shipment) => originProgress(s.stages[0].place);
/** Every place between the factory and the warehouse that lies on the way of this shipment, in the order the truck passes them. */
export function spots(s: Shipment): Spot[] {
  const from = startOf(s),
    stops = s.stages.flatMap(({ key }): Spot[] => {
      const w = WAY[key];
      return w
        ? [
            {
              ...w,
              id: key,
              leg: key,
              // The next leg is drawn from القريات on, and a truck that just left the border is not there yet
              progress: key === 'onroad' ? (stopProgress('haditha') + stopProgress(key)) / 2 : stopProgress(key),
              kind: STOPS[key].status === 'in_transit' ? 'road' : 'border',
              country: LAND[key],
            },
          ]
        : [];
    }),
    towns = TOWNS.filter(t => t.leg !== 'loading' || t.progress > from + 0.01).map((t): Spot => ({
      id: t.name,
      label: t.name,
      leg: t.leg,
      progress: t.progress,
      kind: 'town',
      country: LAND[t.leg],
      news: `الشاحنة في ${t.name}`,
    })),
    leg = (x: Spot) => s.stages.findIndex(y => y.key === x.leg);
  return [...stops, ...towns].sort((a, b) => leg(a) - leg(b) || a.progress - b.progress);
}
/** The next place where the truck is expected, for the form to start with. */
export const nextSpot = (s: Shipment) => {
  const list = spots(s);
  return (
    list.find(x => x.kind === 'border' && s.stages.findIndex(y => y.key === x.leg) > s.cur) ?? list.find(x => x.id === 'onroad')
  );
};

export interface MoveForm {
  /** Empty when the truck is where it was and only something else changed. */
  spot: string;
  date: string;
  time: string;
  held: boolean;
  eta: string;
  etaTime: string;
  note: string;
}
/** Hours of the plan that are left from a place to the warehouse. */
const hoursLeft = (s: Shipment, x: Spot) => {
  const i = s.stages.findIndex(y => y.key === x.leg),
    [a, b] = [s.stages[i], s.stages[i + 1]],
    whole = hoursBetween(a.planned, b.planned),
    [p, q] = [x.leg === 'loading' ? startOf(s) : stopProgress(a.key), stopProgress(b.key)],
    part = x.kind === 'town' && q > p ? (x.progress - p) / (q - p) : 0;
  return hoursBetween(b.planned, s.stages.at(-1)!.planned) + whole * (1 - Math.max(0, Math.min(1, part)));
};
/** When the truck gets to the warehouse if the rest of the trip takes as long as planned. */
export const newArrival = (s: Shipment, x: Spot, at: string) => hoursAfter(at, hoursLeft(s, x));

/** Turns what the driver said on the phone into the change of the shipment and the line in its diary. */
export function toMove(s: Shipment, f: MoveForm): Move {
  const x = spots(s).find(y => y.id === f.spot),
    at = `${f.date}T${f.time}`,
    here = s.stages[s.cur].key,
    held = f.held && s.status !== 'customs',
    freed = !f.held && s.status === 'customs' && !x,
    eta = `${f.eta}T${f.etaTime}`,
    late = hoursBetween(`${s.eta}T${s.etaTime}`, eta),
    leg = x?.leg ?? here,
    status = f.held ? 'customs' : x || freed ? (leg === 'loading' ? 'in_transit' : STOPS[leg].status) : undefined;
  return {
    id: s.id,
    // The first news from a town also tells that the stop before it was passed
    stop:
      x && (x.kind !== 'town' || x.leg !== here) ? { key: x.leg, at: x.leg === 'loading' ? s.stages[0].actual! : at } : undefined,
    status,
    progress: x && +x.progress.toFixed(3),
    eta: late ? f.eta : undefined,
    etaTime: late ? f.etaTime : undefined,
    event: {
      time: at,
      text: [
        x?.news,
        held && `الشاحنة محتجزة في ${borderName(leg)}`,
        freed && `انتهى الاحتجاز في ${borderName(here)}`,
        late && `الوصول المتوقع ${fmtDateShort(f.eta)} ${f.etaTime}`,
        f.note.trim(),
      ]
        .filter(Boolean)
        .join('، '),
      kind: held ? 'bad' : late > 0 ? 'warn' : x || freed ? 'ok' : 'info',
    },
  };
}
/** Anything to write down. */
export const saysSomething = (s: Shipment, f: MoveForm) => {
  const m = toMove(s, f);
  return !!(m.stop || m.status || m.eta || m.progress !== undefined || f.note.trim());
};
/** A new driver or plate, when they become known on the way. */
export const truckMove = (s: Shipment, truckSy: Truck | undefined, truckSa: Truck, at: string): Move => ({
  id: s.id,
  truckSy,
  truckSa,
  event: {
    time: at,
    text: `بيانات الشاحنة: ${[truckSa.driver, truckSa.plate].filter(Boolean).join('، ') || 'عُدّلت'}`,
    kind: 'info',
  },
});
