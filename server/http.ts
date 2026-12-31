import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { gzip } from 'node:zlib';
import { forPeople, type Books, type Caller, type Eyes } from './books';
import { Refusal, type Door, type From } from './door';
import type { Keeper } from './keeper';
import { readSite } from './site';
import type { Person, Session } from './store';
import type { Updates } from './updates';
import type { Env } from './zatca/certificate';
import type { Envoy } from './zatca/envoy';
import { zip } from './zip';
import { can } from '../src/lib/access';
import { isDay } from '../src/lib/dates';
import { OWN_ONLY } from '../src/lib/own';

export interface Setting {
  /** Address of the system on the internet, such as https://erp.example.com. Without one it serves the office network. */
  site?: string;
  /** Folder of the screens. */
  app: string;
  /** Without an address on the internet: where a phone in the office finds it. */
  near?: () => string[];
  /** Where the machine can bring a newer version of the program. */
  updates?: Updates;
}
interface Ask {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  body: any;
  from: From;
  /** The person sits at the server itself. */
  here: boolean;
  me?: Person;
  session?: Session;
}
/** `open` for everybody, `in` for a person who still has something to do before he can work, `manager` for the manager. */
type Guard = 'open' | 'in' | 'work' | 'manager';
/** With the most that may be sent to it, where that is more than a small form. */
type Route = [guard: Guard, run: (a: Ask) => unknown, most?: number];

const FORM = 20_000,
  /** The first day of a company, with its customers and products from Excel. */
  ENTRY = 12_000_000,
  /** Years of entries. */
  BACKUP = 400_000_000,
  BEAT = 25_000,
  AGAIN = 'event: again\ndata: {}\n\n',
  LOOK = 'event: session\ndata: {}\n\n';
/** A screen that does not read what it is sent is let go, and asks again when it is back. */
const BEHIND = 8_000_000;

