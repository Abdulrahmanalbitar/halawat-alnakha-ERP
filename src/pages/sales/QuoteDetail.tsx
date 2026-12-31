import { useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, MessageCircle, Pencil, Printer, ShoppingBag, UserPlus, XCircle } from 'lucide-react';
import type { Quote } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader, PageLink } from '../../components/ui';
import { ReasonModal, SendText } from '../../components/common';
import { OrderEditor } from '../../components/orders/OrderEditor';
import { SalesPaper } from '../../components/orders/papers';
import { CoverHint } from '../../components/orders/parts';
import { special } from '../../lib/access';
import { PRICE_LIST, priceFor, shelfRule } from '../../lib/customers';
import { TODAY, daysFromToday, fmtDate, relDays } from '../../lib/dates';
import { printPage } from '../../lib/export';
import { money, money0 } from '../../lib/format';
import { QUOTE_STATE, coverFor, partyOf, quoteMessage, quoteState, termsFor } from '../../lib/salesOrders';
import { custBalances, productMap, repMap } from '../../lib/selectors';
import { isOpenLead } from '../../lib/plan';
import { CustomerForm } from '../customers/CustomerForm';

export default function QuoteDetail() {
  const { id } = useParams(),
    q = useDB().quotes.find(x => x.id === id);
  if (!q)
    return (
      <NotThere
        title="عرض السعر غير موجود"
        sub="تأكد من الرقم أو ابحث عنه في القائمة"
        list="كل العروض"
        to="/sales/orders?tab=quotes"
      />
    );
  return <Offer key={q.id} q={q} />;
}

