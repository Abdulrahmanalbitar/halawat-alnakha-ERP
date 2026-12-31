import { copyFileSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { START, customer } from './helpers';
import { FIRST, authority, tlv, type Authority } from './authority';
import { BOSS, hired, office, opened, type Device, type Office } from './office';
import { heldBack } from '../src/lib/einvoice/paper';

vi.setConfig({ testTimeout: 30000 });

const ADDRESS = { street: 'طريق الملك فهد', building: '1234', plot: '', district: 'الصفا', city: 'جدة', postal: '23434' },
  COMPANY = { name: 'شركة تجريبية للأغذية', vatNo: '399999999900003', crNo: '4030000001', ...ADDRESS };
let zatca: Authority,
  offices: Office[] = [];
const clock = (at: string) => vi.setSystemTime(new Date(`${at}+03:00`));
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-14T10:30:00+03:00') });
  zatca = await authority();
});
afterEach(async () => {
  for (const o of offices) await o.close();
  offices = [];
  await zatca.close();
  vi.useRealTimers();
});
const at = async (data?: string) => {
  const o = await office({ gate: zatca.url, data });
  offices.push(o);
  return o;
};
const shut = async (o: Office) => {
  offices = offices.filter(x => x !== o);
  await o.close();
};
/** Waits for something that the server does by itself. */
const until = async (what: () => unknown) => {
  for (let i = 0; !(await what()); i++) {
    if (i > 1000) throw new Error(`It did not happen: ${what}`);
    await new Promise(done => setTimeout(done, 5));
  }
};
/** The made-up company with its national address, a business customer and a shop. */
async function firm(o: Office, company: object = COMPANY) {
  const boss = await opened(o, {
    ...START,
    customers: [
      customer('C-0002', { vatNo: '311111111111113', crNo: '4030000002', ...ADDRESS }),
      customer('C-0003', { repId: 'R-02' }),
      customer('C-0004', { vatNo: '322222222222223', city: 'جدة' }),
    ],
    dues: [],
  });
  const r = await boss.act('companySave', { company });
  if (!r.ok) throw new Error(r.error);
  return boss;
}
const link = async (o: Office, boss: Device, x: object = {}) => {
  const r = await boss.post('/api/zatca/link', { code: zatca.mood.code, password: BOSS.password, ...x });
  await until(() => !(o.envoy.state() as { step?: object }).step);
  return r;
};
const go = (boss: Device) => boss.post('/api/zatca/start', { password: BOSS.password });
/** A company whose invoices go to the authority. */
async function linked(o: Office) {
  const boss = await firm(o);
  await link(o, boss);
  expect((await go(boss)).body).toMatchObject({ link: { usable: true } });
  return boss;
}
const sale = (x: object = {}) => ({
  date: '2027-01-14',
  time: '10:30',
  customerId: 'C-0002',
  repId: 'R-01',
  channel: 'warehouse',
  payment: 'credit',
  items: [{ productId: 'P-1', qty: 3, price: 90, discPct: 10 }],
  ...x,
});
const sold = async (d: Device, x: object = {}) => {
  const r = await d.act('invoice', sale(x));
  if (!r.ok) throw new Error(r.error);
  return r.ref as string;
};
const doc = (o: Office, id: string) =>
  (o.books.db.invoices.find(i => i.id === id) ?? o.books.db.creditNotes.find(n => n.id === id))!;
const status = (o: Office, id: string) => doc(o, id).zatca.status;
const rested = (o: Office) => until(() => !(o.envoy as unknown as { busy: boolean }).busy);
const settled = (o: Office, ...ids: string[]) => until(() => ids.every(id => status(o, id) !== 'pending'));
const real = () => zatca.came.filter(c => c.way !== 'check' && c.env === 'core');
/** Every document counts one more than the one before it and names its hash, in each unit from the start. */
function unbroken(list = real()) {
  const last = new Map<string, { icv: number; hash: string }>(),
    seen = new Set<string>();
  for (const c of list) {
    if (seen.has(c.hash)) continue;
    seen.add(c.hash);
    const { icv, hash } = last.get(c.serial) ?? { icv: 0, hash: FIRST };
    expect([c.icv, c.pih]).toEqual([icv + 1, hash]);
    last.set(c.serial, c);
  }
}

