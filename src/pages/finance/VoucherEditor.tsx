import { arDays } from '../../lib/ar';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpFromLine, CheckCircle2, Timer, Wand2 } from 'lucide-react';
import type { DB, PartyType, PayMethod } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { ACC, autoAllocate, voucherLines, type VoucherInput } from '../../data/engine';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Field,
  IconButton,
  Input,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
} from '../../components/ui';
import { accountMap, balances, billsOut, custBalances, outstanding, repCash, suppBalances } from '../../lib/selectors';
import { TODAY, addDays, daysFromToday, fmtDate, fmtDateShort, fmtHijri, timeNow } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { bankAccounts, isOtherIncome, openingCash } from '../../lib/accounts';
import { r2 } from '../../lib/num';
import { tafqit } from '../../lib/tafqit';
import { customerItems, JLines, METHOD, PARTY, PartyPicker, type PickItem } from './shared';

const KINDS: Record<'receipt' | 'payment', PartyType[]> = {
  receipt: ['customer', 'rep', 'other'],
  payment: ['supplier', 'expense', 'employee'],
};
/** Where money goes by default: transfers to the bank customers pay into, cheques out of the first one. */
const defAccount = (db: DB, m: PayMethod, k: string): string => {
  if (m === 'cash') return ACC.cash;
  if (m === 'mada') return ACC.mada;
  const banks = bankAccounts(db).map(a => a.code);
  return m !== 'cheque' || k !== 'payment' ? (banks.find(b => b === ACC.bankRajhi) ?? banks[0]) : banks[0];
};
function Clock() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS(x => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <Badge tone={s < 60 ? 'ok' : 'neutral'}>
      <Timer className="h-3 w-3" />
      <span className="num">
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </span>
    </Badge>
  );
}

