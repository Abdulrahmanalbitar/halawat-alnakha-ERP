import type { DB, Pallet, Product, PurchaseOrder, ShipCount, Shipment, Truck } from '../data/types';
import type { Departure, ShipDraft } from '../data/shipOps';
import { billOutstanding, landedCost, openAdvances } from '../data/engine';
import { originProgress } from '../data/geo/places';
import { arCount, arDays, arItems } from './ar';
import { TODAY, addDays, diffDays, fmtDate } from './dates';
import { money, num, pct } from './format';
import { r2, sumBy } from './num';
import { restDue } from './orders';
import { memo, productMap, supplierMap } from './selectors';
import {
  TRUCK_CBM,
  TRUCK_KG,
  TRUCK_PALLETS,
  arPallets,
  blankPapers,
  invoicesOf,
  layOut,
  lifeLeft,
  loadOf,
  lotsOf,
  planStages,
  undated,
  type LoadLine,
} from './shipments';

// ---------- the loading form ----------
export interface FormLine extends Omit<LoadLine, 'cartons' | 'pallets' | 'priceUsd'> {
  key: number;
  cartons: number | '';
  pallets: number | '';
  /** Blank is not known yet, zero is free goods. */
  priceUsd: number | '';
}
export interface ShipForm {
  id?: string;
  status: 'planned' | 'loading';
  poIds: string[];
  supplierId: string;
  origin: string;
  departDate: string;
  departTime: string;
  eta: string;
  etaTime: string;
  transship: boolean;
  truckSy: Truck;
  truckSa: Truck;
  cooled: boolean;
  reeferSet: number | '';
  rate: number | '';
  lines: FormLine[];
  note: string;
}
let keys = 0;
export const blankLoad = (x: Partial<FormLine> = {}): FormLine => ({
  key: ++keys,
  productId: '',
  cartons: '',
  pallets: '',
  priceUsd: '',
  lot: '',
  productionDate: '',
  expiryDate: '',
  ...x,
});
const blankTruck = (carrierId = ''): Truck => ({ plate: '', driver: '', phone: '', trailer: '', carrierId });

/** Days a trip takes: the average of the last ones, or a week while there is none, because the borders alone can take days. */
export const tripDays = (db: DB) => {
  const done = db.shipments.filter(s => s.deliveredDate).slice(0, 5);
  return done.length ? Math.max(1, Math.round(sumBy(done, s => diffDays(s.deliveredDate!, s.departDate)) / done.length)) : 7;
};
/** What a supplier charged for a carton the last time, for the next order. */
export const lastPrices = (db: DB) =>
  memo(db, 'lastprice', () => {
    const m = new Map<string, { date: string; usd: number }>();
    for (const o of db.pos)
      for (const l of o.lines)
        if (l.priceUsd > 0 && o.date >= (m.get(l.productId)?.date ?? '')) m.set(l.productId, { date: o.date, usd: l.priceUsd });
    return m;
  });
export const priceOf = (db: DB, p: Product) => lastPrices(db).get(p.id)?.usd || p.costUsd || 0;

const lineOf = (o: PurchaseOrder) =>
  o.lines.map(l => blankLoad({ productId: l.productId, cartons: l.qty, priceUsd: l.priceUsd || '', poId: o.id }));
