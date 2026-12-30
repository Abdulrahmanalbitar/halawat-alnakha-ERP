import { useState } from 'react';
import { Plus, Receipt, Trash2 } from 'lucide-react';
import type { CostLine, Shipment } from '../../data/types';
import { ACC, VAT, landedCost } from '../../data/engine';
import { useAct, useDB, useMay } from '../../data/store';
import { Button, Field, IconButton, Input, Modal, NumberInput, Segmented, Select } from '../../components/ui';
import { bankAccounts } from '../../lib/accounts';
import { TODAY, addDays } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { r2 } from '../../lib/num';
import { accountMap, balances } from '../../lib/selectors';
import { costProblems, costRow, costTotal, importVat, nextCost, toCost, type CostForm, type CostRow } from '../../lib/shipCost';
import { BASIS, COSTS, usualParty } from '../../lib/shipments';
import { SupplierPick } from '../purchasing/SupplierPick';

/** Writes in the invoice of a carrier or a clearing agent, with every cost on it. */
export function CostDialog({ s, cost, onClose }: { s: Shipment; cost?: string; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    pays = useMay()('finance.create'),
    bal = balances(db),
    [f, setF] = useState<CostForm>(() => {
      const key = cost ?? nextCost(s);
      return {
        partyId: usualParty(db, key),
        ref: '',
        date: TODAY,
        dueDate: addDays(TODAY, 30),
        currency: 'SAR',
        rate: db.company.usdRate,
        rows: [costRow(key)],
        account: '',
        payRef: '',
      };
    });
  const set = (x: Partial<CostForm>) => setF({ ...f, ...x }),
    row = (id: number, x: Partial<CostRow>) => set({ rows: f.rows.map(r => (r.id === id ? { ...r, ...x } : r)) }),
    no = costProblems(f, a => bal.get(a) ?? 0),
    total = costTotal(f),
    accounts = [...bankAccounts(db).map(a => a.code), ACC.cash as string],
    unit = f.currency === 'USD' ? 'دولار' : 'ر.س',
    fifteen = (r: CostRow) => {
      const own = r2(Number(r.amount) * VAT),
        { goodsSar } = landedCost(db, s);
      return COSTS[r.key].vat === 'import' && f.currency === 'SAR' ? importVat(s, goodsSar, Number(r.amount)) : own;
    };
  const pick = (r: CostRow, key: string) => {
    const x = costRow(key);
    set({
      rows: f.rows.map(y => (y.id === r.id ? { ...x, id: r.id, amount: r.amount } : y)),
      partyId: f.partyId || usualParty(db, key),
    });
  };
  const save = async () => {
    if ((await act('shipmentCost', toCost(s, f, f.account === ACC.cash ? 'cash' : 'transfer'))).ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={700}
      title="مصروف على الشحنة"
      sub={`${s.id}، يُوزَّع على الأصناف ويدخل في تكلفة الكرتونة`}
      footer={
        <>
          <div className="me-auto text-sm">
            الإجمالي <b className="tabular-nums">{money(total)}</b> ر.س
            {no.length > 0 && total > 0 && <div className="text-2xs text-warn">{no[0]}</div>}
          </div>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" icon={<Receipt className="h-4 w-4" />} disabled={no.length > 0} onClick={save}>
            تسجيل
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="صاحب الفاتورة" className="col-span-2">
          <SupplierPick
            kind={COSTS[f.rows[0].key].kind}
            from={x => x.kind !== 'goods'}
            empty="اختر الناقل أو المخلص..."
            add="جهة جديدة"
            value={f.partyId}
            onChange={partyId => set({ partyId })}
          />
        </Field>
        <Field label="رقم الفاتورة أو البيان" className="col-span-2">
          <Input dir="ltr" className="text-right" value={f.ref} onChange={e => set({ ref: e.target.value })} />
        </Field>
        <Field label="تاريخها">
          <Input type="date" max={TODAY} value={f.date} onChange={e => e.target.value && set({ date: e.target.value })} />
        </Field>
        {pays && (
          <Field label="الدفع">
            <Segmented
              value={f.account ? 'now' : 'later'}
              onChange={v => set({ account: v === 'now' ? (accounts.find(a => (bal.get(a) ?? 0) >= total) ?? accounts[0]) : '' })}
              items={[
                { value: 'later', label: 'آجل' },
                { value: 'now', label: 'دُفعت' },
              ]}
            />
          </Field>
        )}
        <Field label="العملة">
          <Segmented
            value={f.currency}
            onChange={currency => set({ currency })}
            items={[
              { value: 'SAR', label: 'ريال' },
              { value: 'USD', label: 'دولار' },
            ]}
          />
        </Field>
        {f.currency === 'USD' ? (
          <Field label="سعر الدولار">
            <NumberInput value={f.rate} onValue={rate => set({ rate })} />
          </Field>
        ) : (
          !f.account && (
            <Field label="تستحق في">
              <Input
                type="date"
                min={f.date}
                value={f.dueDate}
                onChange={e => e.target.value && set({ dueDate: e.target.value })}
              />
            </Field>
          )
        )}
        {f.currency === 'USD' && !f.account && (
          <Field label="تستحق في">
            <Input
              type="date"
              min={f.date}
              value={f.dueDate}
              onChange={e => e.target.value && set({ dueDate: e.target.value })}
            />
          </Field>
        )}
        {f.account && (
          <>
            <Field label="دُفعت من" className="col-span-2">
              <Select value={f.account} onChange={e => set({ account: e.target.value })}>
                {accounts.map(a => (
                  <option key={a} value={a}>
                    {accountMap(db).get(a)!.name} ({money0(bal.get(a) ?? 0)})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="رقم الحوالة أو الإيصال" className="col-span-2">
              <Input dir="ltr" className="text-right" value={f.payRef} onChange={e => set({ payRef: e.target.value })} />
            </Field>
          </>
        )}
      </div>
      <div className="mt-4 space-y-2">
        {f.rows.map(r => {
          const duty = COSTS[r.key].vat === 'import';
          return (
            <div key={r.id} className="rounded-xl bg-canvas p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.5fr)_1fr_1.35fr_32px] sm:items-start">
                <Field label="البند" className="col-span-2 sm:col-span-1">
                  <Select value={r.key} onChange={e => pick(r, e.target.value)}>
                    {Object.entries(COSTS).map(([k, c]) => (
                      <option key={k} value={k}>
                        {c.label}
                        {s.costs.some(x => x.key === k) ? ' (مسجل)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={`المبلغ قبل الضريبة (${unit})`}>
                  <NumberInput value={r.amount} onValue={amount => row(r.id, { amount })} />
                </Field>
                <Field label={duty ? 'ضريبة الاستيراد في البيان' : 'ضريبة القيمة المضافة'}>
                  <div className="flex gap-1.5">
                    <NumberInput placeholder="بدون" value={r.vat} onValue={vat => row(r.id, { vat })} />
                    <Button
                      type="button"
                      className="!h-9 shrink-0"
                      disabled={!duty && !Number(r.amount)}
                      onClick={() => row(r.id, { vat: fifteen(r) })}
                    >
                      {duty ? 'تقدير' : '15%'}
                    </Button>
                  </div>
                </Field>
                <IconButton
                  type="button"
                  label="حذف البند"
                  className="justify-self-end text-bad disabled:opacity-30 sm:mt-6"
                  disabled={f.rows.length === 1}
                  onClick={() => set({ rows: f.rows.filter(x => x !== r) })}
                >
                  <Trash2 className="h-4 w-4" />
                </IconButton>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {r.key === 'other' && (
                  <Field label="اسم المصروف">
                    <Input placeholder="مثل: غرامة تأخير" value={r.label} onChange={e => row(r.id, { label: e.target.value })} />
                  </Field>
                )}
                <Field label="توزيعه على الأصناف">
                  <Select value={r.basis} onChange={e => row(r.id, { basis: e.target.value as CostLine['basis'] })}>
                    {(['value', 'weight', 'carton'] as const).map(b => (
                      <option key={b} value={b}>
                        {BASIS[b]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              {duty && (
                <p className="mt-2 text-2xs leading-5 text-ink-3">
                  خذ الرسوم والضريبة من البيان الجمركي. نسبة الرسوم يحددها رمز كل صنف، والضريبة 15% من قيمة البضاعة ونقلها
                  وتأمينها ورسومها، وهي تُسترد في الإقرار الضريبي ولا تزيد تكلفة البضاعة.
                </p>
              )}
            </div>
          );
        })}
      </div>
      <Button
        className="mt-3"
        icon={<Plus className="h-4 w-4" />}
        onClick={() =>
          set({ rows: [...f.rows, costRow(Object.keys(COSTS).find(k => !f.rows.some(r => r.key === k)) ?? 'other')] })
        }
      >
        بند آخر على نفس الفاتورة
      </Button>
      {s.status === 'delivered' && (
        <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">
          الشحنة مستلمة. يُضاف هذا المصروف إلى تكلفة ما بقي منها في المستودع، وحصة ما بيع منها تذهب إلى تكلفة المبيعات.
        </p>
      )}
    </Modal>
  );
}
