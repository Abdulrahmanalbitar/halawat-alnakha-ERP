import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, RefreshCw, RotateCcw, ShieldCheck, Wallet } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, IconButton, KV, PageHeader } from '../../components/ui';
import { QR } from '../../components/common';
import { LogoMark } from '../../components/brand';
import { PAY_STATE, accountMap, batchMap, customerMap, outstanding, payState, productMap, repMap } from '../../lib/selectors';
import { fmtDate, fmtHijri } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';
import { zatcaQr } from '../../lib/zatca';
import { PAYMENT, ZATCA } from './shared';
import { ReturnModal } from './ReturnModal';
import { printPage } from '../../lib/export';

export default function InvoiceDetail() {
  const { id } = useParams(),
    db = useDB(),
    act = useAct(),
    nav = useNavigate();
  const [ret, setRet] = useState(false);
  const i = db.invoices.find(x => x.id === id);
  if (!i) return <div className="p-10 text-center text-ink-3">الفاتورة غير موجودة</div>;
  const c = customerMap(db).get(i.customerId)!,
    pm = productMap(db),
    bm = batchMap(db),
    am = accountMap(db),
    co = db.company;
  const st = payState(db, i),
    out = outstanding(db).get(i.id) ?? 0,
    je = db.journal.find(j => j.id === i.jeId);
  const paid = db.vouchers.filter(v => v.status === 'posted' && v.allocations.some(a => a.docId === i.id)),
    cns = db.creditNotes.filter(n => n.invoiceId === i.id);
  const std = i.kind === 'standard';
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={
          <span className="flex items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/invoices')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{i.id}</span>
            <Badge tone={PAY_STATE[st].tone}>{PAY_STATE[st].label}</Badge>
            <Badge tone={ZATCA[i.zatca.status].tone} dot>
              زاتكا: {ZATCA[i.zatca.status].label}
            </Badge>
          </span>
        }
        actions={
          <>
            {(i.zatca.status === 'rejected' || i.zatca.status === 'pending') && (
              <Button variant="dark" icon={<RefreshCw className="h-4 w-4" />} onClick={() => act('zatcaResubmit', { id: i.id })}>
                إعادة الإرسال لزاتكا
              </Button>
            )}
            <Button icon={<RotateCcw className="h-4 w-4" />} onClick={() => setRet(true)}>
              مرتجع
            </Button>
            {out > 0.01 && (
              <Button
                icon={<Wallet className="h-4 w-4" />}
                onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}&doc=${i.id}`)}
              >
                سند قبض
              </Button>
            )}
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <Card className="print-sheet !p-4 sm:!p-7">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-plum-800 pb-4">
            <div className="flex items-center gap-3">
              <LogoMark size={52} />
              <div>
                <div className="text-xl font-bold text-plum-800">{co.name}</div>
                <div className="text-2xs text-ink-3">
                  {co.address}، {co.city}
                </div>
                <div className="text-2xs text-ink-3">
                  الرقم الضريبي <span className="num">{co.vatNo}</span> · السجل التجاري <span className="num">{co.crNo}</span>
                </div>
              </div>
            </div>
            <div className="text-left">
              <div className="text-lg font-bold">{std ? 'فاتورة ضريبية' : 'فاتورة ضريبية مبسطة'}</div>
              <div className="text-xs text-ink-3" dir="ltr">
                {std ? 'Tax Invoice' : 'Simplified Tax Invoice'}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div>
              <div className="mb-1 text-2xs font-semibold text-ink-3">العميل / Customer</div>
              <div className="font-semibold">{c.name}</div>
              <div className="text-xs text-ink-3">
                {c.district}، {c.city}
              </div>
              {c.vatNo && (
                <div className="text-xs text-ink-3">
                  الرقم الضريبي <span className="num">{c.vatNo}</span>
                </div>
              )}
            </div>
            <div className="space-y-0.5 text-xs">
              {(
                [
                  ['رقم الفاتورة', <span className="num">{i.id}</span>],
                  [
                    'التاريخ',
                    <>
                      {fmtDate(i.date)} <span className="num">{i.time}</span>
                    </>,
                  ],
                  ['هجري', fmtHijri(i.date)],
                  ['الدفع', PAYMENT[i.payment]],
                  ['الاستحقاق', fmtDate(i.dueDate)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <span className="text-ink-3">{k}</span>
                  <b className="font-medium">{v}</b>
                </div>
              ))}
            </div>
            <QR text={zatcaQr(co.name, co.vatNo, `${i.date}T${i.time}:00`, i.total, i.vat)} size={104} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm max-sm:min-w-[620px]">
              <thead>
                <tr className="bg-plum-800 text-2xs text-white">
                  {['#', 'الصنف', 'الدفعة والانتهاء', 'الكمية', 'السعر', 'الخصم', 'الصافي', 'الضريبة', 'الإجمالي'].map((h, k) => (
                    <th key={h} className={`px-2 py-2 font-medium ${k > 2 ? 'text-left' : 'text-right'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {i.lines.map((l, k) => {
                  const n = l.qty * l.price * (1 - l.discPct / 100),
                    b = bm.get(l.batchId),
                    p = pm.get(l.productId)!;
                  return (
                    <tr key={k} className="border-b border-line">
                      <td className="px-2 py-2 text-ink-4">{k + 1}</td>
                      <td className="px-2">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-2xs text-ink-4" dir="ltr" style={{ textAlign: 'right' }}>
                          {p.nameEn}
                        </div>
                      </td>
                      <td className="px-2 text-xs">
                        <span className="num">{b?.lot}</span>
                        <div className="text-2xs text-ink-3">ينتهي {fmtDate(b?.expiryDate)}</div>
                      </td>
                      <td className="px-2 text-left tabular-nums">{num(l.qty)}</td>
                      <td className="px-2 text-left tabular-nums">{money(l.price)}</td>
                      <td className="px-2 text-left tabular-nums">{l.discPct ? `${l.discPct}%` : '—'}</td>
                      <td className="px-2 text-left tabular-nums">{money(n)}</td>
                      <td className="px-2 text-left tabular-nums">{money(n * 0.15)}</td>
                      <td className="px-2 text-left font-medium tabular-nums">{money(n * 1.15)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-start justify-between gap-x-6 gap-y-3 max-sm:flex-col">
            <div className="max-w-xs text-xs leading-6 text-ink-3">{tafqit(i.total)}</div>
            <div className="w-full text-sm sm:w-72">
              <KV k="المجموع قبل الخصم" v={money(i.subtotal)} />
              {i.discount > 0 && <KV k="الخصم" v={`(${money(i.discount)})`} />}
              <KV k="الخاضع للضريبة" v={money(i.net)} />
              <KV k="ضريبة القيمة المضافة 15%" v={money(i.vat)} />
              <div className="mt-1 flex items-center justify-between rounded-xl bg-plum-800 px-3 py-2.5 text-white">
                <span>الإجمالي شامل الضريبة</span>
                <b className="text-lg tabular-nums">{money(i.total)} ر.س</b>
              </div>
            </div>
          </div>
          <div className="mt-6 border-t border-line pt-3 text-2xs text-ink-4">
            البضاعة المباعة ترد خلال 7 أيام بحالتها الأصلية. تحفظ في مكان جاف بين 18 و 25 درجة مئوية.
          </div>
        </Card>
        <div className="no-print space-y-4">
          <Card>
            <CardHeader icon={<ShieldCheck className="h-4 w-4" />} title="الربط مع زاتكا" sub="محاكاة، بدون ختم تشفيري حقيقي" />
            {i.zatca.error && <div className="mb-2 rounded-xl bg-bad-bg p-2.5 text-xs leading-5 text-bad">{i.zatca.error}</div>}
            <div className="divide-y divide-line text-xs">
              <KV k="النوع" v={std ? 'اعتماد Clearance' : 'إبلاغ Reporting'} />
              <KV k="عداد الفواتير ICV" v={num(i.zatca.icv)} />
              <div className="py-1.5">
                <div className="text-ink-3">المعرّف UUID</div>
                <div className="num truncate text-2xs">{i.zatca.uuid}</div>
              </div>
              <div className="py-1.5">
                <div className="text-ink-3">بصمة الفاتورة</div>
                <div className="num truncate text-2xs">{i.zatca.hash}</div>
              </div>
              <div className="py-1.5">
                <div className="text-ink-3">بصمة الفاتورة السابقة PIH</div>
                <div className="num truncate text-2xs">{i.zatca.pih}</div>
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="التحصيل" sub={out > 0.01 ? `المتبقي ${money(out)} ر.س` : 'لا يوجد متبقٍ'} />
            {i.payment !== 'credit' && <div className="text-sm text-ink-3">دُفعت {PAYMENT[i.payment]} عند البيع</div>}
            {paid.map(v => (
              <button
                key={v.id}
                onClick={() => nav(`/finance/vouchers/${v.id}`)}
                className="flex w-full justify-between border-t border-line py-2 text-sm hover:bg-canvas/60"
              >
                <span className="num">{v.id}</span>
                <span className="text-ink-3">{fmtDate(v.date)}</span>
                <b className="tabular-nums">{money(v.allocations.find(a => a.docId === i.id)!.amount)}</b>
              </button>
            ))}
            {cns.map(n => (
              <button
                key={n.id}
                onClick={() => nav('/sales/returns')}
                className="flex w-full justify-between border-t border-line py-2 text-sm text-info"
              >
                <span className="num">{n.id}</span>
                <span>إشعار دائن</span>
                <b className="tabular-nums">{money(n.total)}</b>
              </button>
            ))}
          </Card>
          {je && (
            <Card>
              <CardHeader
                title="القيد المحاسبي"
                sub={<span className="num">{je.no}</span>}
                actions={
                  <Button size="sm" onClick={() => nav(`/finance/journal?je=${je.id}`)}>
                    فتح
                  </Button>
                }
              />
              <table className="w-full text-xs">
                <tbody>
                  {je.lines.map((l, k) => (
                    <tr key={k} className="border-t border-line">
                      <td className={`py-1.5 ${l.credit ? 'ps-3' : ''}`}>{am.get(l.account)?.name}</td>
                      <td className="text-left tabular-nums">{l.debit ? money(l.debit) : ''}</td>
                      <td className="text-left tabular-nums text-ink-3">{l.credit ? money(l.credit) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <Card>
            <CardHeader title="الربحية" />
            <KV k="التكلفة الواصلة" v={money(i.cost)} />
            <KV k="الربح" v={money(i.net - i.cost)} />
            <KV
              k="الهامش"
              v={
                <Badge tone={(i.net - i.cost) / i.net > 0.15 ? 'ok' : 'warn'}>
                  {(((i.net - i.cost) / i.net) * 100).toFixed(1)}%
                </Badge>
              }
            />
            {i.repId && <KV k="المندوب" v={repMap(db).get(i.repId)?.name} />}
          </Card>
        </div>
      </div>
      {ret && <ReturnModal invoice={i} onClose={() => setRet(false)} />}
    </div>
  );
}
