import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, MessageCircle, PackagePlus, Printer, Send, Sparkles, Truck, Undo2, Wallet } from 'lucide-react';
import type { POStatus, PurchaseOrder } from '../../data/types';
import { openAdvances } from '../../data/engine';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Drawer, KV, LinkButton } from '../../components/ui';
import { ProductCell, SendText } from '../../components/common';
import { Logo } from '../../components/brand';
import { productMap, supplierMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { aheadPart, orderReady, orderText, orderUsd } from '../../lib/orders';
import { tafqit } from '../../lib/tafqit';
import { printPage } from '../../lib/export';
import { PO_STATUS } from './kinds';

/** One order: its sheet for the factory, and the next step on its way to the warehouse. */
export function OrderDrawer({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    [send, setSend] = useState(false),
    sup = supplierMap(db).get(po.supplierId),
    ready = orderReady(po),
    // The factory's invoice is booked when the truck leaves. Until then, what is paid is an advance.
    waiting = po.status === 'approved' || po.status === 'loading',
    ahead = r2(sumBy(openAdvances(db, po.supplierId), v => v.unallocated)),
    total = orderUsd(po),
    move = (status: POStatus) => act('poStatus', { id: po.id, status }),
    pay = new URLSearchParams({
      kind: 'payment',
      party: po.supplierId,
      cur: po.currency,
      amt: String((!ahead && r2(total * (aheadPart(po.paymentTerms) ?? 0))) || ''),
      memo: `دفعة مقدمة لأمر الشراء ${po.id}`,
      ahead: '1',
    });
  return (
    <>
      <Drawer
        open
        onClose={onClose}
        width={620}
        title={<span className="num">{po.id}</span>}
        sub={sup?.name}
        footer={
          <>
            <Button size="sm" icon={<Printer className="h-3.5 w-3.5" />} onClick={printPage}>
              طباعة
            </Button>
            {['approved', 'loading', 'shipped'].includes(po.status) && (
              <Button size="sm" icon={<MessageCircle className="h-3.5 w-3.5" />} onClick={() => setSend(true)}>
                إرسال للمصنع
              </Button>
            )}
            <div className="flex-1" />
            {po.status === 'draft' && (
              <Button
                op="poStatus"
                size="sm"
                variant="primary"
                icon={<Send className="h-3.5 w-3.5" />}
                onClick={() => move('pending')}
              >
                إرسال للاعتماد
              </Button>
            )}
            {po.status === 'pending' && (
              <>
                <Button op="poStatus" size="sm" variant="danger" onClick={() => move('draft')}>
                  إرجاع
                </Button>
                <Button
                  op="purchasing.approve"
                  size="sm"
                  variant="primary"
                  icon={<Check className="h-3.5 w-3.5" />}
                  onClick={() => move('approved')}
                >
                  اعتماد
                </Button>
              </>
            )}
            {po.status === 'closed' && (
              <Button op="poStatus" size="sm" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => move('draft')}>
                إعادة فتح
              </Button>
            )}
            {ready && (
              <Button
                op="shipmentSave"
                size="sm"
                variant="primary"
                icon={<Truck className="h-3.5 w-3.5" />}
                onClick={() => nav(`/shipments/new?po=${po.id}`)}
              >
                تجهيز شحنة
              </Button>
            )}
            {po.shipmentId && (
              <Button
                op="shipments.view"
                size="sm"
                variant="primary"
                icon={<Truck className="h-3.5 w-3.5" />}
                onClick={() => nav(`/shipments/${po.shipmentId}`)}
              >
                ملف الشحنة
              </Button>
            )}
          </>
        }
      >
        {waiting && (
          <div className="mb-4 rounded-xl bg-canvas p-3">
            <div className="text-xs leading-5 text-ink-2">
              {ready
                ? 'الخطوة التالية: افتح شحنة لهذا الأمر، فتظهر شاحنته في لوحة التحكم بحمولتها وتواريخ صلاحيتها.'
                : `الأمر على الشحنة ${po.shipmentId}، وفاتورة المصنع تُسجَّل عند انطلاقها.`}
              {ahead > 0 && ` للمورد دفعات مقدمة لم تُخصم بعد: ${money(ahead)} ر.س.`}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <LinkButton op="voucher" size="sm" icon={<Wallet className="h-3.5 w-3.5" />} href={`#/finance/vouchers/new?${pay}`}>
                دفعة مقدمة للمورد
              </LinkButton>
              {ready && (
                <>
                  <LinkButton
                    op="stockIn"
                    size="sm"
                    icon={<PackagePlus className="h-3.5 w-3.5" />}
                    href={`#/inventory/receive?po=${po.id}`}
                  >
                    وصلت البضاعة بدون شحنة
                  </LinkButton>
                  <Button op="poStatus" size="sm" variant="ghost" onClick={() => move('closed')}>
                    إغلاق الأمر
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
        <div className="print-sheet print-goods">
          <div className="flex items-start justify-between">
            <Logo />
            <div className="text-left">
              <div className="text-lg font-semibold">أمر شراء</div>
              <div className="num text-xs text-ink-3">Purchase Order {po.id}</div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <Badge tone={PO_STATUS[po.status].tone} dot>
              {PO_STATUS[po.status].label}
            </Badge>
            {po.notes && (
              <span className="flex items-center gap-1 text-xs text-ai">
                <Sparkles className="h-3.5 w-3.5" />
                {po.notes}
              </span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-6">
            <KV k="التاريخ" v={fmtDate(po.date)} />
            <KV k="الوصول المتوقع" v={fmtDate(po.expectedDate)} />
            <KV k="شرط التسليم" v={po.incoterm} />
            <KV k="الدفع" v={po.paymentTerms || '—'} />
            <KV k="سعر الصرف" v={money(po.rate)} />
            <KV k="اعتمده" v={po.approvedBy ?? '—'} />
          </div>
          <table className="mt-4 w-full text-sm">
            <thead className="text-2xs text-ink-3">
              <tr className="border-b border-line">
                <th className="py-2 text-right font-medium">الصنف</th>
                <th className="text-left font-medium">كراتين</th>
                <th className="text-left font-medium">السعر $</th>
                <th className="text-left font-medium">الإجمالي $</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map(l => (
                <tr key={l.productId} className="border-b border-line">
                  <td className="py-2">
                    <ProductCell p={pm.get(l.productId)!} size={28} />
                  </td>
                  <td className="text-left tabular-nums">{num(l.qty)}</td>
                  <td className="text-left tabular-nums">{money(l.priceUsd)}</td>
                  <td className="text-left font-medium tabular-nums">{money(l.qty * l.priceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 rounded-xl bg-canvas p-3">
            <div className="flex justify-between text-base font-semibold">
              <span>الإجمالي</span>
              <span className="tabular-nums">{money(orderUsd(po))} دولار</span>
            </div>
            <div className="mt-1 text-xs text-ink-3">{tafqit(orderUsd(po), 'USD')}</div>
            <div className="mt-1 text-xs text-ink-3">يعادل {money(orderUsd(po) * po.rate)} ر.س</div>
          </div>
        </div>
      </Drawer>
      {send && (
        <SendText
          title="إرسال الأمر للمصنع"
          sub={[sup?.name, sup?.contact].filter(Boolean).join('، ')}
          text={orderText(db, po)}
          onClose={() => setSend(false)}
        />
      )}
    </>
  );
}
