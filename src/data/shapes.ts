import type {
  Allocation,
  Branch,
  CommissionRun,
  Company,
  ComplianceDoc,
  Customer,
  Employee,
  Lead,
  LeaveRequest,
  OrderLine,
  Pallet,
  PayrollRun,
  Picked,
  PlanTask,
  POLine,
  Product,
  Promotion,
  PurchaseOrder,
  Rep,
  SalesPlan,
  ShipDoc,
  ShipEvent,
  ShipStage,
  Spot,
  Stocktake,
  Suggestion,
  Supplier,
  Truck,
  User,
  Vehicle,
  Visit,
  WeekNote,
} from './types';
import type { CompanyData } from './companyOps';
import type { OpenDue, StockLine, VoucherInput } from './engine';
import type { Collected, Stop } from './fieldOps';
import type { OrderDraft, QuoteDraft } from './orderOps';
import type { CostEntry, Departure, Move, ShipDraft } from './shipOps';
import { MODULE_LABEL, PERM_LABEL } from './labels';
import { CUSTOMER_STATUS, CUSTOMER_TYPES, PRICE_LIST } from '../lib/customers';
import { isDay } from '../lib/dates';
import type { CommissionLine } from '../lib/plan';
import { CREDIT_PAPERS, GRADE, HEAT, SHELF, STAGE, VISIT_GOAL, VISIT_KIND } from '../lib/plan';
import { LOOKS } from '../lib/products';
import type { CountLine } from '../lib/shipForm';
import { BASIS, PAPER_STATE, STOPS } from '../lib/shipments';

/**
 * What the entry of each operation has to look like. The forms already send it this way, but on the company's server an entry can
 * also be written by hand, and a wrong number or an extra field would stay in the books for good. rules.ts then asks whether it fits
 * what is in the books.
 */

/** Says nothing when a value is as it should be, or else the place where it is not. */
type Check = (x: unknown, at: string) => string | undefined;
declare const about: unique symbol;
/** The check of a value of type T. It does not compile where another type is asked for, or where a field may be left out and it is not. */
type Is<T> = Check & { readonly [about]: [value: T, optional: undefined extends T ? 1 : 0] };
type Shape<T> = { [K in keyof Required<T>]: Is<T[K]> };
/** What came out of a visit, and what people say about one. Its number, its hour and the invoice that it led to come from the system. */
type Outcome = Pick<Visit, 'kind' | 'goal' | 'status' | 'samples' | 'result' | 'action' | 'nextDate' | 'note'>;
type Told = Outcome & Pick<Visit, 'repId' | 'customerId' | 'leadId' | 'branchId' | 'date' | 'plannedTime'>;
/** A record whose sender may not see some of its fields. The server fills them in. */
type Unseen<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

const is = <T>(ok: (x: any) => boolean) => ((x, at) => (ok(x) ? undefined : at)) as Is<T>;

/** Anything that is typed. It can be empty. */
const text = (most = 200) => is<string>(x => typeof x === 'string' && x.length <= most);
/** What has to be written: a name, a number of a document, a reason. */
const word = (most = 200) => is<string>(x => typeof x === 'string' && x.length <= most && !!x.trim());
const note = text(2000);
/** The code of a record, and the same where there may be none. */
const code = word(60),
  maybe = text(60);
const isTime = (x: unknown) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const day = is<string>(isDay),
  maybeDay = is<string>(x => x === '' || isDay(x)),
  month = is<string>(x => typeof x === 'string' && /^20\d\d-(0\d|1[0-2])$/.test(x) && isDay(`${x}-01`)),
  clock = is<string>(isTime),
  maybeClock = is<string>(x => x === '' || isTime(x)),
  /** Date and time, such as 2027-01-14T10:30. */
  moment = is<string>(x => typeof x === 'string' && x[10] === 'T' && isDay(x.slice(0, 10)) && isTime(x.slice(11)));
/** More than any figure of the company, and still exact to the halala. */
const MOST = 1e9;
const number = (least: number, most: number) => is<number>(x => typeof x === 'number' && x >= least && x <= most),
  whole = (least: number, most: number) => is<number>(x => Number.isInteger(x) && x >= least && x <= most);
const amount = number(0, MOST),
  above = is<number>(x => typeof x === 'number' && x > 0 && x <= MOST),
  cartons = whole(1, 1e6),
  percent = number(0, 100);