/** Items that melt travel in a cooled trailer. */
const melts = (p?: Product) => p?.icon === 'chocolate' || p?.icon === 'wafer';
/** Orders in the sequence they were chosen in: the first one names the supplier and the place. */
const byId = (db: DB, ids: string[]) => ids.flatMap(id => db.pos.find(o => o.id === id) ?? []);
export function newForm(db: DB, poIds: string[]): ShipForm {
  const orders = byId(db, poIds),
    supplierId = orders[0]?.supplierId ?? db.suppliers.find(s => s.kind === 'goods')?.id ?? '',
    last = db.shipments[0],
    pm = productMap(db),
    lines = orders.flatMap(lineOf);
  return {
    status: 'loading',
    poIds: orders.map(o => o.id),
    supplierId,
    origin: supplierMap(db).get(supplierId)?.city || last?.origin || '',
    departDate: TODAY,
    departTime: '08:00',
    eta: addDays(TODAY, tripDays(db)),
    etaTime: '10:00',
    transship: last ? last.stages.some(s => s.key === 'transship') : true,
    truckSy: blankTruck(last?.truckSy?.carrierId),
    truckSa: blankTruck(last?.truckSa.carrierId ?? db.suppliers.find(s => s.kind === 'carrier')?.id),
    cooled: lines.some(l => melts(pm.get(l.productId))),
    reeferSet: last?.reeferSet ?? 18,
    rate: orders[0]?.rate ?? db.company.usdRate,
    lines: lines.length ? lines : [blankLoad()],
    note: '',
  };
}
/** A shipment as the form shows it, to change it before it leaves. */
export function formOf(s: Shipment): ShipForm {
  const first = s.stages[0].planned;
  return {
    id: s.id,
    status: s.status === 'planned' ? 'planned' : 'loading',
    poIds: s.poIds,
    supplierId: s.supplierId,
    origin: s.stages[0].place,
    departDate: first.slice(0, 10),
    departTime: first.slice(11, 16),
    eta: s.eta,
    etaTime: s.etaTime,
    transship: s.stages.some(x => x.key === 'transship'),
    truckSy: s.truckSy ?? blankTruck(),
    truckSa: s.truckSa,
    cooled: s.reeferSet !== undefined,
    reeferSet: s.reeferSet ?? 18,
    rate: s.rate,
    lines: lotsOf(s).map(l =>
      blankLoad({
        productId: l.productId,
        cartons: l.cartons,
        pallets: l.pallets,
        priceUsd: l.priceUsd ?? '',
        lot: l.lot,
        productionDate: l.productionDate ?? '',
        expiryDate: l.expiryDate,
        poId: l.poId,
      }),
    ),
    note: s.note ?? '',
  };
}
/** The orders of a form changed: the goods of new ones are added, and those of the ones taken off go with them. */
export function withOrders(db: DB, f: ShipForm, poIds: string[]): ShipForm {
  const kept = f.lines.filter(l => (l.productId || l.cartons) && (!l.poId || poIds.includes(l.poId))),
    orders = byId(db, poIds),
    added = orders.filter(o => !f.poIds.includes(o.id)),
    first = orders.at(0),
    lines = [...kept, ...added.flatMap(lineOf)],
    pm = productMap(db);
  return {
    ...f,
    poIds,
    supplierId: first?.supplierId ?? f.supplierId,
    origin: f.origin || supplierMap(db).get(first?.supplierId ?? '')?.city || '',
    cooled: f.cooled || added.some(o => o.lines.some(l => melts(pm.get(l.productId)))),
    lines: lines.length ? lines : [blankLoad()],
  };
}
const usedLines = (f: ShipForm) => f.lines.filter(l => l.productId && Number(l.cartons) > 0);
/** What has to be right before the form can be saved. The rest can be filled in later. */
export function problems(f: ShipForm): string[] {
  const no: [boolean, string][] = [
    [!f.supplierId, 'اختر المورد'],
    [!f.origin.trim(), 'اكتب مكان التحميل'],
    [`${f.eta}T${f.etaTime}` <= `${f.departDate}T${f.departTime}`, 'موعد الوصول قبل موعد الانطلاق'],
    [!usedLines(f).length, 'أضف صنفاً واحداً على الأقل مع عدد كراتينه'],
    [f.lines.some(l => (l.productId ? !Number(l.cartons) : Number(l.cartons) > 0)), 'أكمل الصنف والكمية في كل سطر'],
    [
      f.lines.some(l => !!l.productionDate && !!l.expiryDate && l.expiryDate <= l.productionDate),
      'تاريخ انتهاء قبل تاريخ الإنتاج',
    ],
    [!(Number(f.rate) > 0), 'اكتب سعر الدولار'],
    [f.cooled && f.reeferSet === '', 'اكتب درجة التبريد'],
  ];
  return no.filter(([is]) => is).map(([, text]) => text);
}
/** Orders that can go on this truck: approved, and not on another one. */
export const freeOrders = (db: DB, shipId?: string) =>
  db.pos.filter(
    o => (o.shipmentId ? o.shipmentId === shipId : ['approved', 'loading'].includes(o.status)) && o.status !== 'received',
  );
