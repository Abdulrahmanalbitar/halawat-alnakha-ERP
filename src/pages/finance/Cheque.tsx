import { useState } from 'react';
import { CheckCheck, Undo2 } from 'lucide-react';
import type { Voucher } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Field, Modal, Select, type Tone } from '../../components/ui';
import { bankAccounts } from '../../lib/accounts';
import { money } from '../../lib/format';

/** Where a cheque stands. One that the company wrote leaves its bank account with the voucher, so there is nothing to collect. */
const chequeState = (v: Voucher): [string, Tone] =>
  v.chequeStatus === 'bounced'
    ? ['مرتجع', 'bad']
    : v.status !== 'posted'
      ? ['ملغي', 'bad']
      : v.kind === 'payment'
        ? ['صادر', 'neutral']
        : v.chequeStatus === 'cleared'
          ? ['محصّل', 'ok']
          : ['تحت التحصيل', 'gold'];
export function ChequeBadge({ v }: { v: Voucher }) {
  const [label, tone] = chequeState(v);
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
}

/** What can happen to a cheque from a customer: the bank pays it, or sends it back. */
export function ChequeActions({ v, size }: { v: Voucher; size?: 'sm' }) {
  const db = useDB(),
    act = useAct(),
    banks = bankAccounts(db);
  const [ask, setAsk] = useState<'clear' | 'bounce' | null>(null),
    [bank, setBank] = useState(banks[0]?.code);
  if (v.kind !== 'receipt' || v.status !== 'posted' || !v.chequeStatus) return null;
  const clear = async () => (await act('clearCheque', { id: v.id, bank })).ok && setAsk(null);
  return (
    // The windows sit inside a table row that opens the voucher when it is pressed
    <span className="inline-flex gap-2" onClick={e => e.stopPropagation()}>
      {v.chequeStatus === 'collecting' && (
        <Button
          op="clearCheque"
          size={size}
          variant="soft"
          icon={<CheckCheck className="h-4 w-4" />}
          onClick={() => (banks.length > 1 ? setAsk('clear') : clear())}
        >
          تم التحصيل
        </Button>
      )}
      <Button op="cancelVoucher" size={size} icon={<Undo2 className="h-4 w-4" />} onClick={() => setAsk('bounce')}>
        رجع من البنك
      </Button>
      {ask && (
        <Modal
          open
          onClose={() => setAsk(null)}
          width={420}
          title={ask === 'clear' ? 'تحصيل الشيك' : 'شيك مرتجع'}
          sub={
            <>
              الشيك <span className="num">{v.chequeNo}</span> من {v.partyName} بمبلغ {money(v.amountSar)} ر.س
            </>
          }
          footer={
            <>
              <Button onClick={() => setAsk(null)}>إلغاء</Button>
              {ask === 'clear' ? (
                <Button variant="primary" onClick={clear}>
                  تأكيد التحصيل
                </Button>
              ) : (
                <Button
                  variant="danger"
                  onClick={async () =>
                    (await act('cancelVoucher', { id: v.id, reason: 'شيك مرتجع', bounced: true })).ok && setAsk(null)
                  }
                >
                  تسجيل الارتجاع
                </Button>
              )}
            </>
          }
        >
          {ask === 'clear' ? (
            <Field label="دخل في حساب">
              <Select value={bank} onChange={e => setBank(e.target.value)}>
                {banks.map(b => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <p className="text-sm leading-6 text-ink-2">
              يعود المبلغ على {v.partyName}، وتُفتح الفواتير التي سددها هذا الشيك، ويُكتب القيد العكسي وحده. يبقى السند في السجل
              وعليه «شيك مرتجع».
            </p>
          )}
        </Modal>
      )}
    </span>
  );
}
