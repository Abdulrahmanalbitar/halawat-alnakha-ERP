import { describe, expect, it } from 'vitest';
import { companyDB } from '../src/data/seed/empty';
import { stockOf } from '../src/data/engine';
import { buildImport, defaultUse, issuesText, packing, taskDates, type ImportOptions } from '../src/lib/import/build';
import { scanBook, type FileScan } from '../src/lib/import/tables';
import { XlsxError, cellRef, readXlsx } from '../src/lib/xlsx';
import { STYLES, expectHealthy, run, sheetXml, workbook, zip, type Cell } from './helpers';

const TODAY = '2027-01-14';
const f = (v: string | number, formula = 'A1'): Cell => ({ f: formula, v });

describe('reading an Excel file', () => {
  it('reads texts, numbers, dates, formulas and hidden sheets', async () => {
    const b = await readXlsx(
      workbook(
        { الأول: [['اسم & <رمز>', 12.5, { d: '2027-03-01' }], [], [null, f(7), f('نص'), { f: 'B9' }, true]], مخفي: [['سر']] },
        ['مخفي'],
      ),
    );
    expect(b.sheets.map(s => [s.name, s.hidden])).toEqual([
      ['الأول', false],
      ['مخفي', true],
    ]);
    const [r1, , r3] = b.sheets[0].rows;
    expect(r1!.map(c => c.v)).toEqual(['اسم & <رمز>', 12.5, '2027-03-01']);
    expect(r1![2].date).toBe(true);
    expect(r3!.slice(1).map(c => [c.v, c.f])).toEqual([
      [7, 'A1'],
      ['نص', 'A1'],
      [null, 'B9'],
      [true, undefined],
    ]);
  });
  it('reads files of other programs: prefixes, texts inside the cells, no compression, dates of old Macs', async () => {
    const page = sheetXml([['نص داخل الخلية', { d: '2027-03-01' }]], s => `<c t="inlineStr"><is><r><t>${s}</t></r></is></c>`),
      parts = {
        'xl/workbook.xml':
          '<x:workbook><x:workbookPr date1904="1"/><x:sheets><x:sheet name="1" sheetId="1" r:id="a"/></x:sheets></x:workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Target="/xl/worksheets/one.xml" Id="a"/></Relationships>',
        'xl/styles.xml': STYLES,
        'xl/worksheets/one.xml': page.replace(/<(\/?)(\w)/g, '<$1x:$2'),
      },
      [row] = (await readXlsx(zip(parts, false))).sheets[0].rows;
    expect(row!.map(c => c.v)).toEqual(['نص داخل الخلية', '2031-03-02']);
  });
  it('explains what is wrong with a file it cannot read', async () => {
    const old = new Uint8Array(600);
    old.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const damaged = workbook({ ورقة: [['أ']] });
    damaged.fill(0xff, 45, 80);
    await expect(readXlsx(old)).rejects.toThrow(/كلمة مرور/);
    await expect(readXlsx(new TextEncoder().encode('ليس ملف إكسل'))).rejects.toThrow(XlsxError);
    await expect(readXlsx(zip({ 'word/document.xml': '<w/>' }))).rejects.toThrow(/ليس ملف إكسل/);
    await expect(readXlsx(damaged)).rejects.toThrow(XlsxError);
  });
  it('names cells as Excel does', () =>
    expect([cellRef(0, 0), cellRef(5, 10), cellRef(9, 26), cellRef(0, 702)]).toEqual(['A1', 'K6', 'AA10', 'AAA1']));
});

