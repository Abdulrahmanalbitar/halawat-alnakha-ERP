import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Books, ChangedFigures } from '../server/books';
import { placeOf } from '../server/door';
import { openParcel } from '../server/parcel';
import { Shadow } from '../server/rooms';
import { codeAt, stepAt, stepOf, weak } from '../server/secrets';
import { Store } from '../server/store';
import { Updates } from '../server/updates';
import { START, expectHealthy } from './helpers';
import { BOSS, hired, listen, office, opened, type Office, type Step } from './office';
import type { DB } from '../src/data/types';
import { ACC } from '../src/data/engine';
import { apply, fromServer } from '../src/data/mirror';
import { RULES } from '../src/data/rules';
import { SYSTEM_OPS } from '../src/data/taxOps';
import { OPS } from '../src/lib/access';
import { pickPlan } from '../src/lib/salesOrders';
import month from './released/2027-01-02.json';

// Passwords are slow to check on purpose
vi.setConfig({ testTimeout: 30000 });

let open: Office[] = [];
const start = async (set?: Parameters<typeof office>[0]) => {
  const o = await office(set);
  open.push(o);
  return o;
};
afterEach(async () => {
  vi.useRealTimers();
  for (const o of open) await o.close();
  open = [];
});
const sale = (qty: number, x: object = {}) => ({
  date: '2027-01-01',
  time: '00:00',
  customerId: 'C-0002',
  repId: 'R-01',
  channel: 'warehouse',
  payment: 'credit',
  items: [{ productId: 'P-1', qty, price: 90 }],
  ...x,
});
/** The dates of the made-up company fit January 2027. */
const january = (at = '2027-01-14T10:30:00+03:00') => vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });

