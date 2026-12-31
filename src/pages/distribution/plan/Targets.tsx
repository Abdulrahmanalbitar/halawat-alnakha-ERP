import { useState } from 'react';
import { Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import type { Rep, SalesPlan } from '../../../data/types';
import { useAct, useDB } from '../../../data/store';
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  DataTable,
  Empty,
  Field,
  Input,
  Modal,
  NumberInput,
  Select,
} from '../../../components/ui';
import { CsvButton } from '../../../components/common';
import { dayTarget } from '../../../lib/plan';
import { blankRep, monogram } from '../../../lib/reps';
import { addDays, dayName } from '../../../lib/dates';
import { money0, num } from '../../../lib/format';
import { sumBy } from '../../../lib/num';

const BASE = { sales: 'المبيعات قبل الضريبة', collected: 'المبالغ المحصّلة' } as const;
/** Any Sunday, to name the days of the week from their number. */
const SUNDAY = '2026-01-04';

export function Targets() {
  const db = useDB(),
    [edit, setEdit] = useState<Rep | null>(null),
    [rules, setRules] = useState(false);
  const total = sumBy(db.reps, r => r.target),
    p = db.plan;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="قواعد الخطة"
          sub="تُطبق على كل المناديب وعلى التقارير"
          actions={
            <Button
              op="planRules"
              size="sm"
              className="no-print"
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              onClick={() => setRules(true)}
            >
              تعديل
            </Button>
          }
        />
        <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-3 xl:grid-cols-6">
          {(
            [
              // A rep sees neither the company's goal nor the targets of the others
              ...(Number.isNaN(p.goal)
                ? []
                : [
                    ['الهدف العام شهرياً', `${money0(p.goal)} ر.س`],
                    ['مجموع أهداف المناديب', `${money0(total)} ر.س`],
                  ]),
              ['أيام العمل في الشهر', num(p.workDays)],
              ['العمولة على', BASE[p.commissionBase]],
              ['يوم المراجعة', dayName(addDays(SUNDAY, p.reviewDay))],
              ['التذكير قبل الاستحقاق', `${num(p.remindDays)} أيام`],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <div className="text-2xs text-ink-3">{k}</div>
              <div className="mt-0.5 font-semibold">{v}</div>
            </div>
          ))}
        </div>
        {p.goal > total && total > 0 && (
          <div className="mt-3 rounded-xl bg-warn-bg px-3 py-2 text-xs text-warn">
            مجموع أهداف المناديب أقل من الهدف العام بـ {money0(p.goal - total)} ر.س
          </div>
        )}
      </Card>
      <DataTable
        rows={db.reps}
        rowKey={r => r.id}
        pageSize={40}
        toolbar={
          <>
            <CsvButton
              name="توزيع-الأهداف"
              header={[
                'المندوب',
                'القطاع',
                'الهدف الشهري',
                'الأسبوعي',
                'اليومي',
                'زيارات أسبوعياً',
                'زيارات شهرياً',
                'حسابات جديدة',
                'العمولة %',
                'العمولة عند تحقيق الهدف',
              ]}
              rows={() =>
                db.reps.map(r => [
                  r.name,
                  r.sector,
                  r.target,
                  r.target / 4,
                  Math.round(dayTarget(db, r)),
                  r.weeklyVisits,
                  r.weeklyVisits * 4,
                  r.newAccounts,
                  r.commissionPct,
                  (r.target * r.commissionPct) / 100,
                ])
              }
            />
            <Button
              op="repSave"
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setEdit(blankRep(db.reps.length))}
            >
              مندوب
            </Button>
          </>
        }
        empty={<Empty title="لا يوجد مناديب بعد" sub="أضف أول مندوب وحدد قطاعه وهدفه الشهري" />}
        columns={[
          {
            key: 'n',
            header: 'المندوب والقطاع',
            cell: r => (
              <div className="flex items-center gap-2.5">
                <Avatar text={r.avatar} color={r.color} size={32} />
                <div>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-2xs text-ink-3">{r.sector}</div>
                </div>
              </div>
            ),
          },
          {
            key: 't',
            header: 'الشهري',
            align: 'end',
            cell: r => <b className="font-semibold">{money0(r.target)}</b>,
            sort: r => r.target,
          },
          { key: 'w', header: 'الأسبوعي', align: 'end', cell: r => money0(r.target / 4) },
          { key: 'd', header: 'اليومي', align: 'end', cell: r => money0(dayTarget(db, r)) },
          { key: 'v', header: 'زيارات أسبوعياً', align: 'end', cell: r => num(r.weeklyVisits), sort: r => r.weeklyVisits },
          { key: 'm', header: 'زيارات شهرياً', align: 'end', cell: r => num(r.weeklyVisits * 4) },
          { key: 'a', header: 'حسابات جديدة', align: 'end', cell: r => num(r.newAccounts), sort: r => r.newAccounts },
          { key: 'c', header: 'العمولة', align: 'end', cell: r => `${r.commissionPct}%` },
          { key: 'x', header: 'عمولة الهدف الكامل', align: 'end', cell: r => money0((r.target * r.commissionPct) / 100) },
          {
            key: 'e',
            header: '',
            className: 'no-print',
            cell: r => (
              <Button op="repSave" size="sm" icon={<Pencil className="h-3 w-3" />} onClick={() => setEdit(r)}>
                تعديل
              </Button>
            ),
          },
        ]}
        footer={
          db.reps.length > 1 ? (
            <tfoot className="border-t border-line bg-canvas/60 text-sm font-semibold">
              <tr>
                <td className="px-3 py-2.5">الإجمالي</td>
                {[
                  money0(total),
                  money0(total / 4),
                  money0(total / p.workDays),
                  num(sumBy(db.reps, r => r.weeklyVisits)),
                  num(sumBy(db.reps, r => r.weeklyVisits * 4)),
                  num(sumBy(db.reps, r => r.newAccounts)),
                  '',
                  money0(sumBy(db.reps, r => (r.target * r.commissionPct) / 100)),
                ].map((v, i) => (
                  <td key={i} className="px-3 text-left tabular-nums">
                    {v}
                  </td>
                ))}
                <td className="no-print" />
              </tr>
            </tfoot>
          ) : undefined
        }
      />
      {edit && <RepModal rep={edit} onClose={() => setEdit(null)} />}
      {rules && <RulesModal onClose={() => setRules(false)} />}
    </div>
  );
}