/** Trucks and drivers of earlier trips, the latest first, to pick one again. */
export const knownTrucks = (db: DB): Truck[] => {
  const all = db.shipments.flatMap(s => [s.truckSa, ...(s.truckSy ? [s.truckSy] : [])]).filter(t => t.driver);
  return all.filter((t, i) => all.findIndex(x => x.driver === t.driver) === i);
};
/** Expiry worked out from the production date and the shelf life of the item; a person can still change it. */
export const expiryFrom = (p: Product | undefined, made: string) =>
  p && made ? addDays(made, Math.round(p.shelfLifeMonths * 30.4)) : '';
export const palletsOf = (db: DB, f: ShipForm): Pallet[] =>
  layOut(
    usedLines(f).map(l => ({
      ...l,
      cartons: Number(l.cartons),
      pallets: Number(l.pallets || 0),
      priceUsd: l.priceUsd === '' ? undefined : l.priceUsd,
      lot: l.lot.trim(),
    })),
    productMap(db),
  );
const clean = (t: Truck): Truck => ({
  ...t,
  plate: t.plate.trim(),
  driver: t.driver.trim(),
  phone: t.phone.trim(),
  trailer: t.trailer.trim(),
});
export function toDraft(db: DB, f: ShipForm): ShipDraft {
  const pallets = palletsOf(db, f),
    load = loadOf(pallets, productMap(db)),
    home = db.warehouses[0];
  return {
    id: f.id,
    status: f.status,
    poIds: f.poIds,
    supplierId: f.supplierId,
    origin: f.origin.split(' - ')[0].trim(),
    departDate: f.departDate,
    eta: f.eta,
    etaTime: f.etaTime,
    truckSy: f.transship ? clean(f.truckSy) : undefined,
    truckSa: clean(f.truckSa),
    stages: planStages({
      from: `${f.departDate}T${f.departTime}`,
      to: `${f.eta}T${f.etaTime}`,
      origin: f.origin.trim(),
      city: db.company.city || home.city,
      warehouse: home.name,
      transship: f.transship,
    }),
    progress: +originProgress(f.origin).toFixed(3),
    reeferSet: f.cooled && f.reeferSet !== '' ? f.reeferSet : undefined,
    pallets,
    docs: blankPapers(),
    goodsUsd: r2(load.goodsUsd),
    rate: Number(f.rate),
    weightKg: load.weightKg,
    cartons: load.cartons,
    note: f.note.trim() || undefined,
  };
}

// ---------- what the assistant sees in a load ----------
export interface Check {
  key: string;
  tone: 'bad' | 'warn' | 'info' | 'ok';
  text: string;
  sub?: string;
}
type Load = Pick<Shipment, 'pallets' | 'eta' | 'reeferSet' | 'weightKg'>;
export const some = (list: string[], n = 2) =>
  list.slice(0, n).join('، ') + (list.length > n ? ` و${list.length - n} غيرها` : '');