describe('the link to the tax authority', () => {
  it('begins with the data of the company, goes through the six checks and then brings a certificate', async () => {
    const o = await at(),
      boss = await firm(o, { ...COMPANY, street: '', postal: '' }),
      ask = (x: object = {}) => boss.post('/api/zatca/link', { code: '123456', password: BOSS.password, ...x });
    expect((await ask()).body.error).toBe('أكمل بيانات الشركة أولاً: الشارع، الرمز البريدي');
    expect((await boss.act('companySave', { company: { postal: '123' } })).error).toMatch(/5 أرقام/);
    await boss.act('companySave', { company: COMPANY });
    expect((await ask({ password: 'wrong password' })).status).toBe(401);
    expect((await ask({ code: '12' })).body.error).toMatch(/6 أرقام/);
    expect((await go(boss)).body.error).toMatch(/أكمل الربط/);
    // A code that ran out
    await link(o, boss, { code: '999999' });
    expect((await boss.get('/api/zatca')).body).toMatchObject({ failed: expect.stringMatching(/أنشئ رمزاً جديداً/) });
    expect(zatca.units).toHaveLength(0);
    // Down, and then not
    zatca.mood.down = true;
    await link(o, boss);
    expect((await boss.get('/api/zatca')).body.failed).toMatch(/لم نصل إلى زاتكا/);
    zatca.mood.down = false;
    zatca.mood.status = 503;
    await link(o, boss);
    expect((await boss.get('/api/zatca')).body.failed).toMatch(/لا تجيب الآن \(503\)/);
    zatca.mood.status = undefined;
    await link(o, boss);
    expect((await boss.get('/api/zatca')).body).toMatchObject({ link: { ends: '2032-01-14', usable: true }, waiting: 0 });
    expect(zatca.came.map(c => [c.way, c.type, c.simplified, c.odd])).toEqual(
      [false, true].flatMap(small => ['388', '381', '383'].map(type => ['check', type, small, []])),
    );
    unbroken(zatca.came);
    // Until somebody starts it, the papers stay copies for the office
    expect(status(o, await sold(boss))).toBe('off');
    expect((await boss.get('/api/session')).body.zatca).toBeUndefined();
    expect((await go(boss)).status).toBe(200);
    expect(o.books.db.zatca).toMatchObject({ stage: 'linked', since: '2027-01-14T10:30' });
  });

  it('keeps the key and the secret out of the file, the copies and every answer', async () => {
    const o = await at(),
      boss = await linked(o);
    await until(() => o.store.one('SELECT 1 FROM units'));
    o.store.copyTo(join(o.data, 'copy.db'));
    const secrets = zatca.units.map(u => u.secret);
    for (const file of readdirSync(o.data).map(f => join(o.data, f))) {
      if (statSync(file).isDirectory()) continue;
      const text = readFileSync(file).toString('latin1');
      expect(text).not.toMatch(/PRIVATE KEY/);
      for (const s of secrets) expect(text.includes(s)).toBe(false);
    }
    const seen = JSON.stringify([
      (await boss.get('/api/zatca')).body,
      (await boss.get('/api/state')).body,
      (await boss.get('/api/backup')).body,
    ]);
    for (const u of zatca.units) for (const s of [u.secret, u.token]) expect(seen).not.toContain(s);
  });

  it('is for the manager alone, and asks for his password', async () => {
    const o = await at(),
      boss = await firm(o),
      acc = await hired(o, boss, 'acc', 'accountant');
    for (const path of ['link', 'start', 'try'])
      expect((await acc.post(`/api/zatca/${path}`, { code: '123456', password: 'x' })).status).toBe(403);
    expect((await acc.get('/api/zatca')).status).toBe(403);
    expect((await boss.post('/api/zatca/start', {})).status).toBe(401);
    // What the server writes by itself cannot be sent by anyone, and nobody says that he is linked
    expect((await boss.act('zatcaAnswer', { id: 'INV-2027-00001', status: 'cleared' })).ok).toBe(false);
    expect((await boss.act('zatcaStart', { stage: 'linked' })).ok).toBe(false);
    expect((await acc.act('zatcaStart', { stage: 'phase1' })).refused).toBe(true);
  });

  it('tries copies of the last papers without a word in the books', async () => {
    const o = await at(),
      boss = await firm(o),
      ids = [
        await sold(boss),
        await sold(boss, { customerId: 'C-0003' }),
        await sold(boss, { customerId: 'C-0004' }),
        await sold(boss),
      ],
      note = (
        await boss.act('creditNote', {
          date: '2027-01-14',
          invoiceId: ids[0],
          lines: [{ batchId: doc(o, ids[0]).lines[0].batchId, qty: 1 }],
          reason: 'كرتون تالف',
          restock: false,
        })
      ).ref,
      { v } = o.books;
    expect((await boss.post('/api/zatca/try')).status).toBe(409);
    zatca.mood.warn = 'BR-KSA-98';
    await link(o, boss, { trial: true });
    const { tried, trial, link: none } = (await boss.get('/api/zatca')).body;
    expect([trial.usable, none]).toEqual([true, undefined]);
    // One full invoice for each customer; one customer has no address yet
    expect(tried.list).toEqual([
      { id: ids[3], state: 'remark', text: 'BR-KSA-98: تنبيه' },
      { id: ids[2], state: 'missing', text: 'بيانات ناقصة: الشارع، رقم المبنى، الحي، الرمز البريدي' },
      { id: ids[1], state: 'remark', text: 'BR-KSA-98: تنبيه' },
      { id: note, state: 'remark', text: 'BR-KSA-98: تنبيه' },
    ]);
    expect(zatca.came.filter(c => c.way !== 'check').map(c => [c.env, c.no, c.odd])).toEqual(
      [ids[3], ids[1], note].map(id => ['simulation', id, []]),
    );
    expect(o.books.v).toBe(v);
    zatca.mood.warn = undefined;
    zatca.mood.refuse = c => (c.no === ids[1] ? 'BR-KSA-71' : undefined);
    await boss.post('/api/zatca/try');
    await until(() => !(o.envoy.state() as { step?: object }).step);
    expect((await boss.get('/api/zatca')).body.tried.list.map((x: { state: string }) => x.state)).toEqual([
      'fine',
      'missing',
      'rejected',
      'fine',
    ]);
    unbroken(zatca.came.filter(c => c.way !== 'check'));
    expect(o.store.one('SELECT count(*) AS n FROM einvoices')).toEqual({ n: 0 });
  });
});

