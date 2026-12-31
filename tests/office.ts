import '../server/clock';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Books } from '../server/books';
import { Door } from '../server/door';
import { serve } from '../server/http';
import { Keeper } from '../server/keeper';
import { Store } from '../server/store';
import type { Updates } from '../server/updates';
import { Envoy } from '../server/zatca/envoy';
import type { Change } from '../src/data/mirror';

/** The company's server with a folder of its own, as it runs in the office. */
export async function office(set: { site?: string; data?: string; outside?: string; updates?: Updates; gate?: string } = {}) {
  const data = set.data ?? mkdtempSync(join(tmpdir(), 'office-')),
    app = join(data, 'app');
  mkdirSync(join(app, 'assets'), { recursive: true });
  writeFileSync(join(app, 'index.html'), '<!doctype html><html><head><script>let a = 1;</script></head><body>نظام</body></html>');
  writeFileSync(join(app, 'assets', 'main-1.js'), 'console.log(1);'.repeat(200));
  const store = new Store(join(data, 'company.db')),
    door = new Door(store),
    books = new Books(store),
    keeper = new Keeper(data, store, books, set.outside),
    // Nothing of a test goes to the real authority
    envoy = new Envoy(data, store, books, set.gate ?? 'http://127.0.0.1:9'),
    { server, close } = serve(books, door, keeper, envoy, { app, site: set.site, updates: set.updates });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  return {
    url,
    data,
    store,
    door,
    books,
    keeper,
    envoy,
    device: (agent = 'test', headers: Record<string, string> = {}) => device(url, agent, headers),
    async close() {
      envoy.close();
      await close();
      store.close();
    },
  };
}
export type Office = Awaited<ReturnType<typeof office>>;
export type Device = ReturnType<typeof device>;

let n = 0;
/** A browser: it keeps its cookies and says where its requests come from. */
export function device(url: string, agent: string, headers: Record<string, string> = {}) {
  const jar = new Map<string, string>(),
    head = () => ({ 'user-agent': agent, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers });
  /** Not `fetch`, which does not let a test say under which name it reached the server. */
  const send = (method: string, path: string, body: string | undefined, head: Record<string, string>) =>
    new Promise<IncomingMessage & { text: string }>((done, fail) => {
      const req = request(url + path, { method, headers: head }, res => {
        const parts: Buffer[] = [];
        res.on('data', x => parts.push(x));
        res.on('end', () => done(Object.assign(res, { text: Buffer.concat(parts).toString() })));
      });
      req.on('error', fail);
      req.end(body);
    });
  const ask = async (method: string, path: string, body?: unknown, more: Record<string, string> = {}) => {
    const res = await send(method, path, body === undefined || typeof body === 'string' ? body : JSON.stringify(body), {
      ...(method === 'POST' ? { 'content-type': 'application/json', origin: url } : {}),
      ...head(),
      ...more,
    });
    for (const c of res.headers['set-cookie'] ?? []) {
      const [k, v] = c.split(';')[0].split(/=(.*)/s);
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    const { text } = res;
    return { status: res.statusCode, headers: res.headers, body: (/^[{[]/.test(text) ? JSON.parse(text) : text) as any };
  };
  return {
    jar,
    ask,
    /** The head of a request first and its body later, as over a poor line. */
    slowly: (path: string, body: unknown, meanwhile: () => unknown) =>
      new Promise<number | undefined>((done, fail) => {
        const req = request(url + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: url, ...head() },
        });
        req.on('response', res => done(res.resume().statusCode)).on('error', fail);
        req.write(' ', () =>
          setTimeout(async () => {
            await meanwhile();
            req.end(JSON.stringify(body));
          }, 50),
        );
      }),
    open: (path: string) =>
      new Promise<IncomingMessage>((done, fail) =>
        request(url + path, { headers: head() }, done)
          .on('error', fail)
          .end(),
      ),
    get: (path: string, more?: Record<string, string>) => ask('GET', path, undefined, more),
    post: (path: string, body: unknown = {}, more?: Record<string, string>) => ask('POST', path, body, more),
    act: async (t: string, p: unknown, more: { id?: string; v?: number; seal?: string } = {}) =>
      (await ask('POST', '/api/act', { id: `test-entry-${String(++n).padStart(8, '0')}`, t, p, ...more })).body,
  };
}

export type Step = [v: number, seal: string, changes: Change[]];
/** The open line on which the server tells a screen what changed since the entry it has. */
export async function listen(d: Device, { v, seal }: { v: number; seal: string }) {
  const got: Step[] = [];
  let text = '',
    wake = () => {};
  const res = await d.open(`/api/live?v=${v}&seal=${seal}`);
  res.on('data', x => {
    text += x;
    for (let i; (i = text.indexOf('\n\n')) >= 0 && !text.startsWith('event: again'); text = text.slice(i + 2)) {
      const m = /^data: (.*)$/s.exec(text.slice(0, i));
      if (m) got.push(...JSON.parse(m[1]));
    }
    wake();
  });
  return {
    ended: new Promise<string>(done => res.on('end', () => done(text))),
    close: () => res.destroy(),
    async next(n: number) {
      while (got.length < n) await new Promise<void>(done => (wake = done));
      return got.splice(0, n);
    },
  };
}

export const BOSS = { name: 'مدير تجريبي', login: 'boss', password: 'قمر برتقال شباك' };
/** The manager at the server itself, with the books of the made-up company open. */
export async function opened(o: Office, start: unknown) {
  const boss = o.device('manager');
  await boss.post('/api/setup', BOSS);
  const r = await boss.act('companyStart', start);
  if (!r.ok) throw new Error(r.error);
  return boss;
}
/** Someone the manager has let in, who has chosen his own password. */
export async function hired(o: Office, boss: Device, login: string, role: string, name = `موظف ${login}`, rep?: string) {
  const { password } = (await boss.post('/api/people', { name, login, role, rep })).body,
    d = o.device(login);
  await d.post('/api/login', { login, password });
  await d.post('/api/me/password', { old: password, password: `كلمة سر ${login} طويلة` });
  return d;
}
