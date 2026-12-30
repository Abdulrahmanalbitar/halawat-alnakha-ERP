import { now } from './clock';
import { fits, hash, lockAway, newKey, readable, same, signed, stepOf, token, weak } from './secrets';
import type { Happening, Person, Session, Store } from './store';
import { freeId } from '../src/data/opsKit';

const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
/** Wrong passwords in a row before an account is closed for a while, and for how long. */
export const TRIES = 5,
  LOCK = 15 * MINUTE;
/** From one address, whatever the names are. */
const TRIES_FROM = 40;
/** A session that is not used ends after half a day; on a device that someone keeps for himself it lasts a month. */
const IDLE = 12 * HOUR,
  ONE_DAY = DAY,
  STAY = 30 * DAY;

export interface From {
  ip: string;
  agent: string;
  /** Mark of a device that this person entered from before. */
  device?: string;
}
/** An answer that the person has to act on. */
export class Refusal extends Error {
  status: number;
  /** What is missing: the code from the phone. */
  need?: string;
  constructor(status: number, message: string, need?: string) {
    super(message);
    this.status = status;
    this.need = need;
  }
}
export type By = Pick<Person, 'id' | 'name'>;
const tidy = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / MINUTE));

/** Who may enter: people, their passwords and codes, open sessions, and a record of what happened. */
export class Door {
  private store: Store;
  private key: string;
  private tries = new Map<string, { n: number; until: number }>();
  /** Called when a person's rights change or end, so that his open screens follow at once. */
  onChange: (person: string) => void = () => {};

  constructor(store: Store) {
    this.store = store;
    this.key = store.get('key') ?? token();
    store.set('key', this.key);
  }
  note(kind: string, by: By | undefined, ip: string, detail: string, name = by?.name ?? '') {
    this.store.note({ at: now(), kind, person: by?.id ?? null, name, ip, detail });
  }
  events(count = 500) {
    return this.store.all<Happening & { seq: number }>('SELECT * FROM events ORDER BY seq DESC LIMIT ?', count);
  }

  // ---------- the first person ----------
  get empty() {
    return !this.store.one('SELECT id FROM people LIMIT 1');
  }
  /** Printed where only the person who installs the server can read it. */
  get setupCode() {
    const code = this.store.get('setup') ?? readable();
    this.store.set('setup', code);
    return code;
  }
  async setup(x: { code?: string; name: string; login: string; password: string }, from: From, here: boolean) {
    if (!this.empty) throw new Refusal(409, 'النظام مُعدّ من قبل، ادخل بحسابك');
    if (!here) {
      this.count('setup', from.ip);
      if (!same(tidy(x.code), this.setupCode)) throw new Refusal(403, 'رمز التشغيل غير صحيح. تجده في شاشة السيرفر');
    }
    const easy = weak(String(x.password ?? ''), String(x.login ?? ''), String(x.name ?? ''));
    if (easy) throw new Refusal(400, easy);
    const pass = await lockAway(x.password);
    if (!this.empty) throw new Refusal(409, 'النظام مُعدّ من قبل، ادخل بحسابك');
    const p = this.insert({ name: x.name, login: x.login, role: 'admin' }, pass, 0);
    this.note('person', p, from.ip, 'إعداد النظام وفتح حساب المدير');
    return this.open(p, from, false);
  }

