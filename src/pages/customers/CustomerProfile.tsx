import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Ban,
  CalendarPlus,
  CheckCircle2,
  ClipboardPen,
  FileText,
  MapPin,
  PackagePlus,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Store,
  Wallet,
} from 'lucide-react';
import type { Branch, CreditPaper, Customer } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { ACC, agingBuckets } from '../../data/engine';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Empty,
  IconButton,
  initials,
  KV,
  Modal,
  Field,
  NumberInput,
  PageHeader,
  PageLink,
  Progress,
  Stat,
  Tabs,
  NotThere,
} from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { Logo } from '../../components/brand';
import { ContactModal, placeText, type ContactInput } from '../../components/visits';
import { ContactLog } from '../../components/visits/ContactLog';
import { CustomerDeals } from '../../components/orders/History';
import { OrderEditor } from '../../components/orders/OrderEditor';
import { CUSTOMER_STATUS, PRICE_LIST, missingPapers, shelfRule, twinsOf } from '../../lib/customers';
import { CREDIT_PAPERS, GRADE, SHELF, branchPlans, branchVisits } from '../../lib/plan';
import { arInvoices } from '../../lib/ar';
import {
  PAY_STATE,
  batchMap,
  custAdvances,
  custBalances,
  outstanding,
  partyLedger,
  payState,
  productMap,
  repMap,
} from '../../lib/selectors';
import { partyOf } from '../../lib/salesOrders';
import { TODAY, diffDays, fmtDate, fmtMonth, monthKey, relDays } from '../../lib/dates';
import { addressLine, buyerGaps } from '../../lib/einvoice/paper';
import { money, money0, num, pct } from '../../lib/format';
import { printPage } from '../../lib/export';
import { kindFor } from '../../lib/zatca';
import { sourceLink } from '../finance/shared';
import { CustomerForm } from './CustomerForm';
import { BranchForm, newBranch } from './BranchForm';

const TABS = ['statement', 'invoices', 'orders', 'vouchers', 'visits', 'branches'] as const;
type Tab = (typeof TABS)[number];

