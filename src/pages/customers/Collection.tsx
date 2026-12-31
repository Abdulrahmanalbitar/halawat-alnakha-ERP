import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Copy, MessageCircle, Phone, PhoneCall, Wallet } from 'lucide-react';
import type { DB } from '../../data/types';
import { useDB, useStore } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  LinkButton,
  Modal,
  PageHeader,
  Stat,
  Tabs,
  Textarea,
  cn,
  PageLink,
} from '../../components/ui';
import { BarChart } from '../../components/charts';
import { CsvButton } from '../../components/common';
import { ContactModal, type ContactInput } from '../../components/visits';
import { dueRows, followUps, type DueRow } from '../../lib/plan';
import { CUSTOMER_STATUS, whatsapp } from '../../lib/customers';
import { collectionsBetween, outstanding, repMap } from '../../lib/selectors';
import { TODAY, addDays, dayName, daysFromToday, diffDays, fmtDate, fmtDateShort, monthKey, relDays } from '../../lib/dates';
import { arCount, arCustomers, arDays, arInvoices } from '../../lib/ar';
import { compact, money, money0, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { copyText } from '../../lib/platform';

/** The text sent to a customer: a friendly reminder before the due date, a firmer one after it. */
function messageFor(db: DB, x: DueRow, late: boolean) {
  const lines = x.invoices
    .map(i => `- ${i.id} بمبلغ ${money(i.left)} ر.س، ${late ? 'استحقت' : 'تستحق'} ${dayName(i.dueDate)} ${fmtDate(i.dueDate)}`)
    .join('\n');
  return [
    `السلام عليكم ${x.c.accountant || x.c.contact || ''}`.trim() + '،',
    late ? 'نود تذكيركم بفواتير تجاوزت موعد السداد:' : 'تذكير ودي بفواتير يقترب موعد سدادها:',
    lines,
    x.invoices.length > 1 ? `الإجمالي: ${money(x.total)} ر.س` : '',
    late ? 'نرجو تزويدنا بموعد السداد، وإن تم التحويل فنرجو إرسال الإشعار. شكراً لتعاونكم.' : 'شكراً لتعاونكم معنا.',
    db.company.name,
  ]
    .filter(Boolean)
    .join('\n');
}

export default function Collection() {
  const db = useDB(),
    nav = useNavigate(),
    rm = repMap(db),
    due = dueRows(db),
    [params, setParams] = useSearchParams(),
    asked = params.get('tab'),
    tab = asked === 'late' || (!asked && !due.soon.length && due.late.length) ? 'late' : 'soon',
    [contact, setContact] = useState<ContactInput | null>(null),
    [msg, setMsg] = useState<DueRow | null>(null);
  const rows = due[tab],
    promises = followUps(db).filter(v => v.goal === 'collect'),
    month = `${monthKey(TODAY)}-01`,
    out = outstanding(db);
  // what is still to come in, week by week, beside what is already late
  const weeks = [0, 1, 2, 3, 4].map(k => {
    const from = addDays(TODAY, k * 7),
      to = addDays(from, 6);
    return {
      label: k ? `أسبوع ${k + 1}` : 'هذا الأسبوع',
      sub: `${fmtDateShort(from)} - ${fmtDateShort(to)}`,
      value: Math.round(
        sumBy(db.invoices, i => ((out.get(i.id) ?? 0) > 0.01 && i.dueDate >= from && i.dueDate <= to ? out.get(i.id)! : 0)),
      ),
    };
  });
  return (
    <div>
      <PageHeader
        crumbs={['العملاء']}
        title="التحصيل والتذكير"
        sub={`تذكير كل عميل قبل الاستحقاق بـ ${arDays(db.plan.remindDays)}، ومتابعة المتأخرين حتى السداد`}
        actions={
          <CsvButton
            name={tab === 'soon' ? 'مستحقات-قريبة' : 'مبالغ-متأخرة'}
            header={['العميل', 'المحاسب', 'الجوال', 'الفاتورة', 'الاستحقاق', 'الأيام', 'المتبقي', 'المندوب']}
            rows={() =>
              rows.flatMap(x =>
                x.invoices.map(i => [
                  x.c.name,
                  x.c.accountant,
                  x.c.accountantPhone ?? x.c.phone,
                  i.id,
                  i.dueDate,
                  daysFromToday(i.dueDate),
                  i.left,
                  rm.get(x.c.repId)?.name,
                ]),
              )
            }
          />
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="grid grid-cols-2 content-center gap-x-5 gap-y-6">
          <Stat
            label={`يستحق خلال ${arDays(db.plan.remindDays)}`}
            value={money0(sumBy(due.soon, x => x.total))}
            unit="ر.س"
            hint={`${arCount(due.soon.length, ['عميل واحد ينتظر', 'عميلان ينتظران', 'عملاء ينتظرون', 'عميلاً ينتظرون'])} التذكير`}
          />
          <Stat
            label="متأخر عن موعده"
            value={<span className={due.late.length ? 'text-bad' : ''}>{money0(sumBy(due.late, x => x.total))}</span>}
            unit="ر.س"
            hint={`عند ${arCustomers(due.late.length, 'of')}`}
          />
          <Stat
            label="وعود بالسداد"
            value={num(promises.length)}
            hint={`${num(promises.filter(v => v.nextDate! <= TODAY).length)} حان موعدها`}
          />
          <Stat label="محصّل هذا الشهر" value={compact(collectionsBetween(db, month, TODAY))} unit="ر.س" />
        </Card>
        <Card>
          <CardHeader title="المتوقع تحصيله" sub="حسب تاريخ استحقاق الفواتير المفتوحة" />
          <BarChart
            height={150}
            data={weeks}
            tip={d => (
              <>
                <b>{d.sub}</b>
                <div>{num(d.value)} ر.س</div>
              </>
            )}
          />
        </Card>
      </div>
      <Tabs
        className="no-print mb-4"
        value={tab}
        onChange={t => setParams({ tab: t }, { replace: true })}
        items={[
          { value: 'soon', label: 'يستحق قريباً', count: due.soon.length },
          { value: 'late', label: 'متأخر', count: due.late.length },
        ]}
      />
      {!rows.length && (
        <Card>
          <Empty
            title={tab === 'soon' ? 'لا توجد فواتير تستحق قريباً' : 'لا توجد مبالغ متأخرة'}
            sub={tab === 'soon' ? 'تظهر هنا قبل الاستحقاق حتى تذكّر العميل' : 'كل العملاء ضمن مدة السداد'}
          />
        </Card>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(x => {
          const recent = x.last && diffDays(TODAY, x.last.date) <= db.plan.remindDays;
          return (
            <Card key={x.c.id} className="flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <button className="min-w-0 text-right" onClick={() => nav(`/customers/${x.c.id}`)}>
                  <div className="truncate text-sm font-semibold hover:text-plum-700">{x.c.name}</div>
                  <div className="truncate text-2xs text-ink-3">
                    {rm.get(x.c.repId)?.name ?? 'بدون مندوب'}
                    {x.c.status === 'hold' && ` · ${CUSTOMER_STATUS.hold.label}`}
                  </div>
                </button>
                <div className="shrink-0 text-left">
                  <div className="text-base font-semibold tabular-nums">{money0(x.total)} ر.س</div>
                  <Badge tone={x.days < 0 ? 'bad' : x.days <= 1 ? 'warn' : 'info'}>
                    {x.days < 0 ? `متأخر ${arDays(-x.days)}` : `يستحق ${relDays(x.days)}`}
                  </Badge>
                </div>
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {x.invoices.slice(0, 3).map(i => (
                  <PageLink
                    key={i.id}
                    to={`/sales/invoices/${i.id}`}
                    className="flex w-full items-center justify-between gap-2 rounded-lg bg-canvas px-2.5 py-1.5"
                    look="hover:bg-plum-50"
                  >
                    <span className="num font-medium">{i.id}</span>
                    <span className="text-ink-3">{fmtDateShort(i.dueDate)}</span>
                    <span className="tabular-nums">{money(i.left)}</span>
                  </PageLink>
                ))}
                {x.invoices.length > 3 && <div className="text-2xs text-ink-3">و {arInvoices(x.invoices.length - 3)} غيرها</div>}
              </div>
              <div className="mt-3 text-xs text-ink-2">
                <span className="flex items-center gap-1.5">
                  <Phone className="h-3 w-3 text-ink-3" />
                  {x.c.accountant ? `المحاسب ${x.c.accountant}` : x.c.contact || 'بدون اسم'}
                  <span className="num text-ink-3">{x.c.accountantPhone || x.c.phone}</span>
                </span>
                <div className={cn('mt-1 text-2xs leading-4', recent ? 'text-ok' : 'text-ink-3')}>
                  {x.last
                    ? `آخر تواصل ${fmtDateShort(x.last.date)}: ${x.last.result ?? 'بدون نتيجة'}`
                    : 'لم يُسجل تواصل بخصوص السداد'}
                </div>
              </div>
              <div className="no-print mt-auto flex flex-wrap gap-1.5 pt-3">
                <Button size="sm" icon={<MessageCircle className="h-3.5 w-3.5" />} onClick={() => setMsg(x)}>
                  رسالة
                </Button>
                <Button
                  op="visitAdd"
                  size="sm"
                  icon={<PhoneCall className="h-3.5 w-3.5" />}
                  onClick={() => setContact({ mode: 'log', customerId: x.c.id, goal: 'collect', kind: 'call' })}
                >
                  سجل اتصالاً
                </Button>
                <span className="flex-1" />
                <Button
                  op="voucher"
                  size="sm"
                  variant="primary"
                  icon={<Wallet className="h-3.5 w-3.5" />}
                  onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${x.c.id}`)}
                >
                  سند قبض
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
      {contact && <ContactModal {...contact} onClose={() => setContact(null)} />}
      {msg && (
        <MessageModal
          x={msg}
          late={tab === 'late'}
          onClose={() => setMsg(null)}
          onLog={() => {
            setMsg(null);
            setContact({ mode: 'log', customerId: msg.c.id, goal: 'collect', kind: 'whatsapp' });
          }}
        />
      )}
    </div>
  );
}

function MessageModal({ x, late, onClose, onLog }: { x: DueRow; late: boolean; onClose: () => void; onLog: () => void }) {
  const db = useDB(),
    toast = useStore(s => s.toast),
    [text, setText] = useState(() => messageFor(db, x, late)),
    [copied, setCopied] = useState(false),
    link = whatsapp(x.c.accountantPhone || x.c.phone, text);
  return (
    <Modal
      open
      onClose={onClose}
      width={480}
      title="رسالة تذكير"
      sub={x.c.name}
      footer={
        <>
          <Button op="visitAdd" onClick={onLog}>
            سجل أنها أُرسلت
          </Button>
          <span className="flex-1" />
          {link && (
            <LinkButton href={link} target="_blank" rel="noreferrer" icon={<MessageCircle className="h-4 w-4" />}>
              فتح واتساب
            </LinkButton>
          )}
          <Button
            variant="primary"
            icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            onClick={async () => {
              if (await copyText(text)) setCopied(true);
              else toast('المتصفح منع النسخ، حدد النص وانسخه يدوياً', 'bad');
            }}
          >
            {copied ? 'تم النسخ' : 'نسخ الرسالة'}
          </Button>
        </>
      }
    >
      <Textarea rows={10} className="leading-7" value={text} onChange={e => (setText(e.target.value), setCopied(false))} />
    </Modal>
  );
}
