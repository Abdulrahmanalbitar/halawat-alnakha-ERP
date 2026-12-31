// Domain model of the Halawat Alnakha ERP. Dates are YYYY-MM-DD strings, money is SAR unless a currency is given.

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export interface Account {
  code: string;
  name: string;
  type: AccountType;
  parent?: string;
  isGroup?: boolean;
  party?: 'customer' | 'supplier' | 'employee' | 'rep';
  note?: string;
}
export interface JLine {
  account: string;
  debit: number;
  credit: number;
  party?: string;
  note?: string;
}
export type SourceKind =
  | 'invoice'
  | 'return'
  | 'receipt'
  | 'payment'
  | 'manual'
  | 'shipment'
  | 'payroll'
  | 'opening'
  | 'disposal'
  | 'pos'
  | 'depreciation'
  | 'commission'
  | 'adjustment'
  | 'reversal';
export interface JournalEntry {
  id: string;
  no: string;
  date: string;
  memo: string;
  source: { kind: SourceKind; ref?: string };
  lines: JLine[];
  status: 'posted' | 'reversed';
  createdBy: string;
  createdAt: string;
  reversalOf?: string;
  reversedBy?: string;
}

export type ProductIcon =
  | 'lollipop'
  | 'toffee'
  | 'mint'
  | 'gummy'
  | 'marshmallow'
  | 'gum'
  | 'wafer'
  | 'chocolate'
  | 'biscuit'
  | 'delight'
  | 'dragee'
  | 'cotton'
  | 'halawa'
  | 'candy';
export interface Product {
  id: string;
  name: string;
  nameEn: string;
  category: string;
  brand: string;
  supplierId: string;
  pack: string;
  unitsPerCarton: number;
  cartonKg: number;
  cartonCbm: number;
  barcode: string;
  shelfLifeMonths: number;
  priceWholesale: number;
  priceRetail: number;
  priceKey: number;
  costUsd: number;
  /** Landed cost of a carton in SAR as the owner knows it, used until a batch brings its own. */
  cost?: number;
  minStock: number;
  icon: ProductIcon;
  color: string;
  color2: string;
  sfdaReg: string;
  halalCert: string;
  storage: string;
  hsCode: string;
  dutyRate: number;
  active: boolean;
}
export type BatchStatus = 'available' | 'quarantine' | 'hold' | 'expired' | 'recalled' | 'disposed';
export interface Batch {
  id: string;
  productId: string;
  lot: string;
  shipmentId: string;
  productionDate: string;
  /** Nobody entered the production date: the one above is worked out from the shelf life, only to know how much life is left. */
  productionUnknown?: boolean;
  expiryDate: string;
  receivedDate: string;
  qtyReceived: number;
  qty: number;
  unitCost: number;
  warehouseId: string;
  location: string;
  status: BatchStatus;
  /** Cartons of `qty` that stand aside for orders that are ready. They are still in the warehouse and still ours, but not for sale. */
  held?: number;
}
export interface Warehouse {
  id: string;
  name: string;
  city: string;
  type: string;
  areaM2: number;
  tempRange: string;
  zones: { id: string; name: string; racks: number; levels: number; temp: string }[];
}

export interface Supplier {
  id: string;
  name: string;
  kind: 'goods' | 'carrier' | 'customs' | 'services' | 'landlord' | 'utility' | 'fuel' | 'insurance';
  city: string;
  country: string;
  currency: 'USD' | 'SAR';
  contact: string;
  phone: string;
  email: string;
  paymentTerms: string;
  leadDays: number;
  rating: number;
  onTimePct: number;
  qualityPct: number;
  since: string;
  vatNo?: string;
}
export interface POLine {
  productId: string;
  qty: number;
  priceUsd: number;
}
export type POStatus = 'draft' | 'pending' | 'approved' | 'loading' | 'shipped' | 'received' | 'closed';
export interface PurchaseOrder {
  id: string;
  supplierId: string;
  date: string;
  status: POStatus;
  currency: 'USD';
  rate: number;
  incoterm: string;
  paymentTerms: string;
  lines: POLine[];
  shipmentId?: string;
  expectedDate: string;
  notes?: string;
  approvedBy?: string;
  /** Holds what this order had left when its truck was full. */
  restOf?: string;
}