/** Goods that will be too old when they arrive, and those without a date. Once the truck has left, the advice is about selling them. */
export function expiryChecks(db: DB, s: Pick<Shipment, 'pallets' | 'eta'>, left = false): Check[] {
  const pm = productMap(db),
    out: Check[] = [],
    lots = lotsOf(s),
    names = (ids: Iterable<string>) => some([...new Set(ids)].map(id => pm.get(id)!.name));
  const dead = lots.filter(l => l.expiryDate && l.expiryDate <= s.eta);
  if (dead.length)
    out.push({
      key: 'dead',
      tone: 'bad',
      text: `تنتهي صلاحية ${names(dead.map(l => l.productId))} قبل الوصول`,
      sub: `أقربها ${fmtDate(dead.map(l => l.expiryDate).sort()[0])}`,
    });
  const short = lots
    .filter(l => l.expiryDate > s.eta)
    .map(l => ({ l, life: lifeLeft(pm.get(l.productId)!, l.expiryDate, l.productionDate, s.eta) }))
    .filter(x => x.life < 0.66)
    .sort((a, b) => a.life - b.life);
  if (short.length) {
    const { l, life } = short[0],
      no = db.customers.filter(c => c.minShelfPct > life * 100).length,
      others = new Set(short.map(x => x.l.productId)).size - 1;
    out.push({
      key: 'short',
      tone: life < 0.4 ? 'bad' : 'warn',
      text: `${pm.get(l.productId)!.name} يصل وباقٍ له ${pct(life, 0)} من عمره (${arDays(diffDays(l.expiryDate, s.eta))})`,
      sub: [
        others > 0 && `ومعه ${arItems(others)} بصلاحية قصيرة`,
        no > 0 && `لا يقبله ${arCount(no, ['عميل واحد يشترط', 'عميلان يشترطان', 'عملاء يشترطون', 'عميلاً يشترطون'])} عمراً أطول`,
        left ? 'ابدأ ببيعه فور وصوله' : 'اطلب إنتاجاً أحدث قبل التحميل',
      ]
        .filter(Boolean)
        .join('. '),
    });
  }
  const blank = undated(s);
  if (blank)
    out.push({
      key: 'undated',
      tone: 'warn',
      text: `${arItems(blank)} بدون تاريخ صلاحية`,
      sub: left
        ? 'يُكتب من الكراتين عند الاستلام، ولا تدخل البضاعة المستودع بدونه'
        : 'اطلبه من المصنع الآن: الفاتورة التجارية يجب أن تذكر تاريخ الانتهاء ورقم التشغيلة لكل صنف',
    });
  return out;
}
/** Weak spots of a load that are cheaper to mend at the factory than at the border or in the warehouse. */
export function loadChecks(db: DB, s: Load): Check[] {
  const pm = productMap(db),
    out: Check[] = [],
    names = (ids: Iterable<string>) => some([...new Set(ids)].map(id => pm.get(id)!.name)),
    items = [...new Set(s.pallets.map(p => p.productId))].map(id => pm.get(id)!),
    cbm = sumBy(s.pallets, p => p.cartons * (pm.get(p.productId)?.cartonCbm ?? 0)),
    add = (list: unknown[], x: () => Omit<Check, 'key'> & { key: string }) => list.length > 0 && out.push(x());
  if (!s.pallets.length) return out;
  if (s.weightKg > TRUCK_KG)
    out.push({
      key: 'weight',
      tone: 'bad',
      text: `الوزن ${num(s.weightKg)} كغ أكثر من حمولة الشاحنة`,
      sub: `الحد ${num(TRUCK_KG)} كغ تقريباً، والميزان عند المعابر`,
    });
  if (s.pallets.length > TRUCK_PALLETS)
    out.push({
      key: 'floor',
      tone: 'bad',
      text: `${arPallets(s.pallets.length)} لا تتسع لها أرضية المقطورة`,
      sub: `تتسع لـ ${TRUCK_PALLETS} طبلية، زد الكراتين على الطبلية أو اقسم الحمولة`,
    });
  if (cbm > TRUCK_CBM)
    out.push({ key: 'cbm', tone: 'warn', text: `الحجم ${num(cbm)} م³ أكبر من المقطورة`, sub: `تتسع لـ ${TRUCK_CBM} م³` });
  out.push(...expiryChecks(db, s));
  const gelatine = items.filter(p => (p.icon === 'gummy' || p.icon === 'marshmallow') && !p.halalCert);
  add(gelatine, () => ({
    key: 'halal',
    tone: 'warn',
    text: `شهادة الحلال مطلوبة لـ ${names(gelatine.map(p => p.id))}`,
    sub: 'الجيلي والمارشميلو فيهما جيلاتين في العادة، ولا يوجد رقم شهادة في بطاقة الصنف',
  }));
  const unregistered = items.filter(p => !p.sfdaReg);
  add(unregistered, () => ({
    key: 'register',
    tone: 'info',
    text: `${arItems(unregistered.length)} بدون رقم تسجيل في منصة غد`,
    sub: `${names(unregistered.map(p => p.id))}. اكتب الرقم في بطاقة الصنف بعد التسجيل`,
  }));
  const warm = items.filter(p => melts(p)),
    month = Number(s.eta.slice(5, 7));
  if (warm.length && s.reeferSet === undefined && month >= 4 && month <= 10)
    out.push({
      key: 'heat',
      tone: 'warn',
      text: `${names(warm.map(p => p.id))} بدون تبريد في الجو الحار`,
      sub: 'الشوكولا تتأثر فوق 25 درجة، اختر مقطورة مبرّدة',
    });
  const dearer = lotsOf(s)
    .map(l => ({ l, was: priceBefore(db, l.productId, l.poId) }))
    .filter(x => x.was && (x.l.priceUsd ?? 0) > x.was * 1.05);
  add(dearer, () => ({
    key: 'price',
    tone: 'info',
    text: `ارتفع سعر ${names(dearer.map(x => x.l.productId))} عن الطلب السابق`,
    sub: `من ${money(dearer[0].was!)} إلى ${money(dearer[0].l.priceUsd!)} دولار للكرتونة، راجع سعر البيع`,
  }));
  const noKg = items.filter(p => !p.cartonKg);
  add(noKg, () => ({
    key: 'kg',
    tone: 'info',
    text: `وزن الكرتونة غير مكتوب لـ ${arItems(noKg.length, 'of')}`,
    sub: `${names(noKg.map(p => p.id))}. الوزن الظاهر أقل من الحقيقي`,
  }));
  const full = Math.max(s.weightKg / TRUCK_KG, s.pallets.length / TRUCK_PALLETS);
  if (full < 0.7)
    out.push({
      key: 'room',
      tone: 'info',
      text: `الشاحنة ممتلئة ${pct(full, 0)}`,
      sub: `تتسع لـ ${arPallets(TRUCK_PALLETS - s.pallets.length)} أخرى بنفس أجرة النقل تقريباً، فتنخفض تكلفة الكرتونة`,
    });
  return out;
}
/** The price in the order before this one. */
function priceBefore(db: DB, productId: string, poId?: string) {
  const at = db.pos.find(o => o.id === poId)?.date ?? TODAY;
  return db.pos
    .filter(o => o.id !== poId && o.date < at)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap(o => o.lines)
    .find(l => l.productId === productId && l.priceUsd > 0)?.priceUsd;
}