describe('the door', () => {
  it('asks a stranger for the code of the first set-up, and nobody after it', async () => {
    const o = await start(),
      far = o.device('stranger', { host: '192.168.1.9:8080', origin: 'http://192.168.1.9:8080' });
    expect((await far.get('/api/session')).body).toMatchObject({ need: 'setup', here: false });
    expect((await far.post('/api/setup', BOSS)).status).toBe(403);
    expect((await far.post('/api/setup', { ...BOSS, code: o.door.setupCode, password: '12345678' })).body.error).toMatch(
      /10 أحرف/,
    );
    expect((await far.post('/api/setup', { ...BOSS, code: o.door.setupCode })).status).toBe(200);
    expect((await far.get('/api/session')).body).toMatchObject({ need: 'books', me: { login: 'boss', role: 'admin' } });
    expect((await o.device().post('/api/setup', { ...BOSS, login: 'second' })).status).toBe(409);
    expect(o.store.get('setup')).toBeUndefined(); // the code was for once
  });
  it('gives a new person a password that only opens the page for choosing his own', async () => {
    const o = await start(),
      boss = await opened(o, START),
      { password } = (await boss.post('/api/people', { name: 'محاسب', login: 'Acc', role: 'accountant' })).body,
      d = o.device('phone');
    expect((await d.post('/api/login', { login: 'acc', password: 'wrong password' })).status).toBe(401);
    expect((await d.post('/api/login', { login: ' ACC ', password })).status).toBe(200);
    expect((await d.get('/api/session')).body.need).toBe('password');
    expect((await d.get('/api/state')).status).toBe(403);
    expect((await d.act('journal', {})).error).toMatch(/أكمل/);
    expect((await d.post('/api/me/password', { old: password, password: 'محاسب محاسب' })).status).toBe(400);
    expect((await d.post('/api/me/password', { old: password, password: 'نافذة خضراء سريعة' })).status).toBe(200);
    expect((await d.get('/api/state')).body.books.company.name).toBeTruthy();
    // The books and the list of people never carry a password
    expect(JSON.stringify((await boss.get('/api/people')).body)).not.toMatch(/scrypt|pass"/);
  });
  it('closes an account after five wrong passwords, but not for the devices its owner already uses', async () => {
    const o = await start(),
      boss = await opened(o, START),
      own = await hired(o, boss, 'sara', 'accountant'),
      right = { login: 'sara', password: 'كلمة سر sara طويلة' },
      thief = o.device('thief');
    await own.post('/api/logout');
    const tries = await Promise.all(
      Array.from({ length: 8 }, () => thief.post('/api/login', { login: 'sara', password: 'x'.repeat(12) })),
    );
    expect(tries.map(r => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    expect((await thief.post('/api/login', right)).status).toBe(429);
    expect((await own.post('/api/login', right)).status).toBe(200);
    expect((await boss.get('/api/people')).body.find((p: any) => p.login === 'sara').locked).toBe(true);
    const { events } = (await boss.get('/api/security')).body;
    expect(events.map((e: any) => e.kind)).toEqual(expect.arrayContaining(['fail', 'lock', 'in', 'password', 'person']));
    // A name that does not exist is treated the same way
    const nobody = await thief.post('/api/login', { login: 'nobody', password: 'x'.repeat(12) });
    expect([nobody.status, nobody.body.error]).toEqual([401, 'اسم المستخدم أو كلمة السر غير صحيحة']);
    // A quarter of an hour later the door is open again, and closes for twice as long the next time
    const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60000),
      wrong = { login: 'sara', password: 'x'.repeat(12) },
      five = async () => {
        for (let i = 0; i < 5; i++) await thief.post('/api/login', wrong);
        return (await thief.post('/api/login', right)).body.error;
      };
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 16 * 60000 });
    expect(await five()).toMatch(/بعد 30 دقيقة/);
    later(31);
    expect(await five()).toMatch(/بعد 60 دقيقة/);
    later(61);
    expect(await five()).toMatch(/بعد ساعتين/);
    // The manager can open it, and a right password wipes the slate clean
    const id = (await boss.get('/api/people')).body.find((p: any) => p.login === 'sara').id;
    await boss.post('/api/login', BOSS);
    expect((await boss.post('/api/people/unlock', { id })).status).toBe(200);
    expect((await thief.post('/api/login', right)).status).toBe(200);
  });
  it('keeps no name that nobody has, for it can be a password', async () => {
    const o = await start(),
      boss = await opened(o, START);
    await o.device().post('/api/login', { login: 'qamar-kitab-9', password: 'boss' });
    const { events } = (await boss.get('/api/security')).body;
    expect(events[0]).toMatchObject({ kind: 'fail', name: 'qam…' });
    expect(JSON.stringify(events)).not.toContain('kitab');
  });
  it('closes to one address after forty wrong tries, whatever the names, and never for right ones', async () => {
    const o = await start(),
      boss = await opened(o, START),
      right = () => boss.post('/api/login', { login: BOSS.login, password: BOSS.password }),
      wrong = (login: string) => boss.post('/api/login', { login, password: 'x'.repeat(12) });
    const wrongs = async (n: number, from: number) =>
      (await Promise.all(Array.from({ length: n }, (_, i) => wrong(`name${from + i}`)))).filter(r => r.status === 401).length;
    expect(await wrongs(36, 0)).toBe(36);
    for (let i = 0; i < 2; i++) {
      const four = await Promise.all([right(), right(), right(), right()]);
      expect(four.map(r => r.status)).toEqual([200, 200, 200, 200]);
    }
    expect(await wrongs(9, 36)).toBe(4);
    // This device is the manager's own. For another one at the same address the door stays closed
    expect((await right()).status).toBe(200);
    expect((await o.device().post('/api/login', BOSS)).status).toBe(429);
  });
  it('takes a block of IPv6 addresses for one place', () => {
    expect(
      ['2001:db8:1:2::9', '2001:DB8:1:2:a:b:c:d', '2001:db8:1:3::9', '::1', 'fe80::1%eth0', '10.0.0.7'].map(placeOf),
    ).toEqual(['2001:db8:1:2', '2001:db8:1:2', '2001:db8:1:3', '0:0:0:0', 'fe80:0:0:0', '10.0.0.7']);
  });
  it('asks for the code of the phone once it is set, takes each code once, and has spare ones', async () => {
    const o = await start(),
      boss = await opened(o, START),
      { key, uri } = (await boss.post('/api/me/code/start')).body,
      code = (d = 0) => codeAt(key, stepAt(Date.now()) + d);
    expect(uri).toContain(`secret=${key}`);
    expect((await boss.post('/api/me/code/confirm', { code: '000000' })).status).toBe(400);
    const { spare } = (await boss.post('/api/me/code/confirm', { code: code() })).body,
      d = o.device('new phone'),
      { login, password } = BOSS;
    const first = await d.post('/api/login', { login, password });
    expect([first.status, first.body.need]).toEqual([401, 'code']);
    expect((await d.post('/api/login', { login, password, code: code() })).status).toBe(401); // used at the set-up
    expect((await d.post('/api/login', { login, password, code: code(1) })).status).toBe(200);
    expect((await o.device().post('/api/login', { login, password, code: spare[2] })).status).toBe(200);
    expect((await o.device().post('/api/login', { login, password, code: spare[2] })).status).toBe(401);
    expect((await boss.post('/api/me/code/off', { password: 'not this one' })).status).toBe(401);
    expect((await boss.post('/api/me/code/off', { password })).status).toBe(200);
    expect((await o.device().post('/api/login', { login, password })).status).toBe(200);
  });
  it('makes those who approve money set the code when the manager asks for it', async () => {
    const o = await start(),
      boss = await opened(o, START),
      money = await hired(o, boss, 'cfo', 'finance_manager'),
      store = await hired(o, boss, 'store', 'warehouse');
    await boss.post('/api/security/code-forced', { on: true });
    expect((await money.get('/api/session')).body.need).toBe('code');
    expect((await money.get('/api/state')).status).toBe(403);
    expect((await store.get('/api/state')).status).toBe(200);
    const { key } = (await money.post('/api/me/code/start')).body;
    await money.post('/api/me/code/confirm', { code: codeAt(key, stepAt(Date.now())) });
    expect((await money.get('/api/state')).status).toBe(200);
  });
  it('lets a person go at once when he is stopped, and always keeps a manager', async () => {
    const o = await start(),
      boss = await opened(o, START),
      d = await hired(o, boss, 'omar', 'accountant'),
      id = (await d.get('/api/session')).body.me.id;
    expect((await boss.post('/api/people/change', { id, active: false })).status).toBe(200);
    expect((await d.get('/api/state')).status).toBe(401);
    expect((await d.post('/api/login', { login: 'omar', password: 'كلمة سر omar طويلة' })).status).toBe(401);
    expect((await boss.post('/api/people/change', { id: 'U-01', active: false })).status).toBe(409);
    expect((await boss.post('/api/people/change', { id: 'U-01', role: 'auditor' })).status).toBe(409);
    expect((await boss.post('/api/people/change', { id, role: 'no such role' })).status).toBe(400);
  });
  it('ends a session after half a day without work, and the other devices when the password changes', async () => {
    const o = await start(),
      boss = await opened(o, START),
      kept = o.device('kept');
    await kept.post('/api/login', { ...BOSS, stay: true });
    const other = o.device('other');
    await other.post('/api/login', BOSS);
    expect((await boss.get('/api/me/devices')).body).toHaveLength(3);
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.now() });
    const state = (await other.get('/api/state')).body,
      [line, keptLine] = [await listen(other, state), await listen(kept, state)];
    vi.setSystemTime(Date.now() + 13 * 3600000);
    vi.advanceTimersByTime(30000);
    await expect(line.ended).resolves.toContain('event: again'); // a screen left open says goodbye by itself
    keptLine.close();
    expect((await other.get('/api/state')).status).toBe(401);
    expect((await kept.get('/api/state')).status).toBe(200);
    expect(o.door.people()[0].devices).toBe(1);
    // What was typed on a screen that only grew old stays behind the door. A device that was sent out keeps nothing
    expect((await other.get('/api/session')).body).toMatchObject({ need: 'login', out: false });
    o.door.sendOut('U-01', { id: 'U-01', name: '' }, '');
    expect((await kept.get('/api/session')).body).toMatchObject({ need: 'login', out: true });
    expect((await o.device().get('/api/session')).body).toMatchObject({ need: 'login', out: false });
    await kept.post('/api/login', { ...BOSS, stay: true });
    const third = o.device('third');
    await third.post('/api/login', BOSS);
    await third.post('/api/me/password', { old: BOSS.password, password: 'مفتاح بحر مدرسة' });
    expect([(await third.get('/api/state')).status, (await kept.get('/api/state')).status]).toEqual([200, 401]);
  });
  it('knows the codes of RFC 6238 and passwords that are easy to guess', () => {
    const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect([59, 1111111109, 1234567890, 2000000000].map(s => codeAt(key, Math.floor(s / 30)))).toEqual([
      '287082',
      '081804',
      '005924',
      '279037',
    ]);
    expect(stepOf(key, '081804', 0, 1111111109000)).toBe(37037036);
    expect(stepOf(key, '081804', 37037036, 1111111109000)).toBeUndefined();
    for (const p of ['short', 'aaaaaaaaaaaa', 'password123456', 'boss123456', 'halawat2026!'])
      expect(weak(p, 'boss'), p).toBeTruthy();
    for (const p of ['قمر برتقال شباك', 'correct horse battery', 'k7mp-x2hd-9rtv']) expect(weak(p, 'boss'), p).toBeUndefined();
  });
});

