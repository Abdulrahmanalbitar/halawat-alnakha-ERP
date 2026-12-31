import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import type { Customer, CustomerType, DB, Lead, LeadHeat } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import { NotThere, NumberInput, cn } from '../../components/ui';
import { nextWorkday } from '../../components/visits';
import { useBack, useRep } from '../../components/my/Frame';
import { Area, Ask, Choose, PinHere, Text } from '../../components/my/form';
import { Act, Block, Chip, ChipRow, ChipWrap, Page } from '../../components/my/parts';
import { PickDay } from '../../components/my/pick';
import { useKept } from '../../components/my/useKept';
import {
  CUSTOMER_TYPES,
  blankCustomer,
  customerLabel,
  defaultPriceList,
  nextCustomerId,
  placeOf,
  whatsapp,
} from '../../lib/customers';
import { TODAY, weekday } from '../../lib/dates';
import { PLACE, oddAddress, oddPiece } from '../../lib/einvoice/paper';
import { HEAT, isWorkday } from '../../lib/plan';
import { buyers } from '../../lib/salesOrders';
import { phoneKey, plain } from '../../lib/words';
import { MISTYPED, isValidVatNo, kindFor, maybeMistyped } from '../../lib/zatca';

/** What one learns at a shop, whether it buys today or later. */
interface Fields {
  kind: 'customer' | 'lead';
  name: string;
  type: CustomerType;
  city: string;
  district: string;
  contact: string;
  phone: string;
  note: string;
  // of a customer
  spot?: { lat: number; lon: number };
  owner: string;
  accountant: string;
  accountantPhone: string;
  vatNo: string;
  crNo: string;
  street: string;
  building: string;
  postal: string;
  plot: string;
  visitDays: number[];
  // of a lead
  heat: LeadHeat;
  monthly: number;
  action: string;
  nextDate: string;
}
const DAYS: [number, string][] = [
  [6, 'السبت'],
  [0, 'الأحد'],
  [1, 'الإثنين'],
  [2, 'الثلاثاء'],
  [3, 'الأربعاء'],
  [4, 'الخميس'],
];
/** What usually comes next with somebody who does not buy yet. */
const STEPS = ['إرسال قائمة الأسعار', 'زيارة مع عينات', 'اتصال للمتابعة', 'استلام أوراق الحساب'];

