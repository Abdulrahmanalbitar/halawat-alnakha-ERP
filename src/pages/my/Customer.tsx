import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BellRing,
  CalendarPlus,
  FileText,
  HandCoins,
  MapPin,
  PackageOpen,
  Pencil,
  Plus,
  ReceiptText,
  ShoppingCart,
  Store,
} from 'lucide-react';
import type { Branch, Customer as C } from '../../data/types';
import { useAct, useDB, useMay, useOpens } from '../../data/store';
import { ProductIcon } from '../../components/brand';
import { ContactLog } from '../../components/visits/ContactLog';
import { placeText } from '../../components/visits';
import { Badge, NotThere, Progress, cn } from '../../components/ui';
import { Chat, Fresh } from '../../components/my/doc';
import { Sheet } from '../../components/my/Frame';
import { PinHere } from '../../components/my/form';
import { Act, Block, Chip, ChipRow, ChipWrap, Fact, Group, Page, Reach, Row, RowIcon } from '../../components/my/parts';
import { PlanVisit } from '../../components/my/plan';
import { arDays } from '../../lib/ar';
import { CUSTOMER_STATUS } from '../../lib/customers';
import { TODAY, dayName, diffDays, fmtDateShort, relDays } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { dueMessage } from '../../lib/messages';
import { SHELF, dueRows, lastPurchase } from '../../lib/plan';
import { QUOTE_STATE, fillText, habits, isOpen, orderBrief, quoteState, totalsOf } from '../../lib/salesOrders';
import { custAdvances, custBalances, customerMap, outstanding, productMap } from '../../lib/selectors';
import { useFresh } from './fresh';

const DAY = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** Everything he needs when he stands before a customer, or has him on the phone. */
export default function Customer() {
  const db = useDB(),
    { id } = useParams(),
    c = customerMap(db).get(id ?? '');
  if (!c || c.guest)
    return (
      <Page title="العميل" parent="/my/customers">
        <NotThere title="هذا العميل ليس في قائمتك" list="رجوع إلى عملائي" to="/my/customers" />
      </Page>
    );
  return <File key={c.id} c={c} />;
}

const Tile = ({ icon, label, look, onClick }: { icon: ReactNode; label: string; look: string; onClick: () => void }) => (
  <button
    onClick={onClick}
    className="flex flex-1 flex-col items-center gap-1.5 rounded-[18px] border border-line bg-white py-3 text-[13px] font-semibold shadow-card active:bg-canvas"
  >
    <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl [&>svg]:h-5 [&>svg]:w-5', look)}>{icon}</span>
    {label}
  </button>
);

