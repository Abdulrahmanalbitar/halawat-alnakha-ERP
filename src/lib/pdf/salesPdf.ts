import QRCode from 'qrcode';
import { MARK, WAVE } from '../../components/brand/mark';
import { arCartons } from '../ar';
import { fmtDate } from '../dates';
import { money, num } from '../format';
import { discText } from '../offers';
import type { PaperSide, SalesPaper } from '../salesPaper';
import { Sheet, type Materials, type Words } from './sheet';

const PLUM = '#3F1337',
  LILAC = '#C4A2D5',
  INK2 = '#4D4652',
  INK3 = '#7A7380',
  INK4 = '#A49EAA',
  LINE = '#ECE9EF',
  LINE2 = '#E1DCE5',
  GOLD = '#8A5E14';

export interface SalesPdf {
  paper: SalesPaper;
  /** The code of a tax invoice, or what stands in its place on a copy for the office. */
  seal: { code: string } | { text: string };
  /** What the paper has to say under the amounts: that it went out before the authority could answer, or that its data are a play. */
  notes?: string[];
  /** The electronic invoice, sent along inside. */
  xml?: { name: string; body: Uint8Array };
  made: Date;
}

const ids = (s: PaperSide): [string, string][] =>
  (
    [
      ['الرقم الضريبي', s.vatNo],
      ['السجل التجاري', s.crNo],
    ] as const
  ).flatMap(([k, v]) => (v ? [[k, v]] : []));