export function serve(books: Books, door: Door, keeper: Keeper, envoy: Envoy, set: Setting) {
  const site = readSite(set.app),
    own = set.site ? new URL(set.site) : undefined,
    secure = own?.protocol === 'https:',
    COOKIE = secure ? '__Host-hn' : 'hn',
    DEVICE = secure ? '__Host-hn-device' : 'hn-device',
    /**
     * The open lines of each person. `again` tells the screen to fetch everything anew, and ends the line. `look` only sends it to
     * the session, where the manager's hints are.
     */
    lines = new Map<string, Set<{ again: () => void; look: () => void }>>();

  door.onChange = person => {
    for (const line of lines.get(person) ?? []) line.again();
  };
  envoy.onNeeds = () => {
    for (const p of door.people()) if (p.role === 'admin') for (const line of lines.get(p.id) ?? []) line.look();
  };

  const cookies = (req: IncomingMessage) =>
      new Map(
        (req.headers.cookie ?? '').split(/; */).map(x => {
          const i = x.indexOf('=');
          return [x.slice(0, i), x.slice(i + 1)];
        }),
      ),
    bake = (name: string, value: string, seconds?: number) =>
      [
        `${name}=${value}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Strict',
        ...(secure ? ['Secure'] : []),
        ...(seconds === undefined ? [] : [`Max-Age=${seconds}`]),
      ].join('; '),
    letIn = (a: Ask, x: { token: string; seconds?: number; device: string }) =>
      a.res.setHeader('Set-Cookie', [bake(COOKIE, x.token, x.seconds), bake(DEVICE, x.device, 365 * 86400)]);

  /** What is between a person and the books: the first set-up, the door, a password of his own, the second step. */
  const need = (p: Person | undefined) =>
    door.empty
      ? 'setup'
      : !p
        ? 'login'
        : p.fresh
          ? 'password'
          : keeper.codeForced && !p.totp_on && approvesMoney(p)
            ? 'code'
            : books.v
              ? undefined
              : 'books';
  const approvesMoney = (p: Person) => can(books.role(p.role), 'finance', 'approve');
  const card = (p: Person) => ({
    id: p.id,
    name: p.name,
    login: p.login,
    role: p.role,
    roleName: books.role(p.role)?.name ?? '',
    rep: p.rep ?? undefined,
    code: !!p.totp_on,
  });
  const eyes = (a: Ask): Eyes => ({ role: a.me!.role, rep: a.me!.rep ?? undefined }),
    caller = (a: Ask): Caller => ({ id: a.me!.id, name: a.me!.name, ip: a.from.ip, ...eyes(a) });
  const say = {
    role: (id: string) => books.role(id)?.name ?? id,
    rep: (id: string) => books.db.reps.find(r => r.id === id)?.name ?? id,
  };
  /** What a person who gets an account types in his browser, and what a phone reads from the code on the manager's screen. */
  const address = () => set.site ?? set.near?.()[0];
  const known = (id: unknown) => {
    if (!books.role(String(id))) throw new Refusal(400, 'اختر دور المستخدم');
    return String(id);
  };
  /** The account of a rep is tied to his card in the books. Nobody else has one. */
  const tied = (role: string, rep: unknown) => {
    if (role !== OWN_ONLY) return null;
    if (!books.db.reps.some(r => r.id === rep)) throw new Refusal(400, 'اختر المندوب صاحب هذا الحساب');
    return String(rep);
  };

  /** The invoice or the note that is asked for, when it is one that this person gets. */
  const asked = (a: Ask) => {
    const id = a.url.searchParams.get('id') ?? '';
    if (!books.seesPaper(eyes(a), id)) throw new Refusal(404, 'المستند غير موجود');
    return id;
  };

  const routes: Record<string, Route> = {
    'GET /api/session': [
      'open',
      a => ({
        version: site.version,
        need: need(a.me),
        /** The screens go by the server's clock: the one on a phone can be wrong. */
        now: Date.now(),
        here: door.empty && a.here,
        at: a.me && address(),
        me: a.me && card(a.me),
        out: !a.me && door.sentOut(cookies(a.req).get(COOKIE)),
        // For the manager's first steps: whether anyone else can enter yet
        people: a.me?.role === 'admin' ? door.people().filter(p => p.active).length : undefined,
        copyDue: a.me?.role === 'admin' && keeper.due,
        newer: a.me?.role === 'admin' && !!set.updates?.newer,
        zatca: a.me?.role === 'admin' ? envoy.needs : undefined,
      }),
    ],
    'POST /api/setup': ['open', async a => (letIn(a, await door.setup(a.body, a.from, a.here)), {})],
    'POST /api/login': ['open', async a => (letIn(a, await door.enter(a.body, a.from)), {})],
    'POST /api/logout': [
      'in',
      a => {
        door.leave(a.session!);
        a.res.setHeader('Set-Cookie', bake(COOKIE, '', 0));
        return {};
      },
    ],

    // ---------- the books ----------
    'GET /api/state': ['work', a => sendText(a, books.state(eyes(a)))],
    'GET /api/live': ['work', live],
    'POST /api/act': [
      'work',
      a => {
        const { id, t, p, v, seal } = a.body as { id: string; t: string; p: unknown; v?: number; seal?: string };
        if (typeof id !== 'string' || !/^[\w-]{16,60}$/.test(id) || typeof t !== 'string')
          throw new Refusal(400, 'طلب غير مفهوم');
        const r = books.act(caller(a), { id, t, p });
        if (!r.ok) {
          if (r.refused) door.note('refused', a.me, a.from.ip, t.slice(0, 40));
          return r;
        }
        // The answer brings the screen up to date by itself, even where something on the way holds the live line back
        const steps = books.since(eyes(a), v, seal);
        return sendText(a, `${JSON.stringify(r).slice(0, -1)}${steps === undefined ? '' : `,"steps":[${steps}]`}}`);
      },
      ENTRY,
    ],

    // ---------- tax invoices ----------
    /** What the paper of a sale needs from its sealed document: the code, its number in the chain, and what the authority said. */
    'GET /api/einvoice': ['work', a => envoy.paper(asked(a))],
    'GET /api/einvoice/file': [
      'work',
      a => {
        const x = envoy.file(asked(a));
        if (!x) throw new Refusal(404, 'لا يوجد ملف إلكتروني لهذا المستند');
        sendFile(a, x.name, 'application/xml; charset=utf-8', [x.body]);
      },
    ],
    'GET /api/einvoice/archive': [
      'work',
      a => {
        const [from, to] = ['from', 'to'].map(k => a.url.searchParams.get(k) ?? '');
        if (!can(books.role(a.me!.role), 'finance')) throw new Refusal(403, 'هذه الصفحة لمن يعمل في الحسابات');
        if (!isDay(from) || !isDay(to) || from > to) throw new Refusal(400, 'اختر المدة');
        const n = envoy.countOf(from, to);
        if (!n) throw new Refusal(404, 'لا توجد ملفات في هذه المدة');
        if (n > 60_000) throw new Refusal(400, 'الملفات كثيرة. اختر مدة أقصر');
        door.note('backup', a.me, a.from.ip, `نزّل ${n} من ملفات الفواتير الإلكترونية (${from} إلى ${to})`);
        sendFile(a, `einvoices-${from}-${to}.zip`, 'application/zip', zip(envoy.archive(from, to)));
      },
    ],
    'GET /api/zatca': ['manager', () => envoy.state()],
    'POST /api/zatca/link': [
      'manager',
      async a => {
        const env: Env = a.body.trial ? 'simulation' : 'production';
        await door.confirm(a.me!, a.body.password, a.from);
        const [code, member, ...last] = [a.body.code, a.body.member, a.body.invoice, a.body.note].map(x =>
          String(x ?? '').trim(),
        );
        void envoy.link(env, code, caller(a), member, last);
        door.note('zatca', a.me, a.from.ip, env === 'production' ? 'طلب شهادة من زاتكا للربط' : 'طلب شهادة من زاتكا للتجربة');
        return envoy.state();
      },
    ],
    'POST /api/zatca/try': ['manager', () => (void envoy.tryOut(), envoy.state())],
    'POST /api/zatca/start': [
      'manager',
      async a => {
        await door.confirm(a.me!, a.body.password, a.from);
        envoy.start(caller(a));
        door.note('zatca', a.me, a.from.ip, 'بدأ إرسال الفواتير لزاتكا');
        return envoy.state();
      },
    ],

    // ---------- one's own account ----------
    'POST /api/me/password': [
      'in',
      async a => {
        const mark = await door.setPassword(a.me!, a.session!, a.body, a.from);
        a.res.setHeader('Set-Cookie', bake(DEVICE, mark, 365 * 86400));
        return {};
      },
    ],
    'POST /api/me/code/start': ['in', a => door.codeStart(a.me!)],
    'POST /api/me/code/confirm': ['in', a => ({ spare: door.codeConfirm(a.me!, a.body.code, a.from) })],
    'POST /api/me/code/off': ['work', async a => (await door.codeOff(a.me!, a.body.password, a.from), {})],
    'GET /api/me/devices': ['in', a => door.sessions(a.me!, a.session!.token)],
    'POST /api/me/devices/end': [
      'in',
      a => (door.endSessions(a.me!, a.session!.token, a.body.id ? String(a.body.id) : undefined, a.from), {}),
    ],

    // ---------- the manager ----------
    'GET /api/people': ['manager', () => door.people()],
    'POST /api/people': [
      'manager',
      async a => {
        const { name, login } = a.body,
          role = known(a.body.role),
          made = await door.add({ name, login, role, rep: tied(role, a.body.rep) }, a.me!, a.from.ip);
        return { ...made, address: address() };
      },
    ],
    'POST /api/people/change': [
      'manager',
      a => {
        const { id, name, active } = a.body,
          role = a.body.role === undefined ? undefined : known(a.body.role),
          rep = role && tied(role, a.body.rep ?? door.find('id', String(id))?.rep);
        door.change(
          String(id),
          {
            ...(typeof name === 'string' ? { name } : {}),
            ...(role === undefined ? {} : { role, rep }),
            ...(typeof active === 'boolean' ? { active } : {}),
          },
          a.me!,
          a.from.ip,
          say,
        );
        return {};
      },
    ],
    'POST /api/people/password': [
      'manager',
      async a => ({ password: await door.renew(String(a.body.id), a.me!, a.from.ip), address: address() }),
    ],
    'POST /api/people/unlock': ['manager', a => (door.unlock(String(a.body.id), a.me!, a.from.ip), {})],
    'POST /api/people/code-off': ['manager', a => (door.noCode(String(a.body.id), a.me!, a.from.ip), {})],
    'POST /api/people/out': ['manager', a => (door.sendOut(String(a.body.id), a.me!, a.from.ip), {})],
    'GET /api/security': [
      'manager',
      async () => {
        await set.updates?.look(10);
        return {
          events: door.events(),
          copies: keeper.copies(),
          codeForced: keeper.codeForced,
          broken: books.broken,
          program: set.updates?.state(),
        };
      },
    ],
    'POST /api/security/update': [
      'manager',
      a => {
        if (!set.updates) throw new Refusal(409, 'هذا السيرفر لا يُحدّث من الشاشة');
        door.note('update', a.me, a.from.ip, 'طلب آخر نسخة من النظام');
        set.updates.ask();
        return {};
      },
    ],
    /** Where the closed copies go. The answer holds their key, because nobody opens them without it. */
    'POST /api/security/copies': [
      'manager',
      async a => {
        const to = String(a.body.to ?? '').trim();
        if (keeper.copies().fixed) throw new Refusal(409, 'مكان النسخ محدد على السيرفر نفسه، ويغيّره من ركّبه');
        if (to && !(to.startsWith('https://') && URL.canParse(to)))
          throw new Refusal(400, 'الرابط غير مكتمل. انسخه كاملاً، ويبدأ بـ https');
        await door.confirm(a.me!, a.body.password, a.from);
        await keeper.place(to).catch((e: Error) => {
          if (/^HTTP/.test(e.message))
            throw new Refusal(400, `هذا المكان لم يقبل النسخة (${e.message}). تأكد أن الرابط يسمح بالكتابة وأن مدته لم تنتهِ`);
          if (e instanceof TypeError || e.name === 'TimeoutError')
            throw new Refusal(400, 'لم نصل إلى هذا المكان. تأكد أن الرابط منسوخ كاملاً');
          throw e;
        });
        door.note('backup', a.me, a.from.ip, to ? `النسخ المشفرة تذهب إلى ${new URL(to).host}` : 'أوقف خروج النسخ المشفرة');
        return to ? { key: keeper.key } : {};
      },
    ],
    'POST /api/security/code-forced': [
      'manager',
      a => {
        keeper.codeForced = !!a.body.on;
        door.note('person', a.me, a.from.ip, a.body.on ? 'ألزم من يعتمد المبالغ بالتحقق بخطوتين' : 'أوقف إلزام التحقق بخطوتين');
        // Every open screen asks again what it needs, so it does not wait for the next time someone comes in
        for (const id of lines.keys()) door.onChange(id);
        return {};
      },
    ],
    /** The key of the copies outside, for the manager to write down. */
    'POST /api/security/copy-key': [
      'manager',
      async a => {
        await door.confirm(a.me!, a.body.password, a.from);
        door.note('backup', a.me, a.from.ip, 'اطلع على مفتاح النسخ الخارجية');
        return { key: keeper.key };
      },
    ],
    'GET /api/backup': [
      'manager',
      a => {
        door.note('backup', a.me, a.from.ip, `نزّل نسخة احتياطية فيها ${books.v} عملية`);
        keeper.taken();
        return books.backup();
      },
    ],
    'POST /api/restore': [
      'manager',
      a => {
        const r = books.restore(caller(a), a.body);
        if (r.ok) door.note('backup', a.me, a.from.ip, `استرجع نسخة احتياطية فيها ${r.v} عملية`);
        envoy.work();
        return r;
      },
      BACKUP,
    ],
    /** After a trial: the books are put aside in a file, and the company begins with empty ones. */
    'POST /api/restart': [
      'manager',
      async a => {
        await door.confirm(a.me!, a.body.password, a.from);
        if (books.official) throw new Refusal(409, 'صدرت من هذه الدفاتر فواتير ضريبية رسمية، فلا تُستبدل بدفاتر جديدة');
        const file = keeper.putAside();
        door.note('backup', a.me, a.from.ip, `بدأ دفاتر جديدة، والقديمة محفوظة في ${file}`);
        return { file };
      },
    ],
  };

  /** Keeps a line open to a screen, and sends what each entry changed as soon as it is recorded. */
  function live(a: Ask) {
    const { res, url } = a,
      { id } = a.me!,
      asked = url.searchParams,
      missed = books.since(eyes(a), Number(asked.get('v') ?? NaN), asked.get('seal') ?? ''),
      write = (s: string) => {
        // To write on a line that has ended is an error that would stop the whole server
        if (res.writableEnded || res.destroyed) return;
        if (res.writableLength > BEHIND) res.destroy();
        else res.write(s);
      },
      again = () => {
        write(AGAIN);
        if (!res.writableEnded) res.end();
      };
    res.on('error', () => {}); // the screen went away in the middle of a word
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    write(`event: hello\ndata: ${JSON.stringify({ version: site.version })}\n\n`);
    if (missed === undefined) return again();
    const show = (steps?: string) => (steps === undefined ? again() : write(`data: [${steps}]\n\n`));
    if (missed) show(missed);
    const stop = books.watch(eyes(a), show),
      // An open line does not keep a session alive, and does not outlive it
      beat = setInterval(() => (door.still(a.session!) ? write('event: beat\ndata: {}\n\n') : again()), BEAT),
      mine = lines.get(id) ?? new Set(),
      line = { again, look: () => write(LOOK) };
    lines.set(id, mine.add(line));
    res.on('close', () => {
      stop();
      clearInterval(beat);
      mine.delete(line);
    });
  }

  function sendText({ req, res }: Pick<Ask, 'req' | 'res'>, text: string, status = 200) {
    const head = { 'Content-Type': 'application/json; charset=utf-8' };
    if (text.length < 2000 || !/\bgzip\b/.test(String(req.headers['accept-encoding']))) {
      res.writeHead(status, head).end(text);
      return;
    }
    gzip(text, { level: 5 }, (e, packed) =>
      e ? res.writeHead(status, head).end(text) : res.writeHead(status, { ...head, 'Content-Encoding': 'gzip' }).end(packed),
    );
  }

  /** A file to be saved, piece by piece as fast as the other side takes it. */
  function sendFile({ res }: Pick<Ask, 'res'>, name: string, type: string, parts: Iterable<Buffer>) {
    res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"` });
    Readable.from(parts).pipe(res);
  }

  /** A request that changes something comes from our own page, and says so. */
  function fromOurPage(req: IncomingMessage) {
    const fetchSite = req.headers['sec-fetch-site'],
      origin = req.headers.origin;
    if (fetchSite && fetchSite !== 'same-origin') return false;
    if (origin && origin.replace(/^https?:\/\//, '') !== (own?.host ?? req.headers.host)) return false;
    return /^application\/json\b/.test(req.headers['content-type'] ?? '');
  }
  async function read(req: IncomingMessage, most: number) {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const x of req as AsyncIterable<Buffer>) {
      size += x.length;
      if (size > most) throw new Refusal(413, 'الملف أكبر من المسموح');
      parts.push(x);
    }
    try {
      const body = JSON.parse(Buffer.concat(parts).toString() || '{}');
      if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch {
      // not JSON
    }
    throw new Refusal(400, 'طلب غير مفهوم');
  }
  /** Behind the program that holds the certificate, it alone says where a person comes from. */
  function addressOf(req: IncomingMessage) {
    const told = own
      ? String(req.headers['x-forwarded-for'] ?? '')
          .split(',')
          .at(-1)!
          .trim()
      : '';
    return (told || (req.socket.remoteAddress ?? '')).replace(/^::ffff:/, '').slice(0, 60);
  }

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const address = `http://x${req.url}`;
    if (!URL.canParse(address)) throw new Refusal(400, 'طلب غير مفهوم');
    const url = new URL(address),
      path = url.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // A browser takes no notice of this one, and says so, where the address is not encrypted
    if (secure) res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    if (!path.startsWith('/api/')) {
      const page = req.method === 'GET' || req.method === 'HEAD' ? site.pages.get(path) : undefined;
      if (!page) return void res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('الصفحة غير موجودة');
      res.setHeader('Cache-Control', page.forever ? 'public, max-age=31536000, immutable' : 'no-cache');
      res.setHeader('ETag', page.tag);
      res.setHeader('Vary', 'Accept-Encoding');
      if (page.type.startsWith('text/html')) {
        res.setHeader('Content-Security-Policy', site.rules);
        res.setHeader('X-Frame-Options', 'DENY');
      }
      if (req.headers['if-none-match'] === page.tag) return void res.writeHead(304).end();
      const packed = page.gzip && /\bgzip\b/.test(String(req.headers['accept-encoding'])) ? page.gzip : undefined;
      res.writeHead(200, {
        'Content-Type': page.type,
        'Content-Length': (packed ?? page.body).length,
        ...(packed ? { 'Content-Encoding': 'gzip' } : {}),
      });
      return void res.end(req.method === 'HEAD' ? undefined : (packed ?? page.body));
    }

    res.setHeader('Cache-Control', 'no-store');
    if (path === '/api/health') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    const route = routes[`${req.method} ${path}`];
    if (!route) throw new Refusal(404, 'العنوان غير موجود');
    if (req.method === 'POST' && !fromOurPage(req)) throw new Refusal(403, 'الطلب ليس من صفحة النظام');
    const jar = cookies(req),
      ip = addressOf(req),
      host = (req.headers.host ?? '').replace(/:\d+$/, ''),
      a: Ask = {
        req,
        res,
        url,
        body: undefined,
        from: { ip, agent: String(req.headers['user-agent'] ?? '').slice(0, 300), device: jar.get(DEVICE) },
        here: !own && ['127.0.0.1', '::1'].includes(ip) && ['localhost', '127.0.0.1', '[::1]'].includes(host),
      },
      [guard, run, most = FORM] = route,
      check = () => {
        const seen = door.who(jar.get(COOKIE));
        a.me = seen?.person;
        a.session = seen?.session;
        if (guard !== 'open' && !a.me) throw new Refusal(401, 'انتهت الجلسة. ادخل من جديد', 'login');
        const blocked = need(a.me);
        if ((guard === 'work' || guard === 'manager') && blocked && blocked !== 'books')
          throw new Refusal(403, 'أكمل إعداد حسابك أولاً', blocked);
        if (guard === 'manager' && a.me!.role !== 'admin') {
          door.note('refused', a.me, ip, path);
          throw new Refusal(403, 'هذه الصفحة لمدير النظام');
        }
      };
    check();
    if (req.method === 'POST') {
      a.body = await read(req, most);
      // What he sent can take a while to arrive, and he may have been stopped in the meantime
      check();
    }
    const out = await run(a);
    if (out !== undefined && !res.headersSent && !res.writableEnded && out !== res) sendText(a, JSON.stringify(out));
  }

  const server = createServer((req, res) => {
    answer(req, res).catch(e => {
      if (res.headersSent) return void res.destroy();
      const status = e instanceof Refusal ? e.status : 500;
      if (status === 413) res.setHeader('Connection', 'close');
      sendText({ req, res }, JSON.stringify({ error: forPeople(e), need: e instanceof Refusal ? e.need : undefined }), status);
    });
  });
  return {
    server,
    version: site.version,
    /** Lets every screen go, so that the program can stop. */
    close: () =>
      new Promise<void>(done => {
        server.close(() => done());
        for (const list of lines.values()) for (const line of list) line.again();
        server.closeIdleConnections();
        setTimeout(() => server.closeAllConnections(), 2000).unref();
      }),
  };
}