describe('the books', () => {
  it('gives two people who sell at the same moment two invoices, in their own names', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      sara = await hired(o, boss, 'sara', 'sales_manager', 'سارة'),
      before = o.books.v,
      [a, b] = await Promise.all([boss.act('invoice', sale(3)), sara.act('invoice', sale(4))]);
    expect([a.ref, b.ref].sort()).toEqual([...new Set([a.ref, b.ref])].sort());
    expect([a.v, b.v].sort()).toEqual([before + 1, before + 2]);
    const inv = o.books.db.invoices.find(i => i.id === b.ref)!;
    expect([inv.date, inv.time]).toEqual(['2027-01-14', '10:30']); // the server's own clock
    expect(o.books.db.audit.find(x => x.ref === b.ref)).toMatchObject({ user: 'سارة', ip: '127.0.0.1' });
    // The stock runs out for one of them, and nothing of his entry stays
    const [c, d] = await Promise.all([boss.act('invoice', sale(60)), sara.act('invoice', sale(60))]);
    expect([c.ok, d.ok]).toEqual([true, false]);
    expect(d.error).toMatch(/[\u0600-\u06ff]/);
    expectHealthy(o.books.db);
  });
  it('gives a record another number when someone else has just taken it', async () => {
    const o = await start(),
      boss = await opened(o, START),
      c = (name: string) => ({ ...START.customers[0], id: 'C-0004', name, creditLimit: 0 });
    expect((await boss.act('customerAdd', c('الأول'))).ref).toBe('C-0004');
    expect((await boss.act('customerAdd', c('الثاني'))).ref).toBe('C-0005');
    expect(o.books.db.customers.map(x => x.name)).toEqual(expect.arrayContaining(['الأول', 'الثاني']));
  });
  it('records an entry once, however often it is sent', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      id = 'the-same-entry-0001',
      a = await boss.act('invoice', sale(3), { id }),
      b = await boss.act('invoice', sale(3), { id });
    expect(b).toMatchObject({ ok: true, ref: a.ref, v: a.v });
    expect(o.books.db.invoices.filter(i => !i.opening)).toHaveLength(1);
  });
  it('refuses what a role may not do, and data that is not plain', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      store = await hired(o, boss, 'store', 'warehouse');
    for (const t of ['invoice', 'journal', 'rolePerm', 'companySave', 'no such entry', '__proto__', 'constructor'])
      expect(await store.act(t, {}), t).toMatchObject({ ok: false, error: 'ليست لديك صلاحية لهذه العملية' });
    const v = o.books.v;
    expect((await boss.act('customerSave', JSON.parse('{"id":"C-0002","patch":{"__proto__":{"x":1}}}'))).ok).toBe(false);
    const endless = '{"id":"test-entry-endless-01","t":"dispose","p":{"batchId":"B","qty":1e999,"reason":"x"}}';
    expect((await boss.post('/api/act', endless)).body.error).toMatch(/لم تُقبل البيانات/);
    vi.spyOn(RULES, 'stockPost').mockImplementationOnce(() => {
      throw new TypeError('a fault inside');
    });
    expect((await boss.act('stockPost', { id: 'ST-1' })).error).toMatch(/تعذر/); // and is not shown
    expect((await boss.act('companyStart', START)).ok).toBe(false);
    // The people of a company with a server have a page and passwords of their own
    for (const [t, p] of [
      ['userStatus', { id: 'U-01', status: 'disabled' }],
      ['companySave', { company: {}, me: { name: 'x', title: '' } }],
    ] as const)
      expect((await boss.act(t, p)).error, t).toMatch(/صفحة المستخدمين/);
    expect(o.books.v).toBe(v);
    expect((await boss.get('/api/security')).body.events.filter((e: any) => e.kind === 'refused')).toHaveLength(7);
  });
  it('is the same after a restart, and says so when somebody changed the file by hand', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START);
    await boss.act('invoice', sale(3));
    await boss.act('voucher', {
      kind: 'receipt',
      date: '2027-01-14',
      partyType: 'customer',
      partyId: 'C-0002',
      partyName: 'عميل',
      method: 'cash',
      cashAccount: '1101',
      amount: 100,
      memo: '',
    });
    const was = JSON.stringify(o.books.db);
    o.books.mark();
    await o.close();
    open = [];
    const again = await start({ data: o.data });
    expect(JSON.stringify(again.books.db) === was).toBe(true);
    expect((await boss.get('/api/session').catch(() => null)) ?? 'gone').toBe('gone'); // the old address is closed
    await again.close();
    open = [];

    // Someone opens the file with another program
    const sql = new DatabaseSync(join(o.data, 'company.db'));
    expect(() => sql.exec('UPDATE ops SET p = replace(p, \'"qty":3\', \'"qty":2\')')).toThrow(/never changed/);
    expect(() => sql.exec('DELETE FROM ops')).toThrow(/never changed/);
    sql.exec("DROP TRIGGER ops_same; UPDATE ops SET p = replace(p, '\"qty\":3', '\"qty\":2') WHERE t = 'invoice'");
    sql.close();
    const store = new Store(join(o.data, 'company.db'));
    store.load();
    expect(store.broken).toBe(2);
    // The figures are not the ones the company closed with either
    expect(() => new Books(store)).toThrow(ChangedFigures);
    store.close();
  });
  it('keeps a copy for each day, opens from a backup file, and starts anew without losing the old books', async () => {
    january('2027-01-14T01:00:00+03:00');
    const o = await start(),
      boss = await opened(o, START),
      copies = () => readdirSync(join(o.data, 'backups')).sort();
    o.keeper.tick();
    expect(copies()).toEqual(['2027-01-13.db']);
    vi.setSystemTime(new Date('2027-01-14T03:00:00+03:00'));
    o.keeper.tick();
    o.keeper.tick();
    expect(copies()).toEqual(['2027-01-13.db', '2027-01-14.db']);
    for (let d = 15; d <= 31; d++) {
      vi.setSystemTime(new Date(`2027-01-${d}T03:00:00+03:00`));
      o.keeper.tick();
    }
    for (let d = 1; d <= 28; d++) {
      vi.setSystemTime(new Date(`2027-02-${String(d).padStart(2, '0')}T03:00:00+03:00`));
      o.keeper.tick();
    }
    expect(copies()).toHaveLength(31); // thirty days, and the first of January's
    expect(copies()[0]).toBe('2027-01-13.db');

    await boss.post('/api/login', BOSS);
    const file = (await boss.get('/api/backup')).body;
    expect(file.ops[0]).toMatchObject({ t: 'companyStart', by: { id: 'U-01', name: BOSS.name } });
    expect((await boss.post('/api/restore', file)).body.ok).toBe(false); // there are books already
    expect((await boss.post('/api/restart', { password: 'wrong' })).status).toBe(401);
    const { file: old } = (await boss.post('/api/restart', { password: BOSS.password })).body;
    expect(existsSync(join(o.data, 'backups', old))).toBe(true);
    expect((await boss.get('/api/session')).body.need).toBe('books');
    expect(
      (await boss.post('/api/restore', { ...file, ops: [...file.ops, { t: 'nonsense', at: '2027-01-14T10:00', p: {} }] })).body
        .ok,
    ).toBe(false);
    for (const x of [{ by: { id: 'U-01', name: { x: 1 } } }, { by: 'U-01' }, { ip: 5 }, { at: 'yesterday' }])
      expect((await boss.post('/api/restore', { ...file, ops: [{ ...file.ops[0], ...x }] })).body.error).toMatch(/تالف/);
    expect(o.books.v).toBe(0);
    const waiting = await listen(boss, { v: 0, seal: '' });
    expect((await boss.post('/api/restore', file)).body).toMatchObject({ ok: true, v: file.ops.length });
    await expect(waiting.ended).resolves.toContain('event: again');
    expect(JSON.stringify((await boss.get('/api/backup')).body.ops)).toBe(JSON.stringify(file.ops));
  });

  it('brings each copy outside, closed with a key, and tries again when the disk was not there', async () => {
    january();
    const outside = join(mkdtempSync(join(tmpdir(), 'outside-')), 'disk'),
      quiet = vi.spyOn(console, 'error').mockImplementation(() => {}),
      o = await start({ outside }),
      boss = await opened(o, START),
      copies = async () => (await boss.get('/api/security')).body.copies;
    await o.keeper.tick();
    expect((await copies()).outside.failed).toMatch(/ENOENT/);
    expect(quiet).toHaveBeenCalledOnce();
    mkdirSync(outside);
    await o.keeper.tick();
    expect(await copies()).toMatchObject({ away: '2027-01-14', outside: { failed: '' } });
    const parcel = join(outside, 'halawat-2027-01-14.hn'),
      file = readFileSync(parcel);
    expect(readdirSync(outside)).toEqual(['halawat-2027-01-14.hn']);
    expect(file.includes('SQLite') || file.includes('companyStart')).toBe(false);

    // The key is shown to the manager only, and only with his password
    expect((await boss.post('/api/security/copy-key', { password: 'not this one' })).status).toBe(401);
    const { key } = (await boss.post('/api/security/copy-key', { password: BOSS.password })).body,
      to = join(outside, 'opened.db');
    await openParcel(parcel, to, ` ${key.toUpperCase().replaceAll('-', ' ')}`); // as somebody reads it from paper
    const found = new Store(to);
    expect(found.load()).toHaveLength(o.books.v);
    expect(found.get('copy-key')).toBe(key); // so a machine that starts from the copy goes on with the key that is on paper
    found.close();
    // Neither a wrong key nor a changed byte gives a file, not even half of one
    await expect(openParcel(parcel, join(outside, 'x.db'), 'abcd-efgh')).rejects.toThrow();
    writeFileSync(parcel, Buffer.concat([file.subarray(0, -40), Buffer.from([file[file.length - 40] ^ 1]), file.subarray(-39)]));
    await expect(openParcel(parcel, join(outside, 'x.db'), key)).rejects.toThrow();
    expect(readdirSync(outside).filter(f => /^x|part$/.test(f))).toEqual([]);
  });
  it('brings the copy to an address that only takes files, and tries again after an hour', async () => {
    january();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}),
      got = new Map<string, Buffer>();
    let full = true;
    const bucket = createServer(async (req, res) => {
      const parts: Buffer[] = [];
      for await (const x of req as AsyncIterable<Buffer>) parts.push(x);
      if (!full) got.set(`${req.method} ${req.url}`, Buffer.concat(parts));
      res.writeHead(full ? 507 : 200).end();
    });
    await new Promise<void>(done => bucket.listen(0, '127.0.0.1', done));
    try {
      const o = await start({ outside: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}/p/secret/o/?k=1` });
      await opened(o, START);
      await o.keeper.tick();
      full = false;
      await o.keeper.tick(); // a moment later it does not bother them again, and still says what went wrong
      expect([got.size, o.keeper.copies().outside?.failed]).toEqual([0, expect.stringContaining('HTTP 507')]);
      expect(o.keeper.copies().away).toBeUndefined();
      expect(quiet).toHaveBeenCalledOnce();
      vi.setSystemTime(new Date('2027-01-14T11:31:00+03:00'));
      await o.keeper.tick();
      await o.keeper.tick();
      expect([...got.keys()]).toEqual(['PUT /p/secret/o/halawat-2027-01-14.hn?k=1']);
      expect(o.keeper.copies()).toMatchObject({ away: '2027-01-14', outside: { failed: '' } });
      const parcel = join(o.data, 'got.hn');
      writeFileSync(parcel, [...got.values()][0]);
      await openParcel(parcel, join(o.data, 'got.db'), o.keeper.key);
      expect(readdirSync(join(o.data, 'backups'))).toEqual(['2027-01-14.db']);
    } finally {
      bucket.close();
    }
  });
  it('lets the manager name the place of the closed copies, and keeps only one that takes them', async () => {
    january();
    const sent: string[] = [],
      bucket = vi.spyOn(globalThis, 'fetch').mockImplementation(async (to, x) => {
        sent.push(`${x?.method} ${to}`);
        if (String(to).includes('nowhere')) throw new TypeError('fetch failed');
        return new Response(null, { status: String(to).includes('closed') ? 404 : 200 });
      });
    try {
      const o = await start(),
        boss = await opened(o, START),
        name = (to: string, password = BOSS.password) => boss.post('/api/security/copies', { to, password }),
        copies = async () => (await boss.get('/api/security')).body.copies;
      expect(await copies()).toMatchObject({ files: [], fixed: false });
      expect((await name('http://bucket.example/o/')).body.error).toMatch(/https/);
      expect((await name('https://bucket.example/o/', 'not this one')).status).toBe(401);
      expect(sent).toEqual([]);
      expect((await name('https://bucket.example/closed/')).body.error).toMatch(/HTTP 404/);
      expect((await name('https://nowhere.example/o/')).body.error).toMatch(/لم نصل/);
      expect((await copies()).outside).toBeUndefined();

      sent.length = 0;
      const { body } = await name(' https://bucket.example/p/secret/o/ ');
      expect(body).toEqual({ key: o.keeper.key });
      expect(await copies()).toMatchObject({ away: '2027-01-14', outside: { failed: '', host: 'bucket.example' } });
      await o.keeper.tick();
      vi.setSystemTime(new Date('2027-01-15T03:00:00+03:00'));
      await o.keeper.tick();
      await boss.post('/api/login', BOSS); // his session ended in the night
      expect(sent).toEqual([14, 15].map(d => `PUT https://bucket.example/p/secret/o/halawat-2027-01-${d}.hn`));

      // The link opens the bucket for writing, so it is not in the list that others may read one day
      const events = JSON.stringify((await boss.get('/api/security')).body.events);
      expect([events.includes('bucket.example'), events.includes('secret')]).toEqual([true, false]);
      const acc = await hired(o, boss, 'acc', 'accountant');
      expect((await acc.post('/api/security/copies', { to: '', password: BOSS.password })).status).toBe(403);
      expect((await name('')).body).toEqual({});
      expect((await copies()).outside).toBeUndefined();

      const set = await start({ outside: join(o.data, 'disk') }),
        own = await opened(set, START);
      expect((await own.post('/api/security/copies', { to: '', password: BOSS.password })).status).toBe(409);
      expect((await own.get('/api/security')).body.copies).toMatchObject({ fixed: true });
    } finally {
      bucket.mockRestore();
    }
  });
  it('tells the manager about a newer version, and leaves his wish to have it for the machine', async () => {
    const place = mkdtempSync(join(tmpdir(), 'place-')),
      program = join(place, 'versions', '2027.01.05-aaaaaaa'),
      data = join(place, 'data'),
      newest = join(place, 'VERSION'),
      word = join(place, 'update');
    mkdirSync(program, { recursive: true });
    mkdirSync(data);
    writeFileSync(join(program, 'VERSION'), '2027.01.05-aaaaaaa\n');
    writeFileSync(newest, '<html>Not found</html>');
    const updates = new Updates(program, data, newest),
      o = await start({ data, updates }),
      boss = o.device('manager'),
      seen = async () => (await boss.get('/api/security')).body.program,
      newer = async () => (await boss.get('/api/session')).body.newer;
    await boss.post('/api/setup', BOSS);
    expect(await seen()).toEqual({ version: '2027.01.05-aaaaaaa', newest: '', busy: false });
    expect(await newer()).toBe(false);
    writeFileSync(newest, '2027.01.09-bbbbbbb\n');
    await updates.look(0);
    expect(await seen()).toMatchObject({ newest: '2027.01.09-bbbbbbb', busy: false });
    expect(await newer()).toBe(true);
    const store = await hired(o, boss, 'store', 'warehouse');
    expect((await store.get('/api/session')).body.newer).toBe(false);
    expect((await store.post('/api/security/update')).status).toBe(403);

    expect((await boss.post('/api/security/update')).status).toBe(200);
    expect(await seen()).toMatchObject({ busy: true });
    // What the machine does with it, step by step
    rmSync(join(data, 'update'));
    writeFileSync(word, 'busy');
    expect(await seen()).toMatchObject({ busy: true });
    writeFileSync(word, 'back 2027.01.09-bbbbbbb');
    expect(await seen()).toMatchObject({ busy: false, failed: 'back' });
    expect(await newer()).toBe(false);
    writeFileSync(word, 'lost');
    expect(await seen()).toMatchObject({ busy: false, failed: 'lost' });
    writeFileSync(word, 'ok');
    expect(await seen()).toEqual({ version: '2027.01.05-aaaaaaa', newest: '2027.01.09-bbbbbbb', busy: false });
    expect(await newer()).toBe(true);
    // A machine that does not look after the mark
    writeFileSync(join(data, 'update'), '');
    utimesSync(join(data, 'update'), new Date(), new Date(Date.now() - 3 * 60_000));
    expect(await seen()).toMatchObject({ busy: false, failed: 'lost' });

    const plain = await start(),
      other = plain.device('manager');
    await other.post('/api/setup', BOSS);
    expect((await other.get('/api/security')).body.program).toBeUndefined();
    expect((await other.post('/api/security/update')).status).toBe(409);
  });
  it('takes a code that was chosen for the first set-up, and no short one', async () => {
    const o = await start(),
      far = o.device('phone', { host: '192.168.1.5', origin: 'http://192.168.1.5' });
    expect([o.door.choose('short-code'), o.door.choose('Qamar-Kitab-77')]).toEqual([false, true]);
    expect((await far.post('/api/setup', { ...BOSS, name: 'هدى', code: 'qamar-kitab-78' })).body.error).toMatch(/رمز التشغيل/);
    expect((await far.post('/api/setup', { ...BOSS, name: 'هدى', code: 'qamar-kitab-77 ' })).status).toBe(200);
  });
  it('reminds the manager when nothing left the server for a week', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      due = async () => {
        await boss.post('/api/login', BOSS);
        return (await boss.get('/api/session')).body.copyDue;
      };
    expect(await due()).toBe(false);
    vi.setSystemTime(new Date('2027-01-22T10:30:00+03:00'));
    expect(await due()).toBe(true);
    await boss.get('/api/backup');
    expect(await due()).toBe(false);
  });
  it('reminds him once a month when the copies leave by themselves, so that one is in his own hands', async () => {
    january();
    const o = await start({ outside: mkdtempSync(join(tmpdir(), 'far-')) }),
      boss = await opened(o, START),
      due = async (day: string) => {
        vi.setSystemTime(new Date(`${day}T10:30:00+03:00`));
        await o.keeper.tick();
        expect(o.keeper.copies().away).toBe(day);
        await boss.post('/api/login', BOSS);
        return (await boss.get('/api/session')).body.copyDue;
      };
    expect([await due('2027-01-25'), await due('2027-02-10'), await due('2027-02-20')]).toEqual([false, false, true]);
    await boss.get('/api/backup');
    expect([await due('2027-03-05'), await due('2027-03-28')]).toEqual([false, true]);
  });
});