export type StageKey = 'loading' | 'nasib' | 'transship' | 'jaber' | 'transit' | 'omari' | 'haditha' | 'onroad' | 'warehouse';
export interface ShipStage {
  key: StageKey;
  label: string;
  place: string;
  planned: string;
  actual?: string;
  note?: string;
}
export interface CostLine {
  key: string;
  label: string;
  amount: number;
  basis: 'value' | 'weight' | 'carton' | 'none';
  currency: 'SAR' | 'USD';
  vatRecoverable?: number;
  partyId?: string;
  auto?: boolean;
  /** The supplier's bill it was booked with. */
  billId?: string;
}
export interface ShipEvent {
  time: string;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'bad' | 'ai';
}
export interface ShipDoc {
  key: string;
  label: string;
  /** `pending` is not needed yet, `na` is not needed for this load. */
  status: 'ok' | 'pending' | 'missing' | 'review' | 'na';
  ref?: string;
  date?: string;
}
export interface Pallet {
  productId: string;
  cartons: number;
  lot: string;
  /** Empty until someone writes it. The goods can travel without it, but they cannot enter the warehouse. */
  expiryDate: string;
  productionDate?: string;
  /** Price of a carton on the supplier's invoice. Without one, the price on the product card counts. */
  priceUsd?: number;
  /** The purchase order these cartons belong to. */
  poId?: string;
}
export interface Truck {
  plate: string;
  driver: string;
  phone: string;
  trailer: string;
  carrierId: string;
}
/** What the device on a truck sends. The demo plays it. A truck without one is where someone last wrote that it arrived. */
export interface ShipFeed {
  temps: number[];
  humidity: number;
  fuelPct: number;
  speed: number;
}
/** What was counted when the truck was opened, with the landed cost that each carton entered the stock at. */
export interface ShipCount {
  lines: {
    productId: string;
    lot: string;
    expiryDate: string;
    productionDate?: string;
    cartons: number;
    /** Missing or damaged. */
    lost: number;
    unitCost: number;
  }[];
  /** Landed cost of what was lost. */
  loss: number;
  /** The part of the loss that a supplier or the carrier bears, taken off one of his bills. */
  claim?: { billId: string; amount: number };
  note?: string;
}
export interface Shipment {
  id: string;
  poIds: string[];
  supplierId: string;
  status: 'planned' | 'loading' | 'in_transit' | 'at_border' | 'customs' | 'delivered';
  origin: string;
  departDate: string;
  eta: string;
  etaTime: string;
  deliveredDate?: string;
  /** The truck that leaves the factory, when the goods change trucks at the border. */
  truckSy?: Truck;
  truckSa: Truck;
  stages: ShipStage[];
  cur: number;
  progress: number;
  /** Degrees asked for in a cooled trailer. */
  reeferSet?: number;
  feed?: ShipFeed;
  pallets: Pallet[];
  docs: ShipDoc[];
  costs: CostLine[];
  events: ShipEvent[];
  goodsUsd: number;
  rate: number;
  weightKg: number;
  cartons: number;
  declarationNo?: string;
  /** What the assistant makes of the device's readings. */
  risk?: 'low' | 'medium' | 'high';
  /** The suppliers' invoices for the goods, booked when the truck left. */
  billIds?: string[];
  /** Number of the lead seal on the trailer doors. */
  seal?: string;
  note?: string;
  count?: ShipCount;
}

export type CustomerType =
  | 'سوبرماركت'
  | 'هايبر ماركت'
  | 'بقالة'
  | 'تموينات'
  | 'جملة'
  | 'معرض حلويات'
  | 'متجر إلكتروني'
  | 'محطة وقود'
  | 'مقصف مدرسي'
  | 'صيدلية'
  | 'شركة'
  | 'مؤسسة';
