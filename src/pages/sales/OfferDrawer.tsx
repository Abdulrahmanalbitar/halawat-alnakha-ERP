import { useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import type { OfferReply, Promotion } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, DataTable, Drawer, Empty, Section, Select, Stat, type Tone } from '../../components/ui';
import { CsvButton, ProductCell } from '../../components/common';
import { offerLabel, offerResults } from '../../lib/offers';
import { arCount } from '../../lib/ar';
import { customerMap, productMap, repMap } from '../../lib/selectors';
import { fmtDateShort } from '../../lib/dates';
import { money0, num, pct } from '../../lib/format';
import { customerLabel } from '../../lib/customers';

export const REPLY: Record<OfferReply, { label: string; tone: Tone }> = {
  ordered: { label: 'طلب', tone: 'ok' },
  interested: { label: 'مهتم', tone: 'info' },
  later: { label: 'لاحقاً', tone: 'gold' },
  no: { label: 'غير مهتم', tone: 'neutral' },
};
interface Row {
  id: string;
  name: string;
  rep: string;
  reply?: OfferReply;
  date: string;
  cartons: number;
  net: number;
}
/** What an offer brought: its sales read from the invoices, next to what each customer answered. */
export function OfferDrawer({ p, onClose }: { p: Promotion; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    cm = customerMap(db),
    pm = productMap(db),
    rm = repMap(db),
    res = offerResults(db).get(p.id);
  const [cid, setCid] = useState(''),
    [reply, setReply] = useState<OfferReply>('interested');
  const rows = new Map<string, Row>();
  const row = (id: string) => {
    const c = cm.get(id);
    if (!rows.has(id))
      rows.set(id, { id, name: c?.name ?? id, rep: rm.get(c?.repId ?? '')?.name ?? '', date: '', cartons: 0, net: 0 });
    return rows.get(id)!;
  };
  for (const r of p.replies) Object.assign(row(r.customerId), { reply: r.reply, date: r.date });
  for (const i of db.invoices) {
    if (i.status !== 'posted') continue;
    for (const l of i.lines) {
      if (l.promoId !== p.id) continue;
      const x = row(i.customerId);
      x.cartons += l.qty;
      x.net += l.qty * l.price * (1 - l.discPct / 100);
      if (i.date > x.date) x.date = i.date;
      x.reply = 'ordered';
    }
  }
  const list = [...rows.values()].sort((a, b) => b.net - a.net || b.date.localeCompare(a.date)),
    asked = list.filter(x => x.id !== 'C-0001'),
    left = db.customers.filter(c => c.id !== 'C-0001' && !rows.has(c.id));
  return (
    <Drawer
      open
      onClose={onClose}
      width={720}
      title={p.name}
      sub={`${offerLabel(p)} · ${fmtDateShort(p.from)} - ${fmtDateShort(p.to)} · ${p.target}`}
      footer={
        <CsvButton
          name={`عرض-${p.id}`}
          header={['العميل', 'المندوب', 'الرد', 'آخر تاريخ', 'كراتين', 'الصافي']}
          rows={() => list.map(x => [x.name, x.rep, x.reply && REPLY[x.reply].label, x.date, x.cartons, Math.round(x.net)])}
        />
      }
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="كراتين" value={num(res?.cartons ?? 0)} hint={p.bonus ? `منها ${num(res?.free ?? 0)} مجانية` : undefined} />
        <Stat label="صافي المبيعات" value={money0(res?.net ?? 0)} unit="ر.س" />
        <Stat label="الفواتير" value={num(res?.invoices ?? 0)} />
        <Stat
          label="نسبة الاستجابة"
          value={asked.length ? pct(asked.filter(x => x.reply === 'ordered').length / asked.length, 0) : '—'}
          hint={`${arCount(asked.length, ['عميل واحد وصله', 'عميلان وصلهما', 'عملاء وصلهم', 'عميلاً وصلهم'])} العرض`}
        />
      </div>
      <Section title="أصناف العرض">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {p.productIds.map(i => (
            <ProductCell key={i} p={pm.get(i)!} size={30} />
          ))}
        </div>
      </Section>
      {p.status === 'active' && may('promoReply') && (
        <Section title="تسجيل رد عميل">
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-canvas p-2.5">
            <Select className="min-w-44 flex-1" aria-label="العميل" value={cid} onChange={e => setCid(e.target.value)}>
              <option value="">اختر العميل...</option>
              {left.map(c => (
                <option key={c.id} value={c.id}>
                  {customerLabel(c)}
                </option>
              ))}
            </Select>
            <Select className="!w-32" aria-label="الرد" value={reply} onChange={e => setReply(e.target.value as OfferReply)}>
              {(Object.keys(REPLY) as OfferReply[]).map(k => (
                <option key={k} value={k}>
                  {REPLY[k].label}
                </option>
              ))}
            </Select>
            <Button
              variant="primary"
              icon={<MessageSquarePlus className="h-4 w-4" />}
              disabled={!cid}
              onClick={async () => {
                if ((await act('promoReply', { id: p.id, customerId: cid, reply })).ok) setCid('');
              }}
            >
              تسجيل
            </Button>
          </div>
        </Section>
      )}
      <Section title="العملاء">
        <DataTable
          rows={list}
          rowKey={x => x.id}
          pageSize={12}
          dense
          search={x => `${x.name} ${x.rep}`}
          rowTo={x => (x.id === 'C-0001' ? undefined : `/customers/${x.id}`)}
          empty={<Empty title="لا توجد ردود بعد" sub="تظهر هنا مبيعات العرض وردود العملاء التي يسجلها المناديب" />}
          columns={[
            {
              key: 'n',
              header: 'العميل',
              cell: x => (
                <div>
                  <div className="font-medium">{x.name}</div>
                  <div className="text-2xs text-ink-3">{x.rep}</div>
                </div>
              ),
            },
            {
              key: 'r',
              header: 'الرد',
              cell: x => x.reply && <Badge tone={REPLY[x.reply].tone}>{REPLY[x.reply].label}</Badge>,
            },
            { key: 'd', header: 'آخر تاريخ', cell: x => fmtDateShort(x.date), sort: x => x.date },
            { key: 'c', header: 'كراتين', align: 'end', cell: x => (x.cartons ? num(x.cartons) : '—'), sort: x => x.cartons },
            { key: 'v', header: 'الصافي', align: 'end', cell: x => (x.net ? money0(x.net) : '—'), sort: x => x.net },
          ]}
        />
      </Section>
    </Drawer>
  );
}