// ---------- leaving the factory ----------
export interface BillForm {
  supplierId: string;
  name: string;
  /** What was agreed about paying him. */
  terms: string;
  ref: string;
  dueDate: string;
  usd: number;
  sar: number;
  /** What he was paid before and can be taken off this invoice. */
  paidBefore: number;
  useAdvance: boolean;
}
export const billForms = (db: DB, s: Shipment, date: string): BillForm[] =>
  invoicesOf(db, s)
    .filter(x => x.usd > 0)
    .map(x => {
      const sar = r2(x.usd * s.rate),
        seller = supplierMap(db).get(x.supplierId),
        terms =
          db.pos.find(o => s.poIds.includes(o.id) && o.supplierId === x.supplierId)?.paymentTerms || seller?.paymentTerms || '',
        paidBefore = Math.min(
          sar,
          sumBy(openAdvances(db, x.supplierId), v => v.unallocated),
        );
      return {
        supplierId: x.supplierId,
        name: seller?.name ?? '',
        terms,
        ref: '',
        dueDate: restDue(terms, date, s.eta),
        usd: x.usd,
        sar,
        paidBefore,
        useAdvance: paidBefore > 0,
      };
    });
/** Cartons that were ordered and are not on the truck, by order. */
export const leftBehind = (db: DB, s: Shipment) =>
  db.pos
    .filter(o => s.poIds.includes(o.id))
    .map(o => ({
      order: o,
      lines: o.lines
        .map(l => ({
          ...l,
          qty: l.qty - sumBy(s.pallets, p => (p.poId === o.id && p.productId === l.productId ? p.cartons : 0)),
        }))
        .filter(l => l.qty > 0),
    }))
    .filter(x => x.lines.length > 0);