/** Papers a customer signs or hands over before buying on credit. */
export type CreditPaper = 'cr' | 'vat' | 'attest' | 'promissory';
export interface Customer {
  id: string;
  name: string;
  type: CustomerType;
  city: string;
  district: string;
  lat: number;
  lon: number;
  repId: string;
  creditLimit: number;
  termsDays: number;
  vatNo?: string;
  crNo?: string;
  /** The rest of his national address, for a tax invoice in his name: the district and the city stand above. */
  street?: string;
  building?: string;
  plot?: string;
  postal?: string;
  /** A company without a tax number. The law gives it a full tax invoice all the same, with its commercial registration on it. */
  fullInvoice?: boolean;
  phone: string;
  contact: string;
  priceList: 'wholesale' | 'retail' | 'key';
  minShelfPct: number;
  status: 'active' | 'hold' | 'new' | 'review';
  since: string;
  visitDays: number[];
  owner?: string;
  accountant?: string;
  accountantPhone?: string;
  papers?: CreditPaper[];
  note?: string;
  /** Someone stood at his door and saved the place. Without it the place on the map is only the middle of his district. */
  pinned?: boolean;
  /** Only the name of somebody else's customer, for a rep who has old papers of his. It is never in the books themselves. */
  guest?: boolean;
}
/** A customer's own shop or showroom: the place a rep visits and where our goods are displayed. */
export type ShelfState = 'good' | 'refill' | 'missing' | 'setup';
export interface Branch {
  id: string;
  customerId: string;
  name: string;
  city: string;
  district: string;
  manager: string;
  phone: string;
  grade: 'A' | 'B' | 'C';
  shelf: ShelfState;
  note?: string;
}
export type LeadHeat = 'hot' | 'warm' | 'cold';
export type LeadStage = 'contact' | 'samples' | 'quote' | 'account' | 'won' | 'lost';
export interface Lead {
  id: string;
  date: string;
  repId: string;
  name: string;
  type: CustomerType;
  city: string;
  district: string;
  contact: string;
  phone: string;
  heat: LeadHeat;
  stage: LeadStage;
  /** Expected purchases a month, SAR before VAT. */
  monthly: number;
  action: string;
  nextDate?: string;
  note?: string;
  closedAt?: string;
  lostReason?: string;
  customerId?: string;
  /** As with a customer: only the name of a lead that somebody else has by now. */
  guest?: boolean;
}
export interface InvoiceLine {
  productId: string;
  batchId: string;
  qty: number;
  price: number;
  /** Not rounded: a 10 + 1 offer is a discount of 100/11 on the eleven cartons. */
  discPct: number;
  promoId?: string;
}
export interface ZatcaInfo {
  /**
   * `off`: a copy for the office, issued before the system was connected to ZATCA, so nothing was sent. `issued`: a tax invoice of
   * this system from the time in which the company did not have to send them yet.
   */
  status: 'cleared' | 'reported' | 'pending' | 'rejected' | 'issued' | 'off';
  /** What the demo shows of the chain. For a company the server keeps them, together with the sealed file. */
  uuid: string;
  icv: number;
  pih: string;
  hash: string;
  error?: string;
  submittedAt?: string;
  /** When it was issued, such as 2027-01-14T10:30: a corrected one is issued on another day than the sale. */
  issued?: string;
  /** How often it was refused and written again. */
  again?: number;
}
export interface Invoice {
  id: string;
  date: string;
  time: string;
  customerId: string;
  repId?: string;
  kind: 'standard' | 'simplified';
  channel: 'van' | 'warehouse' | 'pos';
  payment: 'credit' | 'cash' | 'mada';
  lines: InvoiceLine[];
  subtotal: number;
  discount: number;
  net: number;
  vat: number;
  total: number;
  cost: number;
  dueDate: string;
  status: 'posted' | 'cancelled';
  zatca: ZatcaInfo;
  jeId?: string;
  returnedOf?: string;
  note?: string;
  /** The order that these goods were prepared for. */
  orderId?: string;
  /** An invoice from before the system: only what is still owed on it, with no items, no tax and no sale. */
  opening?: boolean;
}
export interface CreditNote {
  id: string;
  date: string;
  invoiceId: string;
  customerId: string;
  lines: InvoiceLine[];
  net: number;
  vat: number;
  total: number;
  /** Part that reduced the invoice balance. The rest was paid already: it is customer credit, or cash refunded on a cash sale. */
  applied: number;
  reason: string;
  restock: boolean;
  zatca: ZatcaInfo;
  jeId?: string;
  /** The number of the invoice in the program that the company issued it with before this one. */
  of?: string;
}

export type PayMethod = 'cash' | 'mada' | 'transfer' | 'cheque';
export type PartyType = 'customer' | 'supplier' | 'employee' | 'rep' | 'expense' | 'other';
export interface Allocation {
  docId: string;
  amount: number;
  /** Paid ahead of the bill and taken off it later, by this entry. */
  jeId?: string;
}
export interface Voucher {
  id: string;
  kind: 'receipt' | 'payment';
  date: string;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  method: PayMethod;
  cashAccount: string;
  amount: number;
  currency: 'SAR' | 'USD';
  rate: number;
  amountSar: number;
  allocations: Allocation[];
  unallocated: number;
  memo: string;
  ref?: string;
  chequeNo?: string;
  chequeBank?: string;
  chequeDue?: string;
  chequeStatus?: 'collecting' | 'cleared' | 'bounced';
  expenseAccount?: string;
  vatAmount?: number;
  status: 'posted' | 'cancelled';
  jeId?: string;
  createdBy: string;
  createdAt: string;
  cancelReason?: string;
  /** The rep who took this money from the customer. Cash stays with him until he hands it over. */
  repId?: string;
}

