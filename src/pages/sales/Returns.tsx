import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, DataTable, Empty, Modal, PageHeader, SearchInput, Stat } from '../../components/ui';
import { HBars } from '../../components/charts';
import { customerMap, productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { ZATCA } from './shared';
import { ReturnModal } from './ReturnModal';

export default function Returns() {
  const db = useDB(),
    nav = useNavigate(),
    cm = customerMap(db),
    pm = productMap(db);
  const [pick, setPick] = useState(false),
    [q, setQ] = useState(''),
    [inv, setInv] = useState<string | null>(null);
  const rows = db.creditNotes.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const total = rows.reduce((s, r) => s + r.net, 0),
    sales = db.invoices.reduce((s, i) => s + i.net, 0),
    linked = db.mode === 'demo';
  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of db.creditNotes) m.set(r.reason, (m.get(r.reason) ?? 0) + r.net);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [db]);
  const found = useMemo(
    () =>
      db.invoices
        .slice()
        .reverse()
        .filter(i => !i.opening)
        .filter(i => !q || `${i.id} ${cm.get(i.customerId)?.name}`.includes(q))
        .slice(0, 12),
    [db, q, cm],
  );
  const cur = db.invoices.find(i => i.id === inv);
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'المرتجعات']}
        title="المرتجعات والإشعارات الدائنة"
        sub={
          linked ? 'كل مرتجع مربوط بفاتورته ودفعته ويُرسل لزاتكا' : 'كل مرتجع مربوط بفاتورته ودفعته، ويعدّل رصيد العميل والمخزون'
        }
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            disabled={!db.invoices.some(i => !i.opening)}
            onClick={() => setPick(true)}
          >
            مرتجع
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="grid grid-cols-3 content-center gap-3 sm:gap-6">
          <Stat label="إشعارات دائنة" value={rows.length} />
          <Stat label="قيمة المرتجع" value={money0(total)} unit="ر.س" />
          <Stat label="نسبة المرتجع" value={pct(sales ? total / sales : 0, 2)} hint="من صافي المبيعات" />
        </Card>
        <Card>
          <CardHeader title="أسباب الإرجاع" />
          {reasons.length ? (
            <HBars rows={reasons.map(([l, v]) => ({ label: l, value: Math.round(v), sub: 'ر.س' }))} />
          ) : (
            <div className="py-4 text-sm text-ink-3">تظهر هنا أسباب الإرجاع مرتبة حسب قيمتها</div>
          )}
        </Card>
      </div>
      <DataTable
        rows={rows}
        rowKey={r => r.id}
        onRow={r => nav(`/sales/invoices/${r.invoiceId}`)}
        search={r => `${r.id} ${r.invoiceId} ${cm.get(r.customerId)?.name}`}
        empty={<Empty title="لا توجد مرتجعات" sub="سجّل المرتجع من هنا أو من صفحة الفاتورة نفسها" />}
        columns={[
          { key: 'id', header: 'الإشعار', cell: r => <span className="num font-semibold">{r.id}</span> },
          { key: 'd', header: 'التاريخ', cell: r => fmtDate(r.date), sort: r => r.date },
          { key: 'i', header: 'الفاتورة', cell: r => <span className="num text-xs">{r.invoiceId}</span> },
          { key: 'c', header: 'العميل', cell: r => cm.get(r.customerId)?.name },
          {
            key: 'l',
            header: 'البضاعة',
            cell: r => (
              <span className="text-xs">{r.lines.map(l => `${pm.get(l.productId)!.name} (${num(l.qty)})`).join('، ')}</span>
            ),
          },
          { key: 'r', header: 'السبب', cell: r => <span className="text-xs text-ink-3">{r.reason}</span> },
          {
            key: 's',
            header: 'البضاعة',
            cell: r => <Badge tone={r.restock ? 'ok' : 'warn'}>{r.restock ? 'رجعت للمخزون' : 'تالفة'}</Badge>,
          },
          { key: 't', header: 'القيمة', align: 'end', cell: r => <b>{money(r.total)}</b>, sort: r => r.total },
          {
            key: 'z',
            header: 'زاتكا',
            cell: r => (
              <Badge tone={ZATCA[r.zatca.status].tone} dot>
                {ZATCA[r.zatca.status].label}
              </Badge>
            ),
          },
        ]}
      />
      {pick && !cur && (
        <Modal open onClose={() => setPick(false)} title="اختر الفاتورة" sub="ابحث برقم الفاتورة أو اسم العميل" width={520}>
          <SearchInput value={q} onChange={setQ} placeholder="INV-2026-... أو اسم العميل" />
          <div className="mt-3 divide-y divide-line">
            {found.map(i => (
              <button
                key={i.id}
                onClick={() => {
                  setInv(i.id);
                  setPick(false);
                }}
                className="flex w-full items-center justify-between py-2.5 text-right text-sm hover:bg-canvas/60"
              >
                <span>
                  <b className="num">{i.id}</b>
                  <span className="ms-2 text-ink-3">{cm.get(i.customerId)?.name}</span>
                </span>
                <span className="tabular-nums">{money(i.total)}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {cur && <ReturnModal invoice={cur} onClose={() => setInv(null)} />}
    </div>
  );
}