function File({ c }: { c: C }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    opens = useOpens(),
    nav = useNavigate(),
    fresh = useFresh(),
    [sheet, setSheet] = useState<'plan' | 'shelf'>(),
    [branch, setBranch] = useState<Branch>();
  const bal = Math.max(0, custBalances(db).get(c.id) ?? 0),
    advance = -(custAdvances(db).get(c.id) ?? 0),
    { late, soon } = dueRows(db),
    lateRow = late.find(x => x.c.id === c.id),
    soonRow = soon.find(x => x.c.id === c.id),
    bought = lastPurchase(db).get(c.id),
    lends = c.creditLimit > 0 && c.status === 'active',
    out = outstanding(db),
    unpaid = db.invoices
      .filter(i => i.customerId === c.id && (out.get(i.id) ?? 0) > 0.01)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    { usual, last } = habits(db, c.id),
    pm = productMap(db),
    often = usual.flatMap(id => (pm.get(id)?.active ? [pm.get(id)!] : [])).slice(0, 8),
    orders = db.orders.filter(o => o.customerId === c.id && isOpen(o)),
    quotes = db.quotes
      .filter(q => q.customerId === c.id)
      .map(q => ({ q, state: quoteState(db, q) }))
      .filter(x => ['draft', 'approval', 'sent'].includes(x.state)),
    branches = db.branches.filter(b => b.customerId === c.id),
    log = db.visits.filter(v => v.customerId === c.id && (v.status === 'done' || v.status === 'skipped')),
    next = db.visits
      .filter(v => v.customerId === c.id && (v.status === 'planned' || v.status === 'next') && v.date >= TODAY)
      .sort((a, b) => a.date.localeCompare(b.date) || a.plannedTime.localeCompare(b.plannedTime))[0],
    facts = [
      ['المسؤول', c.contact],
      ['الجوال', c.phone],
      ['المالك', c.owner],
      ['المحاسب', [c.accountant, c.accountantPhone].filter(Boolean).join(' · ')],
      ['أيام الزيارة', c.visitDays.map(d => DAY[d]).join('، ')],
      ['السجل التجاري', c.crNo],
      ['الرقم الضريبي', c.vatNo],
      ['ملاحظة', c.note],
    ].filter((x): x is [string, string] => !!x[1]),
    remind = lateRow ?? soonRow;
  return (
    <Page
      title={c.name}
      sub={[c.type, placeText(c)].filter(Boolean).join(' · ')}
      parent="/my/customers"
      action={
        may('customerSave') && (
          <button
            aria-label="تعديل البيانات"
            onClick={() => nav(`/my/new?customer=${c.id}`)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-plum-800 shadow-card active:bg-plum-50"
          >
            <Pencil className="h-[18px] w-[18px]" />
          </button>
        )
      }
    >
      {fresh && <Fresh title="صار عميلاً عندك" sub="يقدر يطلب من الآن ويدفع نقداً" />}
      {c.status !== 'active' && !fresh && (
        <div className="mb-3 flex items-center gap-2.5 rounded-[20px] bg-info-bg px-4 py-3 text-sm leading-6 text-info">
          <Badge tone={CUSTOMER_STATUS[c.status].tone} className="!text-xs">
            {CUSTOMER_STATUS[c.status].label}
          </Badge>
          {c.status === 'hold' ? 'أوقف المكتب البيع الآجل له' : 'يشتري نقداً حتى يراجع المكتب حسابه'}
        </div>
      )}
      <Block>
        <div className="grid grid-cols-3 gap-3">
          <Fact label="عليه الآن">{money0(bal)}</Fact>
          {advance > 0.5 && !lateRow ? (
            <Fact label="له مقدماً" tone="ok">
              {money0(advance)}
            </Fact>
          ) : (
            <Fact label="منها متأخر" tone={lateRow ? 'bad' : undefined}>
              {money0(lateRow?.total ?? 0)}
            </Fact>
          )}
          <Fact label="آخر شراء">{bought ? relDays(diffDays(bought, TODAY)) : '—'}</Fact>
        </div>
        {lends ? (
          <div className="mt-3.5">
            <Progress value={bal / c.creditLimit} tone={bal > c.creditLimit * 0.9 ? 'bad' : 'plum'} />
            <div className="mt-1.5 flex justify-between text-[13px] text-ink-3">
              <span>الحد {money0(c.creditLimit)} ر.س</span>
              <span>يسدد خلال {arDays(c.termsDays)}</span>
            </div>
          </div>
        ) : (
          c.status === 'active' && <div className="mt-3 text-[13px] text-ink-3">يشتري نقداً، بلا حد ائتمان</div>
        )}
        <div className="mt-3.5">
          <Reach v={{ customerId: c.id }} />
        </div>
      </Block>
      <div className="mt-3 flex gap-2.5">
        {may('orderSave') && (
          <Tile
            icon={<ShoppingCart />}
            label="طلب"
            look="bg-plum-100 text-plum-800"
            onClick={() => nav(`/my/order?customer=${c.id}`)}
          />
        )}
        {may('repCollect') && (
          <Tile icon={<HandCoins />} label="تحصيل" look="bg-ok-bg text-ok" onClick={() => nav(`/my/collect?customer=${c.id}`)} />
        )}
        {may('visitAdd') && (
          <Tile icon={<CalendarPlus />} label="زيارة" look="bg-gold-50 text-gold-700" onClick={() => setSheet('plan')} />
        )}
        {may('quoteSave') && (
          <Tile
            icon={<FileText />}
            label="عرض سعر"
            look="bg-ai-bg text-ai"
            onClick={() => nav(`/my/order?kind=quote&customer=${c.id}`)}
          />
        )}
      </div>
      {next && (
        <Block flush className="mt-3 overflow-hidden">
          <Row
            icon={
              <RowIcon tone="gold">
                <MapPin />
              </RowIcon>
            }
            title={`الزيارة القادمة ${next.date === TODAY ? 'اليوم' : `${dayName(next.date)} ${fmtDateShort(next.date)}`}`}
            sub={<span className="num">{next.plannedTime}</span>}
            onClick={() => nav(`/my/visits/${next.id}`)}
          />
        </Block>
      )}

      {often.length > 0 && (
        <>
          <Group action={last && <span className="text-[13px] text-ink-3">آخر مرة {fmtDateShort(last.date)}</span>}>
            يطلب عادةً
          </Group>
          <ChipRow>
            {often.map(p => {
              const n = last?.lines.find(l => l.productId === p.id)?.qty;
              return (
                <button
                  key={p.id}
                  onClick={() => nav(`/my/order?customer=${c.id}`)}
                  className="flex w-[104px] shrink-0 flex-col items-center gap-2 rounded-[18px] border border-line bg-white px-2 py-3 text-center shadow-card active:bg-canvas"
                >
                  <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={44} />
                  <span className="line-clamp-2 text-xs font-medium leading-4">{p.name}</span>
                  <span className="mt-auto text-[11px] text-ink-3">{n ? `آخر مرة ${n}` : ' '}</span>
                </button>
              );
            })}
          </ChipRow>
        </>
      )}

      {unpaid.length > 0 && (
        <Block
          flush
          className="mt-4 overflow-hidden"
          title="فواتير لم تُسدد"
          action={<span className="text-[13px] tabular-nums text-ink-3">{money(bal)} ر.س</span>}
        >
          <div className="divide-y divide-line">
            {unpaid.slice(0, 5).map(i => {
              const n = diffDays(i.dueDate, TODAY),
                to = `/sales/invoices/${i.id}`;
              return (
                <Row
                  key={i.id}
                  title={<span className="num">{i.id}</span>}
                  sub={
                    <span className={cn(n < 0 && 'text-bad')}>
                      {n < 0 ? `متأخرة ${arDays(-n)}` : `تستحق ${n < 2 ? relDays(n) : fmtDateShort(i.dueDate)}`}
                    </span>
                  }
                  end={money(out.get(i.id)!)}
                  onClick={opens(to) ? () => nav(to) : undefined}
                />
              );
            })}
          </div>
          {remind && (
            <div className="border-t border-line p-3">
              <Chat phone={c.accountantPhone || c.phone} text={dueMessage(db, remind, remind === lateRow)} className="w-full">
                <BellRing className="h-[18px] w-[18px]" />
                ذكّره بالواتساب
              </Chat>
            </div>
          )}
        </Block>
      )}

      {(orders.length > 0 || quotes.length > 0) && (
        <>
          <Group>طلبات وعروض مفتوحة</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {orders.map(o => {
              const f = fillText(db, o);
              return (
                <Row
                  key={o.id}
                  icon={
                    <RowIcon tone={o.status === 'ready' ? 'ok' : 'plum'}>
                      <PackageOpen />
                    </RowIcon>
                  }
                  title={o.status === 'ready' ? 'طلب جاهز للتسليم' : 'طلب عند المستودع'}
                  sub={f && f.tone !== 'ok' ? f.text : orderBrief(o)}
                  end={money0(totalsOf(o.lines).total)}
                  onClick={() => nav(`/my/orders/${o.id}`)}
                />
              );
            })}
            {quotes.map(({ q, state }) => (
              <Row
                key={q.id}
                icon={
                  <RowIcon tone="ai">
                    <FileText />
                  </RowIcon>
                }
                title="عرض سعر"
                sub={QUOTE_STATE[state].label}
                end={money0(totalsOf(q.lines).total)}
                onClick={() => nav(`/my/orders/${q.id}`)}
              />
            ))}
          </Block>
        </>
      )}

      {(branches.length > 0 || may('branchSave')) && (
        <>
          <Group
            action={
              may('branchSave') && (
                <button
                  onClick={() => nav(`/my/branch?customer=${c.id}`)}
                  className="flex h-9 items-center gap-1 rounded-full px-2 text-sm font-medium text-plum-700 active:bg-plum-50"
                >
                  <Plus className="h-4 w-4" />
                  فرع
                </button>
              )
            }
          >
            معارضه وفروعه
          </Group>
          {branches.length > 0 ? (
            <Block flush className="divide-y divide-line overflow-hidden">
              {branches.map(b => (
                <Row
                  key={b.id}
                  icon={
                    <RowIcon tone="neutral">
                      <Store />
                    </RowIcon>
                  }
                  title={b.name}
                  sub={[placeText(b), b.manager].filter(Boolean).join(' · ')}
                  end={<Badge tone={SHELF[b.shelf].tone}>{SHELF[b.shelf].label}</Badge>}
                  onClick={() => setBranch(b)}
                />
              ))}
            </Block>
          ) : (
            <p className="px-1 text-[13px] leading-6 text-ink-3">إذا عنده أكثر من محل، أضف كل فرع لتسجل حالة الرف فيه.</p>
          )}
        </>
      )}

      {log.length > 0 && (
        <Block className="mt-4" title="آخر ما حدث">
          <ContactLog visits={log} limit={5} empty="" />
        </Block>
      )}

      {facts.length > 0 && (
        <Block flush className="mt-4 overflow-hidden" title="بياناته">
          <dl className="divide-y divide-line px-4">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
                <dt className="shrink-0 text-ink-3">{k}</dt>
                <dd className="min-w-0 break-words text-left font-medium [unicode-bidi:plaintext]">{v}</dd>
              </div>
            ))}
          </dl>
        </Block>
      )}
      {may('customerSave') && (
        <PinHere
          className="mt-4"
          pinned={!!c.pinned}
          onPin={s => act('customerSave', { id: c.id, patch: { lat: s.lat, lon: s.lon, pinned: true } })}
        />
      )}
      {opens(`/customers/${c.id}`) && (
        <Act
          look="plain"
          className="mt-4 w-full"
          icon={<ReceiptText className="h-5 w-5 text-plum-700" />}
          onClick={() => nav(`/customers/${c.id}?tab=statement`)}
        >
          كشف الحساب وكل الفواتير
        </Act>
      )}
      {sheet === 'plan' && <PlanVisit who={{ customerId: c.id }} onClose={() => setSheet(undefined)} />}
      {branch && <Shelf b={branch} onClose={() => setBranch(undefined)} />}
    </Page>
  );
}

