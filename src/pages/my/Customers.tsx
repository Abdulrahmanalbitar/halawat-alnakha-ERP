import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Store, UserPlus } from 'lucide-react';
import type { Customer } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { Badge, Empty } from '../../components/ui';
import { placeText } from '../../components/visits';
import { useRep } from '../../components/my/Frame';
import { Act, Block, Chip, ChipRow, Find, RootPage, Row } from '../../components/my/parts';
import { arDays } from '../../lib/ar';
import { TODAY, diffDays, fmtDateShort } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { HEAT, STAGE, dueRows, isOpenLead, lastContacts, lastPurchase } from '../../lib/plan';
import { buyers } from '../../lib/salesOrders';
import { custBalances } from '../../lib/selectors';
import { finds } from '../../lib/words';

const TABS = { all: 'الكل', late: 'متأخرون', quiet: 'لم أزرهم', leads: 'محتملون' };
type Tab = keyof typeof TABS;
/** Days without a visit or a call after which a customer starts to forget us. */
const QUIET = 14;

/** Whoever he sells to, or tries to: found by a few letters, or by what they need from him. */
export default function Customers() {
  const db = useDB(),
    rep = useRep(),
    may = useMay(),
    nav = useNavigate(),
    [params, setParams] = useSearchParams(),
    [q, setQ] = useState(''),
    asked = params.get('show') as Tab,
    tab: Tab = asked in TABS ? asked : 'all',
    has = finds(q),
    bal = custBalances(db),
    seen = lastContacts(db),
    bought = lastPurchase(db),
    late = new Map(dueRows(db).late.map(x => [x.c.id, x])),
    match = (x: Customer | (typeof db.leads)[number]) => has(`${x.name} ${x.district} ${x.city} ${x.contact} ${x.phone}`),
    // The customers of today, not one whose old papers he still has
    mine = buyers(db).filter(c => c.repId === rep.id && match(c)),
    ago = (id: string) => {
      const d = seen.get(id)?.date;
      return d ? diffDays(TODAY, d) : undefined;
    },
    lists = {
      all: mine,
      late: mine.filter(c => late.has(c.id)).sort((a, b) => late.get(a.id)!.days - late.get(b.id)!.days),
      quiet: mine.filter(c => (ago(c.id) ?? 1e6) > QUIET).sort((a, b) => (ago(b.id) ?? 1e6) - (ago(a.id) ?? 1e6)),
    },
    leads = db.leads
      .filter(l => isOpenLead(l) && match(l))
      .sort((a, b) => (a.nextDate ?? '9').localeCompare(b.nextDate ?? '9') || a.name.localeCompare(b.name, 'ar')),
    count = { all: lists.all.length, late: lists.late.length, quiet: lists.quiet.length, leads: leads.length },
    rows = tab === 'leads' ? [] : lists[tab];
  const about = (c: Customer) => {
    const n = ago(c.id),
      last = bought.get(c.id);
    if (tab === 'quiet') return n === undefined ? 'لم يُزر من قبل' : `آخر تواصل قبل ${arDays(n)}`;
    if (tab === 'late') return `متأخر ${arDays(-late.get(c.id)!.days)}`;
    return last ? `آخر شراء ${fmtDateShort(last)}` : 'لم يشترِ بعد';
  };
  return (
    <RootPage
      title="عملائي"
      top={
        <div className="space-y-2.5">
          <Find dark value={q} onChange={setQ} placeholder="اسم أو حي أو جوال" />
          <ChipRow>
            {(Object.keys(TABS) as Tab[]).map(k => (
              <Chip
                key={k}
                dark
                on={tab === k}
                count={count[k]}
                onClick={() => setParams(k === 'all' ? {} : { show: k }, { replace: true })}
              >
                {TABS[k]}
              </Chip>
            ))}
          </ChipRow>
        </div>
      }
    >
      {rows.length > 0 && (
        <Block flush className="divide-y divide-line overflow-hidden">
          {rows.map(c => {
            const b = bal.get(c.id) ?? 0,
              l = late.get(c.id);
            return (
              <Row
                key={c.id}
                title={c.name}
                sub={[placeText(c), about(c)].filter(Boolean).join(' · ')}
                end={
                  tab === 'late' ? (
                    <span className="text-bad">{money0(l!.total)}</span>
                  ) : b > 0.5 ? (
                    <span className={l ? 'text-bad' : ''}>{money0(b)}</span>
                  ) : c.status === 'new' ? (
                    <Badge tone="info">جديد</Badge>
                  ) : undefined
                }
                onClick={() => nav(`/my/customers/${c.id}`)}
              />
            );
          })}
        </Block>
      )}
      {tab === 'leads' && leads.length > 0 && (
        <Block flush className="divide-y divide-line overflow-hidden">
          {leads.map(l => {
            const n = l.nextDate ? diffDays(l.nextDate, TODAY) : undefined;
            return (
              <Row
                key={l.id}
                title={l.name}
                sub={
                  <>
                    {STAGE[l.stage]}
                    {l.nextDate && (
                      <span className={n! < 0 ? 'text-bad' : n === 0 ? 'text-gold-700' : ''}>
                        {' '}
                        · {l.action || 'متابعة'} {n === 0 ? 'اليوم' : fmtDateShort(l.nextDate)}
                      </span>
                    )}
                  </>
                }
                end={<Badge tone={HEAT[l.heat].tone}>{HEAT[l.heat].label}</Badge>}
                onClick={() => nav(`/my/leads/${l.id}`)}
              />
            );
          })}
        </Block>
      )}
      {!rows.length && !(tab === 'leads' && leads.length) && (
        <Empty
          icon={<Store className="h-8 w-8" />}
          title={
            q
              ? 'لا يوجد أحد بهذا الاسم'
              : tab === 'late'
                ? 'لا أحد متأخر في السداد'
                : tab === 'quiet'
                  ? 'زرت الجميع في آخر أسبوعين'
                  : tab === 'leads'
                    ? 'لا يوجد عملاء محتملون'
                    : 'لا يوجد عندك عملاء بعد'
          }
        />
      )}
      {(tab === 'all' || tab === 'leads') && !q && (may('customerAdd') || may('leadSave')) && (
        <Act
          look="plain"
          className="mt-4 w-full"
          icon={<UserPlus className="h-5 w-5 text-plum-700" />}
          onClick={() => nav(tab === 'leads' ? '/my/new?kind=lead' : '/my/new')}
        >
          {tab === 'leads' ? 'عميل محتمل جديد' : 'عميل جديد'}
        </Act>
      )}
    </RootPage>
  );
}
