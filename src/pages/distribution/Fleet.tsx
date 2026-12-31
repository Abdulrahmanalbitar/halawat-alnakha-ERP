import { useState } from 'react';
import { AlertTriangle, Fuel, Gauge, Plus, Snowflake, Wrench } from 'lucide-react';
import type { Vehicle } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Drawer,
  Empty,
  KV,
  PageHeader,
  Progress,
  Segmented,
  Stat,
  type Tone,
} from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { docExpiry, repMap } from '../../lib/selectors';
import { TODAY, addDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { money0, num, pct } from '../../lib/format';
import { arDays } from '../../lib/ar';
import { VehicleForm } from './VehicleForm';

const ST = {
  active: { l: 'يعمل', t: 'ok' },
  maintenance: { l: 'في الورشة', t: 'warn' },
  idle: { l: 'متوقفة', t: 'neutral' },
} as const;
const DOCS = [
  ['istimaraExpiry', 'الاستمارة'],
  ['insuranceExpiry', 'التأمين'],
  ['inspectionExpiry', 'الفحص الدوري'],
  ['opCardExpiry', 'كرت التشغيل'],
] as const;
const docs = (v: Vehicle) => DOCS.filter(([k]) => v[k]).map(([k, l]) => ({ l, date: v[k], ...docExpiry({ expiryDate: v[k] }) }));
/** Kilometres to the next service, when both readings are known. */
const toService = (v: Vehicle) => (v.nextServiceKm && v.odometer ? v.nextServiceKm - v.odometer : undefined);

function VehicleArt({ v }: { v: Vehicle }) {
  const kind = v.type.includes('رافعة') ? 'lift' : v.type.includes('إدارية') ? 'car' : v.type.includes('دينا') ? 'truck' : 'van',
    id = v.id;
  const wheel = (x: number, y = 84, r = 11) => (
    <g>
      <circle cx={x} cy={y} r={r} fill="#26222B" />
      <circle cx={x} cy={y} r={r * 0.55} fill="#C9C5CE" />
      <circle cx={x} cy={y} r={r * 0.2} fill="#77707E" />
    </g>
  );
  return (
    <svg viewBox="0 0 220 104" className="h-28 w-full" direction="ltr" role="img" aria-label={v.model}>
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#E4E0E8" />
        </linearGradient>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5B5664" />
          <stop offset="1" stopColor="#24202A" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="95" rx="92" ry="5" fill="#000" opacity=".08" />
      {kind === 'van' && (
        <>
          <path
            d="M14 80V66c0-5 2-9 6-13l22-26c3-4 7-6 12-6h136c7 0 12 5 12 12v43c0 3-2 5-5 5H18c-3 0-4-1-4-1z"
            fill={`url(#b${id})`}
            stroke="#CFC9D5"
          />
          <path d="M27 52l17-20c2-2 4-3 7-3h14v24H29z" fill={`url(#g${id})`} />
          <path d="M70 29h26v24H70z" fill={`url(#g${id})`} />
          <path d="M14 66h12" stroke="#E0A645" strokeWidth="4" />
          <path d="M112 78c30-6 60-22 90-45v18c-26 16-52 24-78 27z" fill="#C4A2D5" opacity=".55" />
          <path d="M150 80c20-4 36-12 52-23v24z" fill="#3F1337" />
        </>
      )}
      {kind === 'truck' && (
        <>
          <rect x="66" y="12" width="142" height="62" rx="4" fill={`url(#b${id})`} stroke="#CFC9D5" />
          <path d="M12 80V60l10-24c2-5 5-7 10-7h30v51z" fill={`url(#b${id})`} stroke="#CFC9D5" />
          <path d="M20 57l8-19c1-2 3-3 5-3h15v22z" fill={`url(#g${id})`} />
          <rect x="60" y="74" width="148" height="7" fill="#4B4552" />
          <path d="M66 74c50-8 100-28 142-58v24c-36 20-76 31-112 34z" fill="#C4A2D5" opacity=".55" />
          <path d="M140 74c26-4 48-12 68-24v24z" fill="#3F1337" />
          <path d="M12 68h9" stroke="#E0A645" strokeWidth="4" />
        </>
      )}
      {kind === 'car' && (
        <>
          <path
            d="M18 80V68c0-5 3-7 8-8l26-4 26-17c5-3 9-4 15-4h38c7 0 12 2 17 6l18 14 26 4c6 1 9 4 9 9v12z"
            fill={`url(#b${id})`}
            stroke="#CFC9D5"
          />
          <path d="M62 56l21-13c3-2 6-3 10-3h14v17zM112 40h20c5 0 8 1 11 4l14 12h-45z" fill={`url(#g${id})`} />
        </>
      )}
      {kind === 'lift' && (
        <>
          <path d="M88 80V48c0-4 3-7 7-7h44c8 0 14 5 16 12l5 27z" fill="#E0A645" />
          <path d="M96 41V14h52l8 30" fill="none" stroke="#3B3542" strokeWidth="5" />
          <path d="M74 8v74M80 8v74" stroke="#3B3542" strokeWidth="4" />
          <path d="M72 80H26" stroke="#3B3542" strokeWidth="5" />
          <rect x="112" y="30" width="16" height="12" rx="3" fill="#3B3542" />
        </>
      )}
      {kind === 'lift' ? (
        <>
          {wheel(100, 84, 12)}
          {wheel(148, 86, 9)}
        </>
      ) : kind === 'truck' ? (
        <>
          {wheel(38)}
          {wheel(158)}
          {wheel(184)}
        </>
      ) : (
        <>
          {wheel(kind === 'car' ? 54 : 48)}
          {wheel(kind === 'car' ? 166 : 168)}
        </>
      )}
    </svg>
  );
}
export default function Fleet() {
  const db = useDB(),
    rm = repMap(db);
  const [f, setF] = useState<'all' | 'alert'>('all'),
    [sel, setOpen] = useState<string | null>(null),
    [form, setForm] = useState<Vehicle | true | null>(null);
  const open = db.vehicles.find(v => v.id === sel);
  const alert = (v: Vehicle) => docs(v).some(d => d.days <= 30) || (toService(v) ?? 1000) < 1000;
  const m0 = addDays(TODAY, -30),
    fuel = db.vehicles.map(v => ({
      v,
      c: v.fuelLog.filter(x => x.date > m0).reduce((s, x) => s + x.cost, 0),
      m: v.maintenance.reduce((s, x) => s + x.cost, 0),
    }));
  const rows = db.vehicles.filter(v => f === 'all' || alert(v));
  return (
    <div>
      <PageHeader
        crumbs={['التوزيع', 'الأسطول']}
        title="الأسطول"
        sub="الوثائق والصيانة والوقود لكل مركبة"
        actions={
          <>
            {db.vehicles.length > 0 && (
              <Segmented
                value={f}
                onChange={setF}
                items={[
                  { value: 'all', label: 'الكل' },
                  { value: 'alert', label: `تحتاج متابعة (${db.vehicles.filter(alert).length})` },
                ]}
              />
            )}
            <Button op="vehicleSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
              مركبة
            </Button>
          </>
        }
      />
      {!db.vehicles.length && (
        <Card>
          <Empty
            title="لا توجد مركبات بعد"
            sub="أضف سيارات التوزيع ليصلك تنبيه قبل انتهاء الاستمارة والتأمين والفحص وكرت التشغيل"
            action={
              <Button op="vehicleSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
                إضافة مركبة
              </Button>
            }
          />
        </Card>
      )}
      <div
        className={cn(
          'mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]',
          !db.vehicles.length && 'hidden',
        )}
      >
        <Card className="grid grid-cols-2 content-center gap-5">
          <Stat
            label="المركبات"
            value={db.vehicles.length}
            hint={`${db.vehicles.filter(v => v.status === 'active').length} تعمل الآن`}
          />
          <Stat label="وثائق تنتهي خلال 30 يوماً" value={db.vehicles.flatMap(docs).filter(d => d.days <= 30).length} />
          <Stat label="وقود آخر 30 يوماً" value={money0(fuel.reduce((s, x) => s + x.c, 0))} unit="ر.س" />
          <Stat label="صيانة منذ البداية" value={money0(fuel.reduce((s, x) => s + x.m, 0))} unit="ر.س" />
        </Card>
        <Card>
          <CardHeader title="كلفة الوقود لكل مركبة" sub="آخر 30 يوماً" />
          <BarChart height={140} data={fuel.map(x => ({ label: x.v.id, sub: x.v.model, value: Math.round(x.c) }))} />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(v => {
          const r = v.assignedTo ? rm.get(v.assignedTo) : undefined,
            left = toService(v),
            log = v.fuelLog.length > 0;
          return (
            <button
              key={v.id}
              onClick={() => setOpen(v.id)}
              className="rounded-2xl border border-line bg-white p-4 text-right hover:shadow-card"
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-semibold">{v.model}</div>
                  <div className="text-2xs text-ink-3">{v.type}</div>
                </div>
                <Badge tone={ST[v.status].t as Tone} dot>
                  {ST[v.status].l}
                </Badge>
              </div>
              <div className="my-2 rounded-xl bg-gradient-to-b from-canvas to-white">
                <VehicleArt v={v} />
              </div>
              <div className="flex items-center justify-between">
                <span className="rounded-lg border-2 border-ink px-2.5 py-0.5 text-sm font-bold tracking-wide">{v.plate}</span>
                {r ? (
                  <span className="flex items-center gap-1.5 text-xs">
                    <Avatar text={r.avatar} color={r.color} size={22} />
                    {r.name}
                  </span>
                ) : (
                  <span className="text-xs text-ink-4">غير مسندة</span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-2xs text-ink-3">
                <div>
                  <span className="flex items-center gap-1">
                    <Fuel className="h-3 w-3" />
                    الوقود
                  </span>
                  <b className="text-sm text-ink">{log ? pct(v.fuelPct, 0) : '—'}</b>
                  {log && <Progress height={3} className="mt-1" value={v.fuelPct} tone={v.fuelPct < 0.25 ? 'bad' : 'plum'} />}
                </div>
                <div>
                  <span className="flex items-center gap-1">
                    <Gauge className="h-3 w-3" />
                    العداد
                  </span>
                  <b className="text-sm text-ink">{v.odometer ? num(v.odometer) : '—'}</b>
                </div>
                <div>
                  <span className="flex items-center gap-1">
                    <Wrench className="h-3 w-3" />
                    الصيانة بعد
                  </span>
                  <b className={cn('text-sm', left !== undefined && left < 1000 ? 'text-bad' : 'text-ink')}>
                    {left === undefined ? '—' : `${num(left)} كم`}
                  </b>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
                {docs(v).map(d => (
                  <Badge key={d.l} tone={d.tone}>
                    {d.days <= 30 && <AlertTriangle className="h-3 w-3" />}
                    {d.l} {d.days < 0 ? 'منتهي' : d.days <= 90 ? `باقي ${arDays(d.days)}` : fmtDateShort(d.date)}
                  </Badge>
                ))}
                {v.reefer && (
                  <Badge tone="info">
                    <Snowflake className="h-3 w-3" />
                    مبرّدة
                  </Badge>
                )}
              </div>
            </button>
          );
        })}
      </div>
      {open && (
        <Drawer
          open
          onClose={() => setOpen(null)}
          title={open.model}
          sub={open.plate}
          footer={
            <Button op="vehicleSave" onClick={() => setForm(open)}>
              تعديل البيانات
            </Button>
          }
        >
          <VehicleArt v={open} />
          <CardHeader className="mt-4" title="تواريخ الوثائق" />
          <div className="divide-y divide-line text-sm">
            {!docs(open).length && <div className="py-2 text-ink-3">لم تُسجل تواريخ بعد، أضفها من زر التعديل</div>}
            {docs(open).map(d => (
              <KV
                key={d.l}
                k={d.l}
                v={
                  <span className="flex items-center gap-2">
                    {fmtDate(d.date)}
                    <Badge tone={d.tone}>{d.days < 0 ? `منتهي منذ ${arDays(-d.days)}` : `باقي ${arDays(d.days)}`}</Badge>
                  </span>
                }
              />
            ))}
          </div>
          <CardHeader className="mt-5" title="سجل الصيانة" />
          <div className="divide-y divide-line">
            {!open.maintenance.length && <div className="py-2 text-sm text-ink-3">لا توجد صيانة مسجلة</div>}
            {open.maintenance
              .slice()
              .reverse()
              .map((m, i) => (
                <div key={i} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium">{m.type}</div>
                    <div className="text-2xs text-ink-3">
                      {m.garage} · {num(m.km)} كم
                    </div>
                  </div>
                  <div className="text-left">
                    <b className="tabular-nums">{money0(m.cost)}</b>
                    <div className="text-2xs text-ink-3">{fmtDateShort(m.date)}</div>
                  </div>
                </div>
              ))}
          </div>
          {open.fuelLog.length > 0 && (
            <>
              <CardHeader className="mt-5" title="آخر تعبئات الوقود (لتر)" />
              <HBars
                rows={open.fuelLog
                  .slice(-6)
                  .reverse()
                  .map(x => ({ label: fmtDateShort(x.date), value: x.liters, sub: `${money0(x.cost)} ر.س` }))}
              />
            </>
          )}
        </Drawer>
      )}
      {form && <VehicleForm vehicle={form === true ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
