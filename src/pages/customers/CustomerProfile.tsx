import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Ban, CheckCircle2, MapPin, Phone, Printer, Receipt, Wallet } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { ACC, agingBuckets } from '../../data/engine';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  IconButton,
  initials,
  KV,
  Modal,
  Field,
  NumberInput,
  PageHeader,
  Progress,
  Stat,
  Tabs,
} from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { Logo } from '../../components/brand';
import {
  PAY_STATE,
  custAdvances,
  custBalances,
  outstanding,
  partyLedger,
  payState,
  productMap,
  repMap,
} from '../../lib/selectors';
import { TODAY, diffDays, fmtDate, fmtMonth, monthKey } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { printPage } from '../../lib/export';

export default function CustomerProfile() {
  const { id } = useParams(),
    db = useDB(),
    act = useAct(),
    nav = useNavigate();
  const [tab, setTab] = useState<'statement' | 'invoices' | 'vouchers'>('statement'),
    [lim, setLim] = useState<number | '' | null>(null);
  const c = db.customers.find(x => x.id === id);
  const inv = useMemo(() => db.invoices.filter(i => i.customerId === id), [db, id]);
  const top = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of inv) for (const l of i.lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [inv]);
  if (!c) return <div className="p-10 text-center text-ink-3">العميل غير موجود</div>;
  const pm = productMap(db),
    bal = custBalances(db).get(c.id) ?? 0,
    adv = -(custAdvances(db).get(c.id) ?? 0),
    out = outstanding(db),
    ag = agingBuckets(db, c.id);
  const months = [...new Set(inv.map(i => monthKey(i.date)))].sort().map(m => ({
    label: fmtMonth(m).split(' ')[0],
    sub: fmtMonth(m),
    value: Math.round(inv.filter(i => monthKey(i.date) === m).reduce((s, i) => s + i.net, 0)),
  }));
  const net = inv.reduce((s, i) => s + i.net, 0),
    cost = inv.reduce((s, i) => s + i.cost, 0),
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
            <Badge tone={c.status === 'hold' ? 'bad' : 'ok'} dot>
              {c.status === 'hold' ? 'موقوف عن الآجل' : 'نشط'}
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
            {c.creditLimit > 0 &&
              (c.status === 'hold' ? (
                <Button
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  onClick={() => act('customerStatus', { id: c.id, status: 'active' })}
                >
                  إعادة الآجل
                </Button>
              ) : (
                <Button
                  variant="danger"
                  icon={<Ban className="h-4 w-4" />}
                  onClick={() => act('customerStatus', { id: c.id, status: 'hold' })}
                >
                  إيقاف الآجل
                </Button>
              ))}
            <Button icon={<Receipt className="h-4 w-4" />} onClick={() => nav(`/sales/invoices?new=1&customer=${c.id}`)}>
              فاتورة
            </Button>
            <Button
              variant="primary"
              icon={<Wallet className="h-4 w-4" />}
              onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}`)}
            >
              سند قبض
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[310px_minmax(0,1fr)]">
        <div className="no-print space-y-4">
          <Card>
            <div className="flex items-center gap-3">
              <Avatar text={initials(c.name)} size={46} />
              <div>
                <div className="font-semibold">{c.contact}</div>
                <div className="flex items-center gap-1 text-xs text-ink-3">
                  <Phone className="h-3 w-3" />
                  <span className="num">{c.phone}</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-ink-3">
                  <MapPin className="h-3 w-3" />
                  {c.district}، {c.city}
                </div>
              </div>
            </div>
            <div className="mt-3 divide-y divide-line">
              <KV k="الرقم" v={<span className="num">{c.id}</span>} />
              <KV k="الرقم الضريبي" v={<span className="num text-xs">{c.vatNo ?? 'غير مسجل'}</span>} />
              <KV k="المندوب" v={repMap(db).get(c.repId)?.name ?? '—'} />
              <KV k="قائمة الأسعار" v={{ key: 'هايبر وجملة', wholesale: 'جملة', retail: 'تجزئة' }[c.priceList]} />
              <KV k="أقل عمر صلاحية يقبله" v={`${c.minShelfPct}%`} />
              <KV
                k="أيام الزيارة"
                v={c.visitDays.map(d => ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d]).join('، ')}
              />
              <KV k="عميل منذ" v={fmtDate(c.since)} />
            </div>
          </Card>
          <Card>
            <CardHeader
              title="الائتمان"
              actions={
                <Button size="sm" onClick={() => setLim(c.creditLimit)}>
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
          </Card>
          <Card>
            <CardHeader title="أكثر ما يشتري" />
            <HBars rows={top.map(([p, q]) => ({ label: pm.get(p)!.name, value: q, sub: 'كرتونة' }))} />
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          <div className="no-print grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Card className="grid grid-cols-2 gap-5">
              <Stat label="صافي المشتريات" value={money0(net)} unit="ر.س" hint={`${inv.length} فاتورة`} />
              <Stat label="ربحنا منه" value={money0(net - cost)} unit="ر.س" hint={`هامش ${pct(net ? 1 - cost / net : 0)}`} />
              <Stat label="متوسط الفاتورة" value={money0(inv.length ? net / inv.length : 0)} unit="ر.س" />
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
                { value: 'vouchers', label: 'سندات القبض', count: vs.length },
              ]}
            />
            {tab === 'statement' && (
              <>
                <DataTable
                  rows={rows.slice().reverse()}
                  rowKey={r => r.jeId}
                  pageSize={14}
                  dense
                  onRow={r =>
                    r.ref &&
                    nav(
                      r.ref.startsWith('INV')
                        ? `/sales/invoices/${r.ref}`
                        : r.ref.startsWith('RV')
                          ? `/finance/vouchers/${r.ref}`
                          : `/finance/journal?je=${r.jeId}`,
                    )
                  }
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
                  <span className="text-sm">الرصيد المستحق على العميل</span>
                  <b className="text-lg">
                    <span className="num">{money(bal - adv)}</span> ر.س
                  </b>
                </div>
              </>
            )}
            {tab === 'invoices' && (
              <DataTable
                rows={inv.slice().reverse()}
                rowKey={i => i.id}
                onRow={i => nav(`/sales/invoices/${i.id}`)}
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
            {tab === 'vouchers' && (
              <DataTable
                rows={vs.slice().reverse()}
                rowKey={v => v.id}
                onRow={v => nav(`/finance/vouchers/${v.id}`)}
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