function RepModal({ rep, onClose }: { rep: Rep; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [r, setR] = useState<Rep>(rep);
  const set = (x: Partial<Rep>) => setR({ ...r, ...x }),
    n = (v: number | '') => (v === '' ? 0 : v);
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={rep.id ? `أهداف ${rep.name}` : 'مندوب جديد'}
      sub={r.target ? `أسبوعياً ${money0(r.target / 4)} ويومياً ${money0(r.target / db.plan.workDays)} ر.س` : undefined}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!r.name.trim() || !r.target}
            onClick={async () => {
              const name = r.name.trim();
              if ((await act('repSave', { rep: { ...r, name, avatar: rep.id ? r.avatar : monogram(name) } })).ok) onClose();
            }}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="الاسم">
          <Input value={r.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label="الجوال">
          <Input dir="ltr" className="text-right" value={r.phone} onChange={e => set({ phone: e.target.value })} />
        </Field>
        <Field label="القطاع" className="col-span-2" hint="فئة العملاء المسؤول عنها، مثل معارض الحلويات أو الجملة">
          <Input value={r.sector} onChange={e => set({ sector: e.target.value })} />
        </Field>
        <Field label="المنطقة">
          <Input value={r.territory} onChange={e => set({ territory: e.target.value })} />
        </Field>
        <Field label="الهدف الشهري (ر.س)">
          <NumberInput value={r.target || ''} onValue={v => set({ target: n(v) })} />
        </Field>
        <Field label="زيارات في الأسبوع">
          <NumberInput whole most={1000} value={r.weeklyVisits || ''} onValue={v => set({ weeklyVisits: n(v) })} />
        </Field>
        <Field label="حسابات جديدة في الشهر">
          <NumberInput whole most={1000} value={r.newAccounts || ''} onValue={v => set({ newAccounts: n(v) })} />
        </Field>
        <Field
          label="نسبة العمولة %"
          hint={r.target ? `${money0((r.target * r.commissionPct) / 100)} ر.س عند تحقيق الهدف` : undefined}
        >
          <NumberInput most={100} value={r.commissionPct || ''} onValue={v => set({ commissionPct: n(v) })} />
        </Field>
      </div>
    </Modal>
  );
}

function RulesModal({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [p, setP] = useState<SalesPlan>({ ...db.plan });
  const set = (x: Partial<SalesPlan>) => setP({ ...p, ...x }),
    n = (v: number | '') => (v === '' ? 0 : v);
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title="قواعد الخطة"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!p.workDays || p.medium >= p.fast}
            onClick={async () => (await act('planRules', { patch: p })).ok && onClose()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="الهدف العام في الشهر (ر.س)">
          <NumberInput value={p.goal || ''} onValue={v => set({ goal: n(v) })} />
        </Field>
        <Field label="أيام العمل في الشهر" hint="الهدف اليومي = الشهري ÷ هذا العدد">
          <NumberInput whole most={31} value={p.workDays || ''} onValue={v => set({ workDays: n(v) })} />
        </Field>
        <Field label="تُحسب العمولة على">
          <Select value={p.commissionBase} onChange={e => set({ commissionBase: e.target.value as SalesPlan['commissionBase'] })}>
            {(Object.keys(BASE) as SalesPlan['commissionBase'][]).map(k => (
              <option key={k} value={k}>
                {BASE[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="يوم المراجعة الأسبوعية">
          <Select value={p.reviewDay} onChange={e => set({ reviewDay: Number(e.target.value) })}>
            {[6, 0, 1, 2, 3, 4].map(d => (
              <option key={d} value={d}>
                {dayName(addDays(SUNDAY, d))}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="تذكير العميل قبل الاستحقاق (أيام)">
          <NumberInput whole most={365} value={p.remindDays || ''} onValue={v => set({ remindDays: n(v) })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="سريع الدوران من %">
            <NumberInput most={100} value={Math.round(p.fast * 100)} onValue={v => set({ fast: n(v) / 100 })} />
          </Field>
          <Field label="متوسط من %">
            <NumberInput most={100} value={Math.round(p.medium * 100)} onValue={v => set({ medium: n(v) / 100 })} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