  // ---------- entering ----------
  /** Counts a try before the password is looked at, so that many at the same moment do not get more. */
  private count(key: string, ip: string) {
    const n = Date.now();
    if (this.tries.size > 5000) for (const [k, t] of this.tries) if (t.until < n) this.tries.delete(k);
    for (const [k, most] of [
      [`ip|${ip}`, TRIES_FROM],
      [key, TRIES],
    ] as const) {
      const t = this.tries.get(k) ?? { n: 0, until: n + LOCK };
      if (t.until < n) Object.assign(t, { n: 0, until: n + LOCK });
      if (t.n >= most)
        throw new Refusal(
          429,
          k === key
            ? `الحساب مقفل بعد ${TRIES} محاولات خاطئة. حاول بعد ${minutes(t.until - n)} دقيقة`
            : `محاولات كثيرة من هذا المكان. حاول بعد ${minutes(t.until - n)} دقيقة`,
        );
      t.n++;
      if (t.n === most) t.until = n + LOCK;
      this.tries.set(k, t);
    }
  }
  /** A right password takes its own try back, so a full office behind one address never shuts itself out. */
  private passed(key: string, ip: string) {
    this.tries.delete(key);
    this.giveBack(`ip|${ip}`);
  }
  private giveBack(k: string) {
    const t = this.tries.get(k);
    if (t?.n) t.n--;
  }
  private tryKey(login: string, from: From, p?: Person) {
    // Whoever guesses from elsewhere closes the account for strangers, not for the devices its owner already uses
    return p && this.knows(from.device, p) ? `${login}|${from.device}` : `${login}|`;
  }
  private missed(key: string, p: Person | undefined, login: string, from: From, detail: string): never {
    this.note('fail', p, from.ip, detail, p?.name ?? login.slice(0, 60));
    if (this.tries.get(key)?.n === TRIES)
      this.note('lock', p, from.ip, `أُقفل الحساب ${LOCK / MINUTE} دقيقة بعد ${TRIES} محاولات`, p?.name ?? login.slice(0, 60));
    throw new Refusal(401, detail);
  }
  private knows(device: string | undefined, p: Person) {
    const [id, nonce, sign] = (device ?? '').split('.');
    return id === p.id && !!sign && same(sign, this.sign(p, nonce));
  }
  private sign = (p: Person, nonce: string) => signed(this.key, `${p.id}.${nonce}.${p.pass}`);
  /** The mark for a device that got in. It ends with the password. */
  deviceMark(p: Person) {
    const nonce = token().slice(0, 16);
    return `${p.id}.${nonce}.${this.sign(p, nonce)}`;
  }
  private code(p: Person, code: string) {
    const typed = code.replace(/[\s-]/g, '').toLowerCase(),
      step = /^\d{6}$/.test(typed) ? stepOf(p.totp!, typed, p.totp_step) : undefined;
    if (step) {
      this.store.run('UPDATE people SET totp_step = ? WHERE id = ?', step, p.id);
      return true;
    }
    const spare = JSON.parse(p.spare) as string[],
      i = spare.indexOf(hash(typed));
    if (i < 0) return false;
    spare.splice(i, 1);
    this.store.run('UPDATE people SET spare = ? WHERE id = ?', JSON.stringify(spare), p.id);
    return true;
  }
  async enter(x: { login: string; password: string; code?: string; stay?: boolean }, from: From) {
    const login = tidy(x.login),
      p = this.find('login', login),
      key = this.tryKey(login, from, p);
    this.count(key, from.ip);
    const good = await fits(String(x.password ?? ''), p?.pass);
    if (!p || !good || !p.active) return this.missed(key, p, login, from, 'اسم المستخدم أو كلمة السر غير صحيحة');
    if (p.totp_on) {
      if (!x.code) {
        for (const k of [key, `ip|${from.ip}`]) this.giveBack(k);
        throw new Refusal(401, 'اكتب الرمز الظاهر في تطبيق المصادقة على جوالك', 'code');
      }
      if (!this.code(p, String(x.code))) return this.missed(key, p, login, from, 'الرمز غير صحيح أو استُخدم من قبل');
    }
    this.passed(key, from.ip);
    this.note('in', p, from.ip, from.agent);
    return this.open(p, from, !!x.stay);
  }
  private open(p: Person, from: From, stay: boolean) {
    const t = token(),
      n = Date.now();
    this.store.run('DELETE FROM sessions WHERE ends < ? OR (stay = 0 AND used < ?)', n, n - IDLE);
    this.store.run(
      'INSERT INTO sessions (token, person, created, used, ends, stay, ip, agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      hash(t),
      p.id,
      n,
      n,
      n + (stay ? STAY : ONE_DAY),
      Number(stay),
      from.ip,
      from.agent,
    );
    this.store.run('UPDATE people SET seen = ? WHERE id = ?', now(), p.id);
    return { token: t, seconds: stay ? STAY / 1000 : undefined, device: this.deviceMark(p) };
  }
  /** Whose cookie this is, if he may still come in. */
  who(cookie: string | undefined) {
    if (!cookie) return undefined;
    const s = this.store.one<Session>('SELECT * FROM sessions WHERE token = ?', hash(cookie)),
      n = Date.now(),
      p = s && this.find('id', s.person);
    if (!s || !p?.active || s.ends < n || (!s.stay && s.used < n - IDLE)) return undefined;
    if (n - s.used > MINUTE) this.store.run('UPDATE sessions SET used = ? WHERE token = ?', n, s.token);
    return { person: p, session: s };
  }
  leave(s: Session) {
    this.store.run('DELETE FROM sessions WHERE token = ?', s.token);
    this.onChange(s.person);
  }

