import type {
  CostLine,
  DB,
  Pallet,
  Product,
  ShipDoc,
  ShipEvent,
  Shipment,
  ShipStage,
  StageKey,
  Supplier,
  Truck,
} from '../data/types';
import { STOP_KEYS, TOWNS, originProgress } from '../data/geo/places';
import { arCartons, arCount, arDays, arItemsAlone } from './ar';
import { TODAY, diffDays, fmtDate, fmtDateShort, iso } from './dates';
import { num } from './format';
import { pad, r2, sumBy } from './num';
import { isHeld, memo, supplierMap } from './selectors';

// ---------- the trip ----------
interface Stop {
  short: string;
  label: string;
  place: string;
  /** Hours after loading on an easy trip. Only the share of the whole trip counts: the days come from the person. */
  h: number;
  status: Shipment['status'];
}
/** Every stop between the factory and the warehouse, and what a truck that stands there is doing. */
export const STOPS: Record<StageKey, Stop> = {
  loading: { short: 'المصنع', label: 'التحميل في المصنع', place: 'حلب - المدينة الصناعية', h: 0, status: 'loading' },
  nasib: { short: 'نصيب', label: 'الوصول إلى معبر نصيب', place: 'الحدود السورية', h: 9, status: 'at_border' },
  transship: { short: 'المناقلة', label: 'المناقلة في ساحة نصيب', place: 'ساحة نصيب', h: 15, status: 'at_border' },
  jaber: { short: 'جابر', label: 'معبر جابر', place: 'الجمارك الأردنية', h: 19, status: 'at_border' },
  transit: { short: 'الأردن', label: 'عبور الأردن', place: 'المفرق ← الأزرق', h: 24, status: 'in_transit' },
  omari: { short: 'العمري', label: 'معبر العمري', place: 'الخروج من الأردن', h: 30, status: 'at_border' },
  haditha: { short: 'الحديثة', label: 'منفذ الحديثة', place: 'الجمارك السعودية', h: 34, status: 'at_border' },
  onroad: { short: 'الطريق', label: 'الطريق إلى الرياض', place: 'القريات ← حائل ← القصيم', h: 46, status: 'in_transit' },
  warehouse: {
    short: 'الرياض',
    label: 'الاستلام في المستودع',
    place: 'الرياض - المنطقة الصناعية الثانية',
    h: 72,
    status: 'delivered',
  },
};
const stamp = (t: number) => {
  const d = new Date(t);
  return `${iso(d)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
};
const HALF_HOUR = 1800000;
/** Hours from one moment to a later one, both written as 2027-01-14T10:30. */
export const hoursBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 3600000;
/** A moment some hours after another, on the nearest half hour. */
export const hoursAfter = (at: string, hours: number) =>
  stamp(Math.round((new Date(at).getTime() + hours * 3600000) / HALF_HOUR) * HALF_HOUR);
/** The present moment, written the same way. */
export const rightNow = () => stamp(Date.now());

/** The stops of one trip with the time each one is planned for, spread between the day it leaves and the day it should arrive. */
export function planStages(x: {
  from: string;
  to: string;
  origin: string;
  city: string;
  warehouse: string;
  transship: boolean;
}): ShipStage[] {
  const hours = hoursBetween(x.from, x.to);
  return STOP_KEYS.filter(k => x.transship || k !== 'transship').map(key => {
    const s = STOPS[key];
    return {
      key,
      label: key === 'onroad' ? `الطريق إلى ${x.city}` : s.label,
      place: key === 'loading' ? x.origin : key === 'warehouse' ? `${x.city} - ${x.warehouse}` : s.place,
      planned: key === 'warehouse' ? x.to : hoursAfter(x.from, (hours * s.h) / STOPS.warehouse.h),
    };
  });
}
/** The word for a stop on a narrow line. The last one is the city of the warehouse. */
export const stopName = (s: Shipment, i: number) =>
  s.stages[i].key === 'warehouse' ? s.stages[i].place.split(' - ')[0] : STOPS[s.stages[i].key].short;
/** Where the goods go. */
export const destination = (s: Shipment) => stopName(s, s.stages.length - 1);
export const stageAt = (s: Shipment, key: StageKey) => s.stages.find(x => x.key === key);
/** When the truck was at a stop, or should be there, counted back from the arrival that is expected now. */
export function expectedAt(s: Shipment, key: StageKey) {
  const x = stageAt(s, key)!;
  return x.actual ?? hoursAfter(`${s.eta}T${s.etaTime}`, -hoursBetween(x.planned, s.stages.at(-1)!.planned));
}
/** The part of its own way that a truck has behind it, from 0 to 1: a trip from Damascus does not begin in Aleppo. */
export function travelled(s: Shipment) {
  const from = originProgress(s.stages[0].place);
  return s.status === 'delivered' ? 1 : Math.max(0, (s.progress - from) / (1 - from));
}
/** Has not left the factory yet, so its load can still change. */
export const isLoading = (s: Shipment) => s.status === 'planned' || s.status === 'loading';
/** Past its day, and not because a border holds it. */
export const isLate = (s: Shipment) => s.status !== 'delivered' && !isHeld(s) && s.eta < TODAY;
/** Where the truck is, as far as anyone wrote it down or its device says. */
export function whereIs(s: Shipment) {
  if (s.status === 'delivered') return 'في المستودع';
  if (s.status === 'planned') return 'لم يبدأ التحميل';
  if (s.status === 'in_transit') {
    const town = !s.feed && TOWNS.find(t => t.leg === s.stages[s.cur].key && Math.abs(t.progress - s.progress) < 0.001);
    if (town) return `في ${town.name}`;
    if (s.stages[s.cur].key === 'loading') return `في الطريق إلى ${stopName(s, s.cur + 1)}`;
  }
  return s.stages[s.cur].label;
}
/** The truck that carries the goods now: the first one until they change trucks, then the second. */
export const truckOf = (s: Shipment): Truck => {
  const change = s.stages.findIndex(x => x.key === 'transship');
  return s.truckSy && change > s.cur ? s.truckSy : s.truckSa;
};
export const driverName = (t: Truck) => t.driver || 'سائق غير محدد';
/** The last thing that was written about the trip. */
export const lastNews = (s: Shipment): ShipEvent | undefined => {
  const at = s.stages.filter(x => x.actual).at(-1);
  return s.events.at(-1) ?? (at && { time: at.actual!, text: at.label, kind: 'ok' });
};
/** 14 يناير 10:30 */
export const fmtAt = (at: string) => `${fmtDateShort(at.slice(0, 10))} ${at.slice(11, 16)}`;

// ---------- the load ----------
export interface LoadLine {
  productId: string;
  cartons: number;
  /** Zero lets the system work it out from the weight of the carton. */
  pallets: number;
  priceUsd?: number;
  lot: string;
  productionDate: string;
  expiryDate: string;
  poId?: string;
}
export const TRUCK_KG = 24000;
export const TRUCK_CBM = 76;
/** Euro pallets on the floor of a 13.6 m trailer. */
export const TRUCK_PALLETS = 33;
const perPallet = (p: Product) => Math.max(1, Math.round(Math.min(110, p.cartonKg > 0 ? 760 / p.cartonKg : 60)));
export const palletsFor = (p: Product | undefined, cartons: number) => (p && cartons > 0 ? Math.ceil(cartons / perPallet(p)) : 0);
/** The cartons of every line, laid out on pallets as evenly as they go. */
export const layOut = (lines: LoadLine[], pm: Map<string, Product>): Pallet[] =>
  lines.flatMap(l => {
    const n = Math.min(l.cartons, l.pallets || palletsFor(pm.get(l.productId), l.cartons)),
      each = Math.floor(l.cartons / n),
      more = l.cartons - each * n;
    return Array.from({ length: n }, (_, i) => ({
      productId: l.productId,
      cartons: each + (i < more ? 1 : 0),
      lot: l.lot,
      expiryDate: l.expiryDate,
      productionDate: l.productionDate || undefined,
      priceUsd: l.priceUsd,
      poId: l.poId,
    }));
  });

export interface Lot extends Omit<Pallet, 'cartons'> {
  key: string;
  cartons: number;
  pallets: number;
}
export const lotKey = (p: Pick<Pallet, 'productId' | 'lot' | 'expiryDate' | 'poId'>) =>
  [p.productId, p.lot, p.expiryDate, p.poId ?? ''].join('|');
/** The load by batch, in the order it was written. */
export function lotsOf(s: Pick<Shipment, 'pallets'>): Lot[] {
  const m = new Map<string, Lot>();
  for (const p of s.pallets) {
    const key = lotKey(p),
      x = m.get(key);
    if (x) {
      x.cartons += p.cartons;
      x.pallets++;
    } else m.set(key, { ...p, key, pallets: 1 });
  }
  return [...m.values()];
}
/** The nearest expiry date on board, or nothing when none is written yet. */
export const firstExpiry = (s: Shipment): string | undefined =>
  s.pallets
    .map(p => p.expiryDate)
    .filter(Boolean)
    .sort()[0];
export const undated = (s: Pick<Shipment, 'pallets'>) => new Set(s.pallets.filter(p => !p.expiryDate).map(p => p.productId)).size;
/** Who sold these cartons to us: the supplier of their order, else the one the shipment was opened for. */
export const sellerOf = (db: DB, s: Shipment, p: Pick<Pallet, 'poId'>) =>
  db.pos.find(x => x.id === p.poId)?.supplierId ?? s.supplierId;

/** Part of an item's life that is left on a day, from 0 to 1. The production date counts back from the shelf life when it is missing. */
export function lifeLeft(p: Product, expiry: string, made: string | undefined, on: string) {
  const whole = made ? diffDays(expiry, made) : p.shelfLifeMonths * 30.4;
  return whole > 0 ? Math.min(1, diffDays(expiry, on) / whole) : 0;
}

// ---------- papers ----------
/**
 * What a food truck from Syria needs to enter Saudi Arabia, and the stop where it has to be ready. From the clearance conditions of the
 * Food and Drug Authority (April 2025) and the import instructions of the tax and customs authority.
 */
export const PAPERS: { key: string; label: string; by: StageKey; hint: string }[] = [
  {
    key: 'register',
    label: 'تسجيل الأصناف في منصة غد',
    by: 'loading',
    hint: 'تُسجل المنشأة والأصناف لدى الغذاء والدواء قبل الاستيراد',
  },
  { key: 'invoice', label: 'الفاتورة التجارية', by: 'loading', hint: 'فيها الأصناف وكمياتها وتواريخ الانتهاء وأرقام التشغيلات' },
  { key: 'packing', label: 'قائمة التعبئة', by: 'loading', hint: 'يطبعها النظام من الحمولة' },
  { key: 'origin', label: 'شهادة المنشأ', by: 'loading', hint: 'من غرفة التجارة في بلد المصنع' },
  { key: 'health', label: 'الشهادة الصحية', by: 'loading', hint: 'من الجهة المختصة في بلد المصنع' },
  { key: 'halal', label: 'شهادة الحلال', by: 'loading', hint: 'للأصناف التي فيها جيلاتين أو أي مكوّن حيواني' },
  { key: 'cmr', label: 'بوليصة الشحن البري', by: 'loading', hint: 'من الناقل، ومعها بيانات الشاحنة والسائق' },
  { key: 'transit', label: 'بيان الترانزيت الأردني', by: 'jaber', hint: 'من المخلص في معبر جابر' },
  { key: 'conformity', label: 'شهادة المطابقة', by: 'haditha', hint: 'تُطلب من بعض الدول فقط، اسأل المخلص الجمركي' },
  {
    key: 'customs',
    label: 'البيان الجمركي على منصة فسح',
    by: 'haditha',
    hint: 'يُقدم قبل وصول الشاحنة إلى المنفذ بيومين على الأقل',
  },
  { key: 'sfda', label: 'فسح الغذاء والدواء', by: 'haditha', hint: 'يصدر بعد مراجعة المستندات، وقد تُسحب عينات للمختبر' },
];
export const PAPER_STATE: Record<ShipDoc['status'], { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  ok: { label: 'مكتمل', tone: 'ok' },
  review: { label: 'قيد المراجعة', tone: 'warn' },
  missing: { label: 'ناقص', tone: 'bad' },
  pending: { label: 'لاحقاً', tone: 'neutral' },
  na: { label: 'غير مطلوب', tone: 'neutral' },
};
export const paperInfo = (key: string) => PAPERS.find(p => p.key === key);
export const blankPapers = (): ShipDoc[] => PAPERS.map(({ key, label }) => ({ key, label, status: 'pending' }));
/** Not needed yet becomes missing once the truck is at the stop that asks for it. The first ones have to be there when it leaves. */
export function paperState(s: Shipment, d: ShipDoc): ShipDoc['status'] {
  const i = s.stages.findIndex(x => x.key === paperInfo(d.key)?.by);
  return d.status === 'pending' && i >= 0 && (i < s.cur || (i === s.cur && !isLoading(s))) ? 'missing' : d.status;
}
export const missingPapers = (s: Shipment) => s.docs.filter(d => paperState(s, d) === 'missing');
export const papersDone = (s: Shipment) => {
  const need = s.docs.filter(d => d.status !== 'na');
  return { ok: need.filter(d => d.status === 'ok').length, all: need.length };
};

// ---------- costs ----------
export type CostGroup = 'freight' | 'customs' | 'ins' | 'other';
/** The costs of a shipment: how each one is shared out over the goods, who usually bills it, and the VAT that comes with it. */
export const COSTS: Record<
  string,
  { label: string; basis: CostLine['basis']; group: CostGroup; kind: Supplier['kind']; vat?: 'import' | 'local' }
> = {
  main_freight: { label: 'أجرة الشاحنة إلى السعودية', basis: 'weight', group: 'freight', kind: 'carrier' },
  sy_freight: { label: 'نقل داخل سوريا', basis: 'weight', group: 'freight', kind: 'carrier' },
  transship: { label: 'مناقلة وتفريغ على الحدود', basis: 'carton', group: 'freight', kind: 'carrier' },
  jo_transit: { label: 'رسوم ترانزيت الأردن', basis: 'carton', group: 'freight', kind: 'carrier' },
  duty: { label: 'الرسوم الجمركية', basis: 'value', group: 'customs', kind: 'customs', vat: 'import' },
  clearance: { label: 'أتعاب المخلص الجمركي', basis: 'carton', group: 'customs', kind: 'customs', vat: 'local' },
  sfda: { label: 'فحص الغذاء والدواء والمختبر', basis: 'carton', group: 'customs', kind: 'customs' },
  port: { label: 'رسوم المنفذ والأرضيات', basis: 'carton', group: 'customs', kind: 'customs' },
  insurance: { label: 'تأمين الشحنة', basis: 'value', group: 'ins', kind: 'insurance' },
  other: { label: 'مصروف آخر', basis: 'value', group: 'other', kind: 'services' },
};
export const costGroup = (key: string): CostGroup => COSTS[key]?.group ?? 'other';
/** Costs that every truck has. While one is missing, the cost of a carton looks lower than it is. */
export const usualCosts = (s: Shipment) => ['main_freight', 'duty'].filter(k => !s.costs.some(c => c.key === k));

// ---------- in words ----------
/** The state of a shipment as a short text to send to a partner, the warehouse or the clearing agent. */
export function shipText(db: DB, s: Shipment) {
  const t = truckOf(s),
    news = lastNews(s),
    first = firstExpiry(s),
    lots = lotsOf(s);
  return [
    `الشحنة ${s.id}: ${s.origin} ← ${destination(s)}`,
    `المورد: ${supplierMap(db).get(s.supplierId)?.name ?? ''}`,
    `المكان: ${whereIs(s)}`,
    news && !isLoading(s) && `آخر خبر: ${news.text} (${fmtAt(news.time)})`,
    s.deliveredDate ? `استُلمت: ${fmtDate(s.deliveredDate)}` : `الوصول المتوقع: ${fmtDate(s.eta)}`,
    `الحمولة: ${arItemsAlone(new Set(lots.map(l => l.productId)).size)}، ${arCartons(s.cartons)}، ${num(s.weightKg)} كغ`,
    first && `أقرب انتهاء: ${fmtDate(first)}`,
    t.driver && `السائق: ${[t.driver, t.phone, t.plate].filter(Boolean).join('، ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}
export const arPallets = (n: number) => arCount(n, ['طبلية', 'طبليتان', 'طبليات', 'طبلية']);
/** Arrival compared with today: «تصل غداً», «متأخرة 3 أيام». */
export function arrivesIn(s: Shipment) {
  const d = diffDays(s.eta, TODAY);
  return s.status === 'delivered'
    ? 'وصلت'
    : isHeld(s)
      ? 'تنتظر الفسح'
      : d < 0
        ? `متأخرة ${arDays(-d)}`
        : d === 0
          ? 'تصل اليوم'
          : d === 1
            ? 'تصل غداً'
            : `تصل بعد ${arDays(d)}`;
}
/** Cartons on their way for each item, for the order form and the stock alerts. */
export const onTheWay = (db: DB) =>
  memo(db, 'onway', () => {
    const m = new Map<string, number>();
    for (const s of db.shipments)
      if (s.status !== 'delivered') for (const p of s.pallets) m.set(p.productId, (m.get(p.productId) ?? 0) + p.cartons);
    return m;
  });
/** What the goods of a shipment cost on the invoices, by supplier. */
export function invoicesOf(db: DB, s: Shipment) {
  const m = new Map<string, { supplierId: string; usd: number; cartons: number }>();
  for (const p of s.pallets) {
    const id = sellerOf(db, s, p),
      x = m.get(id) ?? { supplierId: id, usd: 0, cartons: 0 };
    x.usd += p.cartons * (p.priceUsd ?? 0);
    x.cartons += p.cartons;
    m.set(id, x);
  }
  return [...m.values()].map(x => ({ ...x, usd: r2(x.usd) }));
}
export const loadOf = (pallets: Pallet[], pm: Map<string, Product>) => ({
  cartons: sumBy(pallets, p => p.cartons),
  weightKg: Math.round(sumBy(pallets, p => p.cartons * (pm.get(p.productId)?.cartonKg ?? 0))),
  goodsUsd: sumBy(pallets, p => p.cartons * (p.priceUsd ?? 0)),
});
export const BASIS: Record<CostLine['basis'], string> = {
  value: 'حسب قيمة كل صنف',
  weight: 'حسب وزن كل صنف',
  carton: 'بالتساوي على الكراتين',
  none: 'حسب قيمة كل صنف',
};
/** Who billed this cost the last time, or the only one there is of that kind. */
export function usualParty(db: DB, key: string) {
  const last = db.shipments.flatMap(s => s.costs).find(c => c.key === key && c.partyId)?.partyId,
    kind = db.suppliers.filter(s => s.kind === COSTS[key]?.kind);
  return last ?? (kind.length === 1 ? kind[0].id : '');
}
