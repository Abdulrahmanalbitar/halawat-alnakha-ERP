import { arCustomers, arDays, arInvoices, arVisits } from '../../lib/ar';
import type {
  DB,
  Shipment,
  ShipStage,
  Pallet,
  CostLine,
  Customer,
  Invoice,
  ComplianceDoc,
  Suggestion,
  AuditEntry,
  PayrollRun,
  Attendance,
  StageKey,
} from '../types';
import { CHART } from './coa';
import {
  COMPANY,
  PRODUCT_LIST,
  DEMAND,
  SUPPLIERS,
  WAREHOUSES,
  REPS,
  VEHICLES,
  EMPLOYEES,
  USERS,
  ROLES,
  buildCustomers,
} from './master';
import { makeRng } from '../../lib/rng';
import { D, TODAY, addDays, weekday, diffDays, monthKey, parse, iso, fmtDate, relDays } from '../../lib/dates';
import { routeKm, bestOrder } from '../../lib/route';
import { r2, sumBy, pad } from '../../lib/num';
import {
  ACC,
  postJE,
  postInvoice,
  postVoucher,
  postBill,
  receiveShipment,
  invoiceOutstanding,
  billOutstanding,
  autoAllocate,
  partyBalances,
  disposeBatch,
  postCreditNote,
  stockOf,
  nextSeq,
  clearCheque,
  SYSTEM_USER,
  ledgerTotals,
} from '../engine';