/** Another address is another voucher, also when the page is open already, as from the menu «إنشاء». */
export default function VoucherEditor() {
  const { search } = useLocation();
  return <Editor key={search} />;
}
function Editor() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    [sp] = useSearchParams();
  const [kind, setKind] = useState<'receipt' | 'payment'>(sp.get('kind') === 'payment' ? 'payment' : 'receipt');
  // The bell sends whoever takes the cash of a rep here, and then all that he holds is filled in
  const rep0 = kind === 'receipt' ? db.reps.find(r => r.id === sp.get('party'))?.id : undefined;
  const [pt, setPt] = useState<PartyType>(sp.get('kind') === 'payment' ? 'supplier' : rep0 ? 'rep' : 'customer');
  const [pid, setPid] = useState(sp.get('party') ?? ''),
    [payee, setPayee] = useState('');
  const out = outstanding(db),
    bo = billsOut(db);
  const doc0 = sp.get('doc'),
    docOut = doc0 ? (out.get(doc0) ?? bo.get(doc0) ?? 0) : 0;
  const [amt, setAmt] = useState<number | ''>(
    docOut > 0 ? docOut : Number(sp.get('amt')) || (rep0 ? Math.max(0, repCash(db).get(rep0) ?? 0) : 0) || '',
  );
  const [cur, setCur] = useState<'SAR' | 'USD'>(sp.get('cur') === 'USD' ? 'USD' : 'SAR'),
    [rate, setRate] = useState<number | ''>(db.company.usdRate);
  const [method, setMethod] = useState<PayMethod>(kind === 'receipt' && !sp.get('ref') ? 'cash' : 'transfer'),
    [acc, setAcc] = useState<string>(defAccount(db, method, kind));
  // Money paid ahead for an order stays free: it comes off that order's own bill later
  const [auto, setAuto] = useState(!doc0 && !sp.get('ahead')),
    [man, setMan] = useState<Record<string, number>>(doc0 && docOut > 0 ? { [doc0]: docOut } : {});
  const [memo, setMemo] = useState(sp.get('memo') ?? ''),
    [ref, setRef] = useState(sp.get('ref') ?? ''),
    [chq, setChq] = useState({ no: '', bank: 'البنك الأهلي السعودي', due: addDays(TODAY, 7) });
  const [expAcc, setExpAcc] = useState<string>(ACC.fuel),
    // input tax is claimed only when the person says there is a tax invoice
    [vatInc, setVatInc] = useState(false),
    [n, setN] = useState(0),
    [last, setLast] = useState<string | null>(null);
  const am = accountMap(db),
    bal = balances(db);
  const items = useMemo<PickItem[]>(
    () =>
      pt === 'customer'
        ? customerItems(db)
        : pt === 'supplier'
          ? db.suppliers
              .map(s => ({
                id: s.id,
                name: s.name,
                sub: s.city,
                right: money(suppBalances(db).get(s.id) ?? 0),
                keys: `${s.id} ${s.city} ${s.contact}`,
              }))
              .sort((a, b) => (suppBalances(db).get(b.id) ?? 0) - (suppBalances(db).get(a.id) ?? 0))
          : pt === 'rep'
            ? db.reps.map(r => ({
                id: r.id,
                name: r.name,
                sub: r.territory,
                right: money(repCash(db).get(r.id) ?? 0),
                keys: r.id,
              }))
            : pt === 'employee'
              ? db.employees.map(e => ({ id: e.id, name: e.name, sub: e.title, keys: e.id }))
              : [],
    [db, pt],
  );
  const open = useMemo(
    () =>
      pt === 'customer'
        ? db.invoices
            .filter(i => i.customerId === pid && (out.get(i.id) ?? 0) > 0.01)
            .map(i => ({ id: i.id, date: i.date, due: i.dueDate, desc: 'فاتورة مبيعات', outstanding: out.get(i.id)! }))
        : pt === 'supplier'
          ? db.bills
              .filter(b => b.supplierId === pid && (bo.get(b.id) ?? 0) > 0.01)
              .map(b => ({ id: b.id, date: b.date, due: b.dueDate, desc: b.desc, outstanding: bo.get(b.id)! }))
          : [],
    [db, pt, pid, out, bo],
  );
  const sar = r2(Number(amt || 0) * (cur === 'USD' ? Number(rate || 0) : 1));
  const al = useMemo(
    () =>
      auto
        ? autoAllocate(open, sar)
        : {
            allocations: open
              .filter(d => man[d.id] > 0)
              .map(d => ({ docId: d.id, amount: r2(Math.min(man[d.id], d.outstanding)) })),
            unallocated: 0,
          },
    [auto, open, sar, man],
  );
  const allocated = r2(al.allocations.reduce((s, a) => s + a.amount, 0)),
    free = r2(sar - allocated),
    am2 = new Map(al.allocations.map(a => [a.docId, a.amount]));
  const pn = pt === 'expense' || pt === 'other' ? payee : (items.find(x => x.id === pid)?.name ?? '');
  const needAcc = pt === 'expense' || pt === 'other';
  const autoMemo =
    pt === 'customer'
      ? al.allocations.length
        ? `تحصيل ${al.allocations.length === 1 ? `الفاتورة ${al.allocations[0].docId}` : `${al.allocations.length} فواتير`}`
        : 'دفعة على الحساب'
      : pt === 'rep'
        ? 'توريد العهدة النقدية'
        : pt === 'supplier'
          ? al.allocations.length
            ? `سداد ${al.allocations.length === 1 ? al.allocations[0].docId : `${al.allocations.length} فواتير`}`
            : 'دفعة مقدمة'
          : pt === 'employee'
            ? 'سلفة'
            : (am.get(expAcc)?.name ?? '');
  const inp: VoucherInput = {
    kind,
    date: TODAY,
    time: timeNow(),
    partyType: pt,
    partyId: needAcc ? expAcc : pid,
    partyName: pn,
    method,
    cashAccount: acc,
    amount: Number(amt || 0),
    currency: cur,
    rate: Number(rate || db.company.usdRate),
    allocations: al.allocations,
    memo: memo || autoMemo,
    ref: ref || undefined,
    chequeNo: method === 'cheque' ? chq.no : undefined,
    chequeBank: method === 'cheque' ? chq.bank : undefined,
    chequeDue: method === 'cheque' ? chq.due : undefined,
    expenseAccount: needAcc ? expAcc : undefined,
    vatAmount: pt === 'expense' && vatInc ? r2((sar * 15) / 115) : undefined,
  };
  const lines = sar > 0 ? voucherLines(inp, sar, allocated).lines : [];
  const over = free < -0.005,
    low = kind === 'payment' && sar > (bal.get(acc) ?? 0),
    ok = pn.trim() !== '' && sar > 0 && !over && !low && (method !== 'cheque' || chq.no.trim() !== '');
  const reset = () => {
    setPid('');
    setAmt('');
    setMan({});
    setAuto(true);
    setMemo('');
    setRef('');
    setPayee('');
    setChq({ ...chq, no: '' });
    setN(n + 1);
  };
  const save = async (again: boolean) => {
    if (!ok) return;
    const r = await act('voucher', inp);
    if (!r.ok) return;
    if (again) {
      setLast(r.ref!);
      reset();
    } else nav(`/finance/vouchers/${r.ref}`);
  };
  const swK = (k: 'receipt' | 'payment') => {
    setKind(k);
    const p = KINDS[k][0];
    setPt(p);
    setPid('');
    setMan({});
    setAuto(true);
    setCur('SAR');
    const m = k === 'receipt' ? 'cash' : 'transfer';
    setMethod(m);
    setAcc(defAccount(db, m, k));
  };
  const swP = (p: PartyType) => {
    setPt(p);
    setPid('');
    setMan({});
    setAuto(true);
    setCur('SAR');
    setExpAcc(p === 'other' ? ACC.otherInc : ACC.fuel);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        save(e.shiftKey);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  const sum =
    pt === 'customer'
      ? (custBalances(db).get(pid) ?? 0)
      : pt === 'supplier'
        ? (suppBalances(db).get(pid) ?? 0)
        : pt === 'rep'
          ? (repCash(db).get(pid) ?? 0)
          : 0;
  const R = kind === 'receipt',
    /** The name of an account with its balance is long, so it takes four of the six columns, or half beside a cash remark. */
    wide = { third: 'md:col-span-2', half: 'md:col-span-3', most: 'md:col-span-4', all: 'md:col-span-6' };
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'السندات', 'جديد']}
        title={
          <span className="flex items-center gap-3">
            <IconButton label="رجوع" onClick={() => nav('/finance/vouchers')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            {R ? 'سند قبض جديد' : 'سند صرف جديد'}
            <Clock key={n} />
          </span>
        }
        actions={
          <>
            <Button disabled={!ok} onClick={() => save(true)}>
              ترحيل وسند جديد
            </Button>
            <Button
              variant="primary"
              size="lg"
              disabled={!ok}
              icon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => save(false)}
            >
              ترحيل <span className="text-2xs opacity-70">Ctrl+Enter</span>
            </Button>
          </>
        }
      />
      {last && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-ok-bg px-4 py-2.5 text-sm text-ok">
          <CheckCircle2 className="h-4 w-4" />
          تم ترحيل{' '}
          <button className="num font-semibold underline" onClick={() => nav(`/finance/vouchers/${last}`)}>
            {last}
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <div className="mb-4 grid grid-cols-2 gap-3">
              {(['receipt', 'payment'] as const).map(k => (
                <button
                  key={k}
                  onClick={() => kind !== k && swK(k)}
                  className={cn(
                    'flex items-center gap-3 rounded-2xl border p-3 text-right transition-colors',
                    kind === k
                      ? k === 'receipt'
                        ? 'border-ok bg-ok-bg/60'
                        : 'border-gold-400 bg-gold-50'
                      : 'border-line hover:bg-canvas',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-10 w-10 items-center justify-center rounded-xl',
                      k === 'receipt' ? 'bg-ok text-white' : 'bg-gold-400 text-white',
                    )}
                  >
                    {k === 'receipt' ? <ArrowDownToLine className="h-5 w-5" /> : <ArrowUpFromLine className="h-5 w-5" />}
                  </span>
                  <span>
                    <span className="block font-semibold">{k === 'receipt' ? 'سند قبض' : 'سند صرف'}</span>
                    <span className="text-xs text-ink-3">{k === 'receipt' ? 'استلام مبلغ' : 'دفع مبلغ'}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-ink-2">{R ? 'استلمنا من' : 'صرفنا إلى'}</span>
              <Segmented size="sm" value={pt} onChange={swP} items={KINDS[kind].map(p => ({ value: p, label: PARTY[p] }))} />
            </div>
            {needAcc ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label={R ? 'اسم الدافع' : 'اسم المستفيد'}>
                  <Input
                    className="!h-11"
                    value={payee}
                    onChange={e => setPayee(e.target.value)}
                    placeholder={R ? 'مثال: بيع كراتين فارغة' : 'مثال: محطة وقود'}
                  />
                </Field>
                <Field label="الحساب">
                  <Select className="!h-11" value={expAcc} onChange={e => setExpAcc(e.target.value)}>
                    {db.accounts
                      .filter(a => !a.isGroup && (R ? isOtherIncome(a) : a.parent === '52'))
                      .map(a => (
                        <option key={a.code} value={a.code}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              </div>
            ) : (
              <PartyPicker
                key={`${pt}${n}`}
                autoFocus={!pid}
                items={items}
                value={pid}
                onPick={id => {
                  setPid(id);
                  setMan({});
                  setAuto(true);
                  if (pt === 'rep') setAmt(Math.max(0, repCash(db).get(id) ?? 0));
                  if (pt === 'supplier') setCur('SAR');
                }}
                placeholder={`ابحث باسم ال${PARTY[pt]} أو رقمه...`}
              />
            )}
            {pid && pt !== 'employee' && (
              <div className="mt-2 flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-xs">
                <span className="text-ink-3">
                  {pt === 'customer' ? 'الرصيد المستحق عليه' : pt === 'rep' ? 'العهدة النقدية معه' : 'الرصيد المستحق له'}
                </span>
                <span className="flex items-center gap-2">
                  <b className="tabular-nums">{money(sum)} ر.س</b>
                  {sum > 0 && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setAmt(cur === 'USD' ? r2(sum / Number(rate || 3.75)) : sum);
                        setAuto(true);
                      }}
                    >
                      كامل الرصيد
                    </Button>
                  )}
                </span>
              </div>
            )}
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
              <Field label="المبلغ">
                <NumberInput
                  className="!h-14 !text-3xl !font-semibold tabular-nums"
                  value={amt}
                  onValue={v => {
                    setAmt(v);
                    if (!auto && !Object.keys(man).length) setAuto(true);
                  }}
                  placeholder="0.00"
                />
              </Field>
              {pt === 'supplier' && (
                <div className="flex items-end gap-2">
                  <Field label="العملة">
                    <Segmented
                      value={cur}
                      onChange={setCur}
                      items={[
                        { value: 'SAR', label: 'ريال' },
                        { value: 'USD', label: 'دولار' },
                      ]}
                    />
                  </Field>
                  {cur === 'USD' && (
                    <Field label="سعر الصرف">
                      <NumberInput className="w-24" value={rate} onValue={setRate} />
                    </Field>
                  )}
                </div>
              )}
            </div>
            {sar > 0 && (
              <div className="mt-2 text-sm text-plum-700">
                {tafqit(Number(amt || 0), cur)}
                {cur === 'USD' && <span className="text-ink-3"> (يعادل {money(sar)} ر.س)</span>}
              </div>
            )}
            {pt === 'expense' && (
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-plum-800"
                  checked={vatInc}
                  onChange={e => setVatInc(e.target.checked)}
                />
                المبلغ شامل ضريبة 15% بفاتورة ضريبية
                {vatInc && sar > 0 && <span className="text-xs text-ink-3">(الضريبة {money((sar * 15) / 115)})</span>}
              </label>
            )}
          </Card>
          <Card>
            <div className="mb-3 text-xs font-medium text-ink-2">طريقة {R ? 'القبض' : 'الدفع'}</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(METHOD) as PayMethod[])
                .filter(m => R || m !== 'mada')
                .map(m => (
                  <button
                    key={m}
                    onClick={() => {
                      setMethod(m);
                      setAcc(defAccount(db, m, kind));
                    }}
                    className={cn(
                      'flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-medium',
                      method === m ? 'border-plum-800 bg-plum-800 text-white' : 'border-line hover:bg-canvas',
                    )}
                  >
                    {METHOD[m].icon}
                    {METHOD[m].label}
                  </button>
                ))}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-6">
              {!(method === 'cheque' && R) && (
                <Field label={R ? 'إلى حساب' : 'من حساب'} className={method === 'cash' ? wide.half : wide.most}>
                  <Select value={acc} onChange={e => setAcc(e.target.value)}>
                    {(method === 'cash' ? [ACC.cash] : method === 'mada' ? [ACC.mada] : bankAccounts(db).map(a => a.code)).map(
                      a => (
                        <option key={a} value={a}>
                          {am.get(a)!.name} ({money0(bal.get(a) ?? 0)})
                        </option>
                      ),
                    )}
                  </Select>
                </Field>
              )}
              {method === 'cheque' ? (
                <>
                  <Field label="رقم الشيك" className={wide.third} error={ok || chq.no || !sar ? undefined : 'مطلوب'}>
                    <Input dir="ltr" value={chq.no} onChange={e => setChq({ ...chq, no: e.target.value })} />
                  </Field>
                  {R && (
                    <Field label="البنك" className={wide.third}>
                      <Select value={chq.bank} onChange={e => setChq({ ...chq, bank: e.target.value })}>
                        {['البنك الأهلي السعودي', 'مصرف الراجحي', 'بنك الرياض', 'البنك العربي الوطني', 'مصرف الإنماء'].map(b => (
                          <option key={b}>{b}</option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <Field label="تاريخ الاستحقاق" className={wide.third}>
                    <Input type="date" value={chq.due} onChange={e => setChq({ ...chq, due: e.target.value })} />
                  </Field>
                </>
              ) : (
                method !== 'cash' && (
                  <Field label="رقم العملية" className={wide.third}>
                    <Input dir="ltr" value={ref} onChange={e => setRef(e.target.value)} placeholder="اختياري" />
                  </Field>
                )
              )}
              <Field label="البيان" className={method === 'cash' ? wide.half : method === 'cheque' && !R ? wide.most : wide.all}>
                <Input value={memo} onChange={e => setMemo(e.target.value)} placeholder={autoMemo || 'وذلك عن...'} />
              </Field>
            </div>
            {low && (
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-bad-bg px-3 py-2 text-xs text-bad">
                <AlertTriangle className="h-4 w-4" />
                رصيد الحساب لا يكفي
                {db.mode === 'company' && !openingCash(db).size && (
                  <button className="font-medium underline underline-offset-2" onClick={() => nav('/finance/banks?open=1')}>
                    أدخل رصيد أول المدة
                  </button>
                )}
              </div>
            )}
          </Card>
          {(pt === 'customer' || pt === 'supplier') && pid && (
            <Card>
              <CardHeader
                title={R ? 'توزيع المبلغ على الفواتير' : 'توزيع المبلغ على فواتير المورد'}
                sub={auto ? 'تلقائي من الأقدم إلى الأحدث' : 'توزيع يدوي'}
                actions={
                  !auto && (
                    <Button size="sm" variant="soft" icon={<Wand2 className="h-3.5 w-3.5" />} onClick={() => setAuto(true)}>
                      توزيع تلقائي
                    </Button>
                  )
                }
              />
              {open.length ? (
                <div className="max-h-[340px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-white">
                      <tr className="border-b border-line text-2xs text-ink-3">
                        <th className="py-2 text-right font-medium">المستند</th>
                        <th className="text-right font-medium">الاستحقاق</th>
                        <th className="text-left font-medium">المتبقي</th>
                        <th className="w-36 text-left font-medium">يُسدد من السند</th>
                      </tr>
                    </thead>
                    <tbody>
                      {open.map(d => {
                        const a = am2.get(d.id) ?? 0,
                          late = -daysFromToday(d.due);
                        return (
                          <tr key={d.id} className={cn('border-b border-line/70', a > 0 && 'bg-ok-bg/40')}>
                            <td className="py-2">
                              <span className="num font-medium">{d.id}</span>
                              <div className="text-2xs text-ink-3">
                                {d.desc} · {fmtDateShort(d.date)}
                              </div>
                            </td>
                            <td className="text-xs">
                              {fmtDateShort(d.due)}
                              {late > 0 && <span className="ms-1.5 text-bad">متأخرة {arDays(late)}</span>}
                            </td>
                            <td className="text-left tabular-nums">{money(d.outstanding)}</td>
                            <td className="ps-3">
                              <NumberInput
                                className="!h-9 text-left tabular-nums"
                                aria-label={`سداد ${d.id}`}
                                value={a || ''}
                                onValue={v => {
                                  const m = auto ? Object.fromEntries(al.allocations.map(x => [x.docId, x.amount])) : { ...man };
                                  m[d.id] = Math.min(Number(v || 0), d.outstanding);
                                  setMan(m);
                                  setAuto(false);
                                }}
                                placeholder="0"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-5 text-center text-sm text-ink-3">لا توجد مستندات مفتوحة، سيُسجل المبلغ كدفعة مقدمة</div>
              )}
              {sar > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="ok">موزع {money(allocated)}</Badge>
                  {free > 0.005 && (
                    <Badge tone="gold">
                      {money(free)} دفعة مقدمة {R ? 'للعميل' : 'للمورد'}
                    </Badge>
                  )}
                  {over && <Badge tone="bad">التوزيع أكبر من المبلغ بـ {money(-free)}</Badge>}
                </div>
              )}
            </Card>
          )}
        </div>
        <div className="space-y-4 xl:sticky xl:top-20">
          <Card className="!p-0 overflow-hidden">
            <div className={cn('px-5 py-4', R ? 'bg-ok-bg/70' : 'bg-gold-50')}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">{R ? 'سند قبض' : 'سند صرف'}</span>
                <span className="num text-xs text-ink-3">
                  {R ? 'RV' : 'PV'}-{TODAY.slice(0, 4)}-•••••
                </span>
              </div>
              <div className="mt-3 text-3xl font-bold tabular-nums">
                {money(Number(amt || 0))}{' '}
                <span className="text-sm font-medium text-ink-3">{cur === 'USD' ? 'دولار' : 'ر.س'}</span>
              </div>
              <div className="mt-1 min-h-[20px] text-xs text-ink-2">{sar > 0 ? tafqit(Number(amt || 0), cur) : ''}</div>
            </div>
            <div className="space-y-2.5 p-5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-3">{R ? 'استلمنا من' : 'صرفنا إلى'}</span>
                <b>{pn || '—'}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-3">التاريخ</span>
                <span>
                  {fmtDate(TODAY)} <span className="text-2xs text-ink-4">{fmtHijri(TODAY)}</span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-3">الطريقة</span>
                <span>{METHOD[method].label}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-ink-3">وذلك عن</span>
                <span className="text-left">{memo || autoMemo || '—'}</span>
              </div>
              {pt === 'customer' && pid && sar > 0 && (
                <div className="flex justify-between border-t border-line pt-2.5">
                  <span className="text-ink-3">رصيده بعد السند</span>
                  <b className="tabular-nums">{money(Math.max(0, sum - allocated))}</b>
                </div>
              )}
            </div>
          </Card>
          <Card>
            <CardHeader title="القيد المحاسبي" sub="يُرحّل تلقائياً مع السند" />
            {lines.length ? (
              <JLines db={db} lines={lines} compact />
            ) : (
              <div className="py-6 text-center text-xs text-ink-4">أدخل المبلغ ليظهر القيد</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