describe('tax invoices', () => {
  it('are approved or reported, each with its seal and its place in the chain', async () => {
    const o = await at(),
      boss = await linked(o),
      full = await sold(boss),
      small = await sold(boss, { customerId: 'C-0003', repId: 'R-02', payment: 'cash' });
    await settled(o, full, small);
    expect([status(o, full), status(o, small)]).toEqual(['cleared', 'reported']);
    const note = (
      await boss.act('creditNote', {
        date: '2027-01-14',
        invoiceId: full,
        lines: [{ batchId: doc(o, full).lines[0].batchId, qty: 1 }],
        reason: 'كرتون تالف',
        restock: false,
      })
    ).ref;
    await settled(o, note);
    expect(real().map(c => [c.no, c.way, c.type, c.simplified, c.status, c.odd])).toEqual([
      [full, 'clearance', '388', false, 200, []],
      [small, 'reporting', '388', true, 200, []],
      [note, 'clearance', '381', false, 200, []],
    ]);
    unbroken();
    // The customer gets the authority's version, and the shop the one that was printed at once
    const [a, b] = await Promise.all([full, small].map(async id => (await boss.get(`/api/einvoice?id=${id}`)).body));
    expect(Buffer.from(a.code, 'base64').toString()).toBe(`approved ${a.uuid}`);
    expect(tlv(b.code)).toHaveLength(9);
    expect(tlv(b.code)[2].toString()).toBe('2027-01-14T10:30:00');
    expect(a.sendings).toMatchObject([{ way: 'clear', status: 200 }]);
    const file = await boss.get(`/api/einvoice/file?id=${full}`);
    expect(file.headers['content-disposition']).toBe(`attachment; filename="399999999900003_20270114T103000_${full}.xml"`);
    expect(file.body).toContain(a.code);
    expect(file.body).toContain(`<cbc:ID>${full}</cbc:ID>`);
    expect(real()[2].xml).toContain(`<cac:InvoiceDocumentReference>\n            <cbc:ID>${full}</cbc:ID>`);
  });

  it('stay as they are: nobody can change a sealed one, and the books cannot be begun anew', async () => {
    const o = await at(),
      boss = await linked(o),
      id = await sold(boss);
    await settled(o, id);
    expect(() => o.store.run("UPDATE einvoices SET hash = 'x'")).toThrow(/never changed/);
    expect(() => o.store.run('DELETE FROM einvoices')).toThrow(/never changed/);
    expect((await boss.post('/api/restart', { password: BOSS.password })).status).toBe(409);
    expect((await boss.act('zatcaStop', {})).error).toMatch(/لا يُوقف/);
    expect((await boss.act('companySave', { company: { vatNo: '300000000000003' } })).error).toMatch(/الرقم الضريبي/);
    expect((await boss.act('companySave', { company: { street: '' } })).error).toMatch(/الشارع/);
  });

  it('are refused at the desk when the authority would refuse them', async () => {
    const o = await at(),
      boss = await linked(o),
      say = async (x: object) => (await boss.act('invoice', sale(x))).error;
    expect(await say({ customerId: 'C-0004' })).toMatch(/أكمل في بطاقته: الشارع، رقم المبنى، الحي، الرمز البريدي/);
    expect(await say({ items: [{ productId: 'P-1', qty: 3, price: 90.125 }] })).toMatch(/أكثر من خانتين/);
    expect(real()).toHaveLength(0);
  });

  it('come back with the reason, are corrected, and go out again under the same number', async () => {
    const o = await at(),
      boss = await linked(o);
    zatca.mood.refuse = c => (c.xml.includes('311111111111113') ? 'BR-KSA-44' : undefined);
    const id = await sold(boss);
    await settled(o, id);
    expect(doc(o, id).zatca).toMatchObject({ status: 'rejected', error: 'BR-KSA-44: خطأ' });
    expect(heldBack('standard', doc(o, id).zatca)).toBe(true);
    // Part of a refused invoice cannot be returned
    const back = (qty: number) => ({
      date: '2027-01-14',
      invoiceId: id,
      lines: [{ batchId: doc(o, id).lines[0].batchId, qty }],
      reason: 'x',
      restock: true,
    });
    expect((await boss.act('creditNote', back(1))).error).toMatch(/صحّحها وأعد إرسالها/);
    clock('2027-01-14T11:05:00');
    expect((await boss.act('customerSave', { id: 'C-0002', patch: { vatNo: '333333333333333' } })).ok).toBe(true);
    expect((await boss.act('zatcaAgain', { id })).ok).toBe(true);
    await settled(o, id);
    expect(doc(o, id).zatca).toMatchObject({ status: 'cleared', again: 1, issued: '2027-01-14T11:05' });
    expect(doc(o, id).zatca.error).toBeUndefined();
    expect((await boss.act('zatcaAgain', { id })).ok).toBe(false);
    const [one, two] = real();
    expect([one.no, two.no, one.status, two.status, one.uuid === two.uuid]).toEqual([id, id, 400, 200, false]);
    expect(two.xml).toContain('<cbc:IssueTime>11:05:00</cbc:IssueTime>');
    unbroken();
    // A second one is given up instead: every carton comes back, and the authority hears nothing of it
    zatca.mood.refuse = () => 'BR-KSA-44';
    const lost = await sold(boss);
    await settled(o, lost);
    expect(
      (await boss.act('creditNote', { ...back(3), invoiceId: lost, lines: [{ batchId: doc(o, lost).lines[0].batchId, qty: 3 }] }))
        .ok,
    ).toBe(true);
    expect([status(o, lost), status(o, o.books.db.creditNotes.at(-1)!.id)]).toEqual(['off', 'off']);
    expect(real()).toHaveLength(3);
  });

  it('wait while the line is down, go out as they were sealed, and all of them once it is back', async () => {
    const o = await at(),
      boss = await linked(o);
    zatca.mood.down = true;
    const ids = [await sold(boss), await sold(boss, { customerId: 'C-0003', payment: 'cash' }), await sold(boss)];
    await rested(o);
    expect(ids.map(id => status(o, id))).toEqual(['pending', 'pending', 'pending']);
    // The customer waits five minutes for the approval, and then gets his paper without it
    expect(ids.map(id => heldBack(doc(o, id).customerId === 'C-0003' ? 'simplified' : 'standard', doc(o, id).zatca))).toEqual([
      true,
      false,
      true,
    ]);
    clock('2027-01-14T10:36:00');
    expect(heldBack('standard', doc(o, ids[0]).zatca)).toBe(false);
    for (const time of ['10:40', '10:45', '10:50', '11:10']) {
      clock(`2027-01-14T${time}:00`);
      o.envoy.work();
      await rested(o);
    }
    expect((await boss.get('/api/zatca')).body).toMatchObject({
      waiting: 3,
      trouble: expect.stringMatching(/لا تجيب الآن/),
      last: { status: 0 },
    });
    // Its answer is lost on the way: the same document goes there twice, and that is no fault
    zatca.mood.down = false;
    zatca.mood.lost = true;
    clock('2027-01-14T11:40:00');
    o.envoy.work();
    await until(() => real().length === 1);
    await rested(o);
    zatca.mood.lost = false;
    clock('2027-01-14T12:40:00');
    o.envoy.work();
    await settled(o, ...ids);
    expect(ids.map(id => status(o, id))).toEqual(['cleared', 'reported', 'cleared']);
    expect(new Set(real().map(c => c.hash)).size).toBe(3);
    expect(real().some(c => c.status === 208)).toBe(true);
    expect((await boss.get('/api/zatca')).body.trouble).toBeUndefined();
    unbroken(real().toSorted((a, b) => a.icv - b.icv));
  });

  it('are reported when the authority has switched its approval off', async () => {
    const o = await at(),
      boss = await linked(o);
    zatca.mood.status = 303;
    const id = await sold(boss);
    await settled(o, id);
    expect(status(o, id)).toBe('reported');
    expect(real().map(c => c.way)).toEqual(['reporting']);
    // No version of the authority: the paper carries our own code
    expect(tlv((await boss.get(`/api/einvoice?id=${id}`)).body.code)).toHaveLength(8);
  });

  it('get their answer in the books after a stop in between', async () => {
    const o = await at(),
      boss = await linked(o),
      own = o.books.own.bind(o.books);
    o.books.own = () => ({ ok: false, error: 'stopped' });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}),
      id = await sold(boss);
    await until(() => o.store.one("SELECT 1 FROM einvoices WHERE state = 'cleared'"));
    expect(status(o, id)).toBe('pending');
    o.books.own = own;
    await shut(o);
    const next = await at(o.data);
    next.envoy.work();
    expect(status(next, id)).toBe('cleared');
    expect(real()).toHaveLength(1);
    quiet.mockRestore();
  });

  it('go out in the name of a new unit when the authority takes nothing from the old one', async () => {
    const o = await at(),
      boss = await linked(o),
      first = await sold(boss);
    await settled(o, first);
    const acc = await hired(o, boss, 'acc', 'accountant'),
      hears = async (d: Device) => {
        const { v, seal } = (await d.get('/api/state')).body;
        let said = '';
        (await d.open(`/api/live?v=${v}&seal=${seal}`)).on('data', x => (said += x));
        return () => said.includes('event: session');
      },
      [manager, other] = [await hears(boss), await hears(acc)];
    zatca.mood.revoked.add(zatca.units[0].serial);
    const id = await sold(boss);
    // The manager's open screen learns by itself that something is wrong
    await until(manager);
    expect([o.envoy.needs, other()]).toEqual(['link', false]);
    expect(status(o, id)).toBe('pending');
    expect((await boss.get('/api/session')).body.zatca).toBe('link');
    expect((await boss.get('/api/zatca')).body.trouble).toMatch(/اربطه من جديد/);
    await link(o, boss);
    await settled(o, id);
    expect([status(o, id), doc(o, id).zatca.again, o.envoy.needs]).toEqual(['cleared', 1, undefined]);
    unbroken();
    expect(real().at(-1)).toMatchObject({ no: id, icv: 1, pih: FIRST });
    // The manager is told in time before a certificate ends
    clock('2031-12-20T09:00:00');
    expect(o.envoy.needs).toBe('soon');
    clock('2032-01-20T09:00:00');
    expect(o.envoy.needs).toBe('link');
  });

  it('count on from the right number when an older copy of the books is put back', async () => {
    const o = await at(),
      boss = await linked(o),
      first = await sold(boss);
    await settled(o, first);
    const old = mkdtempSync(join(tmpdir(), 'office-'));
    o.store.copyTo(join(old, 'company.db'));
    const lost = await sold(boss);
    await settled(o, lost);
    await shut(o);
    // The same machine: the key is there, and it knows how far the documents had come
    copyFileSync(join(o.data, 'zatca.key'), join(old, 'zatca.key'));
    const next = await at(old),
      again = next.device('manager');
    await again.post('/api/login', { login: BOSS.login, password: BOSS.password });
    expect((await again.get('/api/zatca')).body).toMatchObject({ behind: true, trouble: expect.stringMatching(/أقدم/) });
    await link(next, again);
    const id = await sold(again);
    await settled(next, id);
    expect([first, lost, id]).toEqual(['INV-2027-00001', 'INV-2027-00002', 'INV-2027-00003']);
    expect((await again.get('/api/zatca')).body).toMatchObject({ waiting: 0, link: { usable: true } });
    unbroken();
    // Another machine has no key: nothing goes out in the name of the company
    const other = mkdtempSync(join(tmpdir(), 'office-'));
    next.store.copyTo(join(other, 'company.db'));
    const third = await at(other),
      there = third.device('manager');
    expect(third.envoy.needs).toBe('link');
    await there.post('/api/login', { login: BOSS.login, password: BOSS.password });
    expect((await there.get('/api/zatca')).body.moved).toBe(true);
    // What the lost machine issued after that copy only the papers can tell
    const say = async (invoice: string) =>
      (await there.post('/api/zatca/link', { code: '123456', password: BOSS.password, invoice, note: '' })).body.error;
    expect(await say('00009')).toBe('اكتب الرقم كما هو على الورقة، مثل INV-2027-00045');
    expect(await say('INV-2027-90000')).toMatch(/بعيد عن آخر رقم/);
    await link(third, there, { invoice: 'INV-2027-00009', note: '' });
    expect((await there.get('/api/zatca')).body).toMatchObject({ link: { usable: true } });
    expect((await there.get('/api/zatca')).body.moved).toBeUndefined();
    const after = await sold(there);
    await settled(third, after);
    expect(after).toBe('INV-2027-00010');
  });

  it('are kept as files for the people of the accounts, and a rep gets only his own', async () => {
    const o = await at(),
      boss = await linked(o),
      rami = await hired(o, boss, 'rami', 'rep', 'مندوب تجريبي', 'R-02'),
      acc = await hired(o, boss, 'acc', 'accountant'),
      full = await sold(boss),
      small = await sold(boss, { customerId: 'C-0003', repId: 'R-02', payment: 'cash' });
    await settled(o, full, small);
    zatca.mood.refuse = () => 'BR-KSA-44';
    const bad = await sold(boss);
    await settled(o, bad);
    expect((await rami.get(`/api/einvoice?id=${full}`)).status).toBe(404);
    expect((await rami.get(`/api/einvoice?id=${small}`)).body.code).toBeTruthy();
    expect((await rami.get('/api/einvoice/archive?from=2027-01-01&to=2027-01-31')).status).toBe(403);
    expect((await acc.get('/api/einvoice/archive?from=2027-02-01&to=2027-02-28')).status).toBe(404);
    expect((await acc.get('/api/einvoice/archive?from=2027-01-31&to=x')).status).toBe(400);
    const res = await acc.open('/api/einvoice/archive?from=2027-01-01&to=2027-01-31'),
      parts: Buffer[] = [];
    for await (const x of res) parts.push(x as Buffer);
    const files = unzip(Buffer.concat(parts));
    expect([...files.keys()]).toEqual([
      `399999999900003_20270114T103000_${full}.xml`,
      `399999999900003_20270114T103000_${small}.xml`,
      `rejected/399999999900003_20270114T103000_${bad}.xml`,
    ]);
    expect(files.get(`399999999900003_20270114T103000_${small}.xml`)).toBe(real().find(c => c.no === small)!.xml);
  });

  it('of the first phase carry the title and stay with the company', async () => {
    const o = await at(),
      boss = await firm(o);
    expect((await boss.act('zatcaStart', { stage: 'phase1' })).ok).toBe(true);
    const id = await sold(boss);
    expect(doc(o, id).zatca).toMatchObject({ status: 'issued', issued: '2027-01-14T10:30' });
    expect(real()).toHaveLength(0);
    // Later the link begins: what was issued stays what it is, and a return of it goes to the authority
    await link(o, boss);
    expect((await go(boss)).status).toBe(200);
    const note = (
      await boss.act('creditNote', {
        date: '2027-01-14',
        invoiceId: id,
        lines: [{ batchId: doc(o, id).lines[0].batchId, qty: 1 }],
        reason: 'تالف',
        restock: false,
      })
    ).ref;
    await settled(o, note);
    expect([status(o, id), status(o, note), real().map(c => c.no)]).toEqual(['issued', 'cleared', [note]]);
  });
});

/** The files of a ZIP by its list at the end, as every other program reads it. */
function unzip(b: Buffer) {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])),
    out = new Map<string, string>();
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const [packed, name, extra, note, from] = [
        b.readUInt32LE(at + 20),
        ...[28, 30, 32].map(k => b.readUInt16LE(at + k)),
        b.readUInt32LE(at + 42),
      ],
      data = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    out.set(b.subarray(at + 46, at + 46 + name).toString(), inflateRawSync(b.subarray(data, data + packed)).toString());
    at += 46 + name + extra + note;
  }
  return out;
}