export interface Bill {
  id: string;
  supplierId: string;
  date: string;
  dueDate: string;
  ref: string;
  desc: string;
  amount: number;
  vat: number;
  currency: 'SAR' | 'USD';
  amountFx: number;
  jeId?: string;
  shipmentId?: string;
  /** Its VAT was paid at customs, so it has its own line in the VAT return. */
  importVat?: boolean;
  /** Taken off the bill afterwards, such as for cartons that never arrived. */
  credited?: number;
  /** The day it was taken back. Its entry is reversed and nothing is owed on it. */
  cancelled?: string;
  cancelReason?: string;
}

export interface Rep {
  id: string;
  employeeId: string;
  name: string;
  vehicleId: string;
  territory: string;
  phone: string;
  target: number;
  online: boolean;
  lat: number;
  lon: number;
  color: string;
  avatar: string;
  /** The market segment this rep covers. */
  sector: string;
  weeklyVisits: number;
  /** New accounts to open each month. */
  newAccounts: number;
  commissionPct: number;
}
/** Rules the whole sales plan follows. */
export interface SalesPlan {
  goal: number;
  workDays: number;
  /** Weekly review day, 0 = Sunday. */
  reviewDay: number;
  commissionBase: 'sales' | 'collected';
  /** Days before the due date to call the customer. */
  remindDays: number;
  /** Share of the available stock sold in the period that makes an item fast or medium. */
  fast: number;
  medium: number;
}
export interface WeekNote {
  repId: string;
  /** Saturday the week starts on. */
  week: string;
  note: string;
  user: string;
}
export interface PlanTask {
  id: string;
  phase: string;
  title: string;
  owner: string;
  from: string;
  to: string;
  repeat?: string;
  status: 'todo' | 'doing' | 'done';
  note?: string;
}
export interface CommissionRun {
  month: string;
  base: SalesPlan['commissionBase'];
  lines: { repId: string; amount: number; pct: number; commission: number }[];
  total: number;
  status: 'approved' | 'paid';
  jeId: string;
}
export interface Vehicle {
  id: string;
  plate: string;
  plateEn: string;
  type: string;
  model: string;
  year: number;
  assignedTo?: string;
  istimaraExpiry: string;
  insuranceExpiry: string;
  inspectionExpiry: string;
  opCardExpiry: string;
  odometer: number;
  nextServiceKm: number;
  fuelPct: number;
  reefer: boolean;
  status: 'active' | 'maintenance' | 'idle';
  maintenance: { date: string; type: string; cost: number; km: number; garage: string }[];
  fuelLog: { date: string; liters: number; cost: number; km: number }[];
}
export interface VanStock {
  repId: string;
  productId: string;
  batchId: string;
  qty: number;
}
/** A place that a phone told, and how exact it is, in metres. */
export interface Spot {
  lat: number;
  lon: number;
  m: number;
}
export type VisitKind = 'visit' | 'call' | 'whatsapp' | 'meeting';
export type VisitGoal = 'order' | 'collect' | 'display' | 'newItems' | 'activate' | 'open' | 'issue';
/** One contact with a customer or a lead: planned first, then closed with what came out of it. */
export interface Visit {
  id: string;
  repId: string;
  /** Empty when the contact is with a lead. */
  customerId: string;
  leadId?: string;
  branchId?: string;
  date: string;
  plannedTime: string;
  kind: VisitKind;
  goal: VisitGoal;
  status: 'done' | 'next' | 'planned' | 'skipped';
  samples?: boolean;
  result?: string;
  /** What has to happen next, and when. A later contact with the same party closes it. */
  action?: string;
  nextDate?: string;
  /** The order that was written down there. Its invoice comes when the goods leave. */
  orderId?: string;
  invoiceId?: string;
  amount?: number;
  note?: string;
  /** When its result was written down. */
  checkIn?: string;
  /** When the rep came in, and where he was then. His phone tells the place only when he presses the button and agrees. */
  arrived?: string;
  spot?: Spot;
}