/** The city where most of his customers are. */
function usualCity(db: DB) {
  const n = new Map<string, number>();
  for (const c of buyers(db)) n.set(c.city, (n.get(c.city) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'الرياض';
}

/** Writes down a shop he has just met, opens an account for one that agreed, or puts right what is known about one. */
export default function New() {
  const db = useDB(),
    [params] = useSearchParams(),
    [customerId, edit, from] = ['customer', 'edit', 'lead'].map(k => params.get(k) ?? ''),
    customer = db.customers.find(c => c.id === customerId && !c.guest),
    lead = db.leads.find(l => l.id === (edit || from) && !l.guest),
    // Asked when the page opens: later it is this very form that has opened the account
    [has] = useState(() => from && lead?.customerId);
  if (has) return <Navigate to={`/my/customers/${has}`} replace />;
  if ((customerId && !customer) || ((edit || from) && !lead))
    return (
      <Page title="بيانات العميل" parent="/my/customers">
        <NotThere title="هذا العميل ليس في قائمتك" list="رجوع إلى عملائي" to="/my/customers" />
      </Page>
    );
  return (
    <Form
      key={params.toString()}
      {...{ customer, lead }}
      open={!!from}
      quote={params.get('quote') ?? ''}
      first={params.get('kind') === 'lead' ? 'lead' : 'customer'}
    />
  );
}

function Form({
  customer,
  lead,
  open,
  quote,
  first,
}: {
  customer?: Customer;
  lead?: Lead;
  /** The lead has agreed: this opens an account for it. */
  open: boolean;
  /** The quote that he agreed to. It becomes the first order. */
  quote: string;
  first: Fields['kind'];
}) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    rep = useRep(),
    nav = useNavigate(),
    back = useBack(),
    isNew = !customer && !lead,
    was = customer ?? lead;
  const [f, setF] = useKept<Fields>(() => ({
      kind: customer || open ? 'customer' : lead || !may('customerAdd') ? 'lead' : first,
      name: was?.name ?? '',
      type: was?.type ?? 'بقالة',
      city: was?.city ?? usualCity(db),
      district: was?.district ?? '',
      contact: was?.contact ?? '',
      phone: was?.phone ?? '',
      note: was?.note ?? '',
      owner: customer?.owner ?? '',
      accountant: customer?.accountant ?? '',
      accountantPhone: customer?.accountantPhone ?? '',
      vatNo: customer?.vatNo ?? '',
      crNo: customer?.crNo ?? '',
      ...{ street: customer?.street ?? '', building: customer?.building ?? '' },
      ...{ postal: customer?.postal ?? '', plot: customer?.plot ?? '' },
      // He is there today, so this is a good day for it
      visitDays: customer?.visitDays ?? (isWorkday(TODAY) ? [weekday(TODAY)] : []),
      heat: lead?.heat ?? 'warm',
      monthly: lead?.monthly ?? 0,
      action: lead?.action ?? STEPS[0],
      nextDate: lead?.nextDate ?? nextWorkday(2),
    })),
    [more, setMore] = useState(!!customer),
    [busy, setBusy] = useState(false);
  const set = (x: Partial<Fields>) => setF({ ...f, ...x }),
    account = f.kind === 'customer',
    others = buyers(db).filter(c => c.id !== customer?.id),
    twin = f.name.trim() && others.find(c => plain(c.name) === plain(f.name)),
    number = phoneKey(f.phone),
    same = number && others.find(c => phoneKey(c.phone) === number),
    vatBad = account && !!f.vatNo && !isValidVatNo(f.vatNo),
    // A tax invoice in his name carries his address, piece by piece
    full = kindFor({ ...customer, vatNo: f.vatNo }) === 'standard',
    // The name of an account that the office has settled stands on its papers
    named = !customer || customer.status === 'new',
    districts = [
      ...new Set([...db.customers, ...db.leads].filter(x => x.city === f.city && x.district).map(x => x.district)),
    ].filter(d => d !== f.district && plain(d).includes(plain(f.district)));
  const save = async () => {
    setBusy(true);
    const words = {
      ...{ name: f.name.trim(), city: f.city, district: f.district.trim(), contact: f.contact.trim(), phone: f.phone.trim() },
      note: f.note.trim() || undefined,
    };
    if (!account) {
      const r = await act('leadSave', {
        lead: {
          ...(lead ?? { id: '', date: TODAY, repId: rep.id, stage: 'contact' }),
          ...words,
          ...{ type: f.type, heat: f.heat, monthly: f.monthly, action: f.action.trim(), nextDate: f.nextDate || undefined },
        } as Lead,
      });
      setBusy(false);
      if (!r.ok) return;
      if (lead) back(`/my/leads/${lead.id}`);
      else nav(`/my/leads/${r.ref}`, { replace: true, state: { fresh: 'new' } });
      return;
    }
    const about = {
      ...words,
      ...{ owner: f.owner.trim() || undefined, accountant: f.accountant.trim() || undefined },
      ...{ accountantPhone: f.accountantPhone.trim() || undefined, vatNo: f.vatNo || undefined, crNo: f.crNo || undefined },
      ...{ street: f.street.trim() || undefined, building: f.building || undefined },
      ...{ postal: f.postal || undefined, plot: f.plot || undefined },
      visitDays: f.visitDays,
      ...(f.spot && { ...f.spot, pinned: true }),
    };
    if (customer) {
      const now = customer as unknown as Record<string, unknown>,
        patch = Object.fromEntries(
          Object.entries(about).filter(([k, v]) => JSON.stringify(v ?? '') !== JSON.stringify(now[k] ?? '')),
        );
      const ok = !Object.keys(patch).length || (await act('customerSave', { id: customer.id, patch })).ok;
      setBusy(false);
      if (ok) back(`/my/customers/${customer.id}`);
      return;
    }
    const c: Customer = {
      ...blankCustomer(f.type),
      ...{ priceList: defaultPriceList(f.type), id: nextCustomerId(db), repId: rep.id },
      ...placeOf(db, f.city, f.district.trim()),
      ...about,
    };
    const r = await (open ? act('leadConvert', { id: lead!.id, customer: c }) : act('customerAdd', c));
    setBusy(false);
    if (!r.ok) return;
    if (quote) nav(`/my/order?from=${quote}`, { replace: true });
    else nav(`/my/customers/${r.ref}`, { replace: true, state: { fresh: 'new' } });
  };
  return (
    <Page
      title={!isNew && !open ? 'تعديل البيانات' : open ? 'فتح حساب' : account ? 'عميل جديد' : 'عميل محتمل جديد'}
      sub={was?.name}
      parent={
        customer ? `/my/customers/${customer.id}` : lead ? `/my/leads/${lead.id}` : `/my/customers${account ? '' : '?show=leads'}`
      }
      footer={
        <Act
          className="w-full"
          look={open ? 'ok' : 'main'}
          busy={busy}
          disabled={!f.name.trim() || vatBad || (account && oddAddress(f))}
          onClick={save}
          op={account ? (customer ? 'customerSave' : open ? 'leadConvert' : 'customerAdd') : 'leadSave'}
        >
          {!isNew && !open
            ? 'حفظ'
            : open
              ? quote
                ? 'افتح الحساب واكتب الطلب'
                : 'افتح الحساب'
              : account
                ? 'أضفه إلى عملائي'
                : 'أضفه إلى المحتملين'}
        </Act>
      }
    >
      {isNew && may('customerAdd') && may('leadSave') && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-line/70 p-1">
          {(['customer', 'lead'] as const).map(k => (
            <button
              key={k}
              aria-pressed={f.kind === k}
              onClick={() => set({ kind: k })}
              className={cn(
                'h-11 rounded-xl text-[15px] font-medium',
                f.kind === k ? 'bg-white text-plum-800 shadow-card' : 'text-ink-3',
              )}
            >
              {k === 'customer' ? 'يشتري الآن' : 'محتمل، لم يقرر'}
            </button>
          ))}
        </div>
      )}
      <Block className="space-y-4">
        {named && (
          <Ask label="اسم المحل أو الشركة" hint={twin && `عندك عميل بهذا الاسم: ${customerLabel(twin)}`}>
            <Text autoFocus={isNew} value={f.name} onValue={name => set({ name })} enterKeyHint="next" />
          </Ask>
        )}
        {!customer && (
          <div>
            <div className="mb-1.5 px-1 text-[13px] font-medium text-ink-2">النوع</div>
            <ChipRow>
              {CUSTOMER_TYPES.map(t => (
                <Chip key={t} on={f.type === t} show={f.type === t} onClick={() => set({ type: t })}>
                  {t}
                </Chip>
              ))}
            </ChipRow>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Ask label="المدينة">
            <Choose value={f.city} onValue={city => set({ city, district: city === f.city ? f.district : '' })}>
              {[...new Set([...Object.keys(CITIES), f.city])].map(t => (
                <option key={t}>{t}</option>
              ))}
            </Choose>
          </Ask>
          <Ask label="الحي أو الشارع">
            <Text value={f.district} onValue={district => set({ district })} enterKeyHint="next" />
          </Ask>
        </div>
        {districts.length > 0 && (
          <ChipRow className="!mt-2">
            {districts.slice(0, 12).map(d => (
              <Chip key={d} className="!h-9 !px-3 !text-[13px]" onClick={() => set({ district: d })}>
                {d}
              </Chip>
            ))}
          </ChipRow>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Ask label="المسؤول">
            <Text value={f.contact} onValue={contact => set({ contact })} enterKeyHint="next" />
          </Ask>
          <Ask label="جواله">
            <Text digits placeholder="05" value={f.phone} onValue={phone => set({ phone })} />
          </Ask>
        </div>
        {same ? (
          <p className="!mt-1.5 px-1 text-[12.5px] leading-5 text-warn">هذا جوال عميل عندك: {customerLabel(same)}</p>
        ) : (
          number.length > 6 &&
          !whatsapp(f.phone, '') && (
            <p className="!mt-1.5 px-1 text-[12.5px] leading-5 text-ink-3">الواتساب يحتاج رقم جوال كاملاً يبدأ بـ 05</p>
          )
        )}
      </Block>
      {account ? (
        <>
          {!customer && (
            <PinHere className="mt-3 bg-white" pinned={!!f.spot} onPin={({ lat, lon }) => set({ spot: { lat, lon } })} />
          )}
          <Block className="mt-3">
            <div className="mb-2 text-[13px] font-medium text-ink-2">أيام الزيارة</div>
            <ChipWrap>
              {DAYS.map(([n, d]) => {
                const on = f.visitDays.includes(n);
                return (
                  <Chip
                    key={n}
                    on={on}
                    onClick={() => set({ visitDays: on ? f.visitDays.filter(x => x !== n) : [...f.visitDays, n].sort() })}
                  >
                    {d}
                  </Chip>
                );
              })}
            </ChipWrap>
          </Block>
          <Block flush className="mt-3 overflow-hidden">
            <button
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 text-right active:bg-canvas"
            >
              <span>
                <span className="block text-[15px] font-semibold">بيانات أكثر</span>
                <span className="block text-[12.5px] text-ink-3">الرقم الضريبي والعنوان الوطني والسجل والمالك والمحاسب</span>
              </span>
              <ChevronDown className={cn('h-5 w-5 shrink-0 text-ink-3 transition-transform', more && 'rotate-180')} />
            </button>
            {more && (
              <div className="space-y-4 border-t border-line p-4">
                <Ask
                  label="الرقم الضريبي"
                  error={vatBad && '15 رقماً يبدأ وينتهي بـ 3'}
                  hint={maybeMistyped(f.vatNo) ? MISTYPED : 'بدونه تصدر الفاتورة مبسطة'}
                >
                  <Text digits bad={vatBad} value={f.vatNo} onValue={vatNo => set({ vatNo: vatNo.replace(/\s/g, '') })} />
                </Ask>
                {full && (
                  <div className="space-y-3 rounded-2xl bg-canvas p-3">
                    <p className="text-[13px] leading-5 text-ink-2">
                      فاتورته الضريبية تحتاج عنوانه الوطني. اطلب منه إثبات العنوان الوطني لمحله.
                    </p>
                    <Ask label={PLACE.street}>
                      <Text value={f.street} onValue={street => set({ street })} enterKeyHint="next" />
                    </Ask>
                    <div className="grid grid-cols-3 gap-2">
                      {(['building', 'postal', 'plot'] as const).map(k => (
                        <Ask key={k} label={PLACE[k]} error={oddPiece(k, f[k])}>
                          <Text digits bad={!!oddPiece(k, f[k])} value={f[k]} onValue={v => set({ [k]: v.replace(/\s/g, '') })} />
                        </Ask>
                      ))}
                    </div>
                  </div>
                )}
                <Ask label="السجل التجاري">
                  <Text digits value={f.crNo} onValue={crNo => set({ crNo: crNo.replace(/\s/g, '') })} />
                </Ask>
                <Ask label="المالك أو المدير العام">
                  <Text value={f.owner} onValue={owner => set({ owner })} />
                </Ask>
                <div className="grid grid-cols-2 gap-3">
                  <Ask label="المحاسب">
                    <Text value={f.accountant} onValue={accountant => set({ accountant })} />
                  </Ask>
                  <Ask label="جواله">
                    <Text digits value={f.accountantPhone} onValue={accountantPhone => set({ accountantPhone })} />
                  </Ask>
                </div>
              </div>
            )}
          </Block>
        </>
      ) : (
        <Block className="mt-3 space-y-4">
          <div>
            <div className="mb-1.5 px-1 text-[13px] font-medium text-ink-2">اهتمامه</div>
            <ChipWrap>
              {(Object.keys(HEAT) as LeadHeat[]).map(k => (
                <Chip key={k} on={f.heat === k} onClick={() => set({ heat: k })}>
                  {HEAT[k].label}
                </Chip>
              ))}
            </ChipWrap>
          </div>
          <Ask label="كم تتوقع أن يشتري في الشهر؟ (ر.س)">
            <NumberInput
              value={f.monthly || ''}
              onValue={v => set({ monthly: v || 0 })}
              className="!h-12 !rounded-2xl !px-4 !text-base"
            />
          </Ask>
          <div>
            <Ask label="الخطوة القادمة">
              <Text value={f.action} onValue={action => set({ action })} />
            </Ask>
            <ChipRow className="mt-2">
              {STEPS.filter(x => x !== f.action).map(x => (
                <Chip key={x} className="!h-9 !px-3 !text-[13px]" onClick={() => set({ action: x })}>
                  {x}
                </Chip>
              ))}
            </ChipRow>
          </div>
          <div>
            <div className="mb-1.5 px-1 text-[13px] font-medium text-ink-2">متى؟</div>
            <PickDay value={f.nextDate} onChange={nextDate => set({ nextDate })} />
          </div>
        </Block>
      )}
      <Block className="mt-3">
        <Ask label="ملاحظة">
          <Area value={f.note} onValue={note => set({ note })} />
        </Ask>
      </Block>
      {account && !customer && (
        <p className="mt-3 px-2 text-[13px] leading-6 text-ink-3">
          يشتري نقداً من الآن. الحساب الآجل يفتحه المكتب بعد استلام أوراقه.
        </p>
      )}
    </Page>
  );
}
