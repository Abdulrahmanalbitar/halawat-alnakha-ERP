import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Ban, MessageCircle, Printer } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader, LinkButton } from '../../components/ui';
import { ReasonModal } from '../../components/common';
import { VoucherPaper } from '../../components/print/VoucherPaper';
import { accountMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money } from '../../lib/format';
import { ChequeActions, ChequeBadge } from './Cheque';
import { JLines } from './shared';
import { printPage } from '../../lib/export';

export default function VoucherView() {
  const { id } = useParams(),
    db = useDB(),
    act = useAct(),
    nav = useNavigate();
  const [cancel, setCancel] = useState(false);
  const v = db.vouchers.find(x => x.id === id);
  if (!v) return <NotThere title="السند غير موجود" list="كل السندات" to="/finance/vouchers" />;
  const R = v.kind === 'receipt',
    je = db.journal.find(j => j.id === v.jeId),
    dead = v.status === 'cancelled';
  const text = `${db.company.name}\n${R ? 'سند قبض' : 'سند صرف'} رقم ${v.id}\nالتاريخ: ${fmtDate(v.date)}\n${R ? 'استلمنا من' : 'صرفنا إلى'}: ${v.partyName}\nالمبلغ: ${money(v.amount)} ${v.currency === 'USD' ? 'دولار' : 'ريال'}\nوذلك عن: ${v.memo}`;
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'السندات']}
        title={
          <span className="flex items-center gap-3">
            <IconButton label="رجوع" onClick={() => nav('/finance/vouchers')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{v.id}</span>
            {v.method === 'cheque' ? (
              <ChequeBadge v={v} />
            ) : (
              <Badge tone={dead ? 'bad' : 'ok'} dot>
                {dead ? 'ملغي بقيد عكسي' : 'مرحّل'}
              </Badge>
            )}
          </span>
        }
        actions={
          <>
            <ChequeActions v={v} />
            {!dead && (
              <Button op="cancelVoucher" variant="danger" icon={<Ban className="h-4 w-4" />} onClick={() => setCancel(true)}>
                إلغاء السند
              </Button>
            )}
            <LinkButton
              icon={<MessageCircle className="h-4 w-4" />}
              href={`https://wa.me/?text=${encodeURIComponent(text)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              واتساب
            </LinkButton>
            <Button op="voucher" onClick={() => nav(`/finance/vouchers/new?kind=${v.kind}`)}>
              سند جديد
            </Button>
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <VoucherPaper v={v} />
        <div className="no-print space-y-4">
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
              <JLines db={db} lines={je.lines} />
            </Card>
          )}
          <Card>
            <CardHeader title="سجل السند" />
            <div className="divide-y divide-line text-sm">
              <KV k="أنشأه" v={v.createdBy} />
              <KV k="الوقت" v={<span className="num text-xs">{v.createdAt.replace('T', ' ')}</span>} />
              <KV k="الحساب" v={accountMap(db).get(v.cashAccount)?.name ?? '—'} />
              {dead && <KV k="سبب الإلغاء" v={v.cancelReason} />}
              {je?.reversedBy && <KV k="القيد العكسي" v={<span className="num">{je.reversedBy}</span>} />}
            </div>
          </Card>
        </div>
      </div>
      {cancel && (
        <ReasonModal
          title={`إلغاء ${v.id}`}
          sub="يُنشأ قيد عكسي ويبقى السند في السجل"
          reasons={['خطأ في المبلغ', 'خطأ في اسم الطرف', 'سند مكرر']}
          yes="تأكيد الإلغاء"
          onYes={reason => act('cancelVoucher', { id: v.id, reason })}
          onClose={() => setCancel(false)}
        />
      )}
    </div>
  );
}
