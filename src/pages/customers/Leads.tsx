import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ClipboardPen, FileText, Flame, MapPin, Pencil, Phone, Plus, UserPlus, XCircle } from 'lucide-react';
import type { CustomerType, DB, Lead, LeadHeat, LeadStage } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  Empty,
  Field,
  Input,
  KV,
  Modal,
  NumberInput,
  PageHeader,
  Select,
  Stat,
  Tabs,
  Textarea,
  cn,
} from '../../components/ui';
import { CsvButton } from '../../components/common';
import { ContactModal, placeText, type ContactInput } from '../../components/visits';
import { ContactLog } from '../../components/visits/ContactLog';
import { LeadQuotes } from '../../components/orders/History';
import { OrderEditor } from '../../components/orders/OrderEditor';
import { CUSTOMER_TYPES } from '../../lib/customers';
import { HEAT, OPEN_STAGES, STAGE, isOpenLead, leadStats } from '../../lib/plan';
import { repMap } from '../../lib/selectors';
import { TODAY, addDays, daysFromToday, diffDays, fmtDate, fmtDateShort, relDays } from '../../lib/dates';
import { arDays } from '../../lib/ar';
import { money0, num, pct } from '../../lib/format';
import { normalizeDigits, sumBy } from '../../lib/num';
import { CustomerForm } from './CustomerForm';

type Tab = 'board' | 'list' | 'closed';
interface Dialog {
  kind: 'edit' | 'open' | 'lost' | 'quote';
  lead: Lead;
}
const LOST = ['السعر أعلى من مورده الحالي', 'لا يحتاج أصنافاً جديدة حالياً', 'لم يرد على عدة محاولات', 'خارج نطاق التوزيع'];
const newLead = (db: DB): Lead => ({
  id: '',
  date: TODAY,
  repId: db.reps[0]?.id ?? '',
  name: '',
  type: 'سوبرماركت',
  city: 'الرياض',
  district: '',
  contact: '',
  phone: '',
  heat: 'warm',
  stage: 'contact',
  monthly: 0,
  action: 'إرسال قائمة الأسعار',
  nextDate: addDays(TODAY, 2),
});

