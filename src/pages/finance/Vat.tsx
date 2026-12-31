import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Download, FileCode2, FileSpreadsheet, XCircle } from 'lucide-react';
import { SERVER } from '../../data/remote';
import { useDB } from '../../data/store';
import { ACC, isTaxPaper } from '../../data/engine';
import { Badge, Button, Card, CardHeader, cn, LinkButton, PageHeader, Segmented, Stat } from '../../components/ui';
import { CsvButton, PrintButton } from '../../components/common';
import { Logo } from '../../components/brand';
import { TODAY, addDays, daysFromToday, fmtDate } from '../../lib/dates';
import { sendsPapers, type TaxDoc } from '../../lib/einvoice/paper';
import { compact, money, num } from '../../lib/format';
import { isValidVatNo } from '../../lib/zatca';
import { quarter, vatReturn } from '../../lib/vat';
import { r2 } from '../../lib/num';

const L = ({ n, l, a, v, strong, neg }: { n?: string; l: string; a?: number; v?: number; strong?: boolean; neg?: boolean }) => (
  <div
    className={cn(
      'grid grid-cols-[20px_minmax(0,1fr)_92px_88px] items-center gap-x-1 border-b border-line/70 px-3 py-3 text-xs sm:grid-cols-[40px_minmax(0,1fr)_150px_150px] sm:px-6 sm:text-sm',
      strong && 'bg-canvas/60 font-semibold',
    )}
  >
    <span className="num text-xs text-ink-4">{n}</span>
    <span>{l}</span>
    <span className="text-left tabular-nums" dir="ltr">
      {a === undefined ? '' : money(neg ? -a : a)}
    </span>
    <span className="text-left tabular-nums" dir="ltr">
      {v === undefined ? '' : money(neg ? -v : v)}
    </span>
  </div>
);