/** An account that a rep opened. It buys in cash, and he may still change its name, until the office has looked at it. */
function Opened({ c, onEdit }: { c: Customer; onEdit: () => void }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    rep = repMap(db).get(c.repId),
    twins = twinsOf(db.customers, c);
  return (
    <Card className="no-print mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 !border-info/25 !bg-info-bg">
      <Store className="h-5 w-5 shrink-0 text-info" />
      <div className="min-w-0 flex-1 basis-72 text-sm">
        <div className="font-semibold">
          حساب جديد{rep && ` فتحه ${rep.name}`} {relDays(diffDays(c.since, TODAY))}
        </div>
        <div className="mt-0.5 text-xs leading-5 text-ink-2">
          {twins.length ? (
            <>
              قد يكون مسجلاً من قبل:{' '}
              {twins.slice(0, 3).map((x, n) => (
                <span key={x.id}>
                  {n > 0 && '، '}
                  <PageLink to={`/customers/${x.id}`} className="font-medium text-info">
                    {x.name} ({x.id})
                  </PageLink>
                </span>
              ))}
            </>
          ) : may('customerStatus') ? (
            'راجع بياناته ثم اعتمده. يشتري نقداً حتى تفتح له حداً آجلاً.'
          ) : (
            'بانتظار اعتماد الإدارة. يشتري نقداً حتى ذلك الوقت.'
          )}
        </div>
      </div>
      <Button op="customerSave" size="sm" onClick={onEdit}>
        مراجعة البيانات
      </Button>
      <Button
        op="customerStatus"
        size="sm"
        variant="primary"
        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
        onClick={() => act('customerStatus', { id: c.id, status: 'active' })}
      >
        اعتماد الحساب
      </Button>
    </Card>
  );
}
export default function CustomerProfile() {
  const { id } = useParams(),
    [params] = useSearchParams(),
    db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate();
  const [tab, setTab] = useState<Tab>(() => TABS.find(t => t === params.get('tab')) ?? 'statement'),
    [lim, setLim] = useState<number | '' | null>(null),
    [edit, setEdit] = useState(() => params.has('edit') && may('customerSave')),
    [branch, setBranch] = useState<Branch | null>(null),
    [contact, setContact] = useState<ContactInput | null>(null),
    [order, setOrder] = useState<'order' | 'quote'>();
  const c = db.customers.find(x => x.id === id);
  const inv = useMemo(() => db.invoices.filter(i => i.customerId === id), [db, id]),
    back = useMemo(() => db.creditNotes.filter(n => n.customerId === id), [db, id]);
  const top = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of inv) for (const l of i.lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    for (const n of back) for (const l of n.lines) m.set(l.productId, (m.get(l.productId) ?? 0) - l.qty);
    return [...m]
      .filter(x => x[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [inv, back]);
  if (!c) return <NotThere title="العميل غير موجود" list="كل العملاء" to="/customers" />;
  const pm = productMap(db),
    bal = custBalances(db).get(c.id) ?? 0,
    adv = -(custAdvances(db).get(c.id) ?? 0),
    out = outstanding(db),
    ag = agingBuckets(db, c.id);
  const visits = db.visits.filter(v => v.customerId === c.id),
    contacts = visits.filter(v => v.date <= TODAY),
    branches = db.branches.filter(b => b.customerId === c.id),
    deals =
      db.orders.filter(o => o.customerId === c.id).length + db.quotes.filter(q => partyOf(db, q)?.customer?.id === c.id).length,
    missing = missingPapers(c);
  const togglePaper = (k: CreditPaper) => {
    const papers = c.papers?.includes(k) ? c.papers.filter(x => x !== k) : [...(c.papers ?? []), k],
      // The account opens with the last paper, when the one who hands it in may open accounts
      done = c.status === 'review' && may('customers.approve') && !missingPapers({ papers }).length;
    act('customerSave', { id: c.id, patch: { papers, ...(done ? { status: 'active', note: undefined } : {}) } });
  };
  const months = [...new Set(inv.map(i => monthKey(i.date)))].sort().map(m => ({
    label: fmtMonth(m).split(' ')[0],
    sub: fmtMonth(m),
    value: Math.round(
      inv.filter(i => monthKey(i.date) === m).reduce((s, i) => s + i.net, 0) -
        back.filter(n => monthKey(n.date) === m).reduce((s, n) => s + n.net, 0),
    ),
  }));
  // returns come off both sides; goods that came back damaged keep their cost
  const bought = inv.filter(i => !i.opening).length,
    net = inv.reduce((s, i) => s + i.net, 0) - back.reduce((s, n) => s + n.net, 0),
    cost =
      inv.reduce((s, i) => s + i.cost, 0) -
      back
        .filter(n => n.restock)
        .flatMap(n => n.lines)
        .reduce((s, l) => s + l.qty * (batchMap(db).get(l.batchId)?.unitCost ?? 0), 0),
    rows = partyLedger(db, c.id, [ACC.ar, ACC.custAdv]);
  const vs = db.vouchers.filter(v => v.partyId === c.id && v.partyType === 'customer'),
    paidInv = inv.filter(i => i.payment === 'credit' && (out.get(i.id) ?? 0) <= 0.01);
  const dso = paidInv.length
    ? paidInv.reduce((s, i) => {
        const v = vs.find(x => x.allocations.some(a => a.docId === i.id));
        return s + (v ? diffDays(v.date, i.date) : 0);
      }, 0) / paidInv.length
    : 0;
  return (
    <div>
      <PageHeader
        crumbs={['العملاء', c.type]}
        title={
          <span className="flex items-center gap-3">
            <IconButton label="رجوع" onClick={() => nav('/customers')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            {c.name}
            <Badge tone={CUSTOMER_STATUS[c.status].tone} dot>
              {CUSTOMER_STATUS[c.status].label}
            </Badge>
          </span>
        }
        actions={
          <>
            <Button
              icon={<Printer className="h-4 w-4" />}
              onClick={() => {
                setTab('statement');
                setTimeout(printPage, 100);
              }}
            >
              كشف حساب
            </Button>
            <Button
              op="visitAdd"
              icon={<ClipboardPen className="h-4 w-4" />}
              onClick={() => setContact({ mode: 'log', customerId: c.id })}
            >
              متابعة
            </Button>
            <Button op="orderSave" icon={<PackagePlus className="h-4 w-4" />} onClick={() => setOrder('order')}>
              طلب
            </Button>
            <Button
              op="sales.create"
              icon={<Receipt className="h-4 w-4" />}
              onClick={() => nav(`/sales/invoices?new=1&customer=${c.id}`)}
            >
              فاتورة
            </Button>
            <Button
              op="voucher"
              variant="primary"
              icon={<Wallet className="h-4 w-4" />}
              onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}`)}
            >
              سند قبض
            </Button>
          </>
        }
      />
      {c.status === 'new' && <Opened c={c} onEdit={() => setEdit(true)} />}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[310px_minmax(0,1fr)]">
        <div className="no-print space-y-4">
          <Card>
            <div className="flex items-center gap-3">
              <Avatar text={initials(c.name)} size={46} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{c.contact || c.owner || '—'}</div>
                <div className="flex items-center gap-1 text-xs text-ink-3">
                  <Phone className="h-3 w-3" />
                  <span className="num">{c.phone}</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-ink-3">
                  <MapPin className="h-3 w-3" />
                  {placeText(c)}
                </div>
              </div>
              <IconButton
                op="customerSave"
                label="تعديل البيانات"
                className="self-start border border-line-2"
                onClick={() => setEdit(true)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </IconButton>
            </div>
            <div className="mt-3 divide-y divide-line">
              <KV k="الرقم" v={<span className="num">{c.id}</span>} />
              {c.owner && <KV k="المالك" v={c.owner} />}
              {c.accountant && (
                <KV
                  k="المحاسب"
                  v={
                    <span>
                      {c.accountant} <span className="num text-xs text-ink-3">{c.accountantPhone}</span>
                    </span>
                  }
                />
              )}
              <KV k="السجل التجاري" v={<span className="num text-xs">{c.crNo ?? 'غير مسجل'}</span>} />
              <KV k="الرقم الضريبي" v={<span className="num text-xs">{c.vatNo ?? 'غير مسجل'}</span>} />
              {kindFor(c) === 'standard' && (
                <KV
                  k="العنوان الوطني"
                  v={addressLine(c) || <span className="text-xs text-warn">ناقص: {buyerGaps(c).join('، ')}</span>}
                />
              )}
              <KV k="المندوب" v={repMap(db).get(c.repId)?.name ?? '—'} />
              <KV k="قائمة الأسعار" v={PRICE_LIST[c.priceList]} />
              <KV k="الصلاحية الباقية التي يقبلها" v={shelfRule(c.minShelfPct)} />
              <KV
                k="أيام الزيارة"
                v={
                  c.visitDays.map(d => ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d]).join('، ') ||
                  '—'
                }
              />
              <KV k="عميل منذ" v={fmtDate(c.since)} />
            </div>
            {c.note && <div className="mt-3 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">{c.note}</div>}
          </Card>
          <Card>
            <CardHeader
              title="الائتمان"
              actions={
                <Button op="customerStatus" size="sm" onClick={() => setLim(c.creditLimit)}>
                  تعديل الحد
                </Button>
              }
            />
            <div className="flex items-baseline justify-between">
              <span className="text-xl font-semibold tabular-nums">{money(bal)}</span>
              <span className="text-xs text-ink-3">من {money0(c.creditLimit)}</span>
            </div>
            <Progress
              className="mt-2"
              value={c.creditLimit ? bal / c.creditLimit : 0}
              tone={bal / Math.max(1, c.creditLimit) > 0.85 ? 'bad' : 'plum'}
            />
            <div className="mt-3 divide-y divide-line text-sm">
              <KV k="غير مستحق" v={money(ag.current)} />
              <KV k="1 - 30 يوماً" v={money(ag.d30)} />
              <KV k="31 - 60 يوماً" v={money(ag.d60)} />
              <KV k="أكثر من 60" v={<span className={ag.d90 + ag.d90p > 0 ? 'text-bad' : ''}>{money(ag.d90 + ag.d90p)}</span>} />
              {adv > 0.01 && <KV k="دفعات مقدمة" v={money(adv)} />}
            </div>
            {c.creditLimit > 0 &&
              (c.status !== 'active' ? (
                <Button
                  op="customerStatus"
                  size="sm"
                  className="mt-3 w-full"
                  icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => act('customerStatus', { id: c.id, status: 'active' })}
                >
                  {c.status === 'hold' ? 'إعادة البيع الآجل' : 'اعتماد البيع الآجل'}
                </Button>
              ) : (
                <Button
                  op="customerStatus"
                  size="sm"
                  variant="danger"
                  className="mt-3 w-full"
                  icon={<Ban className="h-3.5 w-3.5" />}
                  onClick={() => act('customerStatus', { id: c.id, status: 'hold' })}
                >
                  إيقاف البيع الآجل
                </Button>
              ))}
            {c.creditLimit > 0 && (
              <div className="mt-3 border-t border-line pt-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-ink-2">أوراق الحساب الآجل</span>
                  {missing.length ? <Badge tone="warn">ناقص {missing.length}</Badge> : <Badge tone="ok">مكتملة</Badge>}
                </div>
                <div className="space-y-1.5">
                  {(Object.keys(CREDIT_PAPERS) as CreditPaper[]).map(k => (
                    <label key={k} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-plum-800"
                        checked={!!c.papers?.includes(k)}
                        disabled={!may('customers.approve')}
                        onChange={() => togglePaper(k)}
                      />
                      {CREDIT_PAPERS[k]}
                    </label>
                  ))}
                </div>
                {c.status === 'review' && (
                  <div className="mt-2 text-2xs text-ink-3">يشتري نقداً حتى تكتمل الأوراق أو يُعتمد الآجل</div>
                )}
              </div>
            )}
          </Card>
          {top.length > 0 && (
            <Card>
              <CardHeader title="أكثر ما يشتري" />
              <HBars rows={top.map(([p, q]) => ({ label: pm.get(p)!.name, value: q, sub: 'كرتونة' }))} />
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div className="no-print grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Card className="grid grid-cols-2 gap-5">
              <Stat label="صافي المشتريات" value={money0(net)} unit="ر.س" hint={bought ? arInvoices(bought) : 'لا فواتير بعد'} />
              <Stat
                op="cost"
                label="ربحنا منه"
                value={money0(net - cost)}
                unit="ر.س"
                hint={`هامش ${pct(net ? 1 - cost / net : 0)}`}
              />
              <Stat label="متوسط الفاتورة" value={money0(bought ? net / bought : 0)} unit="ر.س" />
              <Stat label="يسدد خلال" value={dso ? dso.toFixed(0) : '—'} unit="يوم" hint={`المتفق عليه ${c.termsDays}`} />
            </Card>
            <Card>
              <CardHeader title="المشتريات الشهرية" />
              <BarChart
                height={132}
                data={months}
                tip={d => (
                  <>
                    <b>{d.sub}</b>
                    <div>{num(d.value)} ر.س</div>
                  </>
                )}
              />
            </Card>
          </div>
          <Card className="print-sheet">
            <div className="print-only mb-4">
              <div className="flex items-center justify-between">
                <Logo />
                <div className="text-left">
                  <div className="text-lg font-bold">كشف حساب</div>
                  <div className="text-xs">
                    {c.name} · حتى {fmtDate(TODAY)}
                  </div>
                </div>
              </div>
            </div>
            <Tabs
              className="no-print mb-3"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'statement', label: 'كشف الحساب', count: rows.length },
                { value: 'invoices', label: 'الفواتير', count: inv.length },
                { value: 'orders', label: 'الطلبات والعروض', count: deals },
                { value: 'vouchers', label: 'سندات القبض', count: vs.length },
                { value: 'visits', label: 'الزيارات', count: contacts.length },
                { value: 'branches', label: 'المعارض والفروع', count: branches.length },
              ]}
            />
            {tab === 'statement' && (
              <>
                <DataTable
                  rows={rows.slice().reverse()}
                  empty="لا توجد حركة على حساب العميل بعد"
                  rowKey={r => r.jeId}
                  pageSize={14}
                  dense
                  rowTo={r => r.ref && (sourceLink(r.kind, r.ref) ?? `/finance/journal?je=${r.jeId}`)}
                  columns={[
                    { key: 'd', header: 'التاريخ', cell: r => fmtDate(r.date) },
                    {
                      key: 'r',
                      header: 'المستند',
                      cell: r => <span className="num text-xs font-medium">{r.ref ?? r.jeId}</span>,
                    },
                    {
                      key: 'm',
                      header: 'البيان',
                      cell: r => (
                        <span className="text-xs text-ink-3">
                          {{ invoice: 'فاتورة مبيعات', receipt: 'سند قبض', return: 'إشعار دائن', reversal: 'قيد عكسي' }[r.kind] ??
                            r.memo}
                        </span>
                      ),
                    },
                    { key: 'db', header: 'مدين', align: 'end', cell: r => (r.debit ? money(r.debit) : '') },
                    {
                      key: 'cr',
                      header: 'دائن',
                      align: 'end',
                      cell: r => (r.credit ? <span className="text-ok">{money(r.credit)}</span> : ''),
                    },
                    { key: 'b', header: 'الرصيد', align: 'end', cell: r => <b dir="ltr">{money(r.balance)}</b> },
                  ]}
                />
                <div className="mt-3 flex justify-between rounded-xl bg-canvas px-4 py-3">
                  <span className="text-sm">{bal < adv ? 'للعميل عندنا، دفعة مقدمة' : 'الرصيد المستحق على العميل'}</span>
                  <b className="text-lg">
                    <span className="num">{money(Math.abs(bal - adv))}</span> ر.س
                  </b>
                </div>
              </>
            )}
            {tab === 'invoices' && (
              <DataTable
                rows={inv.slice().reverse()}
                empty="لا توجد فواتير لهذا العميل بعد"
                rowKey={i => i.id}
                rowTo={i => `/sales/invoices/${i.id}`}
                pageSize={14}
                dense
                columns={[
                  { key: 'i', header: 'الفاتورة', cell: i => <span className="num font-medium">{i.id}</span> },
                  { key: 'd', header: 'التاريخ', cell: i => fmtDate(i.date), sort: i => i.date },
                  { key: 'du', header: 'الاستحقاق', cell: i => fmtDate(i.dueDate) },
                  { key: 't', header: 'الإجمالي', align: 'end', cell: i => money(i.total), sort: i => i.total },
                  {
                    key: 'o',
                    header: 'المتبقي',
                    align: 'end',
                    cell: i => money(Math.max(0, out.get(i.id) ?? 0)),
                    sort: i => out.get(i.id) ?? 0,
                  },
                  {
                    key: 's',
                    header: '',
                    cell: i => <Badge tone={PAY_STATE[payState(db, i)].tone}>{PAY_STATE[payState(db, i)].label}</Badge>,
                  },
                ]}
              />
            )}
            {tab === 'orders' && (
              <div>
                <div className="mb-3 flex justify-end gap-2">
                  <Button op="quoteSave" size="sm" icon={<FileText className="h-3.5 w-3.5" />} onClick={() => setOrder('quote')}>
                    عرض سعر
                  </Button>
                  <Button
                    op="orderSave"
                    size="sm"
                    icon={<PackagePlus className="h-3.5 w-3.5" />}
                    onClick={() => setOrder('order')}
                  >
                    طلب
                  </Button>
                </div>
                <CustomerDeals id={c.id} />
              </div>
            )}
            {tab === 'visits' && (
              <div>
                <div className="mb-3 flex justify-end">
                  <Button
                    op="visitAdd"
                    size="sm"
                    icon={<CalendarPlus className="h-3.5 w-3.5" />}
                    onClick={() => setContact({ mode: 'plan', customerId: c.id })}
                  >
                    جدولة زيارة
                  </Button>
                </div>
                <ContactLog visits={contacts} empty="لا توجد زيارات مسجلة لهذا العميل" />
              </div>
            )}
            {tab === 'branches' && (
              <div>
                <div className="mb-3 flex justify-end">
                  <Button
                    op="branchSave"
                    size="sm"
                    icon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setBranch(newBranch(c.id, c.city))}
                  >
                    فرع
                  </Button>
                </div>
                {branches.length ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {branches.map(b => {
                      const last = branchVisits(db).get(b.id),
                        next = branchPlans(db).get(b.id);
                      return (
                        <button
                          key={b.id}
                          onClick={() => nav(`/customers/branches?id=${b.id}`)}
                          className="rounded-xl border border-line p-3 text-right hover:border-plum-200 hover:bg-plum-50/30"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold">{b.name}</div>
                              <div className="text-2xs text-ink-3">
                                {b.grade} - {GRADE[b.grade]} · {placeText(b)}
                              </div>
                            </div>
                            <Badge tone={SHELF[b.shelf].tone}>{SHELF[b.shelf].label}</Badge>
                          </div>
                          <div className="mt-2 text-2xs text-ink-3">
                            آخر زيارة {last ? fmtDate(last.date) : 'لا يوجد'} · القادمة {next ? fmtDate(next.date) : 'غير مجدولة'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <Empty
                    icon={<Store className="h-8 w-8" />}
                    title="لا توجد فروع مسجلة"
                    sub="أضف معارض هذا العميل لمتابعة العرض في كل موقع"
                  />
                )}
              </div>
            )}
            {tab === 'vouchers' && (
              <DataTable
                rows={vs.slice().reverse()}
                empty="لا توجد سندات لهذا العميل بعد"
                rowKey={v => v.id}
                rowTo={v => `/finance/vouchers/${v.id}`}
                pageSize={14}
                dense
                columns={[
                  { key: 'i', header: 'السند', cell: v => <span className="num font-medium">{v.id}</span> },
                  { key: 'd', header: 'التاريخ', cell: v => fmtDate(v.date) },
                  {
                    key: 'm',
                    header: 'الطريقة',
                    cell: v => ({ cash: 'نقد', transfer: 'تحويل', cheque: 'شيك', mada: 'مدى' })[v.method],
                  },
                  { key: 'a', header: 'المبلغ', align: 'end', cell: v => <b>{money(v.amountSar)}</b> },
                  { key: 'al', header: 'فواتير', align: 'center', cell: v => v.allocations.length },
                  {
                    key: 's',
                    header: '',
                    cell: v => (
                      <Badge tone={v.status === 'posted' ? 'ok' : 'bad'}>{v.status === 'posted' ? 'مرحّل' : 'ملغي'}</Badge>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </div>
      </div>
      {edit && <CustomerForm customer={c} onClose={() => setEdit(false)} />}
      {branch && <BranchForm branch={branch} onClose={() => setBranch(null)} />}
      {contact && <ContactModal {...contact} onClose={() => setContact(null)} />}
      {order && <OrderEditor kind={order} customerId={c.id} onClose={() => setOrder(undefined)} />}
      {lim !== null && (
        <Modal
          open
          onClose={() => setLim(null)}
          title="حد الائتمان"
          width={360}
          footer={
            <Button
              variant="primary"
              onClick={() => {
                act('customerStatus', { id: c.id, status: c.status, creditLimit: Number(lim || 0) });
                setLim(null);
              }}
            >
              حفظ
            </Button>
          }
        >
          <Field label="الحد الجديد (ر.س)" hint={`الرصيد الحالي ${money(bal)}`}>
            <NumberInput autoFocus value={lim} onValue={setLim} />
          </Field>
        </Modal>
      )}
    </div>
  );
}