type Dialog = 'edit' | 'order' | 'close' | 'account';
function Offer({ q }: { q: Quote }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    may = useMay(),
    [sp, setSp] = useSearchParams(),
    [dialog, setDialog] = useState<Dialog>();
  const party = partyOf(db, q),
    terms = termsFor(party),
    state = quoteState(db, q),
    rep = repMap(db).get(q.repId ?? '')?.name,
    pm = productMap(db),
    low = special(db, q),
    going = q.status === 'draft' || q.status === 'sent',
    // A lead who has an account by now gets his order, and no second quote under his old name
    editable = going && (!q.leadId || (party?.lead ? isOpenLead(party.lead) : false)),
    close = () => setDialog(undefined),
    send = () => setSp({ send: '1' }, { replace: true });
  /** Our word counts from the moment the customer has it. */
  const release = async () => {
    const { id, customerId, leadId, repId, lines, validTo, note } = q;
    if ((await act('quoteSave', { quote: { id, customerId, leadId, repId, lines, validTo, note }, send: true })).ok) send();
  };
  const order = () => setDialog(party?.customer ? 'order' : 'account');
  const text: Record<typeof state, ReactNode> = {
      draft: 'مسودة لم تُرسل بعد. بعد الإرسال يثبت السعر للعميل حتى آخر يوم في العرض.',
      approval: may('sales.approve')
        ? 'فيه سعر أقل من قائمة هذا العميل. راجعه ثم وافق عليه أو عدّله.'
        : 'فيه سعر أقل من قائمة هذا العميل، فينتظر موافقة من يعتمد الأسعار قبل إرساله.',
      sent: 'العرض عند العميل. إذا وافق حوّله لطلب، وإذا رفض سجّل السبب ليظهر في التقارير.',
      expired: 'انتهت مدة العرض. جدّد تاريخه إذا كان العميل ما زال مهتماً.',
      accepted: 'وافق العميل وصار العرض طلباً.',
      refused: q.reason ?? 'لم يتم.',
    },
    days = daysFromToday(q.validTo);
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'عروض الأسعار']}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/orders?tab=quotes')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{q.id}</span>
            <Badge tone={QUOTE_STATE[state].tone} dot>
              {QUOTE_STATE[state].label}
            </Badge>
          </span>
        }
        actions={
          <>
            {going && (
              <Button op="quoteClose" variant="danger" icon={<XCircle className="h-4 w-4" />} onClick={() => setDialog('close')}>
                لم يتم
              </Button>
            )}
            {editable && (
              <Button op="quoteSave" icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>
                تعديل
              </Button>
            )}
            {q.status === 'sent' && state !== 'expired' && (
              <Button icon={<MessageCircle className="h-4 w-4" />} onClick={send}>
                واتساب
              </Button>
            )}
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="no-print space-y-4 xl:order-last">
          <Card className={going ? 'border-plum-200 bg-plum-50/40' : ''}>
            <div className="text-2xs font-semibold text-plum-700">{going ? 'الخطوة التالية' : QUOTE_STATE[state].label}</div>
            <div className="mt-1 text-sm leading-6">{text[state]}</div>
            {state === 'sent' && days <= 3 && (
              <div className="mt-1 text-xs font-medium text-warn">آخر يوم فيه {relDays(days)}. تواصل مع العميل قبل أن ينتهي.</div>
            )}
            <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
              {(state === 'draft' || (state === 'approval' && may('sales.approve'))) && editable && (
                <Button op="quoteSave" variant="primary" icon={<Check className="h-4 w-4" />} onClick={release}>
                  {state === 'approval' ? 'موافقة وإرسال' : 'إرسال للعميل'}
                </Button>
              )}
              {state === 'sent' && (
                <Button
                  op={party?.customer ? 'orderSave' : ['orderSave', 'leadConvert']}
                  variant="primary"
                  icon={party?.customer ? <ShoppingBag className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                  onClick={order}
                >
                  {party?.customer ? 'تحويل لطلب' : 'فتح حساب ثم طلب'}
                </Button>
              )}
              {state === 'expired' && editable && (
                <Button op="quoteSave" variant="primary" icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>
                  تجديد العرض
                </Button>
              )}
              {q.orderId && (
                <Button variant="primary" onClick={() => nav(`/sales/orders/${q.orderId}`)}>
                  فتح الطلب <span className="num">{q.orderId}</span>
                </Button>
              )}
            </div>
          </Card>
          {low.length > 0 && going && (
            <Card>
              <CardHeader title="أسعار خاصة" sub={`مقارنة بقائمة ${PRICE_LIST[terms?.priceList ?? 'wholesale']}`} />
              <div className="divide-y divide-line">
                {low.map(l => {
                  const list = priceFor(pm.get(l.productId), terms),
                    paid = l.price * (1 - (l.discPct ?? 0) / 100);
                  return (
                    <div key={l.productId} className="py-2 text-xs">
                      <div className="font-medium">{pm.get(l.productId)?.name}</div>
                      <div className="mt-0.5 flex justify-between text-ink-3">
                        <span>
                          القائمة {money(list)}، والعرض <b className="text-ink">{money(paid)}</b>
                        </span>
                        <Badge tone="warn">أقل {((1 - paid / list) * 100).toFixed(1)}%</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          {party && (
            <Card>
              <CardHeader
                title={
                  <PageLink to={party.to} look="hover:underline">
                    {party.name}
                  </PageLink>
                }
                sub={party.lead ? 'عميل محتمل، لم يُفتح له حساب بعد' : party.place}
              />
              <div className="divide-y divide-line">
                {party.contact && <KV k="المسؤول" v={party.contact} />}
                {party.phone && <KV k="الجوال" v={<span className="num">{party.phone}</span>} />}
                {party.lead && party.lead.monthly > 0 && <KV k="متوقع شهرياً" v={`${money0(party.lead.monthly)} ر.س`} />}
                {party.customer && <KV k="عليه الآن" v={`${money(custBalances(db).get(party.id) ?? 0)} ر.س`} />}
                {!!terms?.minShelfPct && <KV k="شرط الصلاحية" v={shelfRule(terms.minShelfPct)} />}
              </div>
            </Card>
          )}
        </div>
        <div className="min-w-0">
          <SalesPaper
            title="عرض سعر"
            en="Quotation"
            party={party}
            lines={q.lines}
            note={q.note}
            facts={[
              ['رقم العرض', <span className="num">{q.id}</span>],
              ['التاريخ', fmtDate(q.date)],
              ['صالح حتى', fmtDate(q.validTo)],
              ['المندوب', rep],
            ]}
            small="الأسعار للكرتونة بالريال السعودي، والتسليم حسب توفر الكمية عند تأكيد الطلب. هذا عرض سعر وليس فاتورة ضريبية."
            sign={['عن الشركة', 'موافقة العميل: الاسم والتوقيع', 'التاريخ']}
            hint={
              going
                ? l => <CoverHint cover={coverFor(db, { productId: l.productId, qty: l.qty, day: TODAY, terms })} day="9" />
                : undefined
            }
          />
        </div>
      </div>
      {dialog === 'edit' && <OrderEditor kind="quote" quote={q} onClose={close} />}
      {dialog === 'order' && <OrderEditor kind="order" quote={q} onClose={close} />}
      {dialog === 'account' && party?.lead && (
        // With the account open, the order is the next thing
        <CustomerForm lead={party.lead} onClose={close} onSaved={() => setDialog('order')} />
      )}
      {dialog === 'close' && (
        <ReasonModal
          title={`إغلاق عرض السعر ${q.id}؟`}
          sub="السبب يظهر في تقارير المبيعات، فاختر الأقرب للحقيقة"
          reasons={['السعر أعلى من غيرنا', 'لا يحتاج البضاعة الآن', 'لم يرد على العرض', 'الصنف غير متوفر', 'شروط الدفع']}
          yes="إغلاق العرض"
          onYes={reason => void act('quoteClose', { id: q.id, reason })}
          onClose={close}
        />
      )}
      {sp.get('send') && q.status === 'sent' && (
        <SendText
          title="إرسال العرض للعميل"
          sub={party?.name}
          phone={party?.phone}
          text={quoteMessage(db, q)}
          onClose={() => setSp({}, { replace: true })}
        />
      )}
    </div>
  );
}
