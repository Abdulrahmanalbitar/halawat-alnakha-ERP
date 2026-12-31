import { useState } from 'react';
import { CalendarClock, Plus, Repeat, UserRound } from 'lucide-react';
import type { PlanTask } from '../../../data/types';
import { useAct, useDB, useMay } from '../../../data/store';
import { Badge, Button, Card, Empty, Field, Input, Modal, Progress, Select, Textarea, cn } from '../../../components/ui';
import { TASK_STATE, taskState } from '../../../lib/plan';
import { TODAY, addDays, diffDays, fmtDateShort } from '../../../lib/dates';
import { num, pct } from '../../../lib/format';
import { arDays } from '../../../lib/ar';

const BAR = { todo: 'bg-ink-4/50', doing: 'bg-info', done: 'bg-ok', late: 'bg-bad' } as const;
/** A repeating task has no end of its own, so the progress figures leave it out. */
const counted = (t: PlanTask[]) => t.filter(x => !x.repeat);
const progress = (t: PlanTask[]) => {
  const c = counted(t);
  return c.length ? c.reduce((s, x) => s + (x.status === 'done' ? 1 : x.status === 'doing' ? 0.5 : 0), 0) / c.length : 0;
};

export function Tasks() {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    [edit, setEdit] = useState<PlanTask | null>(null);
  const tasks = db.tasks,
    phases = [...new Set(tasks.map(t => t.phase))];
  const blank = (): PlanTask => ({
    id: '',
    phase: phases[phases.length - 1] ?? 'التأسيس',
    title: '',
    owner: '',
    from: TODAY,
    to: addDays(TODAY, 7),
    status: 'todo',
  });
  const add = (
    <Button op="taskSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit(blank())}>
      مهمة
    </Button>
  );
  const modal = edit && <TaskModal task={edit} phases={phases} onClose={() => setEdit(null)} />;
  if (!tasks.length)
    return (
      <Card>
        <Empty title="لا توجد مهام بعد" sub="أضف مهام الخطة ومسؤوليها ومواعيدها" />
        <div className="flex justify-center pb-6">{add}</div>
        {modal}
      </Card>
    );
  const start = tasks.reduce((m, t) => (t.from < m ? t.from : m), tasks[0].from),
    end = tasks.reduce((m, t) => (t.to > m ? t.to : m), tasks[0].to),
    span = Math.max(1, diffDays(end, start)),
    at = (d: string) => Math.max(0, Math.min(1, diffDays(d, start) / span)) * 100,
    today = TODAY >= start && TODAY <= end ? at(TODAY) : undefined,
    late = tasks.filter(t => taskState(t) === 'late');
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div className="min-w-56 flex-1">
          <div className="flex items-baseline justify-between text-sm">
            <b className="font-semibold">إنجاز الخطة {pct(progress(tasks), 0)}</b>
            <span className="text-xs text-ink-3">
              {fmtDateShort(start)} - {fmtDateShort(end)}
              {today !== undefined && ` · باقي ${arDays(diffDays(end, TODAY))}`}
            </span>
          </div>
          <Progress className="mt-2" height={8} value={progress(tasks)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {(['done', 'doing', 'todo', 'late'] as const).map(k => {
            const n = tasks.filter(t => taskState(t) === k).length;
            return n ? (
              <Badge key={k} tone={TASK_STATE[k].tone} dot>
                {TASK_STATE[k].label}: {num(n)}
              </Badge>
            ) : null;
          })}
        </div>
        <span className="no-print">{add}</span>
      </Card>
      {late.length > 0 && (
        <div className="rounded-xl bg-bad-bg px-4 py-2.5 text-xs leading-5 text-bad">
          متأخرة عن موعدها: {late.map(t => t.title).join('، ')}
        </div>
      )}
      {phases.map((ph, k) => {
        const list = tasks.filter(t => t.phase === ph).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
          done = progress(list);
        return (
          <Card key={ph} pad={false}>
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-800 text-xs font-semibold text-white">
                {k + 1}
              </span>
              <div className="min-w-0 flex-1 text-sm font-semibold">{ph}</div>
              <span className="text-xs text-ink-3">{pct(done, 0)}</span>
              <Progress className="!w-28" value={done} tone={done >= 1 ? 'ok' : 'plum'} />
            </div>
            <div className="divide-y divide-line">
              {list.map(t => {
                const s = taskState(t);
                return (
                  <div
                    key={t.id}
                    className="grid grid-cols-1 items-center gap-x-4 gap-y-2 px-4 py-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,38%)_130px] print:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <button className="min-w-0 text-right" disabled={!may('taskSave')} onClick={() => setEdit(t)}>
                      <div
                        className={cn('text-sm font-medium', t.status === 'done' && 'text-ink-3 line-through decoration-ink-4')}
                      >
                        {t.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs text-ink-3">
                        <span className="flex items-center gap-1">
                          <UserRound className="h-3 w-3" />
                          {t.owner || 'بدون مسؤول'}
                        </span>
                        <span className="flex items-center gap-1">
                          {t.repeat ? <Repeat className="h-3 w-3" /> : <CalendarClock className="h-3 w-3" />}
                          {t.repeat ?? `${fmtDateShort(t.from)} - ${fmtDateShort(t.to)}`}
                        </span>
                        {s === 'late' && <Badge tone="bad">متأخر {arDays(diffDays(TODAY, t.to))}</Badge>}
                        {t.note && <span className="text-ink-2">{t.note}</span>}
                      </div>
                    </button>
                    <div className="relative hidden h-5 overflow-hidden rounded-full bg-canvas lg:block" aria-hidden>
                      <span
                        className={cn('absolute inset-y-1 rounded-full', BAR[s])}
                        style={{ insetInlineStart: `${at(t.from)}%`, width: `${Math.max(1.5, at(t.to) - at(t.from))}%` }}
                      />
                      {today !== undefined && (
                        <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ insetInlineStart: `${today}%` }} />
                      )}
                    </div>
                    <Select
                      aria-label={`حالة ${t.title}`}
                      className={cn('no-print !h-8 !text-xs', s === 'late' && '!border-bad/40 text-bad')}
                      value={t.status}
                      disabled={!may('taskSave')}
                      onChange={e => act('taskSave', { task: { ...t, status: e.target.value } })}
                    >
                      {(['todo', 'doing', 'done'] as const).map(x => (
                        <option key={x} value={x}>
                          {TASK_STATE[x].label}
                        </option>
                      ))}
                    </Select>
                    <span className="print-only">
                      <Badge tone={TASK_STATE[s].tone}>{TASK_STATE[s].label}</Badge>
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })}
      {modal}
    </div>
  );
}

function TaskModal({ task, phases, onClose }: { task: PlanTask; phases: string[]; onClose: () => void }) {
  const act = useAct(),
    [t, setT] = useState<PlanTask>(task);
  const set = (x: Partial<PlanTask>) => setT({ ...t, ...x });
  return (
    <Modal
      open
      onClose={onClose}
      width={540}
      title={task.id ? 'تعديل المهمة' : 'مهمة جديدة'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!t.title.trim() || !t.phase.trim() || t.to < t.from}
            onClick={async () =>
              (await act('taskSave', { task: { ...t, title: t.title.trim(), phase: t.phase.trim() } })).ok && onClose()
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="المهمة" className="col-span-2">
          <Input autoFocus={!task.id} value={t.title} onChange={e => set({ title: e.target.value })} />
        </Field>
        <Field label="المرحلة">
          <Input list="phases" value={t.phase} onChange={e => set({ phase: e.target.value })} />
          <datalist id="phases">
            {phases.map(p => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label="المسؤول">
          <Input value={t.owner} onChange={e => set({ owner: e.target.value })} />
        </Field>
        <Field label="من">
          <Input type="date" value={t.from} onChange={e => e.target.value && set({ from: e.target.value })} />
        </Field>
        <Field label="إلى" error={t.to < t.from ? 'النهاية قبل البداية' : undefined}>
          <Input type="date" value={t.to} onChange={e => e.target.value && set({ to: e.target.value })} />
        </Field>
        <Field label="التكرار" hint="اتركه فارغاً لمهمة تُنجز مرة واحدة">
          <Input
            value={t.repeat ?? ''}
            placeholder="مثال: كل خميس"
            onChange={e => set({ repeat: e.target.value || undefined })}
          />
        </Field>
        <Field label="الحالة">
          <Select value={t.status} onChange={e => set({ status: e.target.value as PlanTask['status'] })}>
            {(['todo', 'doing', 'done'] as const).map(x => (
              <option key={x} value={x}>
                {TASK_STATE[x].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="ملاحظات" className="col-span-2">
          <Textarea rows={2} value={t.note ?? ''} onChange={e => set({ note: e.target.value || undefined })} />
        </Field>
      </div>
    </Modal>
  );
}