// ---------- made-up files with the kinds of mistakes people make ----------
const STOCK: Record<string, Cell[][]> = {
  الأصناف: [
    ['حلويات التجربة'],
    [
      'كود المنتج',
      'الفئة',
      'وصف المنتج',
      'أحجام التعبئة',
      'الوزن',
      'تكلفة الكرتون (ريال)',
      'سعر الجملة',
      'سعر التجزئة',
      'رصيد أول المدة',
      'الوارد',
      'المبيعات',
      'الرصيد الحالي',
      'تاريخ الانتهاء',
    ],
    ['901', 'سكاكر', 'صنف ألف', 'الطرد (250غ) 20 كيس', '5 Kg', 50, 90, 100, 30, f(5), f(12), f(23), { d: '2027-12-01' }],
    ['902', 'سكاكر', 'صنف باء', 'الطرد (100غ) 12 علبة', '2 Kg', 40, 70, 80, 10, f(0), f(0), f(10), null],
    ['902', 'سكاكر', 'صنف جيم', '24 علبة', '80 غ', 30, 25, 60, 10, 0, 0, f(10), { d: '2026-12-01' }],
    [905, 'سكاكر', 'صنف دال', '10 كيس', '1 Kg', null, 20, 25, 8, f(0), f(0), f(8), null],
    ['906', 'سكاكر', 'صنف هاء', '10 كيس', '1 Kg', 15, 30, 35, 2, f(0), f(5), f(-3), null],
    ['الإجمالي', null, null, null, null, null, null, null, f(60)],
  ],
  الوارد: [
    ['التاريخ', 'رقم الفاتورة / الشحنة', 'وصف المنتج', 'الكمية الواردة'],
    [{ d: '2027-01-05' }, 'W-1', 'صنف ألف', 5],
  ],
  'سجل المبيعات': [
    ['التاريخ', 'رقم الفاتورة', 'اسم العميل', 'وصف المنتج', 'الكمية المباعة'],
    [{ d: '2027-01-06' }, 'F-1', 'أسواق التجربة', 'صنف الف', 12],
    [{ d: '2027-01-07' }, 'F-2', 'أسواق التجربة', 'صنف هاء', 5],
    [{ d: '2027-01-07' }, 'F-3', 'أسواق التجربة', 'صنف غير موجود', 1],
  ],
  الملخص: [['مجموع القيمة', f(1000)]],
};
const PEOPLE: Record<string, Cell[][]> = {
  الأهداف: [
    ['هدف الفريق 80,000 ريال في الشهر'],
    [
      'اسم المندوب',
      'القطاع',
      'المنطقة',
      'الهدف الشهري',
      'الهدف اليومي (24 يوم)',
      'الزيارات أسبوعياً',
      'حسابات جديدة / شهر',
      'نسبة العمولة',
      'رقم الجوال',
    ],
    ['المندوب 1', 'الجملة', 'الرياض', 50000, f(2083), 60, 8, 0.02, '٠٥٥٠٠٠٠٠٠٠'],
    ['سامي التجريبي', 'المعارض', 'الدمام', 30000, f(1250), 60, 8, 0.025, 550000001],
  ],
  العملاء: [
    [
      'كود العميل',
      'اسم العميل',
      'نوع المنشأة',
      'السجل التجاري',
      'الرقم الضريبي',
      'المدينة',
      'الحي',
      'المالك',
      'الجوال',
      'حالة الحساب',
      'نوع التعامل',
      'الحد الائتماني',
      'مدة السداد',
      'المندوب',
      'تاريخ فتح الحساب',
    ],
    [
      'C-011',
      'أسواق التجربة',
      'سوبر ماركت',
      '1010000000',
      '300000000000003',
      'مكة',
      'العزيزية',
      'مالك أول',
      '0550000002',
      'نشط',
      'آجل',
      10000,
      '30 يوم',
      'سامي',
      '15/03/2025',
    ],
    ['C-012', 'معرض التجربة', 'معرض', '123', '555', 'الرياض', '', '', '', 'نشط', 'آجل', null, null, 'المندوب 1', null],
    [
      'C-013',
      'بقالة التجربة',
      'بقالة',
      null,
      null,
      'أبها',
      '',
      'مالك ثالث',
      '0550000003',
      'عميل محتمل',
      'نقدي',
      null,
      null,
      'خالد',
      null,
    ],
    ['C-011', 'مؤسسة التجربة', 'مؤسسة', null, null, 'جدة', '', '', '0550000004', 'موقوف', 'نقدي', null, null, '', null],
  ],
  الفواتير: [
    ['رقم الفاتورة', 'تاريخ الفاتورة', 'اسم العميل', 'قيمة الفاتورة', 'مدة السداد', 'المبلغ المسدد'],
    ['A-1', { d: '2026-12-20' }, 'أسواق التجربة', 1150, 30, 150],
    ['A-2', { d: '2026-12-21' }, 'أسواق التجربة', 500, 30, 500],
    ['A-1', { d: '2026-12-22' }, 'أسواق التجربة', 700, 30, 0],
  ],
  الزيارات: [
    [
      'التاريخ',
      'اسم المندوب',
      'المدينة / المنطقة',
      'اسم العميل',
      'تصنيف العميل',
      'هدف الزيارة',
      'تقديم عينات',
      'نتيجة الزيارة',
      'حالة الزيارة',
    ],
    [{ d: '2027-01-10' }, 'سامي', 'الدمام - النور', 'متجر التجربة', 'عميل جديد', 'فتح حساب', 'نعم', 'مهتم', 'مكتملة'],
    [{ d: '2027-01-20' }, 'سامي', 'مكة', 'أسواق التجربة', 'عميل حالي', 'تحصيل', 'لا', null, 'مجدولة'],
    [null, 'سامي', 'مكة', 'أسواق التجربة', 'عميل حالي', 'تحصيل', 'لا', null, 'مجدولة'],
  ],
  المهام: [
    ['المرحلة', 'المهمة', 'المسؤول', 'التوقيت', 'الحالة'],
    ['الأولى', 'مهمة ألف', 'المدير', 'الأسبوع 1', 'مكتمل'],
    ['الأولى', 'مهمة باء', 'المدير', 'الأسبوع 3 - 4', 'لم يبدأ'],
    ['الثانية', 'مهمة جيم', 'المدير', 'كل خميس', 'لم يبدأ'],
  ],
};
const scan = async (name: string, x: Record<string, Cell[][]>) => scanBook(name, await readXlsx(workbook(x)));
const options = (scans: FileScan[], x: Partial<ImportOptions> = {}): ImportOptions => ({
  use: defaultUse(scans),
  vatIncluded: false,
  expiry: {},
  planStart: '2027-01-02',
  today: TODAY,
  ...x,
});

