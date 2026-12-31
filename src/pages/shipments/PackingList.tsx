import { useState, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useDB } from '../../data/store';
import { Button, Modal, Segmented, Select } from '../../components/ui';
import { PaperHead } from '../../components/print/PaperHead';
import { SignLines } from '../../components/print/PrintSheet';
import { fmtDateNum } from '../../lib/dates';
import { companyPlace } from '../../lib/einvoice/paper';
import { printPage } from '../../lib/export';
import { money0, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { productMap, supplierMap } from '../../lib/selectors';
import { lotsOf, sellerOf, truckOf } from '../../lib/shipments';

/** Column heads in both languages: the paper is read at three borders. */
const Two = ({ ar, en }: { ar: string; en: string }) => (
  <>
    {ar}
    <span className="block font-normal" dir="ltr">
      {en}
    </span>
  </>
);
const Box = ({ ar, en, children }: { ar: string; en: string; children: ReactNode }) => (
  <div className="rounded-xl border border-line-2 px-3 py-2">
    <div className="flex justify-between text-2xs text-ink-3">
      <span>{ar}</span>
      <span dir="ltr">{en}</span>
    </div>
    <div className="mt-1 text-sm leading-5">{children}</div>
  </div>
);
const th = 'border border-line-2 px-1.5 py-1.5 text-center font-semibold',
  td = 'border border-line-2 px-1.5 py-1.5 text-center tabular-nums';

/** The load on paper: one copy for the borders, which the factory signs, and one to count the cartons with when the truck arrives. */
export function PackingList({ s, count = false, onClose }: { s: Shipment; count?: boolean; onClose: () => void }) {
  const db = useDB(),
    pm = productMap(db),
    sm = supplierMap(db),
    [kind, setKind] = useState<'border' | 'count'>(count ? 'count' : 'border'),
    [only, setOnly] = useState(''),
    sellers = [...new Set(s.pallets.map(p => sellerOf(db, s, p)))],
    from = sm.get(only || (sellers.length === 1 ? sellers[0] : s.supplierId)),
    lots = lotsOf(s).filter(l => !only || sellerOf(db, s, l) === only),
    kg = (l: (typeof lots)[number]) => l.cartons * (pm.get(l.productId)?.cartonKg ?? 0),
    noKg = lots.some(l => !kg(l)),
    t = truckOf(s),
    co = db.company,
    total = { pallets: sumBy(lots, l => l.pallets), cartons: sumBy(lots, l => l.cartons), kg: sumBy(lots, kg) };
  return (
    <Modal
      open
      onClose={onClose}
      width={1080}
      title={`طباعة حمولة ${s.id}`}
      sub={
        kind === 'border'
          ? 'بالعربي والإنكليزي للمعابر والمخلص الجمركي. يوقّعها المصنع ويختمها'
          : 'لأمين المستودع: يكتب ما وصل فعلاً وتاريخ الانتهاء المطبوع على الكرتونة'
      }
      footer={
        <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
          طباعة
        </Button>
      }
    >
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          value={kind}
          onChange={setKind}
          items={[
            { value: 'border', label: 'قائمة التعبئة' },
            { value: 'count', label: 'كشف العدّ عند الاستلام' },
          ]}
        />
        {sellers.length > 1 && kind === 'border' && (
          <Select className="!h-8 !w-64" aria-label="المورد" value={only} onChange={e => setOnly(e.target.value)}>
            <option value="">كل الموردين</option>
            {sellers.map(id => (
              <option key={id} value={id}>
                {sm.get(id)?.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="print-sheet print-goods print-wide min-w-0">
        {kind === 'border' ? (
          <div className="flex items-end justify-between border-b-2 border-ink pb-2">
            <div className="text-xl font-bold">قائمة التعبئة</div>
            <div className="text-left" dir="ltr">
              <div className="text-xl font-bold">PACKING LIST</div>
              <div className="num text-xs text-ink-3">
                {s.id} · {fmtDateNum(s.departDate)}
              </div>
            </div>
          </div>
        ) : (
          <PaperHead title="كشف عدّ واستلام" en={`Goods Count Sheet ${s.id}`} />
        )}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 print:grid-cols-3">
          <Box ar="المُصدِّر" en="Shipper">
            <b>{from?.name}</b>
            <div className="flex flex-wrap gap-x-3 text-xs text-ink-3">
              <span>{[from?.city, from?.country].filter(Boolean).join('، ')}</span>
              {from?.phone && <span className="num">{from.phone}</span>}
            </div>
          </Box>
          <Box ar="المستورد" en="Consignee">
            <b>{co.name}</b>
            <div className="text-xs text-ink-3">{companyPlace(co)}</div>
            <div className="flex flex-wrap gap-x-3 text-xs text-ink-3">
              {co.crNo && (
                <span>
                  سجل تجاري <span className="num">{co.crNo}</span>
                </span>
              )}
              {co.vatNo && (
                <span>
                  رقم ضريبي <span className="num">{co.vatNo}</span>
                </span>
              )}
            </div>
          </Box>
          <Box ar="الشاحنة" en="Truck">
            <div className="flex flex-wrap gap-x-4">
              <span>
                اللوحة <b>{t.plate || '................'}</b>
              </span>
              <span>
                السائق <b>{t.driver || '................'}</b>
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 text-xs text-ink-3">
              <span>ختم الرصاص {s.seal ? <span className="num">{s.seal}</span> : '................'}</span>
              {s.reeferSet !== undefined && <span>مبرّدة {s.reeferSet}°</span>}
            </div>
          </Box>
        </div>
        <div className="x-scroll mt-3">
          <table className="w-full border-collapse text-xs">
            <thead className="bg-canvas text-2xs">
              <tr>
                <th className={th}>#</th>
                <th className={`${th} !text-right`}>
                  <Two ar="الصنف" en="Description" />
                </th>
                {kind === 'border' && (
                  <th className={th}>
                    <Two ar="الرمز الجمركي" en="HS code" />
                  </th>
                )}
                <th className={th}>
                  <Two ar="التشغيلة" en="Batch" />
                </th>
                {kind === 'border' && (
                  <th className={th}>
                    <Two ar="الإنتاج" en="Production" />
                  </th>
                )}
                <th className={th}>
                  <Two ar="الانتهاء" en="Expiry" />
                </th>
                {kind === 'border' && (
                  <th className={th}>
                    <Two ar="القطع في الكرتونة" en="Units / carton" />
                  </th>
                )}
                <th className={th}>
                  <Two ar="طبليات" en="Pallets" />
                </th>
                <th className={th}>
                  <Two ar="كراتين" en="Cartons" />
                </th>
                {kind === 'border' ? (
                  <th className={th}>
                    <Two ar="الوزن القائم كغ" en="Gross kg" />
                  </th>
                ) : (
                  ['وصل سليماً', 'ناقص أو تالف', 'الانتهاء على الكرتونة', 'ملاحظات'].map(x => (
                    <th key={x} className={th}>
                      {x}
                    </th>
                  ))
                )}
              </tr>
            </thead>
            <tbody>
              {lots.map((l, i) => {
                const p = pm.get(l.productId)!;
                return (
                  <tr key={l.key}>
                    <td className={td}>{i + 1}</td>
                    <td className="border border-line-2 px-2 py-1.5">
                      <b>{p.name}</b>
                      <span className="block text-2xs text-ink-3" dir={p.nameEn ? 'ltr' : undefined}>
                        {[p.nameEn, p.pack].filter(Boolean).join(' · ') || p.id}
                      </span>
                    </td>
                    {kind === 'border' && <td className={td}>{p.hsCode || '—'}</td>}
                    <td className={td}>{l.lot || (kind === 'count' ? '' : '—')}</td>
                    {kind === 'border' && <td className={td}>{l.productionDate ? fmtDateNum(l.productionDate) : '—'}</td>}
                    <td className={`${td} font-semibold`}>
                      {l.expiryDate ? fmtDateNum(l.expiryDate) : kind === 'count' ? '' : '—'}
                    </td>
                    {kind === 'border' && <td className={td}>{num(p.unitsPerCarton)}</td>}
                    <td className={td}>{num(l.pallets)}</td>
                    <td className={`${td} font-semibold`}>{num(l.cartons)}</td>
                    {kind === 'border' ? (
                      <td className={td}>{kg(l) ? money0(kg(l)) : '—'}</td>
                    ) : (
                      [80, 80, 100, 120].map((w, k) => <td key={k} className={td} style={{ minWidth: w, height: 34 }} />)
                    )}
                  </tr>
                );
              })}
              <tr className="bg-canvas font-bold">
                <td className={`${td} !text-right`} colSpan={kind === 'border' ? 7 : 4}>
                  المجموع <span dir="ltr">Total</span>
                </td>
                <td className={td}>{num(total.pallets)}</td>
                <td className={td}>{num(total.cartons)}</td>
                {kind === 'border' ? (
                  <td className={td}>{total.kg ? `${money0(total.kg)}${noKg ? ' +' : ''}` : '—'}</td>
                ) : (
                  <td colSpan={4} className={td} />
                )}
              </tr>
            </tbody>
          </table>
        </div>
        {kind === 'border' && noKg && (
          <p className="no-print mt-2 text-2xs text-warn">بعض الأصناف بدون وزن للكرتونة في بطاقتها، فالوزن الإجمالي ناقص.</p>
        )}
        <SignLines
          names={kind === 'border' ? ['توقيع وختم المصنع · Shipper', 'السائق · Driver'] : ['أمين المستودع', 'السائق', 'المدير']}
        />
      </div>
    </Modal>
  );
}