export interface Employee {
  id: string;
  name: string;
  title: string;
  dept: string;
  nationality: string;
  saudi: boolean;
  idNo: string;
  idExpiry: string;
  passportExpiry?: string;
  hireDate: string;
  contractEnd: string;
  basic: number;
  housing: number;
  transport: number;
  other: number;
  iban: string;
  phone: string;
  status: 'active' | 'leave' | 'terminated';
  /** Last day of work, once the service has ended. */
  endDate?: string;
  leaveBalance: number;
  healthCertExpiry?: string;
  licenseExpiry?: string;
  /** First joined social insurance after 3 July 2024, so the rates of the new law apply. */
  gosiNew?: boolean;
}
export interface PayrollRun {
  month: string;
  status: 'draft' | 'approved' | 'paid';
  jeId?: string;
  lines: {
    employeeId: string;
    basic: number;
    housing: number;
    transport: number;
    other: number;
    overtime: number;
    deductions: number;
    gosiEmp: number;
    gosiCo: number;
    net: number;
    /** Days in service, when it was not the whole month. */
    days?: number;
  }[];
}
export interface Attendance {
  employeeId: string;
  date: string;
  in?: string;
  out?: string;
  status: 'present' | 'late' | 'absent' | 'leave' | 'off';
}
export interface LeaveRequest {
  id: string;
  employeeId: string;
  type: string;
  from: string;
  to: string;
  days: number;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
}

export interface ComplianceDoc {
  id: string;
  kind: string;
  title: string;
  ref: string;
  entity: string;
  issueDate: string;
  expiryDate: string;
  owner: string;
  authority: string;
}
export interface Promotion {
  id: string;
  name: string;
  productIds: string[];
  /** A price offer has a discount; a quantity offer has a bonus (buy 10, get 1 free) and no discount. */
  discPct: number;
  bonus?: { buy: number; free: number };
  from: string;
  to: string;
  target: string;
  status: 'active' | 'scheduled' | 'ended';
  reason?: string;
  replies: { customerId: string; reply: OfferReply; date: string }[];
}
export type OfferReply = 'ordered' | 'interested' | 'later' | 'no';
export interface OrderLine {
  productId: string;
  /** Cartons that leave the warehouse, the free ones of an offer included. */
  qty: number;
  /** For one carton, before VAT. */
  price: number;
  /** As agreed on the day. An offer that ends later does not take it back. */
  discPct?: number;
  promoId?: string;
}
export interface Quote {
  id: string;
  date: string;
  /** Empty when the quote is for a lead. */
  customerId: string;
  leadId?: string;
  repId?: string;
  lines: OrderLine[];
  validTo: string;
  status: 'draft' | 'sent' | 'accepted' | 'expired' | 'refused';
  note?: string;
  /** Why it came to nothing. */
  reason?: string;
  /** The order that came out of it. */
  orderId?: string;
}
/** Cartons that were taken off the shelves for an order. */
export interface Picked {
  productId: string;
  batchId: string;
  qty: number;
}
export type OrderStatus = 'new' | 'picking' | 'ready' | 'delivered' | 'cancelled';
/** What happened to an order, when and by whom. `back` is the way from the warehouse to the seller, `edit` a change of his. */
export interface OrderStep {
  what: OrderStatus | 'edit' | 'back';
  at: string;
  by: string;
  note?: string;
}
export interface SalesOrder {
  id: string;
  date: string;
  customerId: string;
  repId: string;
  lines: OrderLine[];
  deliveryDate: string;
  status: OrderStatus;
  /** For the people who prepare and deliver it. */
  note?: string;
  quoteId?: string;
  /** The order this is the rest of: what was missing on the day the first part left. */
  restOf?: string;
  picks?: Picked[];
  invoiceId?: string;
  steps?: OrderStep[];
}
export interface StockMove {
  id: string;
  date: string;
  kind: 'in' | 'out' | 'transfer' | 'adjust' | 'dispose' | 'return' | 'van';
  productId: string;
  batchId: string;
  qty: number;
  ref: string;
  from?: string;
  to?: string;
  user: string;
}
export interface Stocktake {
  id: string;
  date: string;
  zone: string;
  /** Letter of the zone that is counted; missing when the count covers the whole warehouse. */
  key?: string;
  status: 'open' | 'counting' | 'review' | 'posted';
  lines: { batchId: string; system: number; counted?: number }[];
  user: string;
}