describe('finding the lists', () => {
  it('knows each sheet by its titles and leaves the rest', async () => {
    const [a, b] = [await scan('stock', STOCK), await scan('people', PEOPLE)];
    expect(a.tables.map(t => [t.kind, t.rows.length])).toEqual([
      ['products', 5],
      ['stockIn', 1],
      ['sales', 3],
    ]);
    expect(a.other).toEqual(['الملخص']);
    expect(b.tables.map(t => t.kind)).toEqual(['targets', 'customers', 'dues', 'dayVisits', 'tasks']);
    expect(b.goal).toBe(80000);
  });
  it('does not bring in rows that only show how a list is filled', async () => {
    const s = await scan('x', {
      العملاء: [
        ['كود العميل', 'اسم العميل', 'رقم الجوال', 'ملاحظات'],
        ['C-001', 'شركة المثال', '0550000000', 'نموذج توضيحي'],
      ],
      المعارض: [
        ['كود المعرض', 'اسم العميل', 'اسم المعرض', 'حالة العرض'],
        ['S-01', 'شركة المثال', 'فرع المثال', 'ممتاز'],
      ],
    });
    expect(s.tables.map(t => t.example)).toEqual([true, true]);
    expect(Object.values(defaultUse([s]))).toEqual([false, false]);
  });
});

