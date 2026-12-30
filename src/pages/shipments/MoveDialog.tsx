import { useState, type ReactNode } from 'react';
import { Check, MapPin } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useAct } from '../../data/store';
import { Button, Field, Input, Modal, cn } from '../../components/ui';
import { newArrival, nextSpot, saysSomething, spots, toMove, type MoveForm, type Spot } from '../../lib/shipMove';
import { rightNow } from '../../lib/dates';
import { STOPS, fmtAt, hoursBetween, whereIs } from '../../lib/shipments';
import { TruckFields } from './TruckFields';
import { When } from './When';

const LANDS: Spot['country'][] = ['سوريا', 'الأردن', 'السعودية'];
function Place({
  on,
  passed,
  strong,
  onClick,
  children,
}: {
  on: boolean;
  passed?: boolean;
  strong?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-colors',
        on
          ? 'border-plum-800 bg-plum-800 text-white'
          : passed
            ? 'border-line bg-canvas text-ink-3 hover:border-plum-200'
            : 'border-line-2 hover:border-plum-300',
        strong && 'font-semibold',
      )}
    >
      {passed && !on && <Check className="h-3 w-3" />}
      {children}
    </button>
  );
}

/** Writes down where the truck is, as the driver says it on the phone. */
export function MoveDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const act = useAct(),
    list = spots(s),
    leg = (x: Spot) => s.stages.findIndex(y => y.key === x.leg);
  const [f, setF] = useState<MoveForm>(() => {
      const now = rightNow(),
        held = s.status === 'customs';
      return {
        spot: held ? '' : (nextSpot(s)?.id ?? ''),
        date: now.slice(0, 10),
        time: now.slice(11, 16),
        held,
        eta: s.eta,
        etaTime: s.etaTime,
        note: '',
      };
    }),
    [second, setSecond] = useState(s.truckSa);
  const set = (x: Partial<MoveForm>) => setF({ ...f, ...x }),
    at = `${f.date}T${f.time}`,
    eta = `${f.eta}T${f.etaTime}`,
    spot = list.find(x => x.id === f.spot),
    atBorder = spot ? spot.kind === 'border' : STOPS[s.stages[s.cur].key].status === 'at_border',
    guess = spot && newArrival(s, spot, at),
    off = guess ? Math.abs(hoursBetween(guess, eta)) >= 1 : false,
    back = !!spot && leg(spot) < s.cur,
    passed = (x: Spot) => leg(x) < s.cur || (leg(x) === s.cur && x.progress <= s.progress),
    // The second driver is often known only when he takes the goods over
    handover = !!s.truckSy && !s.truckSa.driver && !!spot && leg(spot) >= s.stages.findIndex(x => x.key === 'transship'),
    form = { ...f, held: f.held && atBorder };
  const save = async () => {
    const move = toMove(s, form),
      r = await act('shipmentMove', handover && (second.driver || second.plate) ? { ...move, truckSa: second } : move);
    if (r.ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={640}
      title="أين الشاحنة الآن؟"
      sub={`${s.id}، آخر مكان مسجل: ${whereIs(s)}`}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            icon={<MapPin className="h-4 w-4" />}
            disabled={at > rightNow() || eta < at || !saysSomething(s, form)}
            onClick={save}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-2.5">
        <div className="flex gap-2">
          <span className="w-14 shrink-0 pt-1.5 text-2xs text-ink-3">لم تتحرك</span>
          <Place on={!f.spot} onClick={() => set({ spot: '' })}>
            {whereIs(s)}
          </Place>
        </div>
        {LANDS.map(land => (
          <div key={land} className="flex gap-2">
            <span className="w-14 shrink-0 pt-1.5 text-2xs text-ink-3">{land}</span>
            <div className="flex flex-wrap gap-1.5">
              {list
                .filter(x => x.country === land)
                .map(x => (
                  <Place
                    key={x.id}
                    on={f.spot === x.id}
                    passed={passed(x)}
                    strong={x.kind === 'border'}
                    onClick={() => set({ spot: x.id })}
                  >
                    {x.label}
                  </Place>
                ))}
            </div>
          </div>
        ))}
      </div>
      {!spot && <p className="mt-2 text-2xs text-ink-3">تبقى الشاحنة حيث هي، ويُحفظ الموعد أو الملاحظة فقط.</p>}
      {back && (
        <p className="mt-2 rounded-xl bg-warn-bg/70 px-3 py-2 text-xs">
          هذا المكان قبل آخر مكان مسجل. اختره للتصحيح فقط، لأن أوقات المحطات التي بعده تُمسح.
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <When past label="متى؟" value={at} onChange={v => set({ date: v.slice(0, 10), time: v.slice(11) })} />
        <When
          label="الوصول المتوقع"
          value={eta}
          onChange={v => set({ eta: v.slice(0, 10), etaTime: v.slice(11) })}
          hint={eta < at ? 'قبل وقت الخبر' : undefined}
        />
      </div>
      {off && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
          إذا مشى باقي الطريق حسب الخطة تصل {fmtAt(guess!)}
          <Button size="sm" variant="soft" onClick={() => set({ eta: guess!.slice(0, 10), etaTime: guess!.slice(11) })}>
            اعتماد الموعد
          </Button>
        </div>
      )}
      {atBorder && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-plum-800"
            checked={f.held}
            onChange={e => set({ held: e.target.checked })}
          />
          الشاحنة محتجزة هنا بسبب مستندات أو تفتيش أو عينات
        </label>
      )}
      {handover && (
        <div className="mt-3">
          <TruckFields title="الشاحنة الثانية" sub="التي تكمل بالبضاعة حتى المستودع" truck={second} onChange={setSecond} />
        </div>
      )}
      <Field label="ملاحظة" className="mt-3">
        <Input
          placeholder="مثل: ينتظر الدور، أو طُلبت عينة للمختبر"
          value={f.note}
          onChange={e => set({ note: e.target.value })}
        />
      </Field>
      {saysSomething(s, form) && (
        <p className="mt-3 text-2xs text-ink-3">
          يُكتب في سجل الشحنة: <span className="text-ink-2">{toMove(s, form).event.text}</span>
        </p>
      )}
    </Modal>
  );
}