export interface Suggestion {
  id: string;
  module: 'shipments' | 'inventory' | 'sales' | 'customers' | 'finance' | 'distribution' | 'purchasing' | 'hr' | 'compliance';
  title: string;
  body: string;
  impact: string;
  confidence: number;
  status: 'pending' | 'approved' | 'dismissed';
  action?: { kind: string; ref?: string };
  createdAt: string;
  link?: string;
}
export interface AuditEntry {
  id: string;
  time: string;
  user: string;
  action: string;
  entity: string;
  ref: string;
  detail: string;
  ip?: string;
}
/** Something that others did with a customer or a paper of a rep, for the bell of his app. */
export interface News {
  /** Of the entry in the activity log. */
  id: string;
  time: string;
  by: string;
  kind: 'quote' | 'order' | 'sale' | 'money' | 'visit' | 'customer' | 'offer' | 'price' | 'mine';
  tone: 'ok' | 'info' | 'warn' | 'bad';
  /** The customer, or what else it is about. */
  title: string;
  text: string;
  /** The page of the app where he sees it. */
  to: string;
}
export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'disabled';
  lastLogin: string;
  mfa: boolean;
  avatar: string;
}
export interface Role {
  id: string;
  name: string;
  desc: string;
  perms: Record<string, ('view' | 'create' | 'approve' | 'delete')[]>;
}

export interface Company {
  name: string;
  nameEn: string;
  vatNo: string;
  crNo: string;
  address: string;
  city: string;
  /** The rest of the national address, which every tax invoice has to carry. */
  street?: string;
  building?: string;
  plot?: string;
  district?: string;
  postal?: string;
  phone: string;
  email: string;
  baseCurrency: 'SAR';
  usdRate: number;
  fiscalYearStart: string;
  zatcaEnv: 'sandbox' | 'simulation' | 'production';
  /** Printed at the foot of every invoice, such as the return policy or the bank account. */
  invoiceNote?: string;
}

/**
 * How the papers of a sale stand with the tax authority. `phase1`: tax invoices of this system that are not sent, for a company
 * whose turn to send them has not come. `linked`: every one of them goes to the authority.
 */
export interface ZatcaLink {
  stage: 'phase1' | 'linked';
  since: string;
}

export interface DB {
  /** `demo` is the sample company; `company` starts empty and is filled from the owner's own files. */
  mode: 'demo' | 'company';
  /** Who is at this screen. Without a role it is the manager: the books are on his own device. `rep` is his card, when he is a rep. */
  me: { name: string; title: string; avatar: string; role?: string; rep?: string };
  company: Company;
  /** Without it the papers of a company are copies for the office, and its tax invoices come from another program. */
  zatca?: ZatcaLink;
  accounts: Account[];
  journal: JournalEntry[];
  products: Product[];
  batches: Batch[];
  warehouses: Warehouse[];
  moves: StockMove[];
  stocktakes: Stocktake[];
  suppliers: Supplier[];
  pos: PurchaseOrder[];
  shipments: Shipment[];
  customers: Customer[];
  invoices: Invoice[];
  creditNotes: CreditNote[];
  quotes: Quote[];
  orders: SalesOrder[];
  promotions: Promotion[];
  vouchers: Voucher[];
  bills: Bill[];
  reps: Rep[];
  vehicles: Vehicle[];
  vanStock: VanStock[];
  visits: Visit[];
  branches: Branch[];
  leads: Lead[];
  plan: SalesPlan;
  weekNotes: WeekNote[];
  tasks: PlanTask[];
  commissions: CommissionRun[];
  /** Opening quantities that came without an expiry date: they stay out of the stock until someone enters it. */
  pendingStock?: { productId: string; qty: number; unitCost: number }[];
  employees: Employee[];
  payroll: PayrollRun[];
  attendance: Attendance[];
  leaves: LeaveRequest[];
  compliance: ComplianceDoc[];
  suggestions: Suggestion[];
  audit: AuditEntry[];
  users: User[];
  roles: Role[];
  /** The day a company began to work on the system. */
  started?: string;
  seq: Record<string, number>;
  accountIndex?: Set<string>;
  /** What was taken out before these books were given to someone: lists by their name, and kinds of figures. */
  hidden?: string[];
  /**
   * For a rep, who gets only his own customers: what the others wait for, without a name, so that he does not promise the same goods
   * twice; and what is on its way to the warehouse, without what it costs.
   */
  others?: { id: string; deliveryDate: string; minShelfPct: number; lines: Pick<OrderLine, 'productId' | 'qty'>[] }[];
  road?: { id: string; eta: string; lots: { productId: string; expiryDate: string; cartons: number }[] }[];
  /** For a rep: what happened to his customers and papers without him. He does not get the activity log itself. */
  news?: News[];
}
