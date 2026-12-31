import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import type { DB, PayMethod, Voucher } from '../../data/types';
import { useDB, useOpens } from '../../data/store';
import { Badge, NotThere } from '../../components/ui';
import { Chat, Fresh } from '../../components/my/doc';
import { Act, Block, Page, Row } from '../../components/my/parts';
import { VoucherPaper } from '../../components/print/VoucherPaper';
import { fmtDate, fmtDateShort } from '../../lib/dates';
import { printPage } from '../../lib/export';
import { money } from '../../lib/format';
import { custBalances, customerMap } from '../../lib/selectors';
import { tafqit } from '../../lib/tafqit';

const HOW: Record<PayMethod, string> = { cash: 'نقداً', mada: 'مدى', cheque: 'شيك', transfer: 'تحويل بنكي' };
/** What the customer gets on his phone: the amount, what it settled and what is left. */
function words(db: DB, v: Voucher) {
  const c = customerMap(db).get(v.partyId),
    left = Math.max(0, custBalances(db).get(v.partyId) ?? 0);
  return [
    `السلام عليكم${c?.contact ? ` ${c.contact}` : ''}،`,
    `استلمنا منكم ${money(v.amount)} ر.س ${v.method === 'cash' ? 'نقداً' : `(${HOW[v.method]})`}.`,
    `سند القبض ${v.id} بتاريخ ${fmtDate(v.date)}.`,
    ...(v.allocations.length ? ['', 'سددت:', ...v.allocations.map(a => `• ${a.docId}: ${money(a.amount)} ر.س`)] : []),
    '',
    left > 0.5 ? `المتبقي عليكم ${money(left)} ر.س.` : 'لا يوجد عليكم أي مبلغ.',
    `شكراً لكم، ${db.company.name}`,
  ].join('\n');
}

/** A receipt that he gave to a customer. */
export default function Receipt() {
  const db = useDB(),
    { id } = useParams(),
    nav = useNavigate(),
    opens = useOpens(),
    fresh = (useLocation().state as { fresh?: boolean } | null)?.fresh,
    v = db.vouchers.find(x => x.id === id && x.kind === 'receipt' && x.partyType === 'customer');
  if (!v)
    return (
      <Page title="سند القبض" parent="/my/numbers">
        <NotThere title="هذا السند غير موجود" list="رجوع إلى أرقامي" to="/my/numbers" />
      </Page>
    );
  const c = customerMap(db).get(v.partyId),
    dead = v.status === 'cancelled',
    left = Math.max(0, custBalances(db).get(v.partyId) ?? 0);
  return (
    <>
      <Page
        title={v.partyName}
        sub={
          <>
            سند القبض <span className="num">{v.id}</span>
          </>
        }
        parent="/my/numbers"
        footer={
          !dead && (
            <div className="no-print flex gap-2">
              <Chat look="main" className="flex-1" phone={c?.phone} text={words(db, v)}>
                أرسل الإيصال
              </Chat>
              <Act look="soft" icon={<Printer className="h-5 w-5" />} onClick={printPage}>
                طباعة
              </Act>
            </div>
          )
        }
      >
        <div className="no-print">
          {fresh && !dead && (
            <Fresh title="تم تسجيل القبض" sub={v.method === 'cash' ? 'المبلغ في عهدتك حتى تسلّمه للصندوق' : undefined} />
          )}
          <Block className="text-center">
            {dead && (
              <Badge tone="bad" className="mb-2 !text-xs">
                أُلغي السند{v.cancelReason && `: ${v.cancelReason}`}
              </Badge>
            )}
            <div className="text-[13px] text-ink-3">استلمنا</div>
            <div className="mt-1 text-[36px] font-semibold tabular-nums leading-[46px] text-ok">{money(v.amount)}</div>
            <div className="text-sm leading-6 text-ink-2">{tafqit(v.amount)}</div>
            <div className="mt-3 border-t border-dashed border-line-2 pt-3 text-[13px] leading-6 text-ink-3">
              {HOW[v.method]}
              {v.chequeNo && (
                <>
                  {' '}
                  رقم <span className="num">{v.chequeNo}</span>
                  {v.chequeBank && `، ${v.chequeBank}`}
                  {v.chequeDue && `، يستحق ${fmtDate(v.chequeDue)}`}
                </>
              )}{' '}
              · {fmtDate(v.date)} <span className="num">{v.createdAt.slice(11, 16)}</span>
            </div>
          </Block>
          {(v.allocations.length > 0 || v.unallocated > 0.005) && (
            <Block flush title="سدد بها" className="mt-3 overflow-hidden">
              <div className="divide-y divide-line">
                {v.allocations.map(a => {
                  const to = `/sales/invoices/${a.docId}`,
                    i = db.invoices.find(x => x.id === a.docId);
                  return (
                    <Row
                      key={a.docId}
                      title={<span className="num">{a.docId}</span>}
                      sub={i && fmtDateShort(i.date)}
                      end={money(a.amount)}
                      onClick={i && opens(to) ? () => nav(to) : undefined}
                    />
                  );
                })}
                {v.unallocated > 0.005 && <Row title="دفعة مقدمة" end={money(v.unallocated)} />}
              </div>
            </Block>
          )}
          <Block flush className="mt-3 overflow-hidden">
            <Row
              title="المتبقي عليه الآن"
              end={<span className={left > 0.5 ? '' : 'text-ok'}>{money(left)}</span>}
              onClick={() => nav(`/my/customers/${v.partyId}`)}
            />
          </Block>
        </div>
      </Page>
      <VoucherPaper v={v} className="hidden print:block" />
    </>
  );
}