describe('building the import', () => {
  it('turns goods into items and stock, and names every mistake with its cell', async () => {
    const s = [await scan('stock', STOCK)],
      { data, issues } = buildImport(s, options(s), companyDB()),
      text = issuesText(issues);
    expect(data.products.map(p => [p.id, p.unitsPerCarton, p.cartonKg])).toEqual([
      ['901', 20, 5],
      ['902', 12, 1.2],
      ['902-2', 24, 1.92],
      ['905', 10, 1],
      ['906', 10, 1],
    ]);
    // opening 30, in 5, out 12
    expect(data.opening).toEqual([{ productId: '901', qty: 23, unitCost: 50, expiryDate: '2027-12-01' }]);
    expect(data.pending).toEqual([
      { productId: '902', qty: 10, unitCost: 40 },
      { productId: '902-2', qty: 10, unitCost: 30 },
    ]);
    for (const part of [
      /الكود 902 مكتوب لصنفين/, // one code for two items
      /«صنف باء» مكتوب 2 كغ، والتعبئة .* تساوي 1\.2 كغ/, // the packing does not give the weight
      /سعر جملة «صنف جيم» \(25\) أقل من تكلفته \(30\)/,
      /صلاحية «صنف جيم» انتهت/,
      /أصناف لها رصيد بدون تكلفة: صنف دال/,
      /المبيعات المسجلة من «صنف هاء» أكثر من المتوفر/,
      /أصناف غير موجودة في قائمة الأصناف: صنف غير موجود/,
      /لا يوضح هل أسعار البيع قبل الضريبة/,
      /محسوب بمعادلة، لكن هذه الخانات مكتوب فيها 0 باليد/,
    ])
      expect(text).toMatch(part);
    expect(issues.find(i => i.text.includes('الكود 902'))!.where!.cells).toEqual(['A5']);
    expect(issues.find(i => i.text.includes('باليد'))!.where!.cells).toEqual(['J5']);
  });
  it('takes VAT out of the prices when the file includes it, and an expiry date typed on the screen', async () => {
    const s = [await scan('stock', STOCK)],
      { data } = buildImport(s, options(s, { vatIncluded: true, expiry: { '902': '2027-08-01' } }), companyDB());
    expect(data.products[0]).toMatchObject({ priceWholesale: 78.26, priceRetail: 86.96 });
    expect(data.opening.map(l => l.productId)).toEqual(['901', '902']);
  });
  it('links reps, customers, leads, visits and open invoices to each other', async () => {
    const s = [await scan('people', PEOPLE)],
      { data, issues } = buildImport(s, options(s), companyDB()),
      text = issuesText(issues),
      sami = data.reps.find(r => r.name === 'سامي التجريبي')!,
      shop = data.customers.find(c => c.name === 'أسواق التجربة')!;
    expect(data.plan).toEqual({ goal: 80000, workDays: 24 });
    expect(data.reps[0]).toMatchObject({ target: 50000, commissionPct: 2, phone: '0550000000' });
    expect(sami).toMatchObject({ commissionPct: 2.5, phone: '0550000001' });
    // «سامي» is found by the first name, «خالد» is in no list
    expect(shop).toMatchObject({
      id: 'C-011',
      city: 'مكة المكرمة',
      repId: sami.id,
      creditLimit: 10000,
      termsDays: 30,
      since: '2025-03-15',
    });
    expect(data.reps.at(-1)).toMatchObject({ name: 'خالد', target: 0 });
    expect(data.customers.map(c => c.id)).toEqual(['C-011', 'C-012', 'C-014']);
    expect(data.customers[2].status).toBe('hold');
    expect(data.leads.map(l => l.name)).toEqual(['بقالة التجربة', 'متجر التجربة']);
    expect(data.dues).toEqual([
      {
        id: 'A-1',
        customerId: 'C-011',
        date: '2026-12-20',
        dueDate: '2027-01-19',
        amount: 1000,
        note: expect.stringContaining('1,150'),
      },
    ]);
    expect(data.visits.map(v => [v.date, v.status, v.goal, v.leadId ?? v.customerId])).toEqual([
      ['2027-01-10', 'done', 'open', data.leads[1].id],
      ['2027-01-20', 'planned', 'collect', 'C-011'],
    ]);
    for (const part of [
      /أسماء المناديب غير مكتوبة: المندوب 1/,
      /الكود C-011 مكتوب لعميلين/,
      /الرقم الضريبي غير صحيح .*: معرض التجربة/,
      /السجل التجاري يجب أن يكون 10 أرقام: معرض التجربة/,
      /آجل بدون حد ائتماني: معرض التجربة/,
      /رقم الفاتورة A-1 مكرر/,
      /بدون تاريخ/,
      /بدون هدف: خالد/,
    ])
      expect(text).toMatch(part);
  });
  it('opens a company whose books are balanced, and a second import doubles nothing', async () => {
    const s = [await scan('stock', STOCK), await scan('people', PEOPLE)],
      db = companyDB(),
      day = (t: string) => run(db, t, buildImport(s, options(s, { expiry: { '902': '2027-08-01' } }), db).data, TODAY);
    day('companyStart');
    expectHealthy(db);
    const size = () =>
        [db.products, db.batches, db.customers, db.reps, db.leads, db.visits, db.invoices, db.tasks, db.pendingStock!].map(
          l => l.length,
        ),
      first = size();
    expect(stockOf(db, '901')).toBe(23);
    day('companyImport');
    expect(size()).toEqual(first);
    expectHealthy(db);
  });
});

describe('reading what people write', () => {
  it.each([
    ['الطرد (250غ) 20 كيس', '5 Kg', { units: 20, kg: 5, expected: undefined, pack: '20 كيس × 250 غ' }],
    ['الطرد (250غ) 20 كيس', '6 كغ', { kg: 6, expected: 5 }],
    ['٢٤ علبة', '80 غ', { units: 24, kg: 1.92, perBox: true }],
    ['12 علبة * 24 قطعة', '', { units: 24, kg: 0 }],
    ['', '3.5 كيلو', { units: 1, kg: 3.5 }],
  ])('packing: %s / %s', (pack, weight, want) => expect(packing(pack, weight)).toMatchObject(want));
  it('turns the weeks of the plan into dates', () => {
    expect(taskDates('الأسبوع 1', '2027-01-02')).toEqual({ from: '2027-01-02', to: '2027-01-07' });
    expect(taskDates('الأسبوع ٣ - ٤', '2027-01-02')).toEqual({ from: '2027-01-16', to: '2027-01-28' });
    expect(taskDates('كل خميس', '2027-01-02')).toMatchObject({ from: '2027-01-02', repeat: 'كل خميس' });
  });
});