  // ---------- a person's own account ----------
  /** The password again, before something that a passer-by at an open screen should not be able to do. */
  async confirm(p: Person, password: unknown, from: From) {
    const key = this.tryKey(p.login, from, p);
    this.count(key, from.ip);
    if (!(await fits(String(password ?? ''), p.pass))) this.missed(key, p, p.login, from, 'كلمة السر غير صحيحة');
    this.passed(key, from.ip);
  }
  async setPassword(p: Person, s: Session, x: { old: string; password: string }, from: From) {
    await this.confirm(p, x.old, from);
    const easy = weak(String(x.password ?? ''), p.login, p.name);
    if (easy) throw new Refusal(400, easy);
    if (x.password === x.old) throw new Refusal(400, 'اختر كلمة سر غير الحالية');
    this.store.run('UPDATE people SET pass = ?, fresh = 0 WHERE id = ?', await lockAway(x.password), p.id);
    this.store.run('DELETE FROM sessions WHERE person = ? AND token <> ?', p.id, s.token);
    this.note('password', p, from.ip, 'غيّر كلمة السر، وخرجت باقي أجهزته');
    this.onChange(p.id);
    return this.deviceMark(this.find('id', p.id)!);
  }
  /** A new secret for the phone. It counts from the first code that comes back. */
  codeStart(p: Person) {
    if (p.totp_on) throw new Refusal(409, 'التحقق بخطوتين مفعّل');
    const key = newKey();
    this.store.run('UPDATE people SET totp = ?, totp_step = 0 WHERE id = ?', key, p.id);
    const app = encodeURIComponent('حلاوة النكهة');
    return { key, uri: `otpauth://totp/${app}:${encodeURIComponent(p.login)}?secret=${key}&issuer=${app}` };
  }
  codeConfirm(p: Person, code: unknown, from: From) {
    const step = p.totp && !p.totp_on ? stepOf(p.totp, String(code ?? '').replace(/\s/g, '')) : undefined;
    if (!step) throw new Refusal(400, 'الرمز غير صحيح. تأكد أن ساعة الجوال تلقائية وحاول بالرمز التالي');
    const spare = Array.from({ length: 8 }, () => readable().slice(0, 9));
    this.store.run(
      'UPDATE people SET totp_on = 1, totp_step = ?, spare = ? WHERE id = ?',
      step,
      JSON.stringify(spare.map(c => hash(c.replace('-', '')))),
      p.id,
    );
    this.note('code', p, from.ip, 'فعّل التحقق بخطوتين');
    return spare;
  }
  async codeOff(p: Person, password: unknown, from: From) {
    await this.confirm(p, password, from);
    this.dropCode(p, p, from.ip);
  }
  private dropCode(p: Person, by: By, ip: string) {
    this.store.run("UPDATE people SET totp = NULL, totp_on = 0, totp_step = 0, spare = '[]' WHERE id = ?", p.id);
    this.note('code', by, ip, p.id === by.id ? 'أوقف التحقق بخطوتين' : `أوقف التحقق بخطوتين لحساب ${p.name}`);
  }
  sessions(p: Person, current: string) {
    return this.store
      .all<Session>('SELECT * FROM sessions WHERE person = ? ORDER BY used DESC', p.id)
      .filter(s => s.ends > Date.now() && (s.stay || s.used > Date.now() - IDLE))
      .map(({ token, created, used, stay, ip, agent }) => ({
        id: token.slice(0, 16),
        created,
        used,
        stay: !!stay,
        ip,
        agent,
        here: token === current,
      }));
  }
  /** Ends one of a person's sessions, or all but the one he is using. */
  endSessions(p: Person, current: string, id: string | undefined, from: From) {
    const rows = this.store
      .all<Session>('SELECT * FROM sessions WHERE person = ?', p.id)
      .filter(s => s.token !== current && (!id || s.token.startsWith(id)));
    for (const s of rows) this.store.run('DELETE FROM sessions WHERE token = ?', s.token);
    if (rows.length) this.note('out', p, from.ip, `أخرج ${rows.length} من أجهزته`);
    this.onChange(p.id);
  }

