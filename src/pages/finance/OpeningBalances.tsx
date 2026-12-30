import { useState } from 'react';
import { Banknote, Building2, Plus } from 'lucide-react';
import { ACC } from '../../data/engine';
import { useAct, useDB } from '../../data/store';
import { Button, Input, Modal, NumberInput } from '../../components/ui';
import { bankAccounts, nextAccountCode, openingCash } from '../../lib/accounts';
import { accountMap } from '../../lib/selectors';
import { money } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';

/** What is in the cash box and the banks on the first day. It can be opened again to correct a figure or a bank's name. */
export function OpeningBalances({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    before = openingCash(db);
  const [rows, setRows] = useState(() =>
    [ACC.cash as string, ...bankAccounts(db).map(a => a.code)].map(code => ({
      code,
      name: accountMap(db).get(code)!.name,
      amount: (before.get(code) ?? '') as number | '',
      isNew: false,
    })),
  );
  const set = (k: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, i) => (i === k ? { ...r, ...x } : r))),
    used = rows.filter(r => !r.isNew || r.name.trim()),
    total = r2(sumBy(used, r => Number(r.amount || 0)));
  const add = () => {
    const taken = new Set(rows.map(r => r.code));
    let code = nextAccountCode(db, '110');
    while (taken.has(code) || db.accounts.some(a => a.code === code)) code = String(Number(code) + 1);
    setRows([...rows, { code, name: '', amount: '', isNew: true }]);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="أرصدة البداية"
      sub="الموجود في الصندوق والبنوك يوم بدء العمل على النظام"
      width={520}
      footer={
        <>
          <span className="me-auto text-sm text-ink-3">
            المجموع <b className="text-ink tabular-nums">{money(total)}</b> ر.س
          </span>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={rows.some(r => !r.isNew && !r.name.trim())}
            onClick={async () => {
              const r = await act('openBalances', {
                accounts: used
                  .filter(x => x.isNew || x.name !== accountMap(db).get(x.code)!.name)
                  .map(x => ({ code: x.code, name: x.name, parent: '110', isNew: x.isNew })),
                lines: used.map(x => ({ account: x.code, amount: Number(x.amount || 0) })),
              });
              if (r.ok) onClose();
            }}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-2.5">
        {rows.map((r, k) => (
          <div key={r.code} className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-plum-50 text-plum-700">
              {r.code === ACC.cash ? <Banknote className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
            </span>
            <Input
              aria-label="اسم الحساب"
              placeholder="اسم البنك"
              autoFocus={r.isNew}
              className="min-w-0 flex-1"
              value={r.name}
              onChange={e => set(k, { name: e.target.value })}
            />
            <div className="w-36 shrink-0">
              <NumberInput
                signed
                aria-label={`رصيد ${r.name}`}
                autoFocus={!k}
                placeholder="0.00"
                value={r.amount}
                onValue={v => set(k, { amount: v })}
              />
            </div>
          </div>
        ))}
      </div>
      <Button size="sm" variant="ghost" className="mt-3" icon={<Plus className="h-3.5 w-3.5" />} onClick={add}>
        حساب بنكي
      </Button>
    </Modal>
  );
}