export default function Vat() {
  const db = useDB(),
    nav = useNavigate();
  const cur = quarter(TODAY),
    prev = quarter(addDays(cur.from, -1)),
    [k, setK] = useState(cur.key),
    q = k === cur.key ? cur : prev;
  const r = vatReturn(db, q);
  const demo = db.mode === 'demo',
    linked = sendsPapers(db),
    within = (d: TaxDoc) => d.date >= q.from && d.date <= q.to,
    docs = db.invoices.filter(i => !i.opening && within(i)),
    // What the authority has not accepted yet, returns included
    open = [...docs, ...db.creditNotes.filter(within)].filter(d => d.zatca.status === 'pending' || d.zatca.status === 'rejected'),
    sealed =
      !!SERVER && [...docs, ...db.creditNotes.filter(within)].some(d => isTaxPaper(d.zatca) && d.zatca.status !== 'issued');
  const okOut = Math.abs(r.out - r.glOut) < 0.05,
    days = daysFromToday(q.due),
    filed = db.journal.some(j => j.source.ref === 'VAT' && j.date > q.to);
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'ضريبة القيمة المضافة']}
        title={
          <span className="flex items-center gap-3">
            إقرار ضريبة القيمة المضافة
            <Badge tone={filed ? 'ok' : 'gold'} dot>
              {filed ? 'مقدّم ومسدد' : 'مسودة مفتوحة'}
            </Badge>
          </span>
        }
        sub={`${q.label}: من ${fmtDate(q.from)} إلى ${fmtDate(q.to)}`}
        actions={
          <>
            <Segmented
              value={k}
              onChange={setK}
              items={[
                { value: cur.key, label: cur.label },
                { value: prev.key, label: prev.label },
              ]}
            />
            <CsvButton
              name={`إقرار-${q.key}`}
              header={['البند', 'المبلغ', 'الضريبة']}
              rows={() => [
                ['مبيعات B2B', r2(r.b2b[0]), r2(r.b2b[1])],
                ['مبيعات B2C', r2(r.b2c[0]), r2(r.b2c[1])],
                ['مرتجعات', -r2(r.ret[0]), -r2(r.ret[1])],
                ['واردات عبر الجمارك', r2(r.cust[0]), r2(r.cust[1])],
                ['مشتريات محلية', r2(r.loc[0] + r.oth[0]), r2(r.loc[1] + r.oth[1] + r.glOther)],
                ['الصافي', '', r.due],
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card pad={false} className="print-sheet overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <div>
              <div className="font-semibold">نموذج الإقرار</div>
              <div className="text-xs text-ink-3">
                الرقم الضريبي <span className="num">{db.company.vatNo || 'غير مسجل'}</span>
              </div>
            </div>
            <Logo />
          </div>
          <div className="grid grid-cols-[20px_minmax(0,1fr)_92px_88px] gap-x-1 border-b border-line px-3 py-2 text-2xs text-ink-3 sm:grid-cols-[40px_minmax(0,1fr)_150px_150px] sm:px-6">
            <span />
            <span>البند</span>
            <span className="text-left">المبلغ (ر.س)</span>
            <span className="text-left">الضريبة (ر.س)</span>
          </div>
          <L l="ضريبة المبيعات" strong />
          <L n="1" l="مبيعات خاضعة 15% - فواتير ضريبية (B2B)" a={r.b2b[0]} v={r.b2b[1]} />
          <L n="1" l="مبيعات خاضعة 15% - فواتير مبسطة (B2C)" a={r.b2c[0]} v={r.b2c[1]} />
          <L n="1" l="تعديلات: إشعارات دائنة" a={r.ret[0]} v={r.ret[1]} neg />
          <L n="6" l="إجمالي المبيعات" a={r.b2b[0] + r.b2c[0] - r.ret[0]} v={r.out} strong />
          <L l="ضريبة المشتريات" strong />
          <L n="7" l="مشتريات محلية خاضعة 15%" a={r.loc[0] + r.oth[0]} v={r.loc[1] + r.oth[1] + r.glOther} />
          <L n="8" l="واردات دُفعت ضريبتها في الجمارك" a={r.cust[0]} v={r.cust[1]} />
          <L n="11" l="مشتريات غير خاضعة" a={r.exempt} v={0} />
          <L n="12" l="إجمالي المشتريات" a={r.loc[0] + r.oth[0] + r.cust[0] + r.exempt} v={r.glIn} strong />
          <div className="flex items-center justify-between bg-plum-800 px-6 py-4 text-white">
            <span className="font-semibold">{r.due >= 0 ? 'صافي الضريبة المستحقة' : 'رصيد دائن يُرحّل للفترة القادمة'}</span>
            <span className="text-xl font-bold tabular-nums" dir="ltr">
              {money(Math.abs(r.due))}
            </span>
          </div>
        </Card>
        <div className="no-print space-y-4">
          <Card className="grid grid-cols-2 gap-5">
            <Stat label="ضريبة المخرجات" value={compact(r.out)} unit="ر.س" />
            <Stat label="ضريبة المدخلات" value={compact(r.glIn)} unit="ر.س" />
            <Stat
              label="آخر موعد للتقديم"
              value={fmtDate(q.due).split(' ').slice(0, 2).join(' ')}
              hint={filed ? 'تم' : days >= 0 ? `باقي ${arDays(days)}` : 'انتهى'}
            />
            {linked ? (
              <Stat label="حالات زاتكا المعلقة" value={num(open.length)} />
            ) : (
              <Stat label="فواتير الفترة" value={num(docs.length)} />
            )}
          </Card>
          <Card>
            <CardHeader title="المطابقة قبل التقديم" />
            <div className="space-y-3 text-sm">
              {[
                ['الفواتير تطابق حساب ضريبة المخرجات', okOut] as const,
                ...(linked
                  ? [
                      [
                        'كل الفواتير مقبولة في زاتكا',
                        demo ? !docs.some(i => i.zatca.status === 'rejected') : !open.length,
                      ] as const,
                    ]
                  : []),
                demo
                  ? (['بيانات الجمارك مرفقة', true] as const)
                  : (['الرقم الضريبي للشركة مسجل', isValidVatNo(db.company.vatNo)] as const),
              ].map(([t, ok]) => (
                <div key={t} className="flex items-center gap-2">
                  {ok ? <CheckCircle2 className="h-4 w-4 text-ok" /> : <XCircle className="h-4 w-4 text-bad" />}
                  <span>{t}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <Button
                size="sm"
                icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                onClick={() => nav(`/finance/ledger/${ACC.vatOut}`)}
              >
                كشف المخرجات
              </Button>
              <Button size="sm" onClick={() => nav(`/finance/ledger/${ACC.vatIn}`)}>
                كشف المدخلات
              </Button>
            </div>
          </Card>
          {sealed && (
            <Card>
              <CardHeader
                icon={<FileCode2 className="h-4 w-4" />}
                title="ملفات الفواتير الإلكترونية"
                sub="بصيغة XML كما أُرسلت إلى زاتكا"
              />
              <p className="text-xs leading-6 text-ink-3">
                يحفظها السيرفر كلها. نزّل نسخة من فواتير الفترة إذا طلبها المراجع أو المحاسب القانوني.
              </p>
              <LinkButton
                size="sm"
                className="mt-3"
                icon={<Download className="h-3.5 w-3.5" />}
                href={`/api/einvoice/archive?from=${q.from}&to=${q.to}`}
                download
              >
                تنزيل ملفات الفترة
              </LinkButton>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