  // ---------- the people, for the manager ----------
  find(by: 'id' | 'login', x: string) {
    return this.store.one<Person>(`SELECT * FROM people WHERE ${by} = ?`, x);
  }
  people() {
    const open = new Map(
      this.store
        .all<{ person: string; n: number }>(
          'SELECT person, count(*) AS n FROM sessions WHERE ends > ? GROUP BY person',
          Date.now(),
        )
        .map(x => [x.person, x.n]),
    );
    return this.store.all<Person>('SELECT * FROM people ORDER BY id').map(p => ({
      id: p.id,
      name: p.name,
      login: p.login,
      role: p.role,
      active: !!p.active,
      code: !!p.totp_on,
      fresh: !!p.fresh,
      seen: p.seen,
      devices: open.get(p.id) ?? 0,
      locked: (this.tries.get(`${p.login}|`)?.n ?? 0) >= TRIES && this.tries.get(`${p.login}|`)!.until > Date.now(),
    }));
  }
  private check(x: { name?: unknown; login?: unknown }) {
    if (typeof x.name !== 'string' || x.name.trim().length < 2 || x.name.length > 60) throw new Refusal(400, 'اكتب اسم المستخدم');
    if (!/^[a-z0-9][a-z0-9._@+-]{2,59}$/.test(tidy(x.login)))
      throw new Refusal(400, 'اسم الدخول 3 أحرف إنجليزية أو أرقام على الأقل، بدون مسافات');
  }
  private insert(x: { name: string; login: string; role: string }, pass: string, fresh: 0 | 1) {
    this.check(x);
    if (this.find('login', tidy(x.login))) throw new Refusal(409, 'اسم الدخول مستخدم لشخص آخر');
    const id = freeId(this.store.all<{ id: string }>('SELECT id FROM people'), 'U', 2);
    this.store.run(
      'INSERT INTO people (id, login, name, role, pass, fresh, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      tidy(x.login),
      x.name.trim(),
      x.role,
      pass,
      fresh,
      now(),
    );
    return this.find('id', id)!;
  }
  /** The manager gives him this password by phone or in person, and he changes it when he first comes in. */
  async add(x: { name: string; login: string; role: string }, by: By, ip: string) {
    const password = readable(),
      p = this.insert(x, await lockAway(password), 1);
    this.note('person', by, ip, `أضاف المستخدم ${p.name} (${p.login})`);
    return { id: p.id, password };
  }
  change(
    id: string,
    x: { name?: string; role?: string; active?: boolean },
    by: By,
    ip: string,
    roleName: (id: string) => string,
  ) {
    const p = this.must(id),
      to = { name: x.name?.trim() ?? p.name, role: x.role ?? p.role, active: x.active ?? !!p.active };
    this.check({ name: to.name, login: p.login });
    if (p.id === by.id && (to.role !== p.role || !to.active))
      throw new Refusal(409, 'لا يمكنك تغيير دورك أو إيقاف حسابك، يفعلها مدير آخر');
    const managers = this.store.one<{ n: number }>(
      "SELECT count(*) AS n FROM people WHERE role = 'admin' AND active = 1 AND id <> ?",
      p.id,
    )!.n;
    if (!managers && (to.role !== 'admin' || !to.active)) throw new Refusal(409, 'يجب أن يبقى مدير واحد فعّال على الأقل');
    this.store.run('UPDATE people SET name = ?, role = ?, active = ? WHERE id = ?', to.name, to.role, Number(to.active), p.id);
    if (!to.active) this.store.run('DELETE FROM sessions WHERE person = ?', p.id);
    const what = [
      to.name !== p.name && `الاسم من ${p.name} إلى ${to.name}`,
      to.role !== p.role && `الدور من ${roleName(p.role)} إلى ${roleName(to.role)}`,
      to.active !== !!p.active && (to.active ? 'أعاد تفعيل الحساب' : 'أوقف الحساب'),
    ].filter(Boolean);
    if (what.length) this.note('person', by, ip, `${to.name}: ${what.join('، ')}`);
    this.onChange(p.id);
  }
  /** A new first password for someone who forgot his. All his devices go out. */
  async renew(id: string, by: By, ip: string) {
    const p = this.must(id),
      password = readable();
    this.store.run('UPDATE people SET pass = ?, fresh = 1 WHERE id = ?', await lockAway(password), p.id);
    this.store.run('DELETE FROM sessions WHERE person = ?', p.id);
    this.tries.delete(`${p.login}|`);
    this.note('password', by, ip, `أعطى ${p.name} كلمة سر جديدة`);
    this.onChange(p.id);
    return password;
  }
  /** For someone who lost the phone. */
  noCode(id: string, by: By, ip: string) {
    this.dropCode(this.must(id), by, ip);
  }
  sendOut(id: string, by: By, ip: string) {
    const p = this.must(id);
    this.store.run('DELETE FROM sessions WHERE person = ?', p.id);
    this.note('out', by, ip, `أخرج ${p.name} من كل أجهزته`);
    this.onChange(p.id);
  }
  private must(id: string) {
    const p = this.find('id', id);
    if (!p) throw new Refusal(404, 'المستخدم غير موجود');
    return p;
  }
}