export default function Leads() {
  const db = useDB(),
    rm = repMap(db),
    st = leadStats(db),
    [params, setParams] = useSearchParams(),
    [tab, setTab] = useState<Tab>('board'),
    [rep, setRep] = useState(''),
    [dialog, setDialog] = useState<Dialog | null>(null),
    [contact, setContact] = useState<ContactInput | null>(null);
  const leads = db.leads.filter(l => !rep || l.repId === rep),
    open = leads.filter(isOpenLead),
    closed = leads.filter(l => !isOpenLead(l)).sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')),
    shown = db.leads.find(l => l.id === params.get('id')),
    show = (id?: string) => setParams(id ? { id } : {});
  return (
    <div>
      <PageHeader
        crumbs={['العملاء']}
        title="العملاء المحتملون"
        sub="من أول تواصل حتى فتح الحساب"
        actions={
          <>
            <Select className="!h-8 !w-40" aria-label="المندوب" value={rep} onChange={e => setRep(e.target.value)}>
              <option value="">كل المناديب</option>
              {db.reps.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <CsvButton
              name="العملاء-المحتملون"
              header={[
                'الكود',
                'الاسم',
                'النوع',
                'المدينة',
                'المسؤول',
                'الجوال',
                'الاهتمام',
                'المرحلة',
                'المتوقع شهرياً',
                'المندوب',
                'الخطوة القادمة',
                'موعدها',
              ]}
              rows={() =>
                leads.map(l => [
                  l.id,
                  l.name,
                  l.type,
                  l.city,
                  l.contact,
                  l.phone,
                  HEAT[l.heat].label,
                  STAGE[l.stage],
                  l.monthly,
                  rm.get(l.repId)?.name,
                  l.action,
                  l.nextDate,
                ])
              }
            />
            <Button
              op="leadSave"
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setDialog({ kind: 'edit', lead: newLead(db) })}
            >
              عميل محتمل
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="فرص مفتوحة" value={num(st.open)} />
        <Stat
          label="ساخنة"
          value={num(st.hot)}
          hint={`بقيمة ${money0(
            sumBy(
              db.leads.filter(l => isOpenLead(l) && l.heat === 'hot'),
              l => l.monthly,
            ),
          )} ر.س شهرياً`}
        />
        <Stat label="مشتريات متوقعة شهرياً" value={money0(st.monthly)} unit="ر.س" />
        <Stat
          label="تحتاج تواصلاً اليوم"
          value={<span className={st.due ? 'text-bad' : ''}>{num(st.due)}</span>}
          hint="موعدها اليوم أو قبله"
        />
        <Stat label="نسبة التحويل" value={st.rate ? pct(st.rate, 0) : '—'} hint={`${num(st.won)} صاروا عملاء`} />
      </Card>
      <Tabs
        className="no-print mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'board', label: 'حسب المرحلة' },
          { value: 'list', label: 'قائمة', count: open.length },
          { value: 'closed', label: 'المغلقة', count: closed.length },
        ]}
      />
      {tab === 'board' &&
        (open.length ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {OPEN_STAGES.map(s => {
              const list = open.filter(l => l.stage === s).sort((a, b) => (a.nextDate ?? '9').localeCompare(b.nextDate ?? '9'));
              return (
                <div key={s} className="rounded-2xl bg-white/60 p-2 ring-1 ring-line">
                  <div className="flex items-baseline justify-between px-2 py-1.5">
                    <span className="text-sm font-semibold">
                      {STAGE[s]} <span className="font-normal text-ink-3">{num(list.length)}</span>
                    </span>
                    <span className="text-2xs tabular-nums text-ink-3">{money0(sumBy(list, l => l.monthly))} ر.س</span>
                  </div>
                  <div className="space-y-2">
                    {list.map(l => (
                      <LeadCard key={l.id} l={l} db={db} onOpen={() => show(l.id)} />
                    ))}
                    {!list.length && <div className="px-2 py-6 text-center text-2xs text-ink-4">لا فرص في هذه المرحلة</div>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Card>
            <Empty title="لا توجد فرص مفتوحة" sub="أضف محلاً أو شركة لم تشترِ منكم بعد، وحدد الخطوة القادمة" />
          </Card>
        ))}
      {tab === 'list' && <LeadTable rows={open} db={db} onRow={l => show(l.id)} />}
      {tab === 'closed' && <LeadTable rows={closed} db={db} closed onRow={l => show(l.id)} />}
      {shown && <LeadDrawer lead={shown} onClose={() => show()} setDialog={setDialog} setContact={setContact} />}
      {contact && <ContactModal {...contact} onClose={() => setContact(null)} />}
      {dialog?.kind === 'edit' && <LeadForm lead={dialog.lead} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'open' && <CustomerForm lead={dialog.lead} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'lost' && <LostForm lead={dialog.lead} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'quote' && <OrderEditor kind="quote" leadId={dialog.lead.id} onClose={() => setDialog(null)} />}
    </div>
  );
}

const HeatBadge = ({ heat }: { heat: LeadHeat }) => (
  <Badge tone={HEAT[heat].tone}>
    {heat === 'hot' && <Flame className="-me-0.5 h-3 w-3" />}
    {HEAT[heat].label}
  </Badge>
);
const NextStep = ({ l }: { l: Lead }) => {
  if (!l.nextDate) return <span className="text-ink-4">بدون موعد</span>;
  const d = daysFromToday(l.nextDate);
  return (
    <span className={cn(d < 0 ? 'font-semibold text-bad' : d === 0 ? 'font-semibold text-gold-700' : 'text-ink-3')}>
      {relDays(d)}
    </span>
  );
};

function LeadCard({ l, db, onOpen }: { l: Lead; db: DB; onOpen: () => void }) {
  const r = repMap(db).get(l.repId);
  return (
    <button
      onClick={onOpen}
      className="block w-full rounded-xl border border-line bg-white p-3 text-right shadow-card transition-shadow hover:shadow-pop"
      style={{ borderInlineStart: `3px solid ${HEAT[l.heat].color}` }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{l.name}</div>
          <div className="truncate text-2xs text-ink-3">
            {l.type} · {l.city}
          </div>
        </div>
        <HeatBadge heat={l.heat} />
      </div>
      <div className="mt-2 text-xs leading-5 text-ink-2">{l.action || 'حدد الخطوة القادمة'}</div>
      <div className="mt-2 flex items-center justify-between gap-2 text-2xs">
        <NextStep l={l} />
        <span className="flex items-center gap-1.5">
          <span className="font-semibold tabular-nums">{money0(l.monthly)} ر.س</span>
          {r && <Avatar text={r.avatar} color={r.color} size={20} />}
        </span>
      </div>
    </button>
  );
}

function LeadTable({ rows, db, onRow, closed }: { rows: Lead[]; db: DB; onRow: (l: Lead) => void; closed?: boolean }) {
  const rm = repMap(db);
  return (
    <DataTable
      rows={rows}
      rowKey={l => l.id}
      onRow={onRow}
      pageSize={15}
      search={l => `${l.name} ${l.city} ${l.district} ${l.contact} ${l.phone} ${l.id}`}
      searchPlaceholder="اسم أو مدينة أو جوال..."
      empty={<Empty title={closed ? 'لا توجد فرص مغلقة' : 'لا توجد فرص مفتوحة'} />}
      columns={[
        {
          key: 'n',
          header: 'العميل المحتمل',
          cell: l => (
            <div>
              <div className="font-medium">{l.name}</div>
              <div className="text-2xs text-ink-3">
                {l.type} · {l.city}
              </div>
            </div>
          ),
          sort: l => l.name,
        },
        { key: 'r', header: 'المندوب', hideSm: true, cell: l => rm.get(l.repId)?.name ?? '—', sort: l => l.repId },
        {
          key: 'h',
          header: 'الاهتمام',
          cell: l => <HeatBadge heat={l.heat} />,
          sort: l => ({ hot: 3, warm: 2, cold: 1 })[l.heat],
        },
        {
          key: 's',
          header: closed ? 'النتيجة' : 'المرحلة',
          cell: l => <Badge tone={l.stage === 'won' ? 'ok' : l.stage === 'lost' ? 'neutral' : 'plum'}>{STAGE[l.stage]}</Badge>,
          sort: l => OPEN_STAGES.indexOf(l.stage),
        },
        { key: 'm', header: 'متوقع شهرياً', align: 'end', cell: l => money0(l.monthly), sort: l => l.monthly },
        closed
          ? {
              key: 'w',
              header: 'السبب',
              className: '!whitespace-normal min-w-44 text-xs',
              cell: l => l.lostReason ?? 'تم فتح الحساب',
            }
          : { key: 'w', header: 'الخطوة القادمة', className: '!whitespace-normal min-w-44 text-xs', cell: l => l.action || '—' },
        closed
          ? { key: 'd', header: 'أُغلقت', cell: l => fmtDateShort(l.closedAt), sort: l => l.closedAt ?? '' }
          : { key: 'd', header: 'موعدها', cell: l => <NextStep l={l} />, sort: l => l.nextDate ?? '9' },
      ]}
    />
  );
}

function LeadDrawer({
  lead: l,
  onClose,
  setDialog,
  setContact,
}: {
  lead: Lead;
  onClose: () => void;
  setDialog: (x: Dialog) => void;
  setContact: (x: ContactInput) => void;
}) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    open = isOpenLead(l),
    log = db.visits.filter(v => v.leadId === l.id);
  return (
    <Drawer
      open
      onClose={onClose}
      width={520}
      title={l.name}
      sub={`${l.type} · ${l.city} · ${l.id}`}
      footer={
        open ? (
          <>
            <Button
              op="leadLost"
              variant="danger"
              icon={<XCircle className="h-4 w-4" />}
              onClick={() => setDialog({ kind: 'lost', lead: l })}
            >
              لم يكتمل
            </Button>
            <span className="flex-1" />
            <Button
              op="visitAdd"
              icon={<CalendarPlus className="h-4 w-4" />}
              onClick={() => setContact({ mode: 'plan', leadId: l.id })}
            >
              جدولة
            </Button>
            <Button
              op="visitAdd"
              icon={<ClipboardPen className="h-4 w-4" />}
              onClick={() => setContact({ mode: 'log', leadId: l.id })}
            >
              تسجيل متابعة
            </Button>
            <Button
              op="leadConvert"
              variant="primary"
              icon={<UserPlus className="h-4 w-4" />}
              onClick={() => setDialog({ kind: 'open', lead: l })}
            >
              فتح حساب
            </Button>
          </>
        ) : l.customerId ? (
          <Button variant="primary" onClick={() => nav(`/customers/${l.customerId}`)}>
            ملف العميل
          </Button>
        ) : (
          <Button
            op="leadSave"
            onClick={() => act('leadSave', { lead: { ...l, stage: 'contact', closedAt: undefined, lostReason: undefined } })}
          >
            إعادة فتح الفرصة
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {open ? (
          <div className="flex gap-1">
            {OPEN_STAGES.map((s, i) => {
              const on = i <= OPEN_STAGES.indexOf(l.stage);
              return (
                <button
                  key={s}
                  className="flex-1 text-center"
                  aria-pressed={l.stage === s}
                  disabled={!may('leadSave')}
                  onClick={() => l.stage !== s && act('leadSave', { lead: { ...l, stage: s } })}
                >
                  <span className={cn('block h-1.5 rounded-full', on ? 'bg-plum-700' : 'bg-line-2')} />
                  <span className={cn('mt-1.5 block text-2xs', l.stage === s ? 'font-semibold text-plum-800' : 'text-ink-3')}>
                    {STAGE[s]}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className={cn('rounded-xl px-3 py-2 text-sm', l.stage === 'won' ? 'bg-ok-bg text-ok' : 'bg-canvas text-ink-2')}>
            {l.stage === 'won' ? `صار عميلاً في ${fmtDate(l.closedAt)}` : `أُغلقت في ${fmtDate(l.closedAt)}: ${l.lostReason}`}
          </div>
        )}
        {open && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-plum-50/60 px-3 py-2.5 text-sm">
            <span>
              <span className="text-2xs text-ink-3">الخطوة القادمة: </span>
              <b className="font-semibold">{l.action || 'غير محددة'}</b>
            </span>
            <span className="shrink-0 text-xs">
              <NextStep l={l} />
            </span>
          </div>
        )}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <HeatBadge heat={l.heat} />
            <Button
              op="leadSave"
              size="sm"
              icon={<Pencil className="h-3 w-3" />}
              onClick={() => setDialog({ kind: 'edit', lead: l })}
            >
              تعديل
            </Button>
          </div>
          <div className="divide-y divide-line">
            <KV k="المسؤول" v={l.contact || '—'} />
            <KV
              k="الجوال"
              v={
                <span className="flex items-center gap-1">
                  <Phone className="h-3 w-3 text-ink-3" />
                  <span className="num">{l.phone || '—'}</span>
                </span>
              }
            />
            <KV
              k="المكان"
              v={
                <span className="flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-ink-3" />
                  {placeText(l)}
                </span>
              }
            />
            <KV k="متوقع شهرياً" v={`${money0(l.monthly)} ر.س`} />
            <KV k="المندوب" v={repMap(db).get(l.repId)?.name ?? '—'} />
            <KV k="أول تواصل" v={`${fmtDate(l.date)} (${arDays(diffDays(l.closedAt ?? TODAY, l.date))})`} />
          </div>
          {l.note && <div className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">{l.note}</div>}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">عروض الأسعار</span>
            {open && (
              <Button
                op="quoteSave"
                size="sm"
                icon={<FileText className="h-3.5 w-3.5" />}
                onClick={() => setDialog({ kind: 'quote', lead: l })}
              >
                عرض سعر
              </Button>
            )}
          </div>
          <LeadQuotes lead={l} />
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold">سجل التواصل</div>
          <ContactLog visits={log} empty="لا يوجد تواصل مسجل بعد" />
        </div>
      </div>
    </Drawer>
  );
}

function LeadForm({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [l, setL] = useState<Lead>(lead);
  const set = (x: Partial<Lead>) => setL({ ...l, ...x });
  return (
    <Modal
      open
      onClose={onClose}
      width={600}
      title={lead.id ? 'تعديل العميل المحتمل' : 'عميل محتمل جديد'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!l.name.trim() || (!!l.nextDate && !l.action.trim())}
            onClick={async () => {
              const saved = { ...l, name: l.name.trim(), action: l.action.trim(), note: l.note?.trim() || undefined };
              if ((await act('leadSave', { lead: saved })).ok) onClose();
            }}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="اسم المحل أو الشركة" className="col-span-2">
          <Input autoFocus={!lead.id} value={l.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label="النوع">
          <Select value={l.type} onChange={e => set({ type: e.target.value as CustomerType })}>
            {CUSTOMER_TYPES.map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="المندوب">
          <Select value={l.repId} onChange={e => set({ repId: e.target.value })}>
            <option value="">بدون مندوب</option>
            {db.reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="المدينة">
          <Select value={l.city} onChange={e => set({ city: e.target.value })}>
            {[...new Set([...Object.keys(CITIES), l.city])].map(c => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحي">
          <Input value={l.district} onChange={e => set({ district: e.target.value })} />
        </Field>
        <Field label="المسؤول">
          <Input value={l.contact} onChange={e => set({ contact: e.target.value })} />
        </Field>
        <Field label="الجوال">
          <Input
            dir="ltr"
            className="text-right"
            value={l.phone}
            placeholder="05X XXX XXXX"
            onChange={e => set({ phone: normalizeDigits(e.target.value) })}
          />
        </Field>
        <Field label="درجة الاهتمام">
          <Select value={l.heat} onChange={e => set({ heat: e.target.value as LeadHeat })}>
            {(Object.keys(HEAT) as LeadHeat[]).map(k => (
              <option key={k} value={k}>
                {HEAT[k].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="المرحلة">
          <Select value={l.stage} onChange={e => set({ stage: e.target.value as LeadStage })}>
            {OPEN_STAGES.map(k => (
              <option key={k} value={k}>
                {STAGE[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="مشتريات متوقعة شهرياً (ر.س)" className="col-span-2">
          <NumberInput value={l.monthly || ''} onValue={v => set({ monthly: v || 0 })} />
        </Field>
        <Field label="الخطوة القادمة">
          <Input value={l.action} onChange={e => set({ action: e.target.value })} />
        </Field>
        <Field label="موعدها">
          <Input type="date" value={l.nextDate ?? ''} onChange={e => set({ nextDate: e.target.value || undefined })} />
        </Field>
        <Field label="ملاحظات" className="col-span-2">
          <Textarea rows={2} value={l.note ?? ''} onChange={e => set({ note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function LostForm({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const act = useAct(),
    [reason, setReason] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      width={440}
      title="إغلاق الفرصة"
      sub={lead.name}
      footer={
        <>
          <Button onClick={onClose}>رجوع</Button>
          <Button
            variant="danger"
            disabled={!reason.trim()}
            onClick={async () => (await act('leadLost', { id: lead.id, reason: reason.trim() })).ok && onClose()}
          >
            إغلاق
          </Button>
        </>
      }
    >
      <Field label="لماذا لم يكتمل؟">
        <Input autoFocus value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {LOST.map(x => (
          <button
            key={x}
            type="button"
            onClick={() => setReason(x)}
            className="rounded-full border border-line-2 bg-white px-2.5 py-1 text-2xs text-ink-2 hover:bg-plum-50"
          >
            {x}
          </button>
        ))}
      </div>
    </Modal>
  );
}
