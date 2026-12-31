import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, Check, CreditCard, Info, ScrollText } from 'lucide-react';
import type { Customer, PayMethod } from '../../data/types';
import { autoAllocate } from '../../data/engine';
import { useAct, useDB } from '../../data/store';
import { NotThere, cn } from '../../components/ui';
import { useRep } from '../../components/my/Frame';
import { Act, Block, Chip, ChipRow, Fact, Group, Page } from '../../components/my/parts';
import { PickParty } from '../../components/my/pick';
import { arDays } from '../../lib/ar';
import { TODAY, diffDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { normalizeDigits, r2, sumBy } from '../../lib/num';
import { custAdvances, custBalances, customerMap, outstanding } from '../../lib/selectors';
import { tafqit } from '../../lib/tafqit';

type Way = Extract<PayMethod, 'cash' | 'mada' | 'cheque'>;
const WAYS: { id: Way; label: string; icon: ReactNode; after: string }[] = [
  { id: 'cash', label: 'نقداً', icon: <Banknote />, after: 'يبقى النقد معك وعلى عهدتك حتى تسلّمه للصندوق.' },
  { id: 'mada', label: 'مدى', icon: <CreditCard />, after: 'دُفع على جهاز الشركة، فلا يدخل في عهدتك.' },
  { id: 'cheque', label: 'شيك', icon: <ScrollText />, after: 'سلّم الشيك للمحاسب ليودعه في موعده.' },
];

/** Money from a customer: how much, how it was paid, and which invoices it settles. `?customer=`, and `?invoice=` for one of them. */
export default function Collect() {
  const db = useDB(),
    nav = useNavigate(),
    [params] = useSearchParams(),
    id = params.get('customer'),
    c = id ? customerMap(db).get(id) : undefined;
  if (id && (!c || c.guest))
    return (
      <Page title="تحصيل" parent="/my">
        <NotThere title="هذا العميل غير موجود" list="رجوع إلى عملائي" to="/my/customers" />
      </Page>
    );
  if (!c)
    return (
      <Page title="تحصيل" sub="ممّن؟" parent="/my">
        <PickParty owing onPick={x => nav(`/my/collect?customer=${x.customerId}`, { replace: true })} />
      </Page>
    );
  return <Form key={c.id} c={c} first={params.get('invoice') ?? undefined} />;
}

function Form({ c, first }: { c: Customer; first?: string }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    rep = useRep(),
    out = outstanding(db),
    open = db.invoices
      .filter(i => i.customerId === c.id && (out.get(i.id) ?? 0) > 0.005)
      .map(i => ({ id: i.id, date: i.date, dueDate: i.dueDate, outstanding: r2(out.get(i.id)!) }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
    late = open.filter(i => i.dueDate < TODAY),
    due = r2(sumBy(open, i => i.outstanding)),
    lateSum = r2(sumBy(late, i => i.outstanding)),
    advance = -(custAdvances(db).get(c.id) ?? 0),
    [chosen, setChosen] = useState<string[]>(() => (first && open.some(i => i.id === first) ? [first] : [])),
    [text, setText] = useState(() => {
      const one = open.find(i => i.id === first);
      return one ? String(one.outstanding) : '';
    }),
    [typed, setTyped] = useState(false),
    [way, setWay] = useState<Way>('cash'),
    [cheque, setCheque] = useState({ no: '', bank: '', due: TODAY }),
    [busy, setBusy] = useState(false);
  const amount = r2(Number(text) || 0),
    // The ones he chose first, and what is left over goes to the oldest of the others
    picked = autoAllocate(
      open.filter(i => chosen.includes(i.id)),
      amount,
    ),
    rest = autoAllocate(
      open.filter(i => !chosen.includes(i.id)),
      picked.unallocated,
    ),
    parts = [...picked.allocations, ...rest.allocations],
    over = rest.unallocated,
    paid = new Map(parts.map(a => [a.docId, a.amount])),
    ok = amount > 0 && (way !== 'cheque' || (!!cheque.no.trim() && !!cheque.due));
  const say = (n: number) => {
    setText(String(n));
    setTyped(true);
  };
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id];
    setChosen(next);
    if (!typed) setText(next.length ? String(r2(sumBy(open, i => (next.includes(i.id) ? i.outstanding : 0)))) : '');
  };
  const save = async () => {
    setBusy(true);
    const docs = parts.map(a => a.docId),
      r = await act('repCollect', {
        repId: rep.id,
        customerId: c.id,
        amount,
        method: way,
        ...(chosen.length && { allocations: parts }),
        ...(way === 'cheque' && {
          chequeNo: cheque.no.trim(),
          chequeBank: cheque.bank.trim() || undefined,
          chequeDue: cheque.due,
        }),
        memo: !docs.length ? 'دفعة مقدمة' : docs.length === 1 ? `سداد الفاتورة ${docs[0]}` : `سداد ${docs.length} فواتير`,
      });
    if (!r.ok) return setBusy(false);
    nav(`/my/receipts/${r.ref}`, { replace: true, state: { fresh: 'new' } });
  };
  const quick = [
    lateSum > 0 && lateSum < due && { label: 'المتأخر', n: lateSum },
    due > 0 && { label: 'كل ما عليه', n: due },
    open.length > 1 && { label: 'أقدم فاتورة', n: open[0].outstanding },
  ].filter(x => !!x);
  const box =
    'h-12 w-full rounded-2xl border border-line-2 bg-white px-4 outline-none placeholder:text-ink-4 focus:border-plum-400';
  return (
    <Page
      title={c.name}
      sub="تحصيل مبلغ"
      parent={`/my/customers/${c.id}`}
      footer={
        <Act look="ok" className="w-full" disabled={!ok} busy={busy} onClick={save}>
          {amount > 0 ? (
            way === 'cheque' && !cheque.no.trim() ? (
              'اكتب رقم الشيك'
            ) : (
              <>
                سجّل القبض <span className="tabular-nums">{money(amount)} ر.س</span>
              </>
            )
          ) : (
            'اكتب المبلغ'
          )}
        </Act>
      }
    >
      <Block className="grid grid-cols-2 gap-3">
        <Fact label="عليه الآن">{money(Math.max(0, custBalances(db).get(c.id) ?? 0))}</Fact>
        {advance > 0.5 ? (
          <Fact label="له دفعة مقدمة" tone="ok">
            {money(advance)}
          </Fact>
        ) : (
          <Fact label="منها متأخر" tone={lateSum > 0 ? 'bad' : undefined}>
            {money(lateSum)}
          </Fact>
        )}
      </Block>
      <label className="mt-3 block rounded-[20px] border border-line bg-white px-4 pb-4 pt-3 shadow-card focus-within:border-plum-300">
        <span className="text-[13px] text-ink-3">المبلغ المستلم</span>
        <span className="flex items-baseline justify-center gap-2">
          <input
            autoFocus
            inputMode="decimal"
            aria-label="المبلغ المستلم"
            placeholder="0"
            value={text}
            onChange={e => {
              const t = normalizeDigits(e.target.value).replace(/[^\d.]/g, ''),
                [whole, ...frac] = t.split('.');
              setText(frac.length ? `${whole}.${frac.join('').slice(0, 2)}` : whole.slice(0, 9));
              setTyped(!!t);
            }}
            className="w-full bg-transparent text-center !text-[38px] font-semibold tabular-nums leading-[52px] outline-none placeholder:text-ink-4"
          />
        </span>
        <span className="block min-h-5 text-center text-[13px] leading-5 text-ink-3">
          {amount > 0 ? tafqit(amount) : 'ريال سعودي'}
        </span>
      </label>
      {quick.length > 0 && (
        <ChipRow className="mt-3">
          {quick.map(x => (
            <Chip key={x.label} on={amount === x.n} onClick={() => say(x.n)}>
              {x.label} <b className="font-semibold tabular-nums">{money0(x.n)}</b>
            </Chip>
          ))}
        </ChipRow>
      )}

      <Group>كيف دفع؟</Group>
      <div className="grid grid-cols-3 gap-2">
        {WAYS.map(w => (
          <button
            key={w.id}
            aria-pressed={way === w.id}
            onClick={() => setWay(w.id)}
            className={cn(
              'flex h-[68px] flex-col items-center justify-center gap-1 rounded-2xl border text-sm font-semibold [&>svg]:h-6 [&>svg]:w-6',
              way === w.id
                ? 'border-plum-700 bg-plum-50 text-plum-800 ring-1 ring-plum-700'
                : 'border-line-2 bg-white text-ink-2 active:bg-canvas',
            )}
          >
            {w.icon}
            {w.label}
          </button>
        ))}
      </div>
      {way === 'cheque' && (
        <div className="mt-3 space-y-2">
          <input
            aria-label="رقم الشيك"
            placeholder="رقم الشيك"
            inputMode="numeric"
            value={cheque.no}
            onChange={e => setCheque({ ...cheque, no: normalizeDigits(e.target.value) })}
            className={box}
          />
          <div className="flex gap-2">
            <input
              aria-label="البنك"
              placeholder="البنك"
              value={cheque.bank}
              onChange={e => setCheque({ ...cheque, bank: e.target.value })}
              className={box}
            />
            <label className="relative flex w-[46%] shrink-0 items-center justify-between rounded-2xl border border-line-2 bg-white px-4">
              <span className="text-[13px] text-ink-3">يستحق</span>
              <span className="text-sm font-medium">{cheque.due ? fmtDate(cheque.due) : '—'}</span>
              <input
                type="date"
                aria-label="تاريخ استحقاق الشيك"
                value={cheque.due}
                onChange={e => e.target.value && setCheque({ ...cheque, due: e.target.value })}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>
      )}
      <p className="mt-2 flex items-start gap-2 px-1 text-[13px] leading-6 text-ink-3">
        <Info className="mt-1 h-4 w-4 shrink-0" />
        {WAYS.find(w => w.id === way)!.after}
      </p>

      {open.length > 0 && (
        <>
          <Group
            action={
              <span className="text-[13px] text-ink-3">{chosen.length ? 'اختيارك أولاً' : 'الأقدم أولاً، أو اختر بنفسك'}</span>
            }
          >
            يسدد بها
          </Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {open.map(i => {
              const n = paid.get(i.id) ?? 0,
                on = chosen.includes(i.id),
                days = diffDays(TODAY, i.dueDate);
              return (
                <button
                  key={i.id}
                  aria-pressed={on}
                  onClick={() => toggle(i.id)}
                  className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-right active:bg-canvas"
                >
                  <span
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2',
                      on ? 'border-plum-700 bg-plum-700 text-white' : n ? 'border-ok bg-ok-bg text-ok' : 'border-line-2',
                    )}
                  >
                    {(on || n > 0) && <Check className="h-4 w-4" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="num block text-[15px] font-medium">{i.id}</span>
                    <span className="block text-[12.5px] leading-5 text-ink-3">
                      {fmtDateShort(i.date)}
                      {days > 0 && <span className="text-bad"> · متأخرة {arDays(days)}</span>}
                    </span>
                  </span>
                  <span className="text-left">
                    <span className="block text-[15px] font-semibold tabular-nums">{money(i.outstanding)}</span>
                    {n > 0 && (
                      <span className="block text-[12.5px] leading-5 text-ok">
                        {n >= i.outstanding - 0.005 ? 'تُسدد كاملة' : `يُسدد ${money(n)}`}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </Block>
        </>
      )}
      {over > 0.005 && (
        <p className="mt-3 rounded-2xl bg-info-bg px-4 py-3 text-sm leading-6 text-info">
          {open.length
            ? `يزيد ${money(over)} ر.س عن كل ما عليه، ويبقى له دفعة مقدمة.`
            : 'لا شيء عليه الآن، فيُسجل المبلغ دفعة مقدمة له.'}
        </p>
      )}
    </Page>
  );
}