describe('what each person sees', () => {
  it('follows the books live, and catches up after a while away', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      sara = await hired(o, boss, 'sara', 'sales_manager'),
      { v, seal, books } = (await sara.get('/api/state')).body,
      line = await listen(sara, { v, seal });
    let screen = books as DB;
    await boss.act('invoice', sale(3));
    await boss.act('journal', {
      date: '2027-01-14',
      memo: 'رسوم',
      lines: [
        { account: '5270', debit: 25, credit: 0 },
        { account: '1101', debit: 0, credit: 25 },
      ],
    });
    for (const [, , c] of await line.next(2)) screen = apply(screen, c);
    const now = (await sara.get('/api/state')).body;
    expect(screen).toEqual(now.books);
    expect(now.v).toBe(v + 2);
    line.close();
    // The phone was in a pocket for a while
    await boss.act('invoice', sale(1));
    const back = await listen(sara, now),
      [[n, mark, c]] = await back.next(1),
      then = (await sara.get('/api/state')).body;
    expect([n, mark]).toEqual([v + 3, then.seal]);
    expect(apply(screen, c)).toEqual(then.books);
    // The answer to one's own entry carries everything since the last one the screen had
    const { steps } = await sara.act('invoice', sale(2), { v, seal });
    expect(steps.map((s: Step) => s[0])).toEqual([v + 1, v + 2, v + 3, v + 4]);
    expect(steps.reduce((x: DB, s: Step) => apply(x, s[2]), books)).toEqual((await sara.get('/api/state')).body.books);
    // Too far behind: fetch the books again. The same when the person's rights change
    await expect((await listen(sara, { v: 0, seal: '' })).ended).resolves.toContain('event: again');
    const id = (await sara.get('/api/session')).body.me.id;
    await boss.post('/api/people/change', { id, role: 'warehouse' });
    await expect(back.ended).resolves.toContain('event: again');
  });
  it('is fetched again when the server has other books by now, or the role may see something else', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      sara = await hired(o, boss, 'sara', 'sales_manager'),
      trial = (await sara.get('/api/state')).body,
      line = await listen(sara, trial);
    await boss.act('rolePerm', { role: 'sales_manager', module: 'finance', perm: 'view' });
    await expect(line.ended).resolves.toContain('event: again');
    const wide = (await sara.get('/api/state')).body;
    expect([trial.books.accounts.length, wide.books.accounts.length > 20]).toEqual([0, true]);
    // The trial is over, and the real books have come just as far while the phone was in a pocket
    expect((await boss.post('/api/restart', { password: BOSS.password })).status).toBe(200);
    await boss.act('companyStart', { ...START, customers: [], dues: [] });
    await boss.act('priceUpdate', { id: 'P-1', priceKey: 91, priceWholesale: 91, priceRetail: 101 });
    expect(o.books.v).toBe(wide.v);
    await expect((await listen(sara, wide)).ended).resolves.toContain('event: again');
    expect((await sara.act('invoice', sale(1), wide)).steps).toBeUndefined();
  });
  it('ends once, however often a screen is told to go', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      line = await listen(boss, (await boss.get('/api/state')).body);
    // All of it before the line had the time to close: one word more on it would stop the whole server
    for (let i = 0; i < 3; i++) o.door.onChange('U-01');
    const who = { id: 'U-01', name: BOSS.name, role: 'admin', ip: '10.0.0.1' };
    expect(o.books.act(who, { id: 'test-entry-of-the-books', t: 'invoice', p: sale(1) })).toMatchObject({ ok: true });
    expect((await line.ended).match(/event: again/g)).toHaveLength(1);
  });
  it('comes late, but never as a failure, when the screens cannot be told', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      line = await listen(boss, (await boss.get('/api/state')).body),
      quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Shadow.prototype, 'changes').mockImplementationOnce(() => {
      throw new Error('a fault inside');
    });
    expect(await boss.act('invoice', sale(3))).toMatchObject({ ok: true });
    await expect(line.ended).resolves.toContain('event: again');
    expect((await boss.get('/api/state')).body.books.invoices).toHaveLength(START.dues.length + 1);
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });
  it('is only what his work needs', async () => {
    const o = await start(),
      boss = await opened(o, START);
    // The whole released month, so that every kind of record is there
    expect((await boss.post('/api/restart', { password: BOSS.password })).status).toBe(200);
    expect(
      (await boss.post('/api/restore', { app: 'halawat-alnakha-erp', version: 1, savedAt: '', ops: month.log })).body.ok,
    ).toBe(true);
    const all = o.books.db;
    // Figures that nobody else's figures look like
    all.products[0].cost = 41.1237;
    all.batches[0].unitCost = 42.1237;
    all.employees[0].basic = 43.1237;
    all.employees[0].iban = 'SA441237';
    all.payroll[0].lines[0].net = 45.1237;
    all.customers[1].creditLimit = 46.1237;
    all.invoices[1].total = 47.1237;
    all.invoices[1].cost = 48.1237;
    all.bills[0].amount = 49.1237;
    all.journal.flatMap(j => j.lines).find(l => l.account === '1101')!.debit = 51.1237; // the cash box
    all.shipments[0].costs[0].amount = 52.1237;
    all.audit[0].detail = '53.1237';
    all.orders[0].lines[0].price = 54.1237;
    all.quotes[0].lines[0].price = 55.1237;
    const secret: Record<string, RegExp> = {
        cost: /4[128]\.1237|52\.1237/,
        bills: /49\.1237/,
        money: /4[67]\.1237|54\.1237/,
        quotes: /55\.1237/,
        pay: /43\.1237|SA441237|45\.1237/,
        books: /51\.1237/,
        log: /53\.1237/,
      },
      sees: Record<string, string[]> = {
        finance_manager: ['cost', 'bills', 'money', 'quotes', 'pay', 'books'],
        accountant: ['cost', 'bills', 'money', 'quotes', 'books'],
        purchasing: ['cost', 'bills'],
        warehouse: [],
        sales_manager: ['money', 'quotes'],
        rep: ['money', 'quotes'],
        quality: [],
        auditor: ['cost', 'bills', 'money', 'quotes', 'books'],
        admin: Object.keys(secret),
      };
    for (const [role, list] of Object.entries(sees)) {
      // By the end of the month the customers of those papers are with the second rep
      const text = o.books.state({ role, rep: 'R-02' });
      expect(
        Object.keys(secret).filter(k => secret[k].test(text)),
        role,
      ).toEqual(list);
    }
    // A role with no permission at all gets the names of the company and nothing else
    all.roles.push({ id: 'nobody', name: 'لا أحد', desc: '', perms: {} });
    const { books } = JSON.parse(o.books.state({ role: 'nobody' }));
    const filled = Object.entries(books).filter(([, x]) => Array.isArray(x) && x.length);
    expect(filled.map(([k]) => k).sort()).toEqual(['hidden', 'roles', 'warehouses']);
    // What is hidden arrives as "not a number"
    const seen = fromServer(o.books.state({ role: 'quality' }), true) as { books: DB };
    expect(seen.books.batches[0].unitCost).toBeNaN();
    expect(seen.books.batches[0].qty).toBe(all.batches[0].qty);
    // An order goes to the warehouse with everything but its prices
    const store = (fromServer(o.books.state({ role: 'warehouse' }), true) as { books: DB }).books;
    expect(store.orders.map(x => [x.id, x.status, x.lines[0].qty])).toEqual(
      all.orders.map(x => [x.id, x.status, x.lines[0].qty]),
    );
    expect(store.orders.flatMap(x => x.lines).every(l => Number.isNaN(l.price))).toBe(true);
  });
  it('lets an order go from the seller to the warehouse and back, each in his own books', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      seller = await hired(o, boss, 'seller', 'rep', 'سامر', 'R-01'),
      store = await hired(o, boss, 'store', 'warehouse', 'وليد'),
      first = (await store.get('/api/state')).body,
      line = await listen(store, first),
      what = { id: '', customerId: 'C-0002', repId: 'R-01', lines: [{ productId: 'P-1', qty: 45, price: 90 }] };
    let shelf = first.books as DB;
    const hear = async (n: number) => {
      for (const [, , c] of await line.next(n)) shelf = apply(shelf, c);
      expect(shelf).toEqual((await store.get('/api/state')).body.books);
    };
    const quote = await seller.act('quoteSave', { quote: { ...what, validTo: '2027-01-28' }, send: true }),
      order = await seller.act('orderSave', { order: { ...what, quoteId: quote.ref, deliveryDate: '2027-01-16' } }),
      id = order.ref;
    expect([quote.ref, id]).toEqual(['QT-2027-0001', 'SO-2027-0001']);
    await hear(2);
    expect(shelf.quotes).toEqual([]);
    expect(shelf.orders[0]).toMatchObject({ id, status: 'new', lines: [{ productId: 'P-1', qty: 45, price: null }] });
    // His screen finds the batches in the books that he has
    const { picks } = pickPlan(shelf, shelf.orders[0]),
      no = { ok: false, error: 'ليست لديك صلاحية لهذه العملية' },
      gone = { id, payment: 'credit', channel: 'warehouse' };
    expect(picks.map(x => x.qty)).toEqual([40, 5]);
    expect(await seller.act('orderPick', { id, picks })).toMatchObject(no);
    expect(await store.act('orderPick', { id, picks })).toMatchObject({ ok: true });
    expect(await store.act('orderPost', gone)).toMatchObject(no);
    const inv = await seller.act('orderPost', gone);
    await hear(2);
    expect(shelf.orders[0]).toMatchObject({ status: 'delivered', invoiceId: inv.ref });
    expect(shelf.orders[0].steps!.map(x => [x.what, x.by])).toEqual([
      ['new', 'سامر'],
      ['ready', 'وليد'],
      ['delivered', 'سامر'],
    ]);
    expect(o.books.db.invoices.find(i => i.id === inv.ref)).toMatchObject({ orderId: id, total: 4657.5 });
    expectHealthy(o.books.db);
  });
  it('gives the last cartons to one of two orders that are prepared at the same moment', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      store = await hired(o, boss, 'store', 'warehouse'),
      batchId = o.books.db.batches.find(b => b.qty === 60)!.id,
      ids: string[] = [];
    for (const customerId of ['C-0002', 'C-0003'])
      ids.push(
        (
          await boss.act('orderSave', {
            order: {
              id: '',
              customerId,
              repId: '',
              lines: [{ productId: 'P-1', qty: 40, price: 90 }],
              deliveryDate: '2027-01-16',
            },
          })
        ).ref,
      );
    const [a, b] = await Promise.all(
      ids.map((id, i) => [boss, store][i].act('orderPick', { id, picks: [{ productId: 'P-1', batchId, qty: 40 }] })),
    );
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect(b.error).toMatch(/أقل من 40/);
    expect((await boss.act('invoice', sale(20, { items: [{ productId: 'P-1', qty: 21, price: 90, batchId }] }))).ok).toBe(false);
    expect(o.books.db.batches.find(x => x.id === batchId)).toMatchObject({ qty: 60, held: 40 });
    expectHealthy(o.books.db);
  });
  it("is only his own customers for a rep, on his card and on nobody else's", async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      person = { name: 'سامر', login: 'samer', role: 'rep' },
      ids = (b: DB) => b.customers.filter(c => !c.guest).map(c => c.id),
      books = async (d: typeof boss) => (await d.get('/api/state')).body.books as DB;
    // The account of a rep is tied to one of the reps, and each of them has one
    for (const rep of [undefined, '', 'R-09', { id: 'R-01' }])
      expect((await boss.post('/api/people', { ...person, rep })).body.error).toBe('اختر المندوب صاحب هذا الحساب');
    const samer = await hired(o, boss, 'samer', 'rep', 'سامر', 'R-01');
    expect((await boss.post('/api/people', { ...person, login: 'other', rep: 'R-01' })).body.error).toMatch(/مربوط بحساب سامر/);
    expect((await samer.get('/api/session')).body.me).toMatchObject({ role: 'rep', rep: 'R-01' });
    expect(o.door.people().map(p => [p.login, p.rep])).toEqual([
      ['boss', undefined],
      ['samer', 'R-01'],
    ]);
    const all = (await samer.get('/api/state')).body;
    expect(ids(all.books)).toEqual(['C-0002']);
    expect(JSON.stringify(all)).not.toContain('C-0003');

    // What he sends for a customer of somebody else is refused, and the manager can read that he tried
    const take = (customerId: string) => ({ repId: 'R-02', customerId, method: 'cash', amount: 150, memo: '' });
    expect(await samer.act('repCollect', take('C-0003'))).toMatchObject({ ok: false, error: 'هذا العميل ليس من عملائك' });
    expect(o.door.events()[0]).toMatchObject({ kind: 'refused' });
    const paid = await samer.act('repCollect', take('C-0002'));
    expect(o.books.db.vouchers.find(v => v.id === paid.ref)).toMatchObject({ repId: 'R-01', cashAccount: ACC.repCash });

    // A customer is given to him while his screen is open: it fetches the books again, and he has both
    const now = (await samer.get('/api/state')).body,
      line = await listen(samer, now);
    await boss.act('invoice', sale(2, { customerId: 'C-0003', repId: 'R-02' }));
    const [, , told] = (await line.next(1))[0];
    expect(told.map(c => c[0])).toEqual(['batches']); // of a sale to somebody else's customer: fewer cartons, and no more
    await boss.act('customerSave', { id: 'C-0003', patch: { repId: 'R-01' } });
    expect(await line.ended).toContain('event: again');
    expect(ids(await books(samer))).toEqual(['C-0002', 'C-0003']);

    // Another card, another role, and back
    const id = o.door.people()[1].id,
      change = async (x: object) => (await boss.post('/api/people/change', { id, ...x })).body.error,
      open2 = await listen(samer, (await samer.get('/api/state')).body);
    expect(await change({ role: 'rep', rep: 'R-02' })).toBeUndefined();
    expect(await open2.ended).toContain('event: again');
    expect(ids(await books(samer))).toEqual([]);
    expect(await change({ role: 'warehouse' })).toBeUndefined();
    expect(o.door.people()[1].rep).toBeUndefined();
    expect(await change({ role: 'rep' })).toBe('اختر المندوب صاحب هذا الحساب');
    // Whoever is stopped leaves the card free, and cannot come back to it while another has it
    await change({ role: 'rep', rep: 'R-01' });
    await change({ active: false });
    await hired(o, boss, 'omar', 'rep', 'عمر', 'R-01');
    expect(await change({ active: true })).toMatch(/مربوط بحساب عمر/);
    expect(await change({ active: true, role: 'rep', rep: 'R-02' })).toBeUndefined();
    expect(JSON.stringify(o.door.events())).toContain('الحساب للمندوب مندوب R-02');
  });
  it('rings at once under the bell of the rep whose order it is', async () => {
    january();
    const o = await start(),
      boss = await opened(o, START),
      samer = await hired(o, boss, 'samer', 'rep', 'سامر', 'R-01'),
      first = (await samer.get('/api/state')).body,
      line = await listen(samer, first),
      order = (customerId: string, repId: string) => ({
        order: { id: '', customerId, repId, deliveryDate: '2027-01-16', lines: [{ productId: 'P-1', qty: 2, price: 90 }] },
      });
    let books = first.books as DB;
    expect(books.news).toEqual([]);
    await boss.act('orderSave', order('C-0003', 'R-02'));
    const { ref } = await boss.act('orderSave', order('C-0002', 'R-01'));
    while (!books.news!.length) for (const [, , c] of await line.next(1)) books = apply(books, c);
    expect(books.news).toMatchObject([{ kind: 'order', by: BOSS.name, to: `/my/orders/${ref}` }]);
    // What he enters himself stands there in the name of his account, so his phone knows that it is no news to him
    await samer.act('orderCancel', { id: ref, reason: 'غيّر رأيه' });
    while (books.news![0].by === BOSS.name) for (const [, , c] of await line.next(1)) books = apply(books, c);
    expect(books.news).toMatchObject([{ by: 'سامر', to: `/my/orders/${ref}` }]);
    expect(books).toEqual((await samer.get('/api/state')).body.books);
    // With a long list under the bell, the phone still gets only what came and what went
    const papers: string[] = [];
    for (let i = 0; i < 12; i++) papers.push((await boss.act('orderSave', order('C-0002', 'R-01'))).ref);
    while (books.news!.length < 13) for (const [, , c] of await line.next(1)) books = apply(books, c);
    await boss.act('orderCancel', { id: papers[4], reason: 'مكرر' });
    const told: Step[2] = [];
    while (books.news![0].to !== `/my/orders/${papers[4]}`)
      for (const [, , c] of await line.next(1)) {
        told.push(...c);
        books = apply(books, c);
      }
    expect(told.filter(c => c[0] === 'news').map(c => c.slice(0, 3))).toEqual([
      ['news', 7, 1],
      ['news', 0, 0],
    ]);
    expect(books).toEqual((await samer.get('/api/state')).body.books);
    expect(books.audit).toEqual([]);
    expect((await boss.get('/api/state')).body.books.news).toBeUndefined();
  });
  it('opens a file from before the reps had accounts', async () => {
    const o = await start();
    await opened(o, START);
    await o.close();
    open = [];
    const file = join(o.data, 'company.db'),
      sql = new DatabaseSync(file);
    sql.exec('ALTER TABLE people DROP COLUMN rep');
    sql.close();
    const again = await start({ data: o.data });
    expect(again.door.people()).toMatchObject([{ login: 'boss', role: 'admin', rep: undefined }]);
  });
  it('has a rule for every kind of entry', () => {
    const kinds = new Set(month.log.map(x => x.t));
    expect([...kinds].filter(t => ![...OPS, ...SYSTEM_OPS].includes(t))).toEqual([]);
  });
});