export function toDeparture(
  db: DB,
  s: Shipment,
  x: { date: string; time: string; seal: string; bills: BillForm[]; keepRest: boolean },
): Departure {
  return {
    id: s.id,
    at: `${x.date}T${x.time}`,
    seal: x.seal.trim() || undefined,
    bills: x.bills.map(b => ({
      supplierId: b.supplierId,
      ref: b.ref.trim() || s.id,
      dueDate: b.dueDate,
      usd: b.usd,
      sar: b.sar,
      advance: b.useAdvance ? b.paidBefore : 0,
    })),
    rest: x.keepRest
      ? leftBehind(db, s).map(({ order: o, lines }) => ({
          supplierId: o.supplierId,
          date: x.date,
          status: 'approved',
          currency: o.currency,
          rate: o.rate,
          incoterm: o.incoterm,
          paymentTerms: o.paymentTerms,
          expectedDate: addDays(x.date, Math.max(1, diffDays(o.expectedDate, o.date))),
          approvedBy: o.approvedBy,
          lines,
          notes: `باقي الأمر ${o.id}`,
          restOf: o.id,
        }))
      : undefined,
  };
}

// ---------- counting the goods in ----------
export interface CountLine {
  key: string;
  /** The item as it was loaded, and what really came off the truck. */
  was: string;
  productId: string;
  loaded: number;
  good: number | '';
  lot: string;
  productionDate: string;
  expiryDate: string;
  /** Another expiry date found among the cartons of this line. */
  of?: string;
}
export const countForm = (s: Shipment): CountLine[] =>
  lotsOf(s).map(l => ({
    key: l.key,
    was: l.productId,
    productId: l.productId,
    loaded: l.cartons,
    good: l.cartons,
    lot: l.lot,
    productionDate: l.productionDate ?? '',
    expiryDate: l.expiryDate,
  }));
/** Takes some cartons of a line apart, because their date is not the same. */
export const splitCount = (lines: CountLine[], l: CountLine): CountLine[] => {
  const of = l.of ?? l.key,
    n = lines.filter(x => x.of === of).length,
    at = lines.indexOf(l) + 1;
  return [
    ...lines.slice(0, at),
    { ...l, key: `${of}#${n + 1}`, of, loaded: 0, good: '', lot: '', productionDate: '', expiryDate: '' },
    ...lines.slice(at),
  ];
};
/** Cartons of a line that did not arrive whole, counted together with the lines that were taken out of it. */
export function lostOf(lines: CountLine[], l: CountLine) {
  const of = l.of ?? l.key,
    group = lines.filter(x => (x.of ?? x.key) === of);
  return { loaded: sumBy(group, x => x.loaded), good: sumBy(group, x => Number(x.good)) };
}
/** Turns the count into stock at landed cost. More cartons than the invoice says share its cost; fewer leave a loss behind. */
export function toCount(db: DB, s: Shipment, lines: CountLine[], claim?: ShipCount['claim'], note = ''): ShipCount {
  const unit = new Map(landedCost(db, s).rows.map(r => [r.productId, r.unitCost])),
    rows = lines.map(l => {
      const { loaded, good } = lostOf(lines, l),
        cost = unit.get(l.was)!;
      return {
        productId: l.productId,
        lot: l.lot.trim(),
        expiryDate: l.expiryDate,
        productionDate: l.productionDate || undefined,
        cartons: Number(l.good),
        lost: l.of ? 0 : Math.max(0, loaded - good),
        unitCost: good > loaded ? r2((cost * loaded) / good) : cost,
      };
    });
  return {
    lines: rows,
    loss: sumBy(rows, r => r.lost * r.unitCost),
    claim: claim?.amount ? claim : undefined,
    note: note.trim() || undefined,
  };
}
/** What a line still needs before its cartons can go on the shelves on that day. */
export const countProblem = (l: CountLine, date: string) =>
  !Number(l.good)
    ? ''
    : !l.expiryDate
      ? 'مطلوب، اقرأه من الكرتونة'
      : l.expiryDate <= date
        ? 'منتهية، اكتبها مع التالف'
        : l.productionDate && l.productionDate >= l.expiryDate
          ? 'قبل تاريخ الإنتاج'
          : '';
/** Bills that a loss can be taken off: those of this shipment that are not paid yet. One with VAT needs a credit note from the supplier. */
export const claimBills = (db: DB, s: Shipment) =>
  db.bills
    .filter(b => b.shipmentId === s.id && !b.cancelled && !b.vat)
    .map(b => ({ bill: b, open: billOutstanding(db).get(b.id) ?? 0 }))
    .filter(x => x.open > 0.005);
