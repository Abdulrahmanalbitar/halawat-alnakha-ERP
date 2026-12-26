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
  expiryDate: string;
  receivedDate: string;
  qtyReceived: number;
  qty: number;
  unitCost: number;
  warehouseId: string;
  location: string;
  status: BatchStatus;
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
}

export type StageKey =
  'loading' | 'aleppo' | 'nasib' | 'transship' | 'jaber' | 'transit' | 'omari' | 'haditha' | 'onroad' | 'warehouse';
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
}
export interface ShipEvent {
  time: string;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'bad' | 'ai';
}
export interface ShipDoc {
  key: string;
  label: string;
  status: 'ok' | 'pending' | 'missing' | 'review';
  ref?: string;
  date?: string;
}
export interface Pallet {
  productId: string;
  cartons: number;
  lot: string;
  expiryDate: string;
  productionDate: string;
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
  truckSy: { plate: string; driver: string; phone: string };
  truckSa: { plate: string; driver: string; phone: string; trailer: string; carrierId: string };
  stages: ShipStage[];
  cur: number;
  progress: number;
  delayMin: number;
  reeferSet: number;
  temps: number[];
  humidity: number;
  fuelPct: number;
  speed: number;
  pallets: Pallet[];
  docs: ShipDoc[];
  costs: CostLine[];
  events: ShipEvent[];
  goodsUsd: number;
  rate: number;
  weightKg: number;
  cartons: number;
  declarationNo?: string;
  risk: 'low' | 'medium' | 'high';
}

export type CustomerType = 'سوبرماركت' | 'هايبر ماركت' | 'بقالة' | 'تموينات' | 'جملة' | 'محطة وقود' | 'مقصف مدرسي' | 'صيدلية';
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
  phone: string;
  contact: string;
  priceList: 'wholesale' | 'retail' | 'key';
  minShelfPct: number;
  status: 'active' | 'hold' | 'new';
  since: string;
  visitDays: number[];
}
export interface InvoiceLine {
  productId: string;
  batchId: string;
  qty: number;
  price: number;
  discPct: number;
}
export interface ZatcaInfo {
  status: 'cleared' | 'reported' | 'pending' | 'rejected';
  uuid: string;
  icv: number;
  pih: string;
  hash: string;
  error?: string;
  submittedAt?: string;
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
}

export type PayMethod = 'cash' | 'mada' | 'transfer' | 'cheque';
export type PartyType = 'customer' | 'supplier' | 'employee' | 'rep' | 'expense' | 'other';
export interface Allocation {
  docId: string;
  amount: number;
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
export interface Visit {
  repId: string;
  customerId: string;
  date: string;
  plannedTime: string;
  status: 'done' | 'next' | 'planned' | 'skipped';
  invoiceId?: string;
  amount?: number;
  note?: string;
  checkIn?: string;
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
  leaveBalance: number;
  healthCertExpiry?: string;
  licenseExpiry?: string;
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
  discPct: number;
  from: string;
  to: string;
  target: string;
  status: 'active' | 'scheduled' | 'ended';
  reason?: string;
  soldCartons: number;
}
export interface Quote {
  id: string;
  date: string;
  customerId: string;
  lines: { productId: string; qty: number; price: number }[];
  validTo: string;
  status: 'draft' | 'sent' | 'accepted' | 'expired';
}
export interface SalesOrder {
  id: string;
  date: string;
  customerId: string;
  repId: string;
  lines: { productId: string; qty: number; price: number }[];
  deliveryDate: string;
  status: 'new' | 'picking' | 'ready' | 'delivered';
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
  status: 'open' | 'counting' | 'review' | 'posted';
  lines: { batchId: string; system: number; counted?: number }[];
  user: string;
}

export interface Suggestion {
  id: string;
  module: 'shipments' | 'inventory' | 'sales' | 'finance' | 'distribution' | 'purchasing' | 'hr' | 'compliance';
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
  phone: string;
  email: string;
  baseCurrency: 'SAR';
  usdRate: number;
  fiscalYearStart: string;
  zatcaEnv: 'sandbox' | 'simulation' | 'production';
}

export interface DB {
  company: Company;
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
  employees: Employee[];
  payroll: PayrollRun[];
  attendance: Attendance[];
  leaves: LeaveRequest[];
  compliance: ComplianceDoc[];
  suggestions: Suggestion[];
  audit: AuditEntry[];
  users: User[];
  roles: Role[];
  seq: Record<string, number>;
  accountIndex?: Set<string>;
}