/** One of his shops: what the shelf looks like, and the next visit there. */
function Shelf({ b: first, onClose }: { b: Branch; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    [plan, setPlan] = useState(false),
    b = db.branches.find(x => x.id === first.id) ?? first,
    log = db.visits.filter(v => v.branchId === b.id && v.status === 'done');
  if (plan) return <PlanVisit who={{ customerId: b.customerId, branchId: b.id }} onClose={onClose} />;
  return (
    <Sheet
      title={b.name}
      sub={[placeText(b), b.manager].filter(Boolean).join(' · ')}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <Act op="visitAdd" className="flex-1" icon={<CalendarPlus className="h-5 w-5" />} onClick={() => setPlan(true)}>
            زيارة للفرع
          </Act>
          <Act
            op="branchSave"
            look="plain"
            icon={<Pencil className="h-[18px] w-[18px] text-ink-3" />}
            onClick={() => nav(`/my/branch?id=${b.id}`, { replace: true })}
          >
            تعديل
          </Act>
        </div>
      }
    >
      <Group className="!mt-0 !px-0">حالة الرف الآن</Group>
      <ChipWrap>
        {(Object.keys(SHELF) as Branch['shelf'][]).map(k => (
          <Chip
            key={k}
            on={b.shelf === k}
            onClick={() => may('branchSave') && b.shelf !== k && void act('branchSave', { branch: { ...b, shelf: k } })}
          >
            {SHELF[k].label}
          </Chip>
        ))}
      </ChipWrap>
      {b.note && <p className="mt-3 text-sm leading-6 text-ink-2">{b.note}</p>}
      <div className="mt-4">
        <Reach v={{ customerId: b.customerId, branchId: b.id }} />
      </div>
      <Group className="!px-0">آخر الزيارات</Group>
      <ContactLog visits={log} limit={4} empty="لم يُزر هذا الفرع بعد" />
    </Sheet>
  );
}