describe('requests', () => {
  it('come from our own page and are of a sensible size', async () => {
    const o = await start(),
      boss = await opened(o, START),
      login = (more: Record<string, string>, body: unknown = BOSS) => o.device().post('/api/login', body, more);
    expect((await login({ origin: 'https://elsewhere.example' })).status).toBe(403);
    expect((await login({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await login({ 'content-type': 'text/plain' })).status).toBe(403);
    expect((await login({}, '[1]')).status).toBe(400);
    expect((await login({}, { ...BOSS, x: 'x'.repeat(30000) })).status).toBe(413);
    expect((await boss.act('journal', 'x', { id: 'short' })).error).toBe('طلب غير مفهوم');
    expect((await o.device().get('/api/state')).status).toBe(401);
    expect((await boss.get('/api/nothing')).status).toBe(404);
    // Someone is sent out while what he wrote is still on its way
    const person = { name: 'محاسب', login: 'acc', role: 'accountant' };
    expect(await boss.slowly('/api/people', person, () => {})).toBe(200);
    expect(await boss.slowly('/api/people', { ...person, login: 'acc2' }, () => boss.post('/api/logout'))).toBe(401);
    expect(o.door.people()).toHaveLength(2);
  });
  it('get the screens with rules for the browser, and no other file of the machine', async () => {
    const o = await start({ site: 'https://erp.example.com' }),
      page = await o.device().get('/', { 'accept-encoding': 'identity' });
    expect(page.body).toMatch(/<meta name="hn-server" content="\w{12}" \/>/);
    expect(page.headers['content-security-policy']).toMatch(/script-src 'self' 'sha256-[^']+'; /);
    expect(page.headers['strict-transport-security']).toBeTruthy();
    expect((await o.device().get('/assets/main-1.js')).headers['cache-control']).toContain('immutable');
    for (const path of ['/../company.db', '/%2e%2e/company.db', '/company.db', '/data/company.db', '//etc/passwd'])
      expect((await o.device().get(path)).status, path).toBe(404);
    // Behind a certificate the cookies are for that address alone, and the first set-up always asks for the code
    const d = o.device('far', { origin: 'https://erp.example.com', 'x-forwarded-for': '6.6.6.6, 203.0.113.7' });
    const asked = (await d.get('/api/session')).body;
    expect([asked.here, asked.at]).toEqual([false, undefined]);
    const r = await d.post('/api/setup', { ...BOSS, code: o.door.setupCode });
    expect(r.headers['set-cookie']![0]).toMatch(/^__Host-hn=.+; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
    expect(o.door.events()[0].ip).toBe('203.0.113.7'); // the address that the program in front has seen itself
    // Whoever is inside learns where the phones find the system
    expect((await d.get('/api/session')).body.at).toBe('https://erp.example.com');
  });
});