const START = -120;
const STAGES: { key: StageKey; label: string; place: string; h: number }[] = [
  { key: 'loading', label: 'التحميل في المصنع', place: 'حلب - المدينة الصناعية', h: 0 },
  { key: 'nasib', label: 'الوصول إلى معبر نصيب', place: 'الحدود السورية', h: 9 },
  { key: 'transship', label: 'المناقلة في ساحة نصيب', place: 'ساحة نصيب', h: 15 },
  { key: 'jaber', label: 'معبر جابر', place: 'الجمارك الأردنية', h: 19 },
  { key: 'transit', label: 'عبور الأردن', place: 'المفرق ← الأزرق', h: 24 },
  { key: 'omari', label: 'معبر العمري', place: 'الخروج من الأردن', h: 30 },
  { key: 'haditha', label: 'منفذ الحديثة', place: 'الجمارك السعودية', h: 34 },
  { key: 'onroad', label: 'الطريق إلى الرياض', place: 'القريات ← حائل ← القصيم', h: 46 },
  { key: 'warehouse', label: 'الاستلام في المستودع', place: 'الرياض - المنطقة الصناعية الثانية', h: 72 },
];
const at = (date: string, h: number) => {
  const d = parse(date);
  d.setHours(7 + h);
  return `${iso(d)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
};

const SY_DRIVERS = ['أبو علي - حلب', 'محمود الحسين', 'عبدالكريم الشيخ', 'أبو جميل', 'وائل نجار'];
const SA_DRIVERS = ['مشعل الرويلي', 'نايف الشمري', 'بندر العنزي', 'سلطان الحربي', 'ماجد المطيري'];

export function buildDB(): DB {
  const rng = makeRng(20261226);
  const db: DB = {
    company: { ...COMPANY },
    accounts: CHART.map(a => ({ ...a })),
    journal: [],
    products: PRODUCT_LIST.map(p => ({ ...p })),
    batches: [],
    warehouses: WAREHOUSES,
    moves: [],
    stocktakes: [],
    suppliers: SUPPLIERS.map(s => ({ ...s })),
    pos: [],
    shipments: [],
    customers: [],
    invoices: [],
    creditNotes: [],
    quotes: [],
    orders: [],
    promotions: [],
    vouchers: [],
    bills: [],
    reps: REPS.map(r => ({ ...r })),
    vehicles: VEHICLES.map(v => ({ ...v, maintenance: [], fuelLog: [] })),
    vanStock: [],
    visits: [],
    employees: EMPLOYEES.map(e => ({ ...e })),
    payroll: [],
    attendance: [],
    leaves: [],
    compliance: [],
    suggestions: [],
    audit: [],
    users: USERS,
    roles: ROLES,
    seq: {},
  };
  db.accountIndex = new Set(db.accounts.filter(a => !a.isGroup).map(a => a.code));
  db.customers = [
    {
      id: 'C-0001',
      name: 'عميل نقدي (معرض المستودع)',
      type: 'بقالة',
      city: 'الرياض',
      district: 'المنطقة الصناعية',
      lat: 24.6,
      lon: 46.79,
      repId: '',
      creditLimit: 0,
      termsDays: 0,
      phone: '—',
      contact: '—',
      priceList: 'retail',
      minShelfPct: 20,
      status: 'active',
      since: D(-900),
      visitDays: [],
    },
    ...buildCustomers(rng.next),
  ];
  // a late payer the assistant can flag from real figures
  Object.assign(
    db.customers.find(c => c.id === 'C-0017')!,
    { creditLimit: 30000, termsDays: 30, since: D(-410) },
  );
  const prodById = new Map(db.products.map(p => [p.id, p]));

  // ---------- shipments ----------
  // consolidated loads per origin city: Aleppo (S-0007), Damascus (S-0008 + S-0009), Hama/Latakia (S-0010 + S-0011)
  const GROUPS: Record<string, string[]> = { A: ['S-0007'], D: ['S-0008', 'S-0009'], H: ['S-0010', 'S-0011'] };
  const SHIP_GROUP: Record<number, string> = {
    18: 'A',
    19: 'D',
    20: 'H',
    21: 'A',
    22: 'H',
    23: 'D',
    24: 'A',
    25: 'H',
    26: 'D',
    27: 'A',
    28: 'D',
    30: 'A',
    29: 'H',
    31: 'A',
    32: 'D',
    33: 'D',
  };
  const ORIGIN_PLACE: Record<string, string> = {
    A: 'حلب - المدينة الصناعية',
    D: 'دمشق - عدرا الصناعية',
    H: 'حماة - المنطقة الصناعية',
  };
  const ORIGIN_PROGRESS: Record<string, number> = { A: 0, D: 0.166, H: 0.069 };
  function makePallets(depart: string, sid: number, suppliers: string[], old: boolean): Pallet[] {
    const pallets: Pallet[] = [];
    const list = db.products.filter(p => suppliers.includes(p.supplierId)).map(p => p.id);
    const w = list.map(i => DEMAND[i] * rng.float(0.8, 1.25));
    const tw = w.reduce((a, b) => a + b, 0);
    const slots = list.map((_, k) => Math.max(1, Math.round((w[k] / tw) * 30)));
    while (slots.reduce((a, b) => a + b, 0) > 30) {
      const k = slots.indexOf(Math.max(...slots));
      slots[k]--;
    }
    while (slots.reduce((a, b) => a + b, 0) < 30) {
      const k = slots.indexOf(Math.max(...slots));
      slots[k]++;
    }
    list.forEach((pid, k) => {
      const p = prodById.get(pid)!;
      const prodAge = rng.int(15, 60) + (old ? 55 : 0) + (pid === 'HN-163' || pid === 'HN-152' ? 25 : 0);
      const pd = addDays(depart, -prodAge);
      const ed = addDays(pd, Math.round(p.shelfLifeMonths * 30.4));
      const lot = `L${pd.slice(2, 4)}${pd.slice(5, 7)}-${pid.slice(-3)}${String.fromCharCode(65 + (sid % 26))}`;
      const perPallet = Math.round(Math.min(110, 760 / p.cartonKg));
      for (let s = 0; s < slots[k]; s++)
        pallets.push({ productId: pid, cartons: perPallet - rng.int(0, 6), lot, productionDate: pd, expiryDate: ed });
    });
    return pallets;
  }
  function makeShipment(n: number, departOffset: number, status: Shipment['status'], cur: number): Shipment {
    const id = `SH-2026-${pad(n, 3)}`;
    const depart = D(departOffset);
    const group = GROUPS[SHIP_GROUP[n]];
    const supplierId = group[0];
    const pallets = makePallets(depart, n, group, departOffset < START);
    const cartons = pallets.reduce((s, p) => s + p.cartons, 0);
    const weightKg = Math.round(pallets.reduce((s, p) => s + p.cartons * prodById.get(p.productId)!.cartonKg, 0));
    const goodsUsd = r2(pallets.reduce((s, p) => s + p.cartons * prodById.get(p.productId)!.costUsd, 0));
    const rate = 3.75,
      goodsSar = r2(goodsUsd * rate);
    const delayH = n === 29 ? 30 : n === 31 ? 2 : n === 32 ? 0 : rng.int(0, 8);
    const stages: ShipStage[] = STAGES.map((s, i) => ({
      key: s.key,
      label: s.label,
      place: i === 0 ? `${ORIGIN_PLACE[SHIP_GROUP[n]]}` : s.place,
      planned: at(depart, s.h),
      actual: i < cur || status === 'delivered' ? at(depart, s.h + (i >= 6 ? delayH : Math.round(delayH / 3))) : undefined,
    }));
    const freight = [
      { key: 'sy_freight', label: 'نقل داخلي سوريا (المصنع ← نصيب)', amount: 9000, basis: 'weight' as const },
      { key: 'transship', label: 'مناقلة وتفريغ في ساحة نصيب', amount: 2250, basis: 'carton' as const },
      { key: 'main_freight', label: 'نقل بري مبرّد (نصيب ← الرياض)', amount: 18500, basis: 'weight' as const },
      { key: 'jo_transit', label: 'رسوم ترانزيت الأردن', amount: 1350, basis: 'carton' as const },
    ];
    const ins = r2((goodsSar + freight.reduce((s, f) => s + f.amount, 0)) * 0.0035);
    const cif = goodsSar + freight.reduce((s, f) => s + f.amount, 0) + ins;
    const duty = r2(cif * 0.05);
    const costs: CostLine[] = [
      {
        key: 'goods',
        label: `قيمة البضاعة (${goodsUsd.toLocaleString('en-US')} دولار × ${rate})`,
        amount: goodsSar,
        basis: 'value',
        currency: 'SAR',
        partyId: supplierId,
        auto: true,
      },
      ...freight.map(f => ({ ...f, currency: 'SAR' as const, partyId: 'S-0021' })),
      {
        key: 'insurance',
        label: 'تأمين الشحنة (0.35%)',
        amount: ins,
        basis: 'value',
        currency: 'SAR',
        partyId: 'S-0024',
        auto: true,
      },
      {
        key: 'duty',
        label: 'الرسوم الجمركية (5% من قيمة CIF)',
        amount: duty,
        basis: 'value',
        currency: 'SAR',
        partyId: 'S-0022',
        auto: true,
        vatRecoverable: r2((cif + duty) * 0.15),
      },
      { key: 'clearance', label: 'أتعاب المخلص الجمركي', amount: 2500, basis: 'carton', currency: 'SAR', partyId: 'S-0022' },
      { key: 'sfda', label: 'فحص الغذاء والدواء والمختبر', amount: 1800, basis: 'carton', currency: 'SAR', partyId: 'S-0022' },
      {
        key: 'port',
        label: 'رسوم المنفذ والأرضيات',
        amount: n === 29 ? 2650 : 1200,
        basis: 'carton',
        currency: 'SAR',
        partyId: 'S-0022',
      },
    ];
    // landed cost table treats goods separately; remove it from the spreadable cost lines
    const sh: Shipment = {
      id,
      poIds: group.map((_, gi) => `PO-2026-${pad(140 + n * 3 + gi, 4)}`),
      supplierId,
      status,
      origin: db.suppliers.find(x => x.id === supplierId)!.city,
      departDate: depart,
      eta: addDays(depart, 3 + (delayH > 20 ? 1 : 0)),
      etaTime: n === 31 ? '07:40' : n === 32 ? '18:20' : '14:00',
      truckSy: { plate: `حلب ${rng.int(100000, 999999)}`, driver: rng.pick(SY_DRIVERS), phone: '+963 9XX XXX XXX' },
      truckSa: {
        plate: `${rng.pick(['أ ب ن', 'ط ل ع', 'ر س ي', 'د ح م'])} ${rng.int(1000, 9999)}`,
        driver: rng.pick(SA_DRIVERS),
        phone: '05X XXX XXXX',
        trailer: `TR-${rng.int(400, 899)} مبرّدة 13.6م`,
        carrierId: 'S-0021',
      },
      stages,
      cur,
      progress: 0,
      delayMin: delayH * 60,
      reeferSet: 18,
      temps: [],
      humidity: rng.int(48, 62),
      fuelPct: rng.float(0.35, 0.85),
      speed: 0,
      pallets,
      docs: [],
      costs: costs.filter(c => c.key !== 'goods'),
      events: [],
      goodsUsd,
      rate,
      weightKg,
      cartons,
      declarationNo: cur >= 6 ? `${rng.int(1000000, 9999999)}/1447` : undefined,
      risk: n === 29 ? 'high' : n === 31 ? 'medium' : 'low',
    };
    sh.stages[sh.stages.length - 1].planned = `${sh.eta}T${sh.etaTime}`;
    const temps: number[] = [];
    let t = 17.4;
    for (let h = 0; h < 24; h++) {
      t += rng.float(-0.35, 0.35);
      if (n === 31 && h >= 15 && h <= 17) t += 0.55;
      t = Math.max(15.8, Math.min(19.6, t));
      temps.push(+t.toFixed(1));
    }
    sh.temps = temps;
    const docState = (i: number) =>
      (status === 'delivered' || i < cur * 1.2 ? 'ok' : i === Math.round(cur * 1.2) ? 'review' : 'pending') as
        'ok' | 'review' | 'pending';
    sh.docs = [
      ['invoice', 'الفاتورة التجارية'],
      ['packing', 'قائمة التعبئة'],
      ['origin', 'شهادة المنشأ (غرفة التجارة)'],
      ['halal', 'شهادة الحلال'],
      ['health', 'الشهادة الصحية'],
      ['transit', 'بيان الترانزيت الأردني'],
      ['cmr', 'بوليصة الشحن البري CMR'],
      ['saber', 'شهادة مطابقة سابر'],
      ['sfda', 'إذن فسح الغذاء والدواء'],
      ['customs', 'البيان الجمركي (فسح)'],
    ].map(([key, label], i) => ({
      key,
      label,
      status: docState(i),
      ref: docState(i) === 'ok' ? `${key.toUpperCase()}-${n}${pad(i, 2)}` : undefined,
    }));
    if (n === 29) {
      const s = sh.docs.find(d => d.key === 'sfda')!;
      s.status = 'review';
    }
    return sh;
  }
  const SHIP_PLAN: [number, number, Shipment['status'], number, number?][] = [
    [18, -146, 'delivered', 8],
    [19, -133, 'delivered', 8],
    [20, -114, 'delivered', 8],
    [21, -101, 'delivered', 8],
    [22, -88, 'delivered', 8],
    [23, -75, 'delivered', 8],
    [24, -62, 'delivered', 8],
    [25, -50, 'delivered', 8],
    [26, -37, 'delivered', 8],
    [27, -25, 'delivered', 8],
    [28, -13, 'delivered', 8],
    [30, -7, 'delivered', 8],
    [29, -5, 'customs', 6],
    [31, -2, 'in_transit', 7, 0.62],
    [32, -1, 'in_transit', 4, 0.4],
    [33, 1, 'loading', 0, 0.3],
  ];
  function goodsBySupplier(s: Shipment) {
    const m = new Map<string, number>();
    for (const p of s.pallets) {
      const pr = prodById.get(p.productId)!;
      m.set(pr.supplierId, r2((m.get(pr.supplierId) ?? 0) + p.cartons * pr.costUsd));
    }
    return m;
  }
  const ships = SHIP_PLAN.map(([n, off, st, cur, pr]) => {
    const s = makeShipment(n, off, st, cur);
    return { s, pr: pr ?? 0.5 };
  });
  db.shipments = ships.map(x => x.s).sort((a, b) => b.id.localeCompare(a.id));

  // ---------- opening balances (from shipments 18/19 already in stock) ----------
  const openDate = D(START - 1);
  for (const { s } of ships.filter(x => x.s.departDate < openDate)) {
    // goods + costs of old shipments were settled before the system start: book them straight to transit, then receive.
    const total = r2(s.goodsUsd * s.rate + sumBy(s.costs, c => c.amount));
    postJE(db, {
      date: openDate,
      memo: `رصيد افتتاحي - بضاعة الشحنة ${s.id}`,
      source: { kind: 'opening', ref: s.id },
      lines: [
        { account: ACC.transit, debit: total, credit: 0 },
        { account: ACC.retained, debit: 0, credit: total },
      ],
    });
    receiveShipment(db, s.id, addDays(s.departDate, 4));
    const rec = db.journal[db.journal.length - 1];
    rec.date = openDate;
  }
  postJE(db, {
    date: openDate,
    memo: 'القيد الافتتاحي عند بدء تشغيل النظام',
    source: { kind: 'opening' },
    lines: [
      { account: ACC.cash, debit: 85000, credit: 0 },
      { account: ACC.bankNcb, debit: 3740000, credit: 0 },
      { account: ACC.bankRajhi, debit: 610000, credit: 0 },
      { account: ACC.vehicles, debit: 780000, credit: 0 },
      { account: ACC.furniture, debit: 145000, credit: 0 },
      { account: ACC.computers, debit: 62000, credit: 0 },
      { account: ACC.accDep, debit: 0, credit: 214000 },
      { account: ACC.eosb, debit: 0, credit: 96500 },
      { account: ACC.prepaid, debit: 38000, credit: 0 },
      { account: ACC.capital, debit: 0, credit: 4500000 },
      { account: ACC.partner, debit: 0, credit: 120000 },
      { account: ACC.retained, debit: 0, credit: 529500 },
    ],
  });

  // ---------- daily simulation ----------
  const custs = db.customers.filter(c => c.id !== 'C-0001');
  const reps = db.reps;
  const nowH = new Date().getHours() + new Date().getMinutes() / 60;
  const cutoffToday = Math.max(11.5, Math.min(nowH, 17));
  const shipEvents = ships.filter(x => x.s.departDate >= openDate);
  const lateCustomer = 'C-0017';
  const slowPayers = new Set(custs.filter((_, i) => i % 7 === 3).map(c => c.id));
  const lastPaid: Record<string, string> = {};
  const custOpen = new Map<string, number>();

  function priceFor(c: Customer, pid: string) {
    const p = prodById.get(pid)!;
    return c.priceList === 'key' ? p.priceKey : c.priceList === 'retail' ? p.priceRetail : p.priceWholesale;
  }
  function makeItems(c: Customer, date: string) {
    const big = c.type === 'هايبر ماركت' || c.type === 'جملة',
      mid = c.type === 'سوبرماركت' || c.id === lateCustomer;
    const nItems = big ? rng.int(4, 8) : mid ? rng.int(3, 5) : rng.int(2, 4);
    const ids = db.products.map(p => p.id);
    const picked = new Set<string>();
    for (let k = 0; k < nItems * 2 && picked.size < nItems; k++)
      picked.add(
        rng.weighted(
          ids,
          ids.map(i => DEMAND[i]),
        ),
      );
    const items = [] as { productId: string; qty: number; price: number; discPct?: number }[];
    for (const pid of picked) {
      let qty = big ? rng.int(3, 12) : mid ? rng.int(2, 5) : rng.int(1, 3);
      const avail = stockOf(db, pid);
      if (avail < qty + 5) continue;
      const promo = db.promotions.find(
        pr => pr.status !== 'ended' && pr.productIds.includes(pid) && pr.from <= date && pr.to >= date,
      );
      if (promo) {
        qty += rng.int(1, 3);
        promo.soldCartons += qty;
      }
      items.push({ productId: pid, qty, price: priceFor(c, pid), discPct: promo ? promo.discPct : big && qty >= 15 ? 2 : 0 });
    }
    return items;
  }
  function tryInvoice(args: Parameters<typeof postInvoice>[1]): Invoice | null {
    try {
      return postInvoice(db, args);
    } catch {
      return null;
    }
  }

  // promotions in the window
  db.promotions.push(
    {
      id: 'PR-011',
      name: 'عرض العودة للمدارس',
      productIds: ['HN-101', 'HN-133', 'HN-151'],
      discPct: 7,
      from: D(-118),
      to: D(-88),
      target: 'المقاصف المدرسية والبقالات',
      status: 'ended',
      soldCartons: 0,
      reason: 'بداية العام الدراسي',
    },
    {
      id: 'PR-014',
      name: 'تصريف غزل البنات قبل الانتهاء',
      productIds: ['HN-163'],
      discPct: 15,
      from: D(-6),
      to: D(14),
      target: 'البقالات والتموينات',
      status: 'active',
      soldCartons: 0,
      reason: 'دفعات قريبة الانتهاء',
    },
    {
      id: 'PR-015',
      name: 'عرض شتاء الشوكولا',
      productIds: ['HN-143', 'HN-144', 'HN-141'],
      discPct: 5,
      from: D(-20),
      to: D(20),
      target: 'السوبرماركت والهايبر',
      status: 'active',
      soldCartons: 0,
      reason: 'موسم الشتاء',
    },
    {
      id: 'PR-016',
      name: 'عرض رمضان على الحلويات الشامية',
      productIds: ['HN-161', 'HN-162', 'HN-171', 'HN-152'],
      discPct: 8,
      from: D(40),
      to: D(70),
      target: 'كل العملاء',
      status: 'scheduled',
      soldCartons: 0,
      reason: 'موسم رمضان',
    },
  );

  for (let off = START; off <= 0; off++) {
    const date = D(off);
    const wd = weekday(date);
    const isToday = off === 0;

    // shipment milestones
    for (const { s } of shipEvents) {
      const dep = s.departDate;
      if (date === dep && s.cur >= 1) {
        for (const [supId, usd] of goodsBySupplier(s)) {
          const bill = postBill(db, {
            supplierId: supId,
            date,
            dueDate: addDays(date, 30),
            ref: `CI-${s.id.slice(-3)}-${supId.slice(-2)}`,
            desc: `بضاعة الشحنة ${s.id}`,
            amount: r2(usd * s.rate),
            vat: 0,
            currency: 'USD',
            amountFx: usd,
            shipmentId: s.id,
            debitAccount: ACC.transit,
          });
          const sup = db.suppliers.find(x => x.id === supId)!;
          const advUsd = r2(usd * 0.3);
          postVoucher(db, {
            kind: 'payment',
            date,
            partyType: 'supplier',
            partyId: sup.id,
            partyName: sup.name,
            method: 'transfer',
            cashAccount: ACC.bankNcb,
            amount: advUsd,
            currency: 'USD',
            rate: 3.75,
            allocations: [{ docId: bill.id, amount: r2(advUsd * 3.75) }],
            memo: `دفعة 30% مقدمة - ${s.id}`,
            ref: `SWIFT-${s.id.slice(-3)}${supId.slice(-1)}A`,
            user: 'نورة العتيبي',
          });
        }
        const insurer = db.suppliers.find(x => x.id === 'S-0024')!;
        const ins = s.costs.find(c => c.key === 'insurance')!;
        const ib = postBill(db, {
          supplierId: 'S-0024',
          date,
          dueDate: date,
          ref: `POL-${s.id.slice(-3)}`,
          desc: `تأمين ${s.id}`,
          amount: ins.amount,
          vat: 0,
          currency: 'SAR',
          amountFx: ins.amount,
          shipmentId: s.id,
          debitAccount: ACC.transit,
        });
        postVoucher(db, {
          kind: 'payment',
          date,
          partyType: 'supplier',
          partyId: insurer.id,
          partyName: insurer.name,
          method: 'transfer',
          cashAccount: ACC.bankRajhi,
          amount: ins.amount,
          allocations: [{ docId: ib.id, amount: ins.amount }],
          memo: `قسط تأمين ${s.id}`,
          user: 'أحمد عبدالقادر',
        });
        const syF = s.costs.find(c => c.key === 'sy_freight')!;
        postBill(db, {
          supplierId: 'S-0021',
          date,
          dueDate: addDays(date, 15),
          ref: `TR-${s.id.slice(-3)}A`,
          desc: `نقل داخلي سوريا ${s.id}`,
          amount: syF.amount,
          vat: 0,
          currency: 'SAR',
          amountFx: syF.amount,
          shipmentId: s.id,
          debitAccount: ACC.transit,
        });
      }
      if (s.cur >= 3 && date === addDays(dep, 1)) {
        const lines = s.costs.filter(c => c.key === 'transship' || c.key === 'jo_transit' || c.key === 'main_freight');
        postBill(db, {
          supplierId: 'S-0021',
          date,
          dueDate: addDays(date, 15),
          ref: `TR-${s.id.slice(-3)}B`,
          desc: `مناقلة ونقل وترانزيت ${s.id}`,
          amount: sumBy(lines, c => c.amount),
          vat: 0,
          currency: 'SAR',
          amountFx: sumBy(lines, c => c.amount),
          shipmentId: s.id,
          debitAccount: ACC.transit,
        });
      }
      if (s.cur >= 7 && date === addDays(dep, s.id === 'SH-2026-029' ? 3 : 2)) {
        const lines = s.costs.filter(c => ['duty', 'clearance', 'sfda', 'port'].includes(c.key));
        const vat = lines.find(c => c.key === 'duty')!.vatRecoverable ?? 0;
        const b = postBill(db, {
          supplierId: 'S-0022',
          date,
          dueDate: date,
          ref: `CB-${s.id.slice(-3)}`,
          desc: `رسوم جمركية وتخليص ${s.id}`,
          amount: sumBy(lines, c => c.amount),
          vat,
          currency: 'SAR',
          amountFx: sumBy(lines, c => c.amount),
          shipmentId: s.id,
          debitAccount: ACC.transit,
        });
        postVoucher(db, {
          kind: 'payment',
          date,
          partyType: 'supplier',
          partyId: 'S-0022',
          partyName: db.suppliers.find(x => x.id === 'S-0022')!.name,
          method: 'transfer',
          cashAccount: ACC.bankNcb,
          amount: r2(b.amount + b.vat),
          allocations: [{ docId: b.id, amount: r2(b.amount + b.vat) }],
          memo: `سداد رسوم ${s.id} عبر سداد`,
          ref: `SADAD-${s.id.slice(-3)}`,
          user: 'نورة العتيبي',
        });
      }
      if (s.status === 'delivered' && date === addDays(dep, 4)) {
        receiveShipment(db, s.id, date, 'جمال الكردي');
        for (const bill of db.bills.filter(b => b.shipmentId === s.id && b.currency === 'USD')) {
          const sup = db.suppliers.find(x => x.id === bill.supplierId)!;
          const out = billOutstanding(db).get(bill.id) ?? 0;
          const finUsd = Math.ceil((out / 3.75) * 100) / 100;
          if (off < -3 && out > 0.01)
            postVoucher(db, {
              kind: 'payment',
              date: addDays(date, 1),
              partyType: 'supplier',
              partyId: sup.id,
              partyName: sup.name,
              method: 'transfer',
              cashAccount: ACC.bankNcb,
              amount: finUsd,
              currency: 'USD',
              rate: 3.75,
              allocations: [{ docId: bill.id, amount: Math.min(out, r2(finUsd * 3.75)) }],
              memo: `الدفعة النهائية 70% - ${s.id}`,
              ref: `SWIFT-${s.id.slice(-3)}${bill.supplierId.slice(-1)}B`,
              user: 'نورة العتيبي',
            });
        }
      }
    }
    // pay carrier bills ~15 days after
    if (wd === 0) {
      const bo = billOutstanding(db);
      const due = db.bills.filter(b => b.supplierId === 'S-0021' && b.dueDate <= date && (bo.get(b.id) ?? 0) > 0.01);
      if (due.length) {
        const amt = sumBy(due, b => bo.get(b.id)!);
        postVoucher(db, {
          kind: 'payment',
          date,
          partyType: 'supplier',
          partyId: 'S-0021',
          partyName: db.suppliers.find(x => x.id === 'S-0021')!.name,
          method: 'transfer',
          cashAccount: ACC.bankRajhi,
          amount: amt,
          allocations: due.map(b => ({ docId: b.id, amount: bo.get(b.id)! })),
          memo: `سداد فواتير النقل (${due.length})`,
          user: 'أحمد عبدالقادر',
        });
      }
    }

    const dayQueue: { time: string; run: () => void }[] = [];
    if (wd !== 5) {
      // van and key-account sales
      const todays = custs.filter(c => c.visitDays.includes(wd));
      todays.forEach((c, k) => {
        if (!rng.chance(c.type === 'هايبر ماركت' || c.type === 'جملة' ? 0.72 : 0.6)) return;
        const hour = 8 + (k % 9) + rng.float(0, 0.9);
        if (isToday && hour > cutoffToday) return;
        const items = makeItems(c, date);
        if (!items.length) return;
        const credit =
          c.creditLimit > 0 &&
          c.status === 'active' &&
          (c.id !== lateCustomer || (custOpen.get(c.id) ?? 0) < c.creditLimit * 0.86);
        const payment = credit ? 'credit' : rng.chance(0.68) ? 'cash' : 'mada';
        const time = `${pad(Math.floor(hour), 2)}:${pad(Math.floor((hour % 1) * 60), 2)}`;
        dayQueue.push({
          time,
          run: () => {
            const posted = tryInvoice({
              date,
              time,
              customerId: c.id,
              repId: c.repId,
              channel: c.type === 'جملة' ? 'warehouse' : 'van',
              payment,
              items,
              user: reps.find(r => r.id === c.repId)?.name,
            });
            if (posted && c.id === lateCustomer && payment === 'credit')
              custOpen.set(c.id, (custOpen.get(c.id) ?? 0) + posted.total);
          },
        });
      });
    }
    // showroom POS walk-ins
    const walkins = wd === 5 ? rng.int(2, 4) : rng.int(3, 7);
    for (let k = 0; k < walkins; k++) {
      const hour = 9 + rng.float(0, 9);
      if (isToday && hour > cutoffToday) continue;
      const c = db.customers[0];
      const ids = db.products.map(p => p.id);
      const items = Array.from({ length: rng.int(1, 3) }, () =>
        rng.weighted(
          ids,
          ids.map(i => DEMAND[i]),
        ),
      )
        .filter((v, i, a) => a.indexOf(v) === i && stockOf(db, v) > 8)
        .map(pid => ({ productId: pid, qty: rng.int(1, 2), price: prodById.get(pid)!.priceRetail }));
      const time = `${pad(Math.floor(hour), 2)}:${pad(Math.floor((hour % 1) * 60), 2)}`,
        payment = rng.chance(0.55) ? ('mada' as const) : ('cash' as const);
      if (items.length)
        dayQueue.push({
          time,
          run: () => {
            tryInvoice({ date, time, customerId: c.id, channel: 'pos', payment, items, user: 'منيرة القحطاني' });
          },
        });
    }
    dayQueue.sort((a, b) => a.time.localeCompare(b.time)).forEach(q => q.run());

    // customer collections
    if (wd !== 5) {
      const out = invoiceOutstanding(db);
      for (const c of custs.filter(x => x.creditLimit > 0)) {
        if (c.id === lateCustomer) continue;
        if (!rng.chance(slowPayers.has(c.id) ? 0.07 : 0.2)) continue;
        if (lastPaid[c.id] && diffDays(date, lastPaid[c.id]) < 7) continue;
        const grace = slowPayers.has(c.id) ? rng.int(15, 45) : rng.int(-5, 6);
        const open = db.invoices.filter(
          i =>
            i.customerId === c.id && i.payment === 'credit' && (out.get(i.id) ?? 0) > 0.01 && addDays(i.dueDate, grace) <= date,
        );
        if (!open.length) continue;
        let amount = sumBy(open, i => out.get(i.id)!);
        if (rng.chance(0.25)) amount = Math.round((amount * rng.float(0.4, 0.8)) / 100) * 100;
        if (amount < 50) continue;
        const method = rng.weighted(['transfer', 'cheque', 'cash'] as const, [0.6, 0.25, 0.15]);
        const { allocations, unallocated } = autoAllocate(
          open.map(i => ({ id: i.id, date: i.date, outstanding: out.get(i.id)! })),
          amount,
        );
        const rep = reps.find(r => r.id === c.repId);
        postVoucher(db, {
          kind: 'receipt',
          date,
          partyType: 'customer',
          partyId: c.id,
          partyName: c.name,
          method,
          cashAccount:
            method === 'transfer'
              ? rng.chance(0.6)
                ? ACC.bankNcb
                : ACC.bankRajhi
              : method === 'cash'
                ? ACC.repCash
                : ACC.cheques,
          amount,
          allocations,
          memo: `تحصيل ${arInvoices(allocations.length)}`,
          ref: method === 'transfer' ? `TRF${rng.int(100000, 999999)}` : undefined,
          chequeNo: method === 'cheque' ? String(rng.int(100000, 999999)) : undefined,
          chequeBank: method === 'cheque' ? rng.pick(['البنك الأهلي', 'الراجحي', 'بنك الرياض', 'البلاد', 'الإنماء']) : undefined,
          chequeDue: method === 'cheque' ? addDays(date, rng.int(0, 25)) : undefined,
          user: method === 'cash' ? rep?.name : 'ريم الشهري',
          time: `${pad(rng.int(9, 16), 2)}:${pad(rng.int(0, 59), 2)}`,
        });
        // cash collected by a rep stays in his custody until settled
        if (method === 'cash' && rep) {
          const v = db.vouchers[db.vouchers.length - 1];
          const l = db.journal[db.journal.length - 1].lines[0];
          l.party = rep.id;
          v.cashAccount = ACC.repCash;
          v.partyId = c.id;
        }
        void unallocated;
        lastPaid[c.id] = date;
      }
      // cheques that reached their due date get collected
      for (const v of db.vouchers)
        if (v.chequeStatus === 'collecting' && v.chequeDue! <= date && !isToday) clearCheque(db, v.id, v.chequeDue!);
    }

    // end of day: reps hand over cash, mada batch settles (not for today: still open)
    if (!isToday) {
      const repCash = partyBalances(db, ACC.repCash);
      for (const r of reps) {
        const bal = repCash.get(r.id) ?? 0;
        if (bal > 0.01 && !(off === -1 && r.id === 'R-06'))
          postVoucher(db, {
            kind: 'receipt',
            date,
            partyType: 'rep',
            partyId: r.id,
            partyName: r.name,
            method: 'cash',
            cashAccount: ACC.cash,
            amount: bal,
            memo: 'توريد العهدة النقدية نهاية اليوم',
            user: 'أحمد عبدالقادر',
            time: '18:30',
          });
      }
      const madaBal = db.journal.reduce(
        (s, j) => s + j.lines.filter(l => l.account === ACC.mada).reduce((a, l) => a + l.debit - l.credit, 0),
        0,
      );
      if (madaBal > 0.01) {
        const fee = r2(Math.min(madaBal * 0.008, 10 * 12));
        postJE(db, {
          date,
          memo: 'تسوية مبيعات مدى اليومية (البنك الأهلي)',
          source: { kind: 'adjustment' },
          lines: [
            { account: ACC.bankNcb, debit: r2(madaBal - fee), credit: 0 },
            { account: ACC.bankFees, debit: fee, credit: 0 },
            { account: ACC.mada, debit: 0, credit: r2(madaBal) },
          ],
        });
      }
      if (wd === 4) {
        const cashBal = db.journal.reduce(
          (s, j) => s + j.lines.filter(l => l.account === ACC.cash).reduce((a, l) => a + l.debit - l.credit, 0),
          0,
        );
        const dep = Math.floor((cashBal - 25000) / 1000) * 1000;
        if (dep > 0)
          postJE(db, {
            date,
            memo: 'إيداع نقدية الصندوق في البنك الأهلي',
            source: { kind: 'adjustment' },
            lines: [
              { account: ACC.bankNcb, debit: dep, credit: 0 },
              { account: ACC.cash, debit: 0, credit: dep },
            ],
            user: 'أحمد عبدالقادر',
          });
      }
    }

    // operating expenses
    const dom = parse(date).getDate();
    const exp = (
      account: string,
      partyName: string,
      gross: number,
      memo: string,
      vat = true,
      method: 'transfer' | 'cash' = 'transfer',
    ) =>
      postVoucher(db, {
        kind: 'payment',
        date,
        partyType: 'expense',
        partyId: account,
        partyName,
        method,
        cashAccount: method === 'cash' ? ACC.cash : ACC.bankRajhi,
        amount: gross,
        expenseAccount: account,
        vatAmount: vat ? r2((gross * 15) / 115) : 0,
        memo,
        user: 'أحمد عبدالقادر',
        time: '11:15',
      });
    if (dom === 1) exp(ACC.rent, 'شركة المستودعات المتحدة (المؤجر)', 51750, 'إيجار المستودع والمعرض الشهري');
    if (dom === 3) exp(ACC.utilities, 'الشركة السعودية للكهرباء', r2(7200 + rng.int(-900, 900)), 'فاتورة الكهرباء');
    if (dom === 5) exp(ACC.telecom, 'شركة الاتصالات', 1495, 'اتصالات وإنترنت وتتبع المركبات');
    if (wd === 6 && !isToday)
      exp(ACC.fuel, 'محطات الوقود (بطاقات الأسطول)', r2(2900 + rng.int(-300, 500)), 'شحن بطاقات وقود الأسطول');
    if (rng.chance(0.05) && !isToday)
      exp(ACC.maint, 'ورشة الصناعية للصيانة', r2(rng.int(4, 26) * 115), 'صيانة مركبة توزيع', true, 'cash');
    if (rng.chance(0.03) && !isToday)
      exp(ACC.govFees, 'منصة أبشر/مقيم', r2(rng.int(3, 10) * 1000 + 650), 'تجديد إقامات ورسوم مكتب العمل', false);
    if (dom === 15) exp(ACC.marketing, 'مطبعة الإبداع', 3450, 'مطبوعات وعروض نقاط البيع');

    // month end: payroll, depreciation
    if (dom === 27 && !isToday) {
      const lines = db.employees
        .filter(e => e.status !== 'terminated')
        .map(e => {
          const gosiBase = e.basic + e.housing;
          const gosiEmp = e.saudi ? r2(gosiBase * 0.0975) : 0,
            gosiCo = e.saudi ? r2(gosiBase * 0.1175) : r2(gosiBase * 0.02);
          const overtime = e.dept === 'المستودع' ? rng.int(0, 6) * 50 : 0;
          const deductions = rng.chance(0.08) ? rng.int(1, 4) * 100 : 0;
          return {
            employeeId: e.id,
            basic: e.basic,
            housing: e.housing,
            transport: e.transport,
            other: e.other,
            overtime,
            deductions,
            gosiEmp,
            gosiCo,
            net: r2(e.basic + e.housing + e.transport + e.other + overtime - deductions - gosiEmp),
          };
        });
      const gross = sumBy(lines, l => l.basic + l.housing + l.transport + l.other + l.overtime);
      const ded = sumBy(lines, l => l.deductions),
        gEmp = sumBy(lines, l => l.gosiEmp),
        gCo = sumBy(lines, l => l.gosiCo),
        net = sumBy(lines, l => l.net);
      const je = postJE(db, {
        date,
        memo: `مسير رواتب ${monthKey(date)}`,
        source: { kind: 'payroll', ref: monthKey(date) },
        user: 'فيصل الحربي',
        lines: [
          { account: ACC.wages, debit: r2(gross - ded), credit: 0 },
          { account: ACC.gosiExp, debit: gCo, credit: 0 },
          { account: ACC.salaries, debit: 0, credit: net },
          { account: ACC.gosi, debit: 0, credit: r2(gEmp + gCo) },
        ],
      });
      postJE(db, {
        date: addDays(date, 1),
        memo: `صرف رواتب ${monthKey(date)} عبر نظام حماية الأجور`,
        source: { kind: 'payroll', ref: monthKey(date) },
        user: 'نورة العتيبي',
        lines: [
          { account: ACC.salaries, debit: net, credit: 0 },
          { account: ACC.bankNcb, debit: 0, credit: net },
        ],
      });
      postJE(db, {
        date: addDays(date, 2),
        memo: `سداد اشتراكات التأمينات الاجتماعية ${monthKey(date)}`,
        source: { kind: 'payroll', ref: monthKey(date) },
        user: 'نورة العتيبي',
        lines: [
          { account: ACC.gosi, debit: r2(gEmp + gCo), credit: 0 },
          { account: ACC.bankNcb, debit: 0, credit: r2(gEmp + gCo) },
        ],
      });
      db.payroll.push({ month: monthKey(date), status: 'paid', jeId: je.id, lines });
      postJE(db, {
        date,
        memo: `إهلاك الأصول الثابتة ${monthKey(date)}`,
        source: { kind: 'depreciation' },
        lines: [
          { account: ACC.depreciation, debit: 15750, credit: 0 },
          { account: ACC.accDep, debit: 0, credit: 15750 },
        ],
      });
    }

    // quarterly VAT return: the closed quarter is netted and the difference paid through SADAD
    if (dom === 26 && [0, 3, 6, 9].includes(parse(date).getMonth()) && !isToday) {
      const qEnd = addDays(`${date.slice(0, 8)}01`, -1),
        t = ledgerTotals(db, { to: qEnd });
      const o = t.get(ACC.vatOut),
        i = t.get(ACC.vatIn);
      const out = r2((o?.credit ?? 0) - (o?.debit ?? 0)),
        inp = r2((i?.debit ?? 0) - (i?.credit ?? 0));
      const used = Math.min(out, inp),
        pay = r2(out - used);
      if (out > 0)
        postJE(db, {
          date,
          memo: `إقفال وسداد ضريبة القيمة المضافة للربع المنتهي في ${qEnd}`,
          source: { kind: 'adjustment', ref: 'VAT' },
          user: 'نورة العتيبي',
          lines: [
            { account: ACC.vatOut, debit: out, credit: 0 },
            { account: ACC.vatIn, debit: 0, credit: used },
            { account: ACC.bankNcb, debit: 0, credit: pay },
          ],
        });
    }

    // expired stock found during monthly QA gets disposed (only older than two weeks, the rest awaits a decision)
    if (dom === 20 && off < -14) {
      for (const b of db.batches.filter(x => x.qty > 0 && x.expiryDate <= date && x.status === 'available'))
        disposeBatch(db, b.id, b.qty, 'انتهاء الصلاحية - محضر إتلاف بإشراف البلدية', date, 'هاني سليمان');
    }
  }

  // ---------- invoices ZATCA has not accepted yet ----------
  const b2b = db.invoices.filter(i => i.kind === 'standard' && diffDays(TODAY, i.date) <= 3);
  if (b2b.length > 2) {
    Object.assign(b2b[b2b.length - 2].zatca, {
      status: 'rejected',
      error: 'BR-KSA-63: رمز البريد في عنوان المشتري يجب أن يكون 5 أرقام',
    });
    Object.assign(b2b[b2b.length - 1].zatca, { status: 'pending' });
  }

  // ---------- a few returns ----------
  const retCandidates = db.invoices.filter(
    i => i.payment === 'credit' && i.lines.length >= 3 && diffDays(TODAY, i.date) < 50 && diffDays(TODAY, i.date) > 3,
  );
  for (let k = 0; k < 6 && retCandidates.length; k++) {
    const inv = retCandidates[(k * 37) % retCandidates.length];
    const l = inv.lines[0];
    try {
      postCreditNote(db, {
        date: addDays(inv.date, 3),
        invoiceId: inv.id,
        lines: [{ batchId: l.batchId, qty: Math.max(1, Math.floor(l.qty / 3)) }],
        reason: ['كراتين متضررة أثناء النقل', 'خطأ في الصنف', 'تاريخ قريب حسب سياسة العميل'][k % 3],
        restock: k % 3 === 1,
        user: 'لينا الأحمد',
      });
    } catch {
      /* ignore */
    }
  }

  // ---------- current state of in-transit shipments ----------
  for (const { s, pr } of ships) {
    if (s.status === 'delivered') continue;
    const stageStart = [0, 0.02, 0.21, 0.215, 0.23, 0.33, 0.34, 0.35, 1];
    const p0 = stageStart[s.cur] ?? 0,
      p1 = stageStart[s.cur + 1] ?? 1;
    s.progress = s.status === 'loading' ? ORIGIN_PROGRESS[SHIP_GROUP[Number(s.id.slice(-3))]] : +(p0 + (p1 - p0) * pr).toFixed(3);
    s.speed = s.status === 'in_transit' && s.cur === 7 ? 86 : s.status === 'in_transit' ? 52 : 0;
    s.stages.forEach((st, i) => {
      if (i < s.cur) st.actual = st.actual ?? st.planned;
    });
  }
  const sh31 = db.shipments.find(s => s.id === 'SH-2026-031')!;
  sh31.events = [
    { time: at(sh31.departDate, 0), text: 'اكتمل التحميل وختم المقطورة بالرصاص رقم 448213', kind: 'ok' },
    { time: at(sh31.departDate, 9), text: 'وصلت الشاحنة السورية إلى معبر نصيب', kind: 'info' },
    { time: at(sh31.departDate, 15), text: 'تمت المناقلة إلى المقطورة المبرّدة السعودية، 30 طبلية دون نقص', kind: 'ok' },
    { time: at(sh31.departDate, 24), text: 'إنهاء معاملة الترانزيت في جابر', kind: 'ok' },
    { time: at(sh31.departDate, 36), text: 'تم الفسح الجمركي في الحديثة وصدور إذن الغذاء والدواء', kind: 'ok' },
    { time: at(sh31.departDate, 50), text: 'ارتفاع حرارة المقطورة إلى 19.4° لمدة 40 دقيقة ثم عادت للطبيعي', kind: 'warn' },
    { time: at(sh31.departDate, 54), text: 'المساعد الذكي اقترح موعد تفريغ مبكر لتجنب ازدحام المستودع', kind: 'ai' },
  ];
  const sh29 = db.shipments.find(s => s.id === 'SH-2026-029')!;
  sh29.events = [
    { time: at(sh29.departDate, 0), text: 'اكتمل التحميل في حماة', kind: 'ok' },
    { time: at(sh29.departDate, 34), text: 'وصلت الشاحنة لمنفذ الحديثة', kind: 'info' },
    { time: at(sh29.departDate, 38), text: 'سحب عينات مختبر الغذاء والدواء لصنف معمول بالتمر', kind: 'warn' },
    { time: at(sh29.departDate, 62), text: 'تأخر نتيجة المختبر، تكلفة أرضيات إضافية 1,450 ر.س', kind: 'bad' },
  ];
  const sh32 = db.shipments.find(s => s.id === 'SH-2026-032')!;
  sh32.events = [
    { time: at(sh32.departDate, 0), text: 'اكتمل التحميل في دمشق', kind: 'ok' },
    { time: at(sh32.departDate, 9), text: 'عبور نصيب والمناقلة', kind: 'ok' },
    { time: at(sh32.departDate, 20), text: 'دخول الأردن عبر جابر', kind: 'info' },
  ];

  // ---------- expiry spread: older leftovers of slow movers age into the alert windows ----------
  const OFFS = [-9, -3, 8, 17, 26, 36, 44, 57, 66, 75, 88];
  const soldAfter = (bid: string, d: string) => db.invoices.some(i => i.date >= d && i.lines.some(l => l.batchId === bid));
  const pool = db.batches
    .filter(b => b.qty >= 6 && b.status === 'available')
    .sort((a, b) => DEMAND[a.productId] - DEMAND[b.productId] || a.receivedDate.localeCompare(b.receivedDate));
  const used = new Set<string>();
  for (const o of OFFS) {
    const exp = D(o);
    const b = pool.find(
      x => !used.has(x.id) && !used.has('p' + x.productId + o) && (o > 0 || !soldAfter(x.id, exp)) && x.receivedDate < D(-20),
    );
    if (!b) continue;
    used.add(b.id);
    const p = prodById.get(b.productId)!;
    b.expiryDate = exp;
    b.productionDate = addDays(exp, -Math.round(p.shelfLifeMonths * 30.4));
  }

  // ---------- batch status ----------
  for (const b of db.batches) {
    if (b.qty > 0 && b.expiryDate <= TODAY && b.status === 'available') b.status = 'expired';
  }
  const sh30b = db.batches.filter(b => b.shipmentId === 'SH-2026-030');
  if (sh30b[2]) sh30b[2].status = 'quarantine';
  const holdB = db.batches.find(b => b.productId === 'HN-123' && b.qty > 0 && b.status === 'available');
  if (holdB) holdB.status = 'hold';

  buildToday(db, rng);
  buildPeripheral(db, rng);
  return db;
}

function buildToday(db: DB, rng: ReturnType<typeof makeRng>) {
  const wd = weekday(TODAY);
  const todayInv = db.invoices.filter(i => i.date === TODAY);
  for (const r of db.reps) {
    const day = db.customers.filter(c => c.repId === r.id && c.visitDays.includes(wd === 5 ? 6 : wd));
    const route = [
      ...day,
      ...db.customers
        .filter(c => c.repId === r.id && !day.includes(c) && c.status !== 'hold')
        .slice(0, Math.max(0, 8 - day.length)),
    ];
    let nextSet = false;
    route.forEach((c, k) => {
      const inv = todayInv.find(i => i.customerId === c.id);
      const planned = `${pad(8 + k, 2)}:${k % 2 ? '30' : '00'}`;
      let status: 'done' | 'next' | 'planned' | 'skipped' = inv ? 'done' : 'planned';
      if (!inv && !nextSet) {
        status = 'next';
        nextSet = true;
      }
      if (!inv && k < 2 && rng.chance(0.3)) status = 'skipped';
      db.visits.push({
        repId: r.id,
        customerId: c.id,
        date: TODAY,
        plannedTime: planned,
        status,
        invoiceId: inv?.id,
        amount: inv?.total,
        checkIn: inv?.time,
        note: status === 'skipped' ? 'المحل مغلق' : undefined,
      });
    });
    const last = db.visits.filter(v => v.repId === r.id && v.status === 'done').pop();
    if (last) {
      const c = db.customers.find(x => x.id === last.customerId)!;
      r.lat = c.lat + 0.004;
      r.lon = c.lon - 0.003;
    }
    // morning van load minus what was sold today
    const sold = new Map<string, number>();
    for (const i of todayInv.filter(x => x.repId === r.id))
      for (const l of i.lines) sold.set(l.productId, (sold.get(l.productId) ?? 0) + l.qty);
    const top = [...db.products].sort((a, b) => DEMAND[b.id] - DEMAND[a.id]).slice(0, 12);
    for (const p of top) {
      const b = db.batches
        .filter(x => x.productId === p.id && x.status === 'available' && x.qty > 0)
        .sort((a, b2) => a.expiryDate.localeCompare(b2.expiryDate))[0];
      if (!b) continue;
      const loaded = rng.int(8, 22) + (sold.get(p.id) ?? 0);
      const left = Math.min(b.qty, Math.max(0, loaded - (sold.get(p.id) ?? 0)));
      if (left > 0) db.vanStock.push({ repId: r.id, productId: p.id, batchId: b.id, qty: left });
    }
  }
}

function buildPeripheral(db: DB, rng: ReturnType<typeof makeRng>) {
  // purchase orders mirror the shipments, plus open ones
  for (const s of db.shipments) {
    const lines = Object.values(
      s.pallets.reduce<Record<string, { productId: string; qty: number; priceUsd: number }>>((m, p) => {
        const pr = db.products.find(x => x.id === p.productId)!;
        (m[p.productId] ||= { productId: p.productId, qty: 0, priceUsd: pr.costUsd }).qty += p.cartons;
        return m;
      }, {}),
    );
    db.pos.push({
      id: s.poIds[0],
      supplierId: s.supplierId,
      date: addDays(s.departDate, -12),
      status: s.status === 'delivered' ? 'received' : s.status === 'loading' ? 'loading' : 'shipped',
      currency: 'USD',
      rate: 3.75,
      incoterm: 'FCA حلب',
      paymentTerms: db.suppliers.find(x => x.id === s.supplierId)!.paymentTerms,
      lines,
      shipmentId: s.id,
      expectedDate: s.eta,
      approvedBy: 'سامر الحلبي',
    });
  }
  const mk = (
    id: string,
    sup: string,
    off: number,
    status: 'draft' | 'pending' | 'approved',
    items: [string, number][],
    note?: string,
  ) =>
    db.pos.push({
      id,
      supplierId: sup,
      date: D(off),
      status,
      currency: 'USD',
      rate: 3.75,
      incoterm: 'FCA',
      paymentTerms: db.suppliers.find(x => x.id === sup)!.paymentTerms,
      lines: items.map(([p, q]) => ({ productId: p, qty: q, priceUsd: db.products.find(x => x.id === p)!.costUsd })),
      expectedDate: D(off + 20),
      notes: note,
    });
  mk(
    'PO-2026-0210',
    'S-0008',
    -1,
    'pending',
    [
      ['HN-121', 420],
      ['HN-122', 300],
      ['HN-124', 220],
      ['HN-163', 80],
    ],
    'بانتظار اعتماد المدير العام',
  );
  mk('PO-2026-0208', 'S-0011', -3, 'approved', [
    ['HN-131', 260],
    ['HN-132', 240],
    ['HN-133', 300],
  ]);
  db.pos.sort((a, b) => b.date.localeCompare(a.date));

  // compliance documents
  const cd = (
    kind: string,
    title: string,
    ref: string,
    entity: string,
    issueOff: number,
    expOff: number,
    owner: string,
    authority: string,
  ): ComplianceDoc => ({
    id: `DOC-${pad(db.compliance.length + 1, 3)}`,
    kind,
    title,
    ref,
    entity,
    issueDate: D(issueOff),
    expiryDate: D(expOff),
    owner,
    authority,
  });
  db.compliance.push(
    cd('سجل تجاري', 'السجل التجاري الرئيسي', '1010XXXXXX', 'الشركة', -700, 395, 'فيصل الحربي', 'وزارة التجارة'),
    cd(
      'رخصة بلدية',
      'رخصة المستودع - أمانة الرياض',
      'BL-44XXX',
      'المستودع الرئيسي',
      -340,
      25,
      'فيصل الحربي',
      'أمانة منطقة الرياض',
    ),
    cd('رخصة بلدية', 'رخصة المعرض', 'BL-45XXX', 'معرض المستودع', -200, 165, 'فيصل الحربي', 'أمانة منطقة الرياض'),
    cd(
      'الدفاع المدني',
      'شهادة سلامة المنشأة',
      'CD-21XXX',
      'المستودع الرئيسي',
      -300,
      64,
      'جمال الكردي',
      'المديرية العامة للدفاع المدني',
    ),
    cd(
      'الغذاء والدواء',
      'ترخيص منشأة غذائية (مستودع)',
      'SFDA-EST-77XXX',
      'المستودع الرئيسي',
      -500,
      230,
      'هاني سليمان',
      'الهيئة العامة للغذاء والدواء',
    ),
    cd(
      'الغذاء والدواء',
      'ترخيص مستورد أغذية',
      'SFDA-IMP-12XXX',
      'الشركة',
      -420,
      12,
      'هاني سليمان',
      'الهيئة العامة للغذاء والدواء',
    ),
    cd('الغرفة التجارية', 'عضوية الغرفة التجارية', 'CH-99XXX', 'الشركة', -330, 35, 'فيصل الحربي', 'غرفة الرياض'),
    cd('الزكاة والضريبة', 'شهادة الزكاة', 'ZK-2026-XXX', 'الشركة', -170, 195, 'نورة العتيبي', 'هيئة الزكاة والضريبة والجمارك'),
    cd(
      'الزكاة والضريبة',
      'شهادة التسجيل في ضريبة القيمة المضافة',
      '310XXXXXXX00003',
      'الشركة',
      -900,
      3000,
      'نورة العتيبي',
      'هيئة الزكاة والضريبة والجمارك',
    ),
    cd(
      'الزكاة والضريبة',
      'شهادة الختم التشفيري CSID (فاتورة)',
      'CSID-PROD-XXXX',
      'نظام الفوترة',
      -300,
      64,
      'زياد الحسن',
      'هيئة الزكاة والضريبة والجمارك',
    ),
    cd('الموارد البشرية', 'شهادة السعودة (نطاقات)', 'NT-XXXX', 'الشركة', -80, 10, 'فيصل الحربي', 'وزارة الموارد البشرية'),
    cd('الموارد البشرية', 'شهادة التأمينات الاجتماعية', 'GOSI-XXXX', 'الشركة', -25, 5, 'فيصل الحربي', 'المؤسسة العامة للتأمينات'),
    cd('عقود', 'عقد إيجار المستودع', 'EJAR-XXXX', 'المستودع الرئيسي', -640, 90, 'سامر الحلبي', 'منصة إيجار'),
    cd(
      'تأمين',
      'وثيقة تأمين المخزون ضد الحريق والسرقة',
      'POL-INV-XXXX',
      'المستودع الرئيسي',
      -310,
      55,
      'نورة العتيبي',
      'شركة الأمان للتأمين',
    ),
    cd('تأمين', 'التأمين الطبي للموظفين', 'MED-XXXX', 'الموظفون', -250, 115, 'فيصل الحربي', 'شركة التأمين الطبي'),
    cd(
      'شهادات الموردين',
      'شهادة حلال - مصنع الشهباء',
      'HL-SY-2026-0310',
      'S-0007',
      -150,
      215,
      'هاني سليمان',
      'هيئة الحلال السورية',
    ),
    cd('شهادات الموردين', 'شهادة حلال - الفيحاء', 'HL-SY-2026-0321', 'S-0008', -330, 30, 'هاني سليمان', 'هيئة الحلال السورية'),
    cd('شهادات الموردين', 'شهادة حلال - قاسيون', 'HL-SY-2026-0332', 'S-0009', -100, 265, 'هاني سليمان', 'هيئة الحلال السورية'),
    cd('شهادات الموردين', 'شهادة حلال - العاصي', 'HL-SY-2026-0343', 'S-0010', -355, -4, 'هاني سليمان', 'هيئة الحلال السورية'),
    cd('شهادات الموردين', 'شهادة ISO 22000 - اللاذقية', 'ISO-XXXX', 'S-0011', -200, 530, 'هاني سليمان', 'جهة مانحة دولية'),
  );
  for (const e of db.employees) {
    if (!e.saudi)
      db.compliance.push(
        cd(
          'إقامات',
          `إقامة ${e.name}`,
          e.idNo,
          e.id,
          diffDays(e.idExpiry, TODAY) - 365,
          diffDays(e.idExpiry, TODAY),
          'فيصل الحربي',
          'الجوازات',
        ),
      );
    if (e.healthCertExpiry)
      db.compliance.push(
        cd(
          'شهادات صحية',
          `شهادة صحية - ${e.name}`,
          `HC-${e.id}`,
          e.id,
          diffDays(e.healthCertExpiry, TODAY) - 365,
          diffDays(e.healthCertExpiry, TODAY),
          'فيصل الحربي',
          'أمانة منطقة الرياض (بلدي)',
        ),
      );
  }
  for (const v of db.vehicles) {
    db.compliance.push(
      cd(
        'مركبات',
        `استمارة ${v.model} (${v.plate})`,
        v.plateEn,
        v.id,
        diffDays(v.istimaraExpiry, TODAY) - 1095,
        diffDays(v.istimaraExpiry, TODAY),
        'فيصل الحربي',
        'المرور',
      ),
    );
    db.compliance.push(
      cd(
        'مركبات',
        `تأمين ${v.model} (${v.plate})`,
        `INS-${v.plateEn}`,
        v.id,
        diffDays(v.insuranceExpiry, TODAY) - 365,
        diffDays(v.insuranceExpiry, TODAY),
        'فيصل الحربي',
        'شركة التأمين',
      ),
    );
    if (v.type !== 'رافعة شوكية' && v.type !== 'سيارة إدارية')
      db.compliance.push(
        cd(
          'مركبات',
          `بطاقة تشغيل ${v.plate}`,
          `OPC-${v.plateEn}`,
          v.id,
          diffDays(v.opCardExpiry, TODAY) - 365,
          diffDays(v.opCardExpiry, TODAY),
          'فيصل الحربي',
          'هيئة النقل العام',
        ),
      );
  }
  // fleet logs
  for (const v of db.vehicles) {
    let km = v.odometer - 9000;
    for (let off = -120; off <= -1; off += rng.int(10, 30)) {
      km += rng.int(1200, 3000);
      v.maintenance.push({
        date: D(off),
        type: rng.pick(['تغيير زيت وفلاتر', 'إطارات', 'صيانة التبريد', 'فرامل', 'فحص كمبيوتر']),
        cost: rng.int(3, 28) * 50,
        km: Math.min(km, v.odometer),
        garage: rng.pick(['ورشة الصناعية للصيانة', 'الوكالة', 'مركز التبريد المتقدم']),
      });
    }
    let fk = v.odometer - 2500;
    for (let off = -28; off <= -1; off += rng.int(2, 4)) {
      fk += rng.int(150, 420);
      v.fuelLog.push({ date: D(off), liters: rng.int(40, 75), cost: r2(rng.int(40, 75) * 2.33), km: Math.min(fk, v.odometer) });
    }
  }
  // attendance this month
  const first = TODAY.slice(0, 8) + '01';
  for (let d = first; d <= TODAY; d = addDays(d, 1)) {
    const wd = weekday(d);
    for (const e of db.employees) {
      let a: Attendance;
      if (wd === 5) a = { employeeId: e.id, date: d, status: 'off' };
      else if (e.status === 'leave' && diffDays(TODAY, d) < 9) a = { employeeId: e.id, date: d, status: 'leave' };
      else if (rng.chance(0.025)) a = { employeeId: e.id, date: d, status: 'absent' };
      else {
        const late = rng.chance(0.09);
        const inM = late ? rng.int(16, 48) : rng.int(0, 12);
        a = {
          employeeId: e.id,
          date: d,
          in: `0${7 + (inM >= 60 ? 1 : 0)}:${pad(inM % 60, 2)}`,
          out: d === TODAY ? undefined : `${rng.int(16, 18)}:${pad(rng.int(0, 59), 2)}`,
          status: late ? 'late' : 'present',
        };
      }
      db.attendance.push(a);
    }
  }
  db.leaves.push(
    {
      id: 'LV-031',
      employeeId: 'E-009',
      type: 'إجازة سنوية',
      from: D(-8),
      to: D(13),
      days: 21,
      status: 'approved',
      note: 'سفر إلى بنغلاديش',
    },
    { id: 'LV-034', employeeId: 'E-013', type: 'إجازة سنوية', from: D(18), to: D(32), days: 15, status: 'pending' },
    { id: 'LV-035', employeeId: 'E-004', type: 'إجازة مرضية', from: D(-2), to: D(-1), days: 2, status: 'approved' },
    { id: 'LV-036', employeeId: 'E-021', type: 'إجازة اضطرارية', from: D(2), to: D(3), days: 2, status: 'pending' },
  );
  const cm = monthKey(TODAY);
  if (!db.payroll.find(p => p.month === cm)) {
    const lines = db.employees.map(e => {
      const g = e.basic + e.housing;
      const gosiEmp = e.saudi ? r2(g * 0.0975) : 0;
      return {
        employeeId: e.id,
        basic: e.basic,
        housing: e.housing,
        transport: e.transport,
        other: e.other,
        overtime: 0,
        deductions: 0,
        gosiEmp,
        gosiCo: e.saudi ? r2(g * 0.1175) : r2(g * 0.02),
        net: r2(e.basic + e.housing + e.transport + e.other - gosiEmp),
      };
    });
    db.payroll.push({ month: cm, status: 'draft', lines } as PayrollRun);
  }

  // quotes & orders
  const someC = db.customers.filter(c => c.type === 'هايبر ماركت' || c.type === 'سوبرماركت');
  for (let k = 0; k < 7; k++) {
    const c = someC[(k * 5) % someC.length];
    const lines = [0, 1, 2, 3].map(j => {
      const p = db.products[(k * 3 + j * 5) % db.products.length];
      return { productId: p.id, qty: rng.int(10, 40), price: p.priceKey };
    });
    db.quotes.push({
      id: `QT-2026-${pad(310 + k, 4)}`,
      date: D(-k * 3 - 1),
      customerId: c.id,
      lines,
      validTo: D(-k * 3 + 14),
      status: (['sent', 'accepted', 'draft', 'sent', 'expired', 'accepted', 'sent'] as const)[k],
    });
  }
  for (let k = 0; k < 9; k++) {
    const c = someC[(k * 3 + 1) % someC.length];
    const lines = [0, 1, 2].map(j => {
      const p = db.products[(k * 4 + j * 7) % db.products.length];
      return { productId: p.id, qty: rng.int(6, 30), price: p.priceWholesale };
    });
    db.orders.push({
      id: `SO-2026-${pad(880 + k, 4)}`,
      date: D(-(k % 3)),
      customerId: c.id,
      repId: c.repId || 'R-06',
      lines,
      deliveryDate: D(1 + (k % 3)),
      status: (['new', 'picking', 'ready', 'new', 'picking', 'delivered', 'new', 'ready', 'picking'] as const)[k],
    });
  }
  // stocktakes
  const zoneC = db.batches.filter(b => b.location.startsWith('C') && b.qty > 0).slice(0, 14);
  db.stocktakes.push({
    id: 'ST-2026-014',
    date: D(-26),
    zone: 'المنطقة A',
    status: 'posted',
    lines: db.batches
      .filter(b => b.location.startsWith('A') && b.qty > 0)
      .slice(0, 10)
      .map(b => ({ batchId: b.id, system: b.qty + 2, counted: b.qty + 2 - (rng.chance(0.2) ? 1 : 0) })),
    user: 'جمال الكردي',
  });
  db.stocktakes.push({
    id: 'ST-2026-015',
    date: TODAY,
    zone: 'المنطقة C',
    status: 'counting',
    lines: zoneC.map((b, i) => ({
      batchId: b.id,
      system: b.qty,
      counted: i < 6 ? Math.max(0, b.qty - (i === 2 ? 2 : i === 4 ? 1 : 0)) : undefined,
    })),
    user: 'راجو كومار',
  });
  // transfers & adjustments for the movements log
  const tb = db.batches.filter(b => b.qty > 30).slice(0, 5);
  tb.forEach((b, i) =>
    db.moves.push({
      id: nextSeq(db, 'MV', D(-i * 4 - 2), 'MV', 6),
      date: D(-i * 4 - 2),
      kind: 'transfer',
      productId: b.productId,
      batchId: b.id,
      qty: 20 + i * 5,
      ref: `TR-${310 + i}`,
      from: 'WH-RUH',
      to: 'WH-QAS',
      user: 'جمال الكردي',
    }),
  );

  // AI suggestions: every figure below is read from the books, stock and routes built above
  const P = new Map(db.products.map(p => [p.id, p]));
  const nearExp = db.batches
    .filter(b => b.qty > 0 && b.status === 'available')
    .sort((x, y) => x.expiryDate.localeCompare(y.expiryDate))[0];
  const nearP = P.get(nearExp.productId)!;
  const since30 = addDays(TODAY, -30);
  const recentInv = db.invoices.filter(i => i.date > since30);
  const nearBuyers = new Set(
    recentInv.filter(i => i.customerId !== 'C-0001' && i.lines.some(l => l.productId === nearP.id)).map(i => i.customerId),
  ).size;
  const sold = new Map<string, number>();
  for (const i of recentInv) for (const l of i.lines) sold.set(l.productId, (sold.get(l.productId) ?? 0) + l.qty);
  // reorder: the goods supplier whose items run out first
  const cover = (id: string) => stockOf(db, id) / Math.max(0.1, (sold.get(id) ?? 0) / 30);
  const goods = db.suppliers
    .filter(x => x.kind === 'goods')
    .map(sup => ({ sup, items: db.products.filter(p => p.supplierId === sup.id).sort((x, y) => cover(x.id) - cover(y.id)) }))
    .filter(x => x.items.length && x.sup.id !== 'S-0007');
  const need = goods.sort((x, y) => cover(x.items[0].id) - cover(y.items[0].id))[0];
  const reorder = need.items.slice(0, 4);
  db.pos.unshift({
    id: 'PO-2026-0211',
    supplierId: need.sup.id,
    date: TODAY,
    status: 'draft',
    currency: 'USD',
    rate: 3.75,
    incoterm: 'FCA',
    paymentTerms: need.sup.paymentTerms,
    expectedDate: D(need.sup.leadDays),
    notes: 'مسودة من اقتراح المساعد الذكي',
    lines: reorder.map(p => ({
      productId: p.id,
      qty: Math.max(60, Math.ceil((((sold.get(p.id) ?? 0) / 30) * 45) / 10) * 10),
      priceUsd: p.costUsd,
    })),
  });
  db.compliance.forEach((d, i) => {
    d.id = `DOC-${pad(i + 1, 3)}`;
  });
  // late payer
  const late = db.customers.find(c => c.id === 'C-0017')!;
  const outM = invoiceOutstanding(db);
  const lateOpen = db.invoices.filter(i => i.customerId === late.id && (outM.get(i.id) ?? 0) > 0.01);
  const lateBal = sumBy(lateOpen, i => outM.get(i.id)!);
  const lateDays = Math.max(0, ...lateOpen.map(i => diffDays(TODAY, i.dueDate)));
  // the visits a rep already made come first in his day
  for (const r of db.reps) {
    const vs = db.visits.filter(v => v.repId === r.id && v.date === TODAY),
      times = vs.map(v => v.plannedTime).sort();
    [
      ...vs
        .filter(v => v.status === 'done' || v.status === 'skipped')
        .sort((x, y) => (x.checkIn ?? '99').localeCompare(y.checkIn ?? '99')),
      ...vs.filter(v => v.status === 'next'),
      ...vs.filter(v => v.status === 'planned'),
    ].forEach((v, k) => {
      v.plannedTime = times[k];
    });
  }
  db.visits.sort((x, y) => x.repId.localeCompare(y.repId) || x.plannedTime.localeCompare(y.plannedTime));
  // route
  const rep = db.reps[0];
  const stops = db.visits
    .filter(v => v.repId === rep.id && (v.status === 'next' || v.status === 'planned'))
    .map(v => db.customers.find(c => c.id === v.customerId)!);
  const nowKm = routeKm(rep, stops),
    best = bestOrder(rep, stops),
    saved = Math.max(0, Math.round(nowKm - routeKm(rep, best)));
  const S = (x: Omit<Suggestion, 'status' | 'createdAt'>): Suggestion => ({
    ...x,
    status: 'pending',
    createdAt: `${TODAY}T${pad(7 + db.suggestions.length, 2)}:${pad(10 + db.suggestions.length * 7, 2)}`,
  });
  const fmtK = (n: number) => Math.round(n).toLocaleString('en-US');
  db.suggestions.push(
    S({
      id: 'AI-101',
      module: 'shipments',
      title: 'تقديم موعد تفريغ الشحنة SH-2026-031',
      body: 'الشاحنة ستصل قبل موعد التفريغ بـ 3 ساعات. حجز رصيف التفريغ رقم 2 الساعة 07:40 بدل 11:00 يتجنب تزاحم استلام SH-2026-029 ويوفر انتظار السائق.',
      impact: 'توفير 3 ساعات انتظار و 450 ر.س',
      confidence: 0.91,
      action: { kind: 'reschedule', ref: 'SH-2026-031' },
      link: '/shipments/SH-2026-031',
    }),
    S({
      id: 'AI-102',
      module: 'inventory',
      title: `تصريف دفعة ${nearP.name} قبل الانتهاء`,
      body: `الدفعة ${nearExp.lot} فيها ${nearExp.qty} كرتونة تنتهي ${fmtDate(nearExp.expiryDate)} (${relDays(diffDays(nearExp.expiryDate, TODAY))}). اشترى هذا الصنف ${arCustomers(nearBuyers)} خلال آخر 30 يوماً. الاقتراح: خصم 12% لمدة أسبوعين وتحميلها أولاً على سيارات المناديب.`,
      impact: `تجنب إتلاف بقيمة ${fmtK(nearExp.qty * nearExp.unitCost)} ر.س`,
      confidence: 0.84,
      action: { kind: 'promo', ref: nearExp.id },
      link: '/inventory/expiry',
    }),
    S({
      id: 'AI-103',
      module: 'finance',
      title: `إيقاف البيع الآجل لـ ${late.name}`,
      body: `على العميل ${fmtK(lateBal)} ر.س تعادل ${Math.round((lateBal / late.creditLimit) * 100)}% من حد الائتمان، وأقدم فاتورة متأخرة ${arDays(lateDays)} عن استحقاقها. الاقتراح: تحويله للبيع النقدي حتى السداد وإرسال كشف حساب.`,
      impact: `حماية ${fmtK(lateBal)} ر.س من التعثر`,
      confidence: 0.88,
      action: { kind: 'hold', ref: late.id },
      link: `/customers/${late.id}`,
    }),
    S({
      id: 'AI-104',
      module: 'purchasing',
      title: `إعادة طلب من ${need.sup.name}`,
      body: `${cover(reorder[0].id) < 1 ? `نفد ${reorder[0].name} من المستودع` : `أقرب صنف للنفاد هو ${reorder[0].name} والمخزون يغطي ${Math.floor(cover(reorder[0].id))} أيام`}، وزمن التوريد ${arDays(need.sup.leadDays)}. جهزت مسودة أمر الشراء PO-2026-0211 وفيها ${reorder.length} أصناف تغطي 45 يوماً.`,
      impact: 'تجنب نفاد المخزون',
      confidence: 0.79,
      action: { kind: 'po', ref: 'PO-2026-0211' },
      link: '/purchasing/orders',
    }),
    S({
      id: 'AI-105',
      module: 'distribution',
      title: `إعادة ترتيب مسار ${rep.name}`,
      body:
        saved > 0
          ? `باقي له ${arVisits(stops.length)}. ترتيبها ${[...new Set(best.map(c => c.district))].slice(0, 4).join(' ← ')} يختصر المسافة من ${Math.round(nowKm)} إلى ${Math.round(nowKm) - saved} كم.`
          : `باقي له ${arVisits(stops.length)} والترتيب الحالي هو الأقصر.`,
      impact: saved > 0 ? `توفير ${saved} كم تقريباً` : 'المسار الحالي هو الأفضل',
      confidence: 0.86,
      action: { kind: 'route', ref: rep.id },
      link: '/distribution',
    }),
    S({
      id: 'AI-106',
      module: 'compliance',
      title: 'ترخيص مستورد أغذية ينتهي خلال 12 يوماً',
      body: 'بدون تجديد الترخيص لن يتم فسح الشحنات القادمة في الحديثة. الاقتراح: فتح طلب تجديد في منصة الغذاء والدواء اليوم وإسناده إلى هاني سليمان.',
      impact: 'منع توقف الفسح',
      confidence: 0.97,
      action: { kind: 'task', ref: 'DOC-006' },
      link: '/compliance',
    }),
    S({
      id: 'AI-107',
      module: 'hr',
      title: 'تجديد إقامة أنور حسين (منتهية)',
      body: 'إقامة الموظف منتهية منذ 4 أيام وهو في إجازة سنوية. يجب تجديدها قبل عودته لتجنب الغرامة.',
      impact: 'تجنب غرامة التأخير',
      confidence: 0.95,
      action: { kind: 'task', ref: 'E-009' },
      link: '/hr',
    }),
  );
  // credit limits follow the size of each account, a few customers stay close to theirs
  const owe = partyBalances(db, ACC.ar);
  db.customers.forEach((c, i) => {
    const b = owe.get(c.id) ?? 0;
    if (c.id !== late.id && c.creditLimit && b > c.creditLimit * 0.8)
      c.creditLimit = Math.ceil((b * (i % 6 === 0 ? 1.06 : 1.3 + (i % 4) * 0.12)) / 5000) * 5000;
  });
  // audit log
  const recent = [...db.vouchers.slice(-12), ...db.invoices.slice(-10)];
  const users = ['أحمد عبدالقادر', 'ريم الشهري', 'نورة العتيبي', 'لينا الأحمد', 'جمال الكردي'];
  db.audit = recent.map((x, i): AuditEntry => {
    const isV = 'kind' in x && (x.kind === 'receipt' || x.kind === 'payment');
    return {
      id: `AU-${pad(9000 + i, 5)}`,
      time: 'date' in x ? `${x.date}T${'time' in x ? (x as Invoice).time : '10:' + pad(i * 3, 2)}` : TODAY,
      user: isV ? (x as { createdBy: string }).createdBy : users[i % users.length],
      action: isV ? 'ترحيل سند' : 'إصدار فاتورة',
      entity: isV ? 'سند' : 'فاتورة',
      ref: x.id,
      detail: isV
        ? `مبلغ ${(x as { amountSar: number }).amountSar.toLocaleString('en-US')} ر.س`
        : `مبلغ ${(x as Invoice).total.toLocaleString('en-US')} ر.س وإرسالها لزاتكا`,
      ip: `10.0.0.${20 + (i % 9)}`,
    };
  });
  db.audit.push(
    {
      id: 'AU-09101',
      time: `${D(-1)}T16:42`,
      user: 'نورة العتيبي',
      action: 'تعديل صلاحية',
      entity: 'مستخدم',
      ref: 'U-04',
      detail: 'إزالة صلاحية حذف القيود من دور المحاسب',
      ip: '10.0.0.12',
    },
    {
      id: 'AU-09102',
      time: `${D(-1)}T09:05`,
      user: 'زياد الحسن',
      action: 'تسجيل دخول فاشل',
      entity: 'أمان',
      ref: 'U-11',
      detail: '3 محاولات خاطئة، تم قفل الحساب تلقائياً',
      ip: '185.XX.XX.21',
    },
    {
      id: 'AU-09103',
      time: `${TODAY}T08:01`,
      user: SYSTEM_USER,
      action: 'نسخ احتياطي',
      entity: 'النظام',
      ref: 'BK-' + TODAY,
      detail: 'نسخة احتياطية مشفرة مكتملة (AES-256)',
      ip: '—',
    },
  );
  db.audit.sort((a, b) => b.time.localeCompare(a.time));
}