/** An invoice or a credit note as a file for the customer. It looks like the printed one. */
export async function salesPdf({ paper: p, seal, notes = [], xml, made }: SalesPdf, m: Materials): Promise<Uint8Array> {
  const s = new Sheet(m, { title: `${p.title} ${p.no}`, author: p.seller.name, made }),
    { doc, left, right } = s,
    all = right - left;

  // Who the company is on one side, what the paper is on the other
  const top = s.y,
    LOGO = 39,
    title: Words = { text: p.title, size: 13, bold: true },
    side = Math.max(s.width(title), 60),
    room = all - LOGO - 9 - side - 14;
  s.plain(() => {
    doc
      .save()
      .translate(right - LOGO, top)
      .scale(LOGO / 1050)
      .translate(-13.5, 35);
    doc.path(MARK).fill(PLUM).path(WAVE).fill(LILAC).restore();
  });
  const facts: Words[] = [
    ...s.wrap({ text: p.seller.name, size: 14.5, bold: true, color: PLUM }, room),
    ...s.wrap({ text: p.seller.place, size: 7.9, color: INK3 }, room),
    ...s.wrap(
      {
        text: ids(p.seller)
          .map(x => x.join(' '))
          .join('   '),
        size: 7.9,
        color: INK3,
      },
      room,
    ),
  ];
  let y = top;
  s.part('P', () => (y = s.write(facts, left + side + 14, top - 2, room)));
  s.part('H1', () => s.write([title], left, top, side, 'left'));
  s.part('P', () => s.write([{ text: p.en, size: 8.6, color: INK3, ltr: true }], left, top + 20, side + 60, 'left'));
  s.y = Math.max(y, top + LOGO) + 11;
  s.rule(s.y, PLUM, 1.5);

  // The customer, the facts, and the code
  s.y += 15;
  const QR = 'code' in seal && seal.code.length > 200 ? 113 : 78,
    GAP = 18,
    col = (all - QR - 2 * GAP) / 2,
    start = s.y;
  let low = start + QR;
  s.part('P', () => {
    const c = p.buyer,
      small = (text: string): Words[] => (text ? s.wrap({ text, size: 8.6, color: INK3 }, col) : []);
    const end = s.write(
      [
        { text: 'العميل / Customer', size: 7.9, bold: true, color: INK3 },
        ...s.wrap({ text: c.name, size: 9.6, bold: true }, col),
        ...small(c.place),
        ...ids(c).flatMap(x => small(x.join(' '))),
      ],
      right - col,
      start,
      col,
    );
    low = Math.max(low, end);
  });
  y = start;
  for (const f of p.facts) {
    const name: Words = { text: f.name, size: 8.6, color: INK3 },
      value = s.wrap({ text: f.value, size: 8.6, bold: true }, col - s.width(name) - 10),
      at = y;
    s.part('P', () => {
      s.write([name], left + QR + GAP, at, col);
      y = s.write(value, left + QR + GAP, at, col, 'left') + 1.5;
    });
  }
  low = Math.max(low, y);
  if ('code' in seal) {
    const { modules } = QRCode.create(seal.code, { errorCorrectionLevel: 'M' }),
      dot = QR / modules.size;
    s.part(
      'Figure',
      () => {
        for (let r = 0; r < modules.size; r++)
          for (let c = 0; c < modules.size; c++) {
            let n = c;
            while (n < modules.size && modules.get(r, n)) n++;
            if (n > c) doc.rect(left + c * dot, start + r * dot, (n - c) * dot, dot);
            c = n;
          }
        doc.fill('#1E1A21');
      },
      { alt: 'رمز QR للفاتورة' },
    );
  } else {
    s.plain(() => doc.save().lineWidth(0.6).roundedRect(left, start, QR, QR, 9).dash(2.5, { space: 2 }).stroke(LINE2).restore());
    s.part('P', () => {
      const text = s.wrap({ text: seal.text, size: 7.9, color: INK3 }, QR - 12);
      s.write(text, left + 6, start + (QR - Sheet.height(text)) / 2, QR - 12, 'center');
    });
  }

  // The goods
  s.y = low + 14;
  const figure = (n: number, bold = false): Words[] => [{ text: money(n), size: 8.6, bold }];
  s.table(
    [
      { head: '#', wide: 22 },
      { head: 'الصنف', wide: all - 22 - 76 - 36 - 47 - 47 - 53 - 47 - 58 },
      { head: 'الدفعة والانتهاء', wide: 76 },
      { head: 'الكمية', wide: 36, side: 'left' },
      { head: 'السعر', wide: 47, side: 'left' },
      { head: 'الخصم', wide: 47, side: 'left' },
      { head: 'الصافي', wide: 53, side: 'left' },
      { head: 'الضريبة 15%', wide: 47, side: 'left' },
      { head: 'الإجمالي شامل الضريبة', wide: 58, side: 'left' },
    ],
    p.rows.map((r, k) => [
      [{ text: String(k + 1), size: 8.6, color: INK4 }],
      [
        { text: r.name, size: 9 },
        ...(r.free > 0 ? [{ text: `منها ${arCartons(r.free)} مجاناً ضمن العرض`, size: 7.5, color: GOLD }] : []),
        ...(r.nameEn ? [{ text: r.nameEn, size: 7.5, color: INK4, ltr: true }] : []),
      ],
      [
        { text: r.lot, size: 8.2 },
        { text: `ينتهي ${fmtDate(r.expiry)}`, size: 7.5, color: INK3 },
      ],
      [{ text: num(r.qty), size: 8.6 }],
      figure(r.price),
      r.off > 0
        ? [...figure(r.off), { text: discText(r.offPct), size: 7.5, color: INK3 }]
        : [{ text: '—', size: 8.6, color: INK4 }],
      figure(r.net),
      figure(r.vat),
      figure(r.total, true),
    ]),
    { head: PLUM, line: LINE },
  );

  // The amounts, in figures and in words
  const t = p.totals,
    sums: [string, string][] = [
      ['المجموع قبل الخصم', money(t.subtotal)],
      ...(t.discount > 0 ? ([['الخصم', `(${money(t.discount)})`]] as [string, string][]) : []),
      ['الخاضع للضريبة', money(t.net)],
      ['ضريبة القيمة المضافة 15%', money(t.vat)],
    ],
    BOX = 216,
    BAR = 31,
    STEP = 17;
  const below = [...notes.map(text => ({ text, color: INK2 })), ...(p.foot ? [{ text: p.foot, color: INK3 }] : [])].map(x =>
    s.wrap({ ...x, size: 7.9 }, all),
  );
  s.y += 12;
  // What stands under the amounts stays with them. Only the company's own conditions can be so long that they do not
  s.room(
    sums.length * STEP +
      BAR +
      16 +
      Math.min(
        below.reduce((n, x) => n + Sheet.height(x) + 14, 0),
        150,
      ),
  );
  const from = s.y;
  s.part('P', () =>
    s.write(s.wrap({ text: p.words, size: 8.6, color: INK3 }, all - BOX - 40), left + BOX + 40, from, all - BOX - 40),
  );
  sums.forEach(([k, v], i) =>
    s.part('P', () => {
      s.write([{ text: k, size: 9.2, color: INK3 }], left, from + i * STEP, BOX);
      s.write([{ text: v, size: 9.2, bold: true }], left, from + i * STEP, BOX, 'left');
    }),
  );
  const bar = from + sums.length * STEP + 4;
  s.plain(() => doc.roundedRect(left, bar, BOX, BAR, 9).fill(PLUM));
  s.part('P', () => {
    s.write([{ text: 'الإجمالي شامل الضريبة', size: 9.2, color: '#FFFFFF' }], left + 11, bar + 8.5, BOX - 22);
    s.write([{ text: `${money(t.total)} ر.س`, size: 12.5, bold: true, color: '#FFFFFF' }], left + 11, bar + 6, BOX - 22, 'left');
  });
  s.y = bar + BAR + 12;

  for (const lines of below) {
    s.rule(s.y, LINE);
    s.y += 6;
    for (const l of lines) {
      s.room(Sheet.lead(l));
      s.part('P', () => (s.y = s.write([l], left, s.y, all)));
    }
    s.y += 8;
  }

  if (xml)
    doc.file(xml.body, {
      name: xml.name,
      type: 'application/xml',
      relationship: 'Alternative',
      description: `${p.en} ${p.no} (UBL 2.1)`,
      creationDate: made,
      modifiedDate: made,
    });
  return s.end((page, of) => ({
    right: { text: `${p.title} ${p.no}`, size: 7, color: INK4 },
    center: xml && { text: 'ملف الفاتورة الإلكتروني (XML) مرفق داخل هذا الملف', size: 7, color: INK4 },
    left: { text: `صفحة ${page} من ${of}`, size: 7, color: INK4 },
  }));
}
