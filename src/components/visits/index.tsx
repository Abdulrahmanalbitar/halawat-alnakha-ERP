import { useState } from 'react';
import { MapPin, MapPinOff, MessageCircle, Phone, Store, UsersRound, type LucideIcon } from 'lucide-react';
import type { DB, Lead, LeadHeat, LeadStage, ShelfState, Visit, VisitGoal, VisitKind } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Field, Input, Modal, PageLink, Segmented, Select, Textarea, cn } from '../ui';
import { sees } from '../../lib/access';
import {
  HEAT,
  OPEN_STAGES,
  SHELF,
  STAGE,
  VISIT_GOAL,
  VISIT_KIND,
  VISIT_STATE,
  isOpenLead,
  isWorkday,
  visitState,
} from '../../lib/plan';
import { TODAY, addDays, dayName, fmtDateShort } from '../../lib/dates';
import { customerLabel, realCustomers } from '../../lib/customers';
import { offBy } from '../../lib/day';
import { money0, num1 } from '../../lib/format';
import { dealOf } from '../../lib/salesOrders';

export const KIND_ICON: Record<VisitKind, LucideIcon> = {
  visit: Store,
  call: Phone,
  whatsapp: MessageCircle,
  meeting: UsersRound,
};
export const VisitBadge = ({ v }: { v: Visit }) => {
  const s = VISIT_STATE[visitState(useDB(), v)];
  return <Badge tone={s.tone}>{s.label}</Badge>;
};
/** When the rep pressed "arrived" on his phone, and whether that was at the shop. */
export function Arrived({ v }: { v: Visit }) {
  const away = offBy(useDB(), v);
  if (!v.arrived) return null;
  return (
    <Badge tone={away ? 'warn' : v.spot ? 'ok' : 'neutral'}>
      {away ? <MapPinOff className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
      <span>
        وصل <span className="num">{v.arrived}</span>
        {away ? `، على بعد ${num1(away)} كم من المحل` : !v.spot && '، بلا موقع'}
      </span>
    </Badge>
  );
}
/** What a visit brought: the invoice it closed with, or the order that waits for its delivery. */
export function VisitDeal({ v }: { v: Visit }) {
  const db = useDB(),
    x = dealOf(db, v);
  if (!x) return null;
  return (
    <PageLink
      to={x.to}
      className={cn('text-xs font-semibold tabular-nums', x.order ? 'text-plum-700' : 'text-ok')}
      look="hover:underline"
    >
      {sees(db, 'money') ? `${x.order ? 'طلب ' : ''}${money0(x.total)} ر.س` : 'طلبية جديدة'}
    </PageLink>
  );
}
/** District and city on one line, without repeating a town that is its own district. */
export const placeText = (x?: { district: string; city: string }) =>
  [...new Set([x?.district, x?.city])].filter(Boolean).join('، ');
/** The person or shop behind a contact, whether already a customer or still a lead. */
export function partyInfo(db: DB, v: { customerId: string; leadId?: string; branchId?: string }) {
  const lead = v.leadId ? db.leads.find(l => l.id === v.leadId) : undefined,
    c = db.customers.find(x => x.id === v.customerId),
    b = v.branchId ? db.branches.find(x => x.id === v.branchId) : undefined;
  return {
    name: lead?.name ?? c?.name ?? '',
    place: b ? [b.name, b.district].filter(Boolean).join(' · ') : placeText(lead ?? c),
    phone: b?.phone ?? lead?.phone ?? c?.phone ?? '',
    contact: b?.manager ?? lead?.contact ?? c?.contact ?? '',
    link: lead ? '/customers/leads' : `/customers/${v.customerId}`,
    lead,
    customer: c,
    branch: b,
  };
}

/** What usually comes out of a visit, for a quick press. */
export const QUICK: Record<VisitGoal, string[]> = {
  order: ['أخذت طلبية', 'لديه مخزون كافٍ', 'طلب عرض سعر'],
  collect: ['حوّل المبلغ', 'وعد بالتحويل', 'طلب مهلة'],
  display: ['رتبت الرف', 'ركبت ستاند العرض', 'صورت الرف'],
  newItems: ['ترك عينات', 'أعجبته العينات', 'غير مهتم حالياً'],
  activate: ['وافق على العرض', 'سيرد لاحقاً', 'غير مهتم'],
  open: ['استلمت أوراق الحساب', 'يراجع الإدارة', 'اتفقنا على أول طلبية'],
  issue: ['تم حل المشكلة', 'سجلت مرتجعاً', 'أبلغت المستودع'],
};
export const MISSED = ['المحل مغلق', 'المسؤول غير موجود', 'طلب تأجيل الزيارة'];
export const LOST = ['السعر أعلى من مورده الحالي', 'لا يحتاج أصنافاً جديدة حالياً', 'لم يرد على عدة محاولات', 'خارج نطاق التوزيع'];
export const nextWorkday = (n: number) => {
  let d = addDays(TODAY, n);
  if (!isWorkday(d)) d = addDays(d, 1);
  return d;
};
const Chips = ({ items, onPick }: { items: string[]; onPick: (x: string) => void }) => (
  <div className="mt-1.5 flex flex-wrap gap-1.5">
    {items.map(x => (
      <button
        key={x}
        type="button"
        onClick={() => onPick(x)}
        className="rounded-full border border-line-2 bg-white px-2.5 py-1 text-2xs text-ink-2 hover:bg-plum-50"
      >
        {x}
      </button>
    ))}
  </div>
);

export interface ContactInput {
  /** `log` writes down what happened, `plan` puts a visit on the calendar. */
  mode: 'log' | 'plan';
  /** A planned visit to close. */
  visit?: Visit;
  customerId?: string;
  leadId?: string;
  branchId?: string;
  goal?: VisitGoal;
  kind?: VisitKind;
}
/** One form for every contact: a field visit, a call or a message, with a customer or with a lead. */
export function ContactModal({ mode, visit, onClose, ...given }: ContactInput & { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    fixed = !!(visit || given.customerId || given.leadId);
  const [who, setWho] = useState<'customer' | 'lead'>(given.leadId || visit?.leadId ? 'lead' : 'customer'),
    [cid, setCid] = useState(visit?.customerId || given.customerId || ''),
    [lid, setLid] = useState(visit?.leadId ?? given.leadId ?? ''),
    [bid, setBid] = useState(visit?.branchId ?? given.branchId ?? ''),
    [kind, setKind] = useState<VisitKind>(visit?.kind ?? given.kind ?? 'visit'),
    [goal, setGoal] = useState<VisitGoal>(visit?.goal ?? given.goal ?? (given.leadId ? 'open' : 'order')),
    [met, setMet] = useState(true),
    [result, setResult] = useState(''),
    [samples, setSamples] = useState(false),
    [again, setAgain] = useState(false),
    [action, setAction] = useState(''),
    [date, setDate] = useState(nextWorkday(mode === 'plan' ? 1 : 3)),
    [time, setTime] = useState('10:00');
  const lead = db.leads.find(l => l.id === lid),
    cust = db.customers.find(c => c.id === cid),
    sites = who === 'customer' ? db.branches.filter(b => b.customerId === cid) : [],
    site = sites.find(b => b.id === bid);
  const [stage, setStage] = useState<LeadStage>(lead?.stage ?? 'contact'),
    [heat, setHeat] = useState<LeadHeat>(lead?.heat ?? 'warm'),
    [shelf, setShelf] = useState<ShelfState | ''>(''),
    [rep, setRep] = useState(visit?.repId ?? '');
  const repId = rep || (who === 'lead' ? lead?.repId : cust?.repId) || db.reps[0]?.id || '';
  const ok =
    (who === 'lead' ? !!lead : !!cust) &&
    (mode === 'plan' ? date >= TODAY : !!result.trim() && (!again || !met || !!action.trim()));
  const pickLead = (id: string) => {
    const l = db.leads.find(x => x.id === id);
    setLid(id);
    setRep('');
    if (l) {
      setStage(l.stage);
      setHeat(l.heat);
    }
  };
  const save = async () => {
    const party = who === 'lead' ? { customerId: '', leadId: lid } : { customerId: cid, branchId: bid || undefined };
    const extra = {
      ...(shelf && site ? { shelf } : {}),
      ...(who === 'lead' && met ? { lead: { stage, heat } satisfies Partial<Lead> } : {}),
    };
    const next = again && met ? { action: action.trim(), nextDate: date } : {};
    const outcome = met
      ? { status: 'done' as const, kind, goal, result: result.trim(), samples: samples || undefined, ...next }
      : { status: 'skipped' as const, note: result.trim() };
    const later = { ...party, repId, date, plannedTime: visit?.plannedTime ?? time, kind, goal, status: 'planned' as const };
    const r =
      mode === 'plan'
        ? await act('visitAdd', { visit: later })
        : visit
          ? await act('visitClose', { id: visit.id, patch: outcome, ...extra })
          : await act('visitAdd', {
              visit: { ...party, repId, date: TODAY, plannedTime: time, kind, goal, ...outcome },
              ...extra,
            });
    if (r.ok && mode === 'log' && !met && again) await act('visitAdd', { visit: later });
    if (r.ok) onClose();
  };
  const name = who === 'lead' ? lead?.name : cust?.name;
  return (
    <Modal
      open
      onClose={onClose}
      width={580}
      title={mode === 'plan' ? 'جدولة زيارة أو اتصال' : visit ? 'نتيجة الزيارة' : 'تسجيل متابعة'}
      sub={fixed ? name : undefined}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!ok} onClick={save}>
            {mode === 'plan' ? 'جدولة' : 'حفظ'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        {!fixed && (
          <div className="col-span-2 space-y-2">
            <Segmented
              value={who}
              onChange={v => {
                setWho(v);
                setGoal(v === 'lead' ? 'open' : 'order');
              }}
              items={[
                { value: 'customer', label: 'عميل' },
                { value: 'lead', label: 'عميل محتمل' },
              ]}
            />
            {who === 'customer' ? (
              <Select aria-label="العميل" value={cid} onChange={e => (setCid(e.target.value), setBid(''), setRep(''))}>
                <option value="">اختر العميل...</option>
                {realCustomers(db).map(c => (
                  <option key={c.id} value={c.id}>
                    {customerLabel(c)}
                  </option>
                ))}
              </Select>
            ) : (
              <Select aria-label="العميل المحتمل" value={lid} onChange={e => pickLead(e.target.value)}>
                <option value="">اختر العميل المحتمل...</option>
                {db.leads.filter(isOpenLead).map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name} · {l.city}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}
        <div className="col-span-2 flex flex-wrap items-center gap-3">
          <Segmented
            value={kind}
            onChange={setKind}
            items={(Object.keys(VISIT_KIND) as VisitKind[]).map(k => ({ value: k, label: VISIT_KIND[k] }))}
          />
          {mode === 'log' && visit && (
            <Segmented
              value={met ? 'yes' : 'no'}
              onChange={v => setMet(v === 'yes')}
              items={[
                { value: 'yes', label: 'تمت' },
                { value: 'no', label: 'لم تتم' },
              ]}
            />
          )}
        </div>
        <Field label="الهدف">
          <Select value={goal} onChange={e => setGoal(e.target.value as VisitGoal)}>
            {(Object.keys(VISIT_GOAL) as VisitGoal[]).map(k => (
              <option key={k} value={k}>
                {VISIT_GOAL[k]}
              </option>
            ))}
          </Select>
        </Field>
        {sites.length > 0 ? (
          <Field label="الفرع">
            <Select value={bid} onChange={e => setBid(e.target.value)}>
              <option value="">كل الفروع</option>
              {sites.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="المندوب">
            <Select value={repId} onChange={e => setRep(e.target.value)}>
              {db.reps.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {mode === 'plan' ? (
          <>
            <Field label="اليوم" hint={dayName(date)} error={date < TODAY ? 'التاريخ مضى' : undefined}>
              <Input type="date" min={TODAY} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
            </Field>
            <Field label="الساعة">
              <Input type="time" value={time} onChange={e => setTime(e.target.value || '10:00')} />
            </Field>
          </>
        ) : (
          <>
            <div className="col-span-2">
              <Field label={met ? 'ماذا حدث؟' : 'السبب'}>
                <Textarea autoFocus rows={2} value={result} onChange={e => setResult(e.target.value)} />
              </Field>
              <Chips items={met ? QUICK[goal] : MISSED} onPick={x => setResult(result ? `${result}، ${x}` : x)} />
            </div>
            {met && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-plum-800"
                  checked={samples}
                  onChange={e => setSamples(e.target.checked)}
                />
                أعطيته عينات
              </label>
            )}
            {met && site && (
              <Field label="حالة الرف">
                <Select value={shelf} onChange={e => setShelf(e.target.value as ShelfState)}>
                  <option value="">بدون تغيير ({SHELF[site.shelf].label})</option>
                  {(Object.keys(SHELF) as ShelfState[]).map(k => (
                    <option key={k} value={k}>
                      {SHELF[k].label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {met && who === 'lead' && (
              <div className="col-span-2 grid grid-cols-2 gap-3">
                <Field label="المرحلة">
                  <Select value={stage} onChange={e => setStage(e.target.value as LeadStage)}>
                    {OPEN_STAGES.map(k => (
                      <option key={k} value={k}>
                        {STAGE[k]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="درجة الاهتمام">
                  <Select value={heat} onChange={e => setHeat(e.target.value as LeadHeat)}>
                    {(Object.keys(HEAT) as LeadHeat[]).map(k => (
                      <option key={k} value={k}>
                        {HEAT[k].label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            <div className={cn('col-span-2 rounded-xl p-3', again ? 'bg-plum-50/60' : 'bg-canvas')}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-plum-800"
                  checked={again}
                  onChange={e => setAgain(e.target.checked)}
                />
                {met ? 'يحتاج متابعة' : 'حدد موعداً آخر'}
              </label>
              {again && (
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  {met && (
                    <Field label="الخطوة القادمة">
                      <Input value={action} onChange={e => setAction(e.target.value)} placeholder="مثال: إرسال عرض السعر" />
                    </Field>
                  )}
                  <Field label="الموعد" hint={`${dayName(date)} ${fmtDateShort(date)}`}>
                    <Input type="date" min={TODAY} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