const yes = is<boolean>(x => typeof x === 'boolean'),
  color = is<string>(x => typeof x === 'string' && /^#[0-9a-f]{3,8}$/i.test(x));
const of = <T extends string>(...values: T[]) => is<T>(x => values.includes(x));
/** One of the names that the system has a word for. */
const keyOf = <K extends string>(names: Record<K, unknown>) => is<K>(x => typeof x === 'string' && Object.hasOwn(names, x));
/** A field that may be left out. */
const opt = <T>(one: Is<T>) => ((x, at) => (x === undefined ? undefined : one(x, at))) as Is<T | undefined>;
const either = <A, B>(a: Is<A>, b: Is<B>) => ((x, at) => a(x, at) && b(x, at)) as Is<A | B>;
const list = <T>(one: Is<T>, most: number, least = 0) =>
  ((x, at) => {
    if (!Array.isArray(x) || x.length < least || x.length > most) return at;
    for (let i = 0; i < x.length; i++) {
      const no = one(x[i], `${at}[${i + 1}]`);
      if (no) return no;
    }
  }) as Is<T[]>;
const fields = (shape: Record<string, Check>, all: boolean): Check => {
  const names = Object.keys(shape);
  return (x, at) => {
    if (typeof x !== 'object' || x === null || Array.isArray(x)) return at || '?';
    const r = x as Record<string, unknown>,
      inside = (k: string) => (at ? `${at}.${k}` : k),
      odd = Object.keys(r).find(k => !Object.hasOwn(shape, k));
    if (odd !== undefined) return inside(odd.slice(0, 40));
    for (const k of names) {
      const no = all || Object.hasOwn(r, k) ? shape[k](r[k], inside(k)) : undefined;
      if (no) return no;
    }
  };
};
/** A record with these fields and no other. */
const thing = <T extends object>(shape: Shape<T>) => fields(shape, true) as Is<T>;
/** Some of the fields of a record. */
const part = <T extends object>(shape: Shape<T>) => fields(shape, false) as Is<Partial<T>>;

// ---------- records ----------
const PRODUCT: Shape<Product> = {
    id: code,
    name: word(),
    nameEn: text(),
    category: text(),
    brand: text(),
    supplierId: maybe,
    pack: text(),
    unitsPerCarton: number(0, 1e6),
    cartonKg: number(0, 1e5),
    cartonCbm: number(0, 1e3),
    barcode: maybe,
    shelfLifeMonths: number(0, 600),
    priceWholesale: amount,
    priceRetail: amount,
    priceKey: amount,
    costUsd: amount,
    cost: opt(amount),
    minStock: number(0, 1e6),
    icon: keyOf(LOOKS),
    color,
    color2: color,
    sfdaReg: text(),
    halalCert: text(),
    storage: text(),
    hsCode: text(),
    dutyRate: number(0, 1000),
    active: yes,
  },
  SUPPLIER: Shape<Supplier> = {
    id: maybe,
    name: word(),
    kind: of('goods', 'carrier', 'customs', 'services', 'landlord', 'utility', 'fuel', 'insurance'),
    city: text(),
    country: text(),
    currency: of('USD', 'SAR'),
    contact: text(),
    phone: text(),
    email: text(),
    paymentTerms: text(500),
    leadDays: number(0, 3650),
    rating: percent,
    onTimePct: percent,
    qualityPct: percent,
    since: maybeDay,
    vatNo: opt(maybe),
  },
  CUSTOMER: Shape<Customer> = {
    id: code,
    name: word(),
    type: of(...CUSTOMER_TYPES),
    city: text(),
    district: text(),
    lat: number(-90, 90),
    lon: number(-180, 180),
    repId: maybe,
    creditLimit: amount,
    termsDays: number(0, 3650),
    vatNo: opt(maybe),
    crNo: opt(maybe),
    street: opt(text()),
    building: opt(text(10)),
    plot: opt(text(10)),
    postal: opt(text(10)),
    fullInvoice: opt(yes),
    phone: text(),
    contact: text(),
    priceList: keyOf(PRICE_LIST),
    minShelfPct: percent,
    status: keyOf(CUSTOMER_STATUS),
    since: maybeDay,
    visitDays: list(whole(0, 6), 7),
    owner: opt(text()),
    accountant: opt(text()),
    accountantPhone: opt(text()),
    papers: opt(list(keyOf(CREDIT_PAPERS), 10)),
    note: opt(note),
    pinned: opt(yes),
    guest: opt(none<boolean>()),
  },
  BRANCH: Shape<Branch> = {
    id: maybe,
    customerId: code,
    name: word(),
    city: text(),
    district: text(),
    manager: text(),
    phone: text(),
    grade: keyOf(GRADE),
    shelf: keyOf(SHELF),
    note: opt(note),
  },
  LEAD: Shape<Lead> = {
    id: maybe,
    date: day,
    repId: maybe,
    name: word(),
    type: of(...CUSTOMER_TYPES),
    city: text(),
    district: text(),
    contact: text(),
    phone: text(),
    heat: keyOf(HEAT),
    stage: keyOf(STAGE),
    monthly: amount,
    action: text(1000),
    nextDate: opt(maybeDay),
    note: opt(note),
    closedAt: opt(maybeDay),
    lostReason: opt(text(1000)),
    customerId: opt(maybe),
    guest: opt(none<boolean>()),
  },
  REP: Shape<Rep> = {
    id: maybe,
    employeeId: maybe,
    name: word(),
    vehicleId: maybe,
    territory: text(),
    phone: text(),
    target: amount,
    online: yes,
    lat: number(-90, 90),
    lon: number(-180, 180),
    color,
    avatar: text(20),
    sector: text(500),
    weeklyVisits: number(0, 1000),
    newAccounts: number(0, 1000),
    commissionPct: percent,
  },
  TASK: Shape<PlanTask> = {
    id: maybe,
    phase: text(),
    title: word(500),
    owner: text(),
    from: day,
    to: day,
    repeat: opt(text()),
    status: of('todo', 'doing', 'done'),
    note: opt(note),
  },
  PLAN: Shape<SalesPlan> = {
    goal: amount,
    workDays: number(1, 31),
    reviewDay: whole(0, 6),
    commissionBase: of('sales', 'collected'),
    remindDays: number(0, 365),
    fast: number(0, 100),
    medium: number(0, 100),
  },
  PROMOTION: Shape<Promotion> = {
    id: code,
    name: word(300),
    productIds: list(code, 2000),
    discPct: percent,
    bonus: opt(thing<NonNullable<Promotion['bonus']>>({ buy: whole(1, 1e5), free: whole(1, 1e5) })),
    from: day,
    to: day,
    target: text(500),
    status: of('active', 'scheduled', 'ended'),
    reason: opt(text(1000)),
    replies: list(
      thing<Promotion['replies'][number]>({ customerId: code, reply: of('ordered', 'interested', 'later', 'no'), date: day }),
      5000,
    ),
  },
  COMPANY: Shape<Company> = {
    name: text(),
    nameEn: text(),
    vatNo: maybe,
    crNo: maybe,
    address: text(500),
    city: text(),
    street: opt(text()),
    building: opt(text(10)),
    plot: opt(text(10)),
    district: opt(text()),
    postal: opt(text(10)),
    phone: text(),
    email: text(),
    baseCurrency: of('SAR'),
    usdRate: number(0.01, 1000),
    fiscalYearStart: maybe,
    zatcaEnv: of('sandbox', 'simulation', 'production'),
    invoiceNote: opt(note),
  },
  OUTCOME: Shape<Outcome> = {
    kind: keyOf(VISIT_KIND),
    goal: keyOf(VISIT_GOAL),
    status: of('done', 'planned', 'skipped'),
    samples: opt(yes),
    result: opt(note),
    action: opt(note),
    nextDate: opt(maybeDay),
    note: opt(note),
  },
  VISIT: Shape<Told> = {
    ...OUTCOME,
    repId: maybe,
    customerId: maybe,
    leadId: opt(maybe),
    branchId: opt(maybe),
    date: day,
    plannedTime: maybeClock,
  },
  EMPLOYEE: Shape<Employee> = {
    id: maybe,
    name: word(),
    title: text(),
    dept: text(),
    nationality: text(),
    saudi: yes,
    idNo: maybe,
    idExpiry: maybeDay,
    passportExpiry: opt(maybeDay),
    hireDate: day,
    contractEnd: maybeDay,
    basic: amount,
    housing: amount,
    transport: amount,
    other: amount,
    iban: maybe,
    phone: text(),
    status: of('active', 'leave', 'terminated'),
    endDate: opt(maybeDay),
    leaveBalance: number(-1000, 1000),
    healthCertExpiry: opt(maybeDay),
    licenseExpiry: opt(maybeDay),
    gosiNew: opt(yes),
  },
  VEHICLE: Shape<Vehicle> = {
    id: maybe,
    plate: word(60),
    plateEn: text(60),
    type: text(),
    model: word(),
    year: whole(1950, 2100),
    assignedTo: opt(maybe),
    istimaraExpiry: maybeDay,
    insuranceExpiry: maybeDay,
    inspectionExpiry: maybeDay,
    opCardExpiry: maybeDay,
    odometer: number(0, 1e7),
    nextServiceKm: number(0, 1e7),
    fuelPct: percent,
    reefer: yes,
    status: of('active', 'maintenance', 'idle'),
    maintenance: list(
      thing<Vehicle['maintenance'][number]>({ date: day, type: text(), cost: amount, km: number(0, 1e7), garage: text() }),
      5000,
    ),
    fuelLog: list(
      thing<Vehicle['fuelLog'][number]>({ date: day, liters: number(0, 1e5), cost: amount, km: number(0, 1e7) }),
      5000,
    ),
  },
  DOC: Shape<ComplianceDoc> = {
    id: maybe,
    kind: word(),
    title: word(),
    ref: text(),
    entity: text(),
    issueDate: maybeDay,
    expiryDate: day,
    owner: text(),
    authority: text(),
  },
  STOCK_LINE: Shape<StockLine> = {
    productId: code,
    qty: cartons,
    unitCost: above,
    expiryDate: day,
    productionDate: opt(maybeDay),
    lot: opt(maybe),
  },
  DUE: Shape<OpenDue> = { id: code, customerId: code, date: day, dueDate: day, amount: above, note: opt(note) },
  ORDER_LINE: Shape<POLine> = { productId: code, qty: cartons, priceUsd: amount },
  ORDER: Shape<PurchaseOrder> = {
    id: code,
    supplierId: code,
    date: day,
    status: of('draft', 'pending', 'approved', 'loading', 'shipped', 'received', 'closed'),
    currency: of('USD'),
    rate: number(0.01, 1000),
    incoterm: text(),
    paymentTerms: text(500),
    lines: list(thing(ORDER_LINE), 500, 1),
    shipmentId: opt(maybe),
    expectedDate: day,
    notes: opt(note),
    approvedBy: opt(text()),
    restOf: opt(maybe),
  };

// ---------- shipments ----------
const truck = thing<Truck>({ plate: text(), driver: text(), phone: text(), trailer: text(), carrierId: maybe }),
  stop = keyOf(STOPS),
  paper = thing<ShipDoc>({
    key: code,
    label: word(),
    status: keyOf(PAPER_STATE),
    ref: opt(text()),
    date: opt(maybeDay),
  }),
  stage = thing<ShipStage>({
    key: stop,
    label: word(),
    place: text(500),
    planned: moment,
    actual: opt(moment),
    note: opt(note),
  }),
  pallet = thing<Pallet>({
    productId: code,
    cartons,
    lot: maybe,
    expiryDate: maybeDay,
    productionDate: opt(maybeDay),
    priceUsd: opt(amount),
    poId: opt(maybe),
  }),
  load = thing<ShipDraft>({
    id: opt(code),
    status: of('planned', 'loading'),
    poIds: list(code, 100),
    supplierId: code,
    origin: word(500),
    departDate: day,
    eta: day,
    etaTime: clock,
    truckSy: opt(truck),
    truckSa: truck,
    stages: list(stage, 20, 2),
    progress: number(0, 1),
    reeferSet: opt(number(-40, 40)),
    pallets: list(pallet, 1000, 1),
    docs: list(paper, 100),
    goodsUsd: amount,
    rate: number(0.01, 1000),
    weightKg: amount,
    cartons,
    note: opt(note),
  }),
  /** The boxes of a count can still be empty. */
  counted = thing<CountLine>({
    key: text(400),
    was: maybe,
    productId: code,
    loaded: number(0, 1e6),
    good: either(
      whole(0, 1e6),
      is<''>(x => x === ''),
    ),
    lot: maybe,
    productionDate: maybeDay,
    expiryDate: maybeDay,
    of: opt(text(400)),
  });

// ---------- the first day ----------
/** What an import read from the owner's own files: a cell that he left empty stays empty here. */
const LISTS: Shape<Omit<CompanyData, 'company' | 'plan'>> = {
    products: opt(list(thing(PRODUCT), 20000)),
    // A quantity or a cost that makes no sense is refused with the name of the item when the stock is opened
    opening: opt(list(thing<StockLine>({ ...STOCK_LINE, qty: amount, unitCost: amount }), 20000)),
    pending: opt(
      list(thing<NonNullable<CompanyData['pending']>[number]>({ productId: code, qty: amount, unitCost: amount }), 20000),
    ),
    reps: opt(list(thing(REP), 1000)),
    suppliers: opt(list(thing({ ...SUPPLIER, id: code }), 5000)),
    customers: opt(list(thing(CUSTOMER), 20000)),
    branches: opt(list(thing(BRANCH), 20000)),
    leads: opt(list(thing(LEAD), 20000)),
    visits: opt(list(thing(VISIT), 50000)),
    tasks: opt(list(thing(TASK), 5000)),
    promotions: opt(list(thing(PROMOTION), 5000)),
    dues: opt(list(thing(DUE), 50000)),
  },
  company = part(COMPANY),
  start = thing<CompanyData>({ company: opt(company), plan: opt(part(PLAN)), ...LISTS });

// ---------- the entry of each operation ----------
const id = thing<{ id: string }>({ id: code }),
  because = thing<{ id: string; reason: string }>({ id: code, reason: word(1000) }),
  lead = opt(part<Pick<Lead, 'stage' | 'heat'>>({ stage: keyOf(STAGE), heat: keyOf(HEAT) })),
  after = { shelf: opt(keyOf(SHELF)), shelfNote: opt(note), lead };
type After = { shelf?: Branch['shelf']; shelfNote?: string; lead?: Partial<Pick<Lead, 'stage' | 'heat'>> };
const item = thing<OrderLine>({
    productId: code,
    qty: cartons,
    price: amount,
    discPct: opt(percent),
    promoId: opt(maybe),
  }),
  account = thing<{ code: string; name: string; parent?: string }>({ code: code, name: word(), parent: opt(maybe) }),
  /** What a payment settles of one document. */
  paid = thing<Allocation>({ docId: code, amount, jeId: opt(none()) }),
  figure = number(-MOST, MOST),
  payLine = thing<PayrollRun['lines'][number]>({
    employeeId: code,
    basic: amount,
    housing: amount,
    transport: amount,
    other: amount,
    overtime: amount,
    deductions: amount,
    gosiEmp: amount,
    gosiCo: amount,
    net: figure,
    days: opt(whole(0, 31)),
  });

/** The shape of every entry. An operation that is not here cannot be recorded, so a new one has to be added. */
export const SHAPES: Record<string, Check> = {
  invoice: thing<{
    date: string;
    time: string;
    customerId: string;
    repId?: string;
    channel: 'warehouse' | 'pos';
    payment: 'credit' | 'cash' | 'mada';
    items: { productId: string; qty: number; price: number; discPct?: number; promoId?: string }[];
    visitId?: string;
  }>({
    date: day,
    time: clock,
    customerId: code,
    repId: opt(maybe),
    channel: of('warehouse', 'pos'),
    payment: of('credit', 'cash', 'mada'),
    items: list(item, 500, 1),
    visitId: opt(maybe),
  }),
  creditNote: thing<{
    date: string;
    invoiceId: string;
    lines: { batchId: string; qty: number }[];
    reason: string;
    restock: boolean;
    of?: string;
  }>({
    date: day,
    invoiceId: code,
    lines: list(thing<{ batchId: string; qty: number }>({ batchId: code, qty: cartons }), 1000, 1),
    reason: word(1000),
    restock: yes,
    of: opt(maybe),
  }),
  quoteSave: thing<{ quote: QuoteDraft; send: boolean }>({
    quote: thing<QuoteDraft>({
      id: maybe,
      customerId: maybe,
      leadId: opt(maybe),
      repId: opt(maybe),
      lines: list(item, 500, 1),
      validTo: day,
      note: opt(note),
    }),
    send: yes,
  }),
  quoteClose: because,
  orderSave: thing<{ order: OrderDraft; visitId?: string }>({
    order: thing<OrderDraft>({
      id: maybe,
      customerId: code,
      repId: maybe,
      lines: list(item, 500, 1),
      deliveryDate: day,
      note: opt(note),
      quoteId: opt(maybe),
    }),
    visitId: opt(maybe),
  }),
  orderSplit: thing<{ id: string; rest: { productId: string; qty: number }[]; deliveryDate: string }>({
    id: code,
    rest: list(thing<{ productId: string; qty: number }>({ productId: code, qty: cartons }), 500, 1),
    deliveryDate: day,
  }),
  orderCancel: because,
  orderStart: id,
  orderPick: thing<{ id: string; picks: Picked[] }>({
    id: code,
    picks: list(thing<Picked>({ productId: code, batchId: code, qty: cartons }), 2000, 1),
  }),
  orderBack: thing<{ id: string; note: string }>({ id: code, note: word(1000) }),
  orderPost: thing<{ id: string; payment: string; channel: string }>({
    id: code,
    payment: of('credit', 'cash', 'mada'),
    channel: of('warehouse', 'van'),
  }),
  zatcaResubmit: id,
  zatcaAgain: id,
  // Sending them begins at the server, once the authority has given it a certificate. This is the way without that
  zatcaStart: thing<{ stage: string }>({ stage: of('phase1') }),
  zatcaStop: thing({}),
  promoAdd: thing({
    ...PROMOTION,
    productIds: list(code, 2000, 1),
    status: of('active'),
    replies: list(
      is<never>(() => false),
      0,
    ),
  }),
  promoEnd: id,
  promoReply: thing<{ id: string; customerId: string; reply: string }>({
    id: code,
    customerId: code,
    reply: of('ordered', 'interested', 'later', 'no'),
  }),
  priceUpdate: thing<Pick<Product, 'id' | 'priceKey' | 'priceWholesale' | 'priceRetail'>>({
    id: code,
    priceKey: above,
    priceWholesale: above,
    priceRetail: above,
  }),

  customerAdd: thing(CUSTOMER),
  customerSave: thing<{ id: string; patch: Partial<Customer> }>({ id: code, patch: part(CUSTOMER) }),
  customerStatus: thing<{ id: string; status: Customer['status']; creditLimit?: number; termsDays?: number }>({
    id: code,
    status: keyOf(CUSTOMER_STATUS),
    creditLimit: opt(amount),
    termsDays: opt(number(0, 3650)),
  }),
  branchSave: thing<{ branch: Branch }>({ branch: thing(BRANCH) }),
  leadSave: thing<{ lead: Lead }>({ lead: thing(LEAD) }),
  leadLost: because,
  leadConvert: thing<{ id: string; customer: Customer }>({ id: code, customer: thing(CUSTOMER) }),

  visitAdd: thing<{ visit: Told } & After>({ visit: thing(VISIT), ...after }),
  visitClose: thing<{ id: string; patch: Partial<Outcome> } & After>({ id: code, patch: part(OUTCOME), ...after }),
  visitMove: thing<{ id: string; date: string; plannedTime: string }>({ id: code, date: day, plannedTime: maybeClock }),
  visitPlan: thing<{ repId: string; date: string; visits: Stop[] }>({
    repId: maybe,
    date: day,
    visits: list(
      thing<Stop>({
        customerId: maybe,
        leadId: opt(maybe),
        branchId: opt(maybe),
        kind: keyOf(VISIT_KIND),
        goal: keyOf(VISIT_GOAL),
        plannedTime: clock,
      }),
      60,
      1,
    ),
  }),
  visitArrive: thing<{ id: string; spot?: Spot }>({
    id: code,
    spot: opt(thing<Spot>({ lat: number(-90, 90), lon: number(-180, 180), m: number(0, 1e6) })),
  }),
  optimiseRoute: thing<{ repId: string; from?: { lat: number; lon: number } }>({
    repId: maybe,
    from: opt(thing<{ lat: number; lon: number }>({ lat: number(-90, 90), lon: number(-180, 180) })),
  }),
  repSave: thing<{ rep: Rep }>({ rep: thing(REP) }),
  planRules: thing<{ patch: Partial<SalesPlan> }>({ patch: part(PLAN) }),
  weekNote: thing<Omit<WeekNote, 'user'>>({ repId: code, week: day, note }),
  taskSave: thing<{ task: PlanTask }>({ task: thing(TASK) }),
  commissionApprove: thing<Pick<CommissionRun, 'month' | 'base'> & { lines: CommissionLine[] }>({
    month,
    base: of('sales', 'collected'),
    lines: list(thing<CommissionLine>({ repId: code, amount, pct: percent }), 1000, 1),
  }),
  commissionPay: thing<{ month: string; bank: string }>({ month, bank: code }),
  vehicleSave: thing<{ vehicle: Vehicle }>({ vehicle: thing(VEHICLE) }),

  productSave: thing<{ product: Unseen<Product, 'cost' | 'costUsd'>; isNew?: boolean }>({
    product: thing<Unseen<Product, 'cost' | 'costUsd'>>({ ...PRODUCT, costUsd: opt(amount) }),
    isNew: opt(yes),
  }),
  minStock: thing<{ items: { id: string; min: number }[] }>({
    items: list(thing<{ id: string; min: number }>({ id: code, min: number(0, 1e6) }), 20000, 1),
  }),
  stockIn: thing<{
    supplierId: string;
    ref: string;
    date: string;
    dueDate: string;
    vat: number;
    poId?: string;
    lines: StockLine[];
  }>({
    supplierId: code,
    ref: word(),
    date: day,
    dueDate: day,
    vat: amount,
    poId: opt(maybe),
    lines: list(thing(STOCK_LINE), 1000, 1),
  }),
  stockOpening: thing<{ lines: Unseen<StockLine, 'unitCost'>[] }>({
    lines: list(thing<Unseen<StockLine, 'unitCost'>>({ ...STOCK_LINE, unitCost: opt(above) }), 20000, 1),
  }),
  batchMove: thing<{ id: string; location: string }>({ id: code, location: is(x => /^[A-Z]-\d{2}-\d{1,2}$/.test(x)) }),
  stockStart: thing<{ zone: string }>({ zone: is(x => /^[A-Z]?$/.test(x)) }),
  stockCount: thing<{ id: string; batchId: string; counted: Stocktake['lines'][number]['counted'] }>({
    id: code,
    batchId: code,
    counted: opt(whole(0, 1e6)),
  }),
  stockCancel: id,
  stockPost: id,
  batchDates: thing<{ id: string; expiryDate: string; productionDate?: string; reason: string }>({
    id: code,
    expiryDate: day,
    productionDate: opt(maybeDay),
    reason: word(1000),
  }),
  batchStatus: thing<{ id: string; status: string }>({ id: code, status: of('available', 'hold', 'recalled') }),
  dispose: thing<{ batchId: string; qty: number; reason: string }>({ batchId: code, qty: cartons, reason: word(1000) }),

  supplierSave: thing<{ supplier: Supplier }>({ supplier: thing(SUPPLIER) }),
  poAdd: thing(ORDER),
  poStatus: thing<{ id: string; status: string }>({ id: code, status: of('draft', 'pending', 'approved', 'closed') }),
  shipmentSave: thing<{ shipment: ShipDraft }>({ shipment: load }),
  shipmentDrop: id,
  shipmentLeave: thing<Departure>({
    id: code,
    at: moment,
    bills: list(
      thing<Departure['bills'][number]>({
        supplierId: code,
        ref: word(),
        dueDate: day,
        usd: above,
        sar: above,
        advance: amount,
      }),
      100,
    ),
    rest: opt(list(thing<Omit<PurchaseOrder, 'id'>>(without(ORDER, 'id')), 100)),
    seal: opt(text()),
  }),
  shipmentRecall: because,
  shipmentMove: thing<Move>({
    id: code,
    stop: opt(thing<NonNullable<Move['stop']>>({ key: stop, at: moment })),
    status: opt(of('in_transit', 'at_border', 'customs')),
    progress: opt(number(0, 1)),
    eta: opt(day),
    etaTime: opt(clock),
    truckSy: opt(truck),
    truckSa: opt(truck),
    event: thing<ShipEvent>({ time: moment, text: word(3000), kind: of('info', 'ok', 'warn', 'bad') }),
  }),
  shipmentDoc: thing<{ id: string; doc: ShipDoc }>({ id: code, doc: paper }),
  shipmentCost: thing<CostEntry>({
    id: code,
    partyId: code,
    ref: word(),
    date: day,
    dueDate: day,
    lines: list(
      thing<CostEntry['lines'][number]>({
        key: code,
        label: word(),
        basis: keyOf(BASIS),
        amount: above,
        vat: amount,
        currency: of('SAR', 'USD'),
        amountFx: above,
        importVat: opt(yes),
      }),
      50,
      1,
    ),
    pay: opt(thing<NonNullable<CostEntry['pay']>>({ account: code, method: of('cash', 'transfer', 'cheque'), ref: opt(text()) })),
  }),
  shipmentCostDrop: thing<{ id: string; billId: string; reason: string }>({ id: code, billId: code, reason: word(1000) }),
  receiveShipment: thing<{
    id: string;
    date: string;
    time: string;
    form: CountLine[];
    claim?: { billId: string; amount: number };
    note?: string;
  }>({
    id: code,
    date: day,
    time: clock,
    form: list(counted, 2000, 1),
    claim: opt(thing<{ billId: string; amount: number }>({ billId: maybe, amount })),
    note: opt(note),
  }),

  voucher: thing<Unseen<Omit<VoucherInput, 'user' | 'repId'>, 'cashAccount'>>({
    kind: of('receipt', 'payment'),
    date: day,
    time: opt(clock),
    partyType: of('customer', 'supplier', 'employee', 'rep', 'expense', 'other'),
    partyId: maybe,
    partyName: text(),
    method: of('cash', 'mada', 'transfer', 'cheque'),
    cashAccount: opt(maybe),
    amount: above,
    currency: opt(of('SAR', 'USD')),
    rate: opt(number(0.01, 1000)),
    allocations: opt(list(paid, 5000)),
    memo: text(1000),
    ref: opt(text()),
    chequeNo: opt(maybe),
    chequeBank: opt(text()),
    chequeDue: opt(maybeDay),
    expenseAccount: opt(maybe),
    vatAmount: opt(amount),
  }),
  cancelVoucher: thing<{ id: string; reason: string; bounced?: boolean }>({ id: code, reason: word(1000), bounced: opt(yes) }),
  clearCheque: thing<{ id: string; bank: string }>({ id: code, bank: code }),
  repCollect: thing<Collected>({
    repId: maybe,
    customerId: code,
    amount: above,
    method: of('cash', 'mada', 'cheque'),
    chequeNo: opt(maybe),
    chequeBank: opt(text()),
    chequeDue: opt(maybeDay),
    allocations: opt(list(paid, 5000)),
    memo: text(1000),
  }),
  repSettle: thing<{ repId: string }>({ repId: code }),
  billAdd: thing<{
    supplierId: string;
    date: string;
    dueDate: string;
    ref: string;
    desc: string;
    amount: number;
    vat: number;
    currency: 'SAR';
    amountFx: number;
    debitAccount: string;
  }>({
    supplierId: code,
    date: day,
    dueDate: day,
    ref: text(),
    desc: text(500),
    amount: above,
    vat: amount,
    currency: of('SAR'),
    amountFx: above,
    debitAccount: code,
  }),
  billCancel: because,
  advanceApply: thing<{ billId: string; amount: number }>({ billId: code, amount: above }),
  journal: thing<{ date: string; memo: string; lines: { account: string; debit: number; credit: number; note?: string }[] }>({
    date: day,
    memo: word(1000),
    lines: list(
      thing<{ account: string; debit: number; credit: number; note?: string }>({
        account: code,
        debit: amount,
        credit: amount,
        note: opt(note),
      }),
      500,
      2,
    ),
  }),
  reverseJournal: because,
  accountSave: thing<{ account: { code: string; name: string; parent?: string }; isNew?: boolean }>({
    account,
    isNew: opt(yes),
  }),
  openBalances: thing<{
    accounts: { code: string; name: string; parent?: string; isNew?: boolean }[];
    lines: { account: string; amount: number }[];
  }>({
    accounts: list(
      thing<{ code: string; name: string; parent?: string; isNew?: boolean }>({
        code: code,
        name: word(),
        parent: opt(maybe),
        isNew: opt(yes),
      }),
      200,
    ),
    lines: list(thing<{ account: string; amount: number }>({ account: code, amount: figure }), 200),
  }),

  employeeSave: thing<{ employee: Employee }>({ employee: thing(EMPLOYEE) }),
  attendanceSave: thing<{ date: string; rows: { employeeId: string; status: string; in?: string; out?: string }[] }>({
    date: day,
    rows: list(
      thing<{ employeeId: string; status: string; in?: string; out?: string }>({
        employeeId: code,
        status: of('present', 'late', 'absent', 'leave', 'off'),
        in: opt(maybeClock),
        out: opt(maybeClock),
      }),
      5000,
      1,
    ),
  }),
  leaveAdd: thing<LeaveRequest>({
    id: code,
    employeeId: code,
    type: word(),
    from: day,
    to: day,
    days: whole(1, 3650),
    status: of('pending'),
    note: opt(note),
  }),
  leave: thing<{ id: string; status: string }>({ id: code, status: of('approved', 'rejected') }),
  payrollNew: thing<{ month: string }>({ month }),
  payrollEdit: thing<{ month: string; employeeId: string; overtime: number; deductions: number }>({
    month,
    employeeId: code,
    overtime: amount,
    deductions: amount,
  }),
  payroll: thing<{ month: string; lines: PayrollRun['lines'] }>({ month, lines: list(payLine, 5000, 1) }),
  payrollPay: thing<{ month: string; bank: string }>({ month, bank: code }),

  docSave: thing<{ doc: ComplianceDoc }>({ doc: thing(DOC) }),
  docRenew: thing<{ id: string; expiryDate: string }>({ id: code, expiryDate: day }),

  companySave: thing<{ company: Partial<Company>; me?: { name: string; title: string } }>({
    company,
    me: opt(thing<{ name: string; title: string }>({ name: word(), title: text() })),
  }),
  companyStart: start,
  companyImport: start,
  suggestion: thing<{ id: string; status: Suggestion['status'] }>({ id: code, status: of('approved', 'dismissed') }),
  userAdd: thing<User>({
    id: code,
    name: word(),
    email: text(),
    role: code,
    status: of('active'),
    lastLogin: text(),
    mfa: yes,
    avatar: text(20),
  }),
  userStatus: thing<{ id: string; status: string }>({ id: code, status: of('active', 'disabled') }),
  rolePerm: thing<{ role: string; module: string; perm: string }>({
    role: code,
    module: keyOf(MODULE_LABEL),
    perm: keyOf(PERM_LABEL),
  }),
};
/** The place in an entry where something is not as it should be, or nothing. */
export const oddPlace = (t: string, p: unknown) => SHAPES[t](p, '');

/** Nothing may stand here. */
function none<T = string>() {
  return is<T>(() => false);
}
function without<T extends object, K extends keyof T>(shape: Shape<T>, k: K) {
  const { [k]: _, ...rest } = shape;
  return rest as unknown as Shape<Omit<T, K>>;
}
