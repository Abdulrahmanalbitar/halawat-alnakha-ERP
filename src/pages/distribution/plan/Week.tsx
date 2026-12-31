import { useState } from 'react';
import { CalendarCheck2, MessageSquareText } from 'lucide-react';
import { useAct, useDB } from '../../../data/store';
import { Avatar, Badge, Button, Card, DataTable, Empty, Modal, Segmented, Textarea, cn } from '../../../components/ui';
import { CsvButton } from '../../../components/common';
import { RATING, weekRows, weeksOf, type WeekRow } from '../../../lib/plan';
import { TODAY, addDays, dayName, fmtDate, fmtDateShort } from '../../../lib/dates';
import { money0, num, pct } from '../../../lib/format';
import { r2 } from '../../../lib/num';

export function Week({ month }: { month: string }) {
  const db = useDB(),
    weeks = weeksOf(month),
    current = weeks.find(w => w.from <= TODAY && w.to >= TODAY) ?? weeks.filter(w => w.to < TODAY).pop() ?? weeks[0];
  const [key, setKey] = useState(current.key),
    [edit, setEdit] = useState<WeekRow | null>(null);
  const w = weeks.find(x => x.key === key)!,
    rows = weekRows(db, w),
    sum = (f: (x: WeekRow) => number) => r2(rows.reduce((s, x) => s + f(x), 0)),
    target = sum(x => x.target),
    sales = sum(x => x.sales),
    review = addDays(w.key, (db.plan.reviewDay + 1) % 7),
    running = w.from <= TODAY && w.to >= TODAY;
  const count = (k: WeekRow['rating']) => rows.filter(x => x.rating === k).length;
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-3">
        <Segmented value={key} onChange={setKey} items={weeks.map(x => ({ value: x.key, label: `الأسبوع ${x.n}` }))} />
        <span className="text-xs text-ink-3">
          {fmtDateShort(w.from)} - {fmtDateShort(w.to)}
        </span>
        <span className="ms-auto flex items-center gap-1.5 text-xs text-ink-2">
          <CalendarCheck2 className="h-4 w-4 text-plum-700" />
          المراجعة {dayName(review)} {fmtDate(review)}
        </span>
      </div>
      <Card className="mb-3 flex flex-wrap items-center gap-x-8 gap-y-3">
        <div>
          <div className="text-2xs text-ink-3">إنجاز الفريق</div>
          <div className="text-xl font-semibold tabular-nums">{pct(target ? sales / target : 0, 0)}</div>
        </div>
        <div>
          <div className="text-2xs text-ink-3">المبيعات / الهدف</div>
          <div className="text-sm font-semibold tabular-nums">
            {money0(sales)} <span className="font-normal text-ink-3">من {money0(target)} ر.س</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['great', 'good', 'weak', 'none'] as const).map(k =>
            count(k) ? (
              <Badge key={k} tone={RATING[k].tone} dot>
                {RATING[k].label}: {count(k)}
              </Badge>
            ) : null,
          )}
        </div>
        {running && <span className="text-xs text-ink-3">تقييم الأسبوع الجاري على الأيام التي مضت منه</span>}
      </Card>
      <DataTable
        rows={rows}
        rowKey={x => x.r.id}
        pageSize={30}
        toolbar={
          <CsvButton
            name={`متابعة-${w.from}`}
            header={['المندوب', 'الهدف', 'المبيعات', 'الفرق', 'النسبة', 'المتابعات', 'الطلبيات', 'التقييم', 'ملاحظات']}
            rows={() =>
              rows.map(x => [
                x.r.name,
                x.target,
                x.sales,
                x.diff,
                `${Math.round(x.pct * 100)}%`,
                x.contacts,
                x.orders,
                RATING[x.rating].label,
                x.note,
              ])
            }
          />
        }
        empty={<Empty title="لا يوجد مناديب بعد" />}
        columns={[
          {
            key: 'r',
            header: 'المندوب',
            cell: x => (
              <div className="flex items-center gap-2.5">
                <Avatar text={x.r.avatar} color={x.r.color} size={30} />
                <div>
                  <div className="font-medium">{x.r.name}</div>
                  <div className="text-2xs text-ink-3">{x.r.sector}</div>
                </div>
              </div>
            ),
          },
          { key: 't', header: 'هدف الأسبوع', align: 'end', cell: x => money0(x.target), sort: x => x.target },
          {
            key: 's',
            header: 'المبيعات',
            align: 'end',
            cell: x => <b className="font-semibold">{money0(x.sales)}</b>,
            sort: x => x.sales,
          },
          {
            key: 'd',
            header: 'الفرق',
            align: 'end',
            cell: x => (
              <span dir="ltr" className={cn(x.diff >= 0 ? 'text-ok' : 'text-ink-2')}>
                {x.diff > 0 ? '+' : ''}
                {money0(x.diff)}
              </span>
            ),
            sort: x => x.diff,
          },
          { key: 'p', header: 'الإنجاز', align: 'end', cell: x => pct(x.pct, 0), sort: x => x.pct },
          {
            key: 'v',
            header: 'المتابعات',
            align: 'end',
            cell: x => `${num(x.contacts)}/${num(x.r.weeklyVisits)}`,
            sort: x => x.contacts,
          },
          { key: 'o', header: 'طلبيات', align: 'end', cell: x => num(x.orders), sort: x => x.orders },
          { key: 'e', header: 'التقييم', cell: x => <Badge tone={RATING[x.rating].tone}>{RATING[x.rating].label}</Badge> },
          {
            key: 'n',
            header: 'ملاحظات المراجعة',
            className: '!whitespace-normal min-w-56',
            cell: x => (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-xs leading-5 text-ink-2">{x.note}</span>
                <Button
                  op="weekNote"
                  size="sm"
                  className="no-print"
                  icon={<MessageSquareText className="h-3.5 w-3.5" />}
                  onClick={() => setEdit(x)}
                >
                  {x.note ? 'تعديل' : 'ملاحظة'}
                </Button>
              </div>
            ),
          },
        ]}
        footer={
          rows.length > 1 ? (
            <tfoot className="border-t border-line bg-canvas/60 text-sm font-semibold">
              <tr>
                <td className="px-3 py-2.5">الفريق</td>
                <td className="px-3 text-left tabular-nums">{money0(target)}</td>
                <td className="px-3 text-left tabular-nums">{money0(sales)}</td>
                <td className="px-3 text-left tabular-nums" dir="ltr">
                  {money0(sales - target)}
                </td>
                <td className="px-3 text-left tabular-nums">{pct(target ? sales / target : 0, 0)}</td>
                <td className="px-3 text-left tabular-nums">{num(sum(x => x.contacts))}</td>
                <td className="px-3 text-left tabular-nums">{num(sum(x => x.orders))}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          ) : undefined
        }
      />
      {edit && <NoteModal x={edit} week={w.key} onClose={() => setEdit(null)} />}
    </div>
  );
}
function NoteModal({ x, week, onClose }: { x: WeekRow; week: string; onClose: () => void }) {
  const act = useAct(),
    [note, setNote] = useState(x.note ?? '');
  return (
    <Modal
      open
      onClose={onClose}
      width={460}
      title={`ملاحظة المراجعة: ${x.r.name}`}
      sub={`المبيعات ${money0(x.sales)} من ${money0(x.target)} ر.س`}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            onClick={async () => {
              if ((await act('weekNote', { repId: x.r.id, week, note: note.trim() })).ok) onClose();
            }}
          >
            حفظ
          </Button>
        </>
      }
    >
      <Textarea
        autoFocus
        rows={4}
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="ما الذي اتفقتم عليه في اجتماع المراجعة؟"
      />
    </Modal>
  );
}
