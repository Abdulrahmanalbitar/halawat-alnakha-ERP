import { createPrivateKey, createPublicKey, randomUUID, type KeyObject } from 'node:crypto';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { forPeople, type Books, type Caller } from '../books';
import { now } from '../clock';
import { Refusal } from '../door';
import type { Store } from '../store';
import type { Packed } from '../zip';
import { newKey, readCertificate, request, type Certificate, type Env } from './certificate';
import { Gate, NoLine, remarks, type Pass, type Remark, type Said } from './gate';
import { SAMPLES, samples } from './samples';
import { FIRST_HASH, seal } from './seal';
import { Vault } from './vault';
import type { Answer } from '../../src/data/taxOps';
import type { ZatcaInfo } from '../../src/data/types';
import { companyGaps, sellerOf, taxDoc, toEInvoice, waitingDocs, type TaxDoc } from '../../src/lib/einvoice/paper';

/** A unit is what the authority calls a system that issues invoices. It has a certificate, and counts its documents from one. */
interface UnitRow {
  serial: string;
  env: Env;
  vat: string;
  made: string;
  key: string;
  token: string;
  secret: string;
  ends: string;
}
interface Unit extends Pass {
  serial: string;
  key: KeyObject;
  certificate: Certificate;
}
/** `replaced`: its unit is gone, and a newer one wrote the paper anew. */
type State = 'waiting' | Answer['status'] | 'replaced';
interface Row {
  seq: number;
  doc: string;
  n: number;
  unit: string;
  icv: number;
  uuid: string;
  kind: 'standard' | 'simplified';
  hash: string;
  code: string;
  xml: Uint8Array;
  made: string;
  state: State;
  tries: number;
  due: number;
  answer: string | null;
  back_code: string | null;
  back: Uint8Array | null;
}
/** What the authority said about the copy of a paper. `missing`: it was not sent, because something is not written yet. */
interface Tried {
  id: string;
  state: 'fine' | 'remark' | 'rejected' | 'missing';
  text: string;
}
type Who = Pick<Caller, 'id' | 'name' | 'ip'>;

/** Seconds until a document that got no answer is sent once more. */
const WAITS = [10, 30, 60, 120, 300, 900],
  LONG = WAITS.at(-1)! * 1000,
  /** Days before the end of a certificate from which the manager is reminded. */
  SOON = 60,
  /** So many papers at most can have gone out after the copy from which the books came back. More is a slip of the pen. */
  LOST = 2000,
  /** How many of the last papers are tried: full invoices, each of another customer, simplified ones and returns. */
  COPIES = { standard: 5, simplified: 3, note: 2 },
  SYSTEM = { id: 'zatca', name: 'زاتكا' };
const NO_LINE = 'لم نصل إلى زاتكا. تأكد أن السيرفر متصل بالإنترنت، ثم حاول مرة أخرى',
  NOT_TAKEN = 'لم تقبل زاتكا شهادة هذا السيرفر. اربطه من جديد',
  /** What the authority says by a code only. */
  SAYS: Record<string, string> = {
    'Invalid-OTP': 'الرمز غير صحيح أو انتهت مدته. أنشئ رمزاً جديداً من بوابة فاتورة، ومدته ساعة واحدة',
    'Missing-OTP': 'اكتب الرمز من بوابة فاتورة',
    'Invalid-CSR': 'لم تقبل زاتكا بيانات الشركة. راجع الاسم والرقم الضريبي',
    'Invalid-Authentication-Certificate': NOT_TAKEN,
  };
const inWords = (list: Remark[], kind: Remark['kind'] = 'error') =>
    [...new Set(list.filter(r => r.kind === kind).map(r => SAYS[r.code] ?? r.text))].filter(Boolean).join('\n'),
  packed = (s: string) => gzipSync(s, { level: 9 }),
  text = (x: Uint8Array) => gunzipSync(x).toString('utf8'),
  /** The code that the authority put on a document when it approved it. */
  codeIn = (xml: string) => /<cbc:ID>QR<\/cbc:ID>[\s\S]*?<cbc:EmbeddedDocumentBinaryObject[^>]*>\s*([\w+/=]+)\s*</.exec(xml)?.[1];
/** No service: not a word about the document itself. */
const down = ({ status }: Said) => status === 429 || status >= 500 || status < 200;

/**
 * The company's messenger to the tax authority. He gives every tax invoice its place in the chain and its seal, brings it there,
 * and writes the answer into the books. What did not get through is brought again until there is an answer.
 */
export class Envoy {
  /** What the manager is waiting for, how far it has come, and why the last one failed. */
  private step?: { what: string; done: number; of: number };
  private failed = '';
  private asked?: Env;
  private tried?: { at: string; list: Tried[] };
  /** Why nothing gets through, when that is not the line. */
  private shut = '';
  /** The answers that did not come, one after the other, and when the next try is. */
  private silent = 0;
  private until = 0;
  private busy = false;
  private closed = false;
  private timer?: NodeJS.Timeout;
  private vault: Vault;
  private store: Store;
  private books: Books;
  private gate: Gate;
  /** Called when the manager has something to do now, or has done it. */
  onNeeds?: () => void;
  private told?: 'link' | 'soon';

  constructor(data: string, store: Store, books: Books, gate?: string) {
    this.vault = new Vault(join(data, 'zatca.key'));
    this.store = store;
    this.books = books;
    this.gate = new Gate(gate);
    books.onEntry = () => this.work();
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  // ---------- units ----------
  private newest = (env: Env) => this.store.one<UnitRow>('SELECT * FROM units WHERE env = ? ORDER BY rowid DESC LIMIT 1', env);
  /** The last document of a unit. */
  private last = (serial: string) =>
    this.store.one<{ icv: number; hash: string }>(
      'SELECT icv, hash FROM einvoices WHERE unit = ? ORDER BY icv DESC LIMIT 1',
      serial,
    );
  /** These books were put back from a copy that is older than the last document of their unit. */
  private get behind() {
    const { reached } = this.vault;
    return !!reached && reached.icv > (this.last(reached.serial)?.icv ?? 0);
  }
  /** A unit with its key and its secret, unless they were left on another machine or its time is over. */
  private open(row?: UnitRow): Unit | undefined {
    const key = row && this.vault.open(row.key),
      secret = row && this.vault.open(row.secret);
    if (!key || !secret || row.ends <= new Date().toISOString()) return undefined;
    return { serial: row.serial, token: row.token, secret, key: createPrivateKey(key), certificate: readCertificate(row.token) };
  }
  /** The unit that writes new documents. */
  private unit(env: Env) {
    const row = this.newest(env);
    if (row?.vat !== this.books.db.company.vatNo || (this.behind && this.vault.reached!.serial === row.serial)) return undefined;
    return this.open(row);
  }
  private get linked() {
    return this.books.db.zatca?.stage === 'linked';
  }
  /** These books came here as a copy from another machine. What that one issued after the copy, only the papers can tell. */
  private get moved() {
    return this.linked && !this.vault.reached && !this.unit('production') && this.books.official;
  }
  /** The numbers of such papers, so that none of them is given to another customer. */
  private after(last: string[]) {
    return Object.fromEntries(
      last.filter(Boolean).map(no => {
        const [, key, n] = /^((?:INV|CN)-20\d\d)-(\d{1,6})$/.exec(no) ?? [];
        if (!key) throw new Refusal(400, `اكتب الرقم كما هو على الورقة، مثل INV-${now().slice(0, 4)}-00045`);
        if (Number(n) > (this.books.db.seq[key] ?? 0) + LOST)
          throw new Refusal(400, `الرقم ${no} بعيد عن آخر رقم في الدفاتر. راجعه`);
        return [key, Number(n)];
      }),
    );
  }

  // ---------- the link ----------
  /** One thing at a time that takes a while: the screen of the manager looks on. */
  private long(env: Env, what: string, of: number, work: () => Promise<void>) {
    this.asked = env;
    this.failed = '';
    this.step = { what, done: 0, of };
    return work()
      .catch(e => {
        this.failed = e instanceof NoLine ? NO_LINE : forPeople(e);
      })
      .finally(() => {
        this.step = undefined;
        this.look();
      });
  }
  private done(what: string) {
    this.step = { ...this.step!, done: this.step!.done + 1, what };
  }
  private ready() {
    const gaps = companyGaps(this.books.db.company);
    if (this.step) throw new Refusal(409, 'الربط جارٍ الآن');
    if (gaps.length) throw new Refusal(400, `أكمل بيانات الشركة أولاً: ${gaps.join('، ')}`);
  }
  /**
   * Asks for a certificate with the code from the company's page on the Fatoora portal. In the place for trials, copies of the last
   * papers follow at once. `member` is the number of this company in a VAT group, and `last` the numbers of the last papers when the
   * books do not have them.
   */
  link(env: Env, code: string, who: Who, member = '', last: string[] = []) {
    const group = this.books.db.company.vatNo[10] === '1',
      after = this.after(last);
    this.ready();
    if (!/^\d{6}$/.test(code)) throw new Refusal(400, 'الرمز 6 أرقام من بوابة فاتورة');
    if (group && !/^3\d{9}$/.test(member))
      throw new Refusal(400, 'رقمكم الضريبي لمجموعة. اكتب الرقم المميز لشركتكم فيها، 10 أرقام');
    return this.long(env, 'طلب الشهادة', SAMPLES + 2, async () => {
      await this.ask(env, code, group ? member : 'المركز الرئيسي');
      if (env === 'simulation') await this.copies();
      // Already at work: the new unit takes over at once
      else if (this.linked) this.start(who, after);
    });
  }
  private async ask(env: Env, code: string, branch: string) {
    const { company } = this.books.db,
      { name, vatNo, city } = company,
      serial = `1-Halawat|2-ERP|3-${randomUUID()}`,
      key = newKey(),
      asked = {
        env,
        serial,
        unit: `ERP-${serial.slice(-12)}`,
        company: name,
        branch,
        place: city,
        trade: 'تجارة المواد الغذائية',
        vatNo,
      },
      first = this.pass(await this.gate.first(env, request(asked, key), code), key);
    this.done('فحص المستندات');
    for (const x of samples(sellerOf(company), key, first.certificate, now())) {
      const said = await this.gate.check(env, first, x),
        { status } = (said.body.validationResults ?? {}) as { status?: string };
      if ((said.status !== 200 && said.status !== 202) || status === 'ERROR')
        throw this.refusal(said, `لم يجتز الفحص: ${x.what}`);
      this.done('فحص المستندات');
    }
    this.step!.what = 'استلام الشهادة';
    const { token, secret, certificate } = this.pass(await this.gate.real(env, first, first.request), key),
      ends = certificate.ends.toISOString(),
      closed = [key.export({ type: 'pkcs8', format: 'pem' }) as string, secret].map(x => this.vault.close(x));
    if (certificate.vatNo && certificate.vatNo !== vatNo)
      throw new Error('شهادة زاتكا لرقم ضريبي آخر. أنشئ الرمز من حساب شركتكم');
    this.store.run(
      'INSERT INTO units (serial, env, vat, made, key, secret, token, ends) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ...[serial, env, vatNo, now(), ...closed, token, ends],
    );
    this.shut = '';
    this.done('');
  }
  /** What the authority hands out: a certificate for our key, the secret that goes with it, and the number of the request. */
  private pass(said: Said, key: KeyObject) {
    const { binarySecurityToken: token, secret } = said.body,
      // Too long for a number of JavaScript, so it is read as it stands there
      number = /"requestID"\s*:\s*"?(\d+)/.exec(said.raw)?.[1];
    if (said.status !== 200 || typeof token !== 'string' || typeof secret !== 'string' || !number)
      throw this.refusal(said, 'لم تصدر زاتكا الشهادة');
    const certificate = readCertificate(token);
    if (!certificate.key.equals(createPublicKey(key).export({ type: 'spki', format: 'der' })))
      throw new Error('الشهادة التي وصلت من زاتكا ليست لهذا السيرفر');
    return { token, secret, certificate, request: number };
  }
  private refusal(said: Said, what: string) {
    if (down(said)) return new Error(`خدمة زاتكا لا تجيب الآن (${said.status}). حاول بعد قليل`);
    const why = inWords(remarks(said));
    return new Error(SAYS[remarks(said)[0]?.code] ?? `${what} (${said.status})${why && `\n${why}`}`);
  }
  /** Tries copies of the company's last papers in the authority's place for trials. The books know nothing of it. */
  tryOut() {
    this.ready();
    if (!this.unit('simulation')) throw new Refusal(409, 'اربط التجربة أولاً برمز من بوابة المحاكاة');
    return this.long('simulation', 'تجربة نسخ من آخر الفواتير', 0, () => this.copies());
  }
  private async copies() {
    const { db } = this.books,
      unit = this.unit('simulation')!,
      list: Tried[] = [],
      seen = new Set<string>(),
      sales = db.invoices.filter(i => !i.opening && i.status === 'posted').reverse(),
      docs: TaxDoc[] = [
        ...sales
          .filter(i => i.kind === 'standard' && !seen.has(i.customerId) && seen.add(i.customerId))
          .slice(0, COPIES.standard),
        ...sales.filter(i => i.kind === 'simplified').slice(0, COPIES.simplified),
        ...db.creditNotes.slice(-COPIES.note),
      ];
    let { icv, hash }: { icv: number; hash: string } = JSON.parse(this.store.get('zatca-trial') ?? 'null') ?? {
      icv: 0,
      hash: FIRST_HASH,
    };
    this.step = { what: 'تجربة نسخ من آخر الفواتير', done: 0, of: docs.length };
    for (const d of docs) {
      const uuid = randomUUID();
      try {
        const x = toEInvoice(db, { ...d, zatca: { ...d.zatca, issued: now() } }, { uuid, icv: icv + 1, pih: hash }),
          { xml, ...sealed } = seal(x, unit.key, unit.certificate),
          paper = { hash: sealed.hash, uuid, xml },
          said = await this.gate[x.kind === 'standard' ? 'clear' : 'report']('simulation', unit, paper),
          found = remarks(said);
        if (down(said) || said.status === 401) throw this.refusal(said, 'لم تكتمل التجربة');
        ({ hash } = sealed);
        this.store.set('zatca-trial', JSON.stringify({ icv: ++icv, hash }));
        const errors = said.status === 400,
          words = inWords(found, errors ? 'error' : 'warning');
        list.push({ id: d.id, state: errors ? 'rejected' : words ? 'remark' : 'fine', text: words });
      } catch (e) {
        if (!(e instanceof Error) || !e.message.startsWith('بيانات ناقصة')) throw e;
        list.push({ id: d.id, state: 'missing', text: e.message });
      }
      this.tried = { at: now(), list };
      this.done('تجربة نسخ من آخر الفواتير');
    }
  }
  /** From here on every sale is a tax invoice that goes to the authority. */
  start(who: Who, after: Record<string, number> = {}) {
    const { behind, linked } = this,
      gaps = companyGaps(this.books.db.company),
      seq = behind ? this.vault.reached!.seq : after,
      more = Object.keys(seq).length > 0;
    if (gaps.length) throw new Refusal(400, `أكمل بيانات الشركة أولاً: ${gaps.join('، ')}`);
    if (!this.unit('production')) throw new Refusal(409, 'أكمل الربط مع زاتكا أولاً');
    if (!linked || more) {
      // Numbers that went to customers after the copy that was put back are not given again
      const r = this.books.own(
        `zatca-start-${randomUUID()}`,
        'zatcaStart',
        { stage: 'linked', ...(more ? { seq } : {}) },
        who,
        who.ip,
      );
      if (!r.ok) throw new Refusal(409, r.error);
    }
    if (behind) this.vault.reached = undefined;
    this.hurry();
    this.work();
  }

  // ---------- documents ----------
  /** After each entry, at the start and every few minutes: seals what is new and brings away what waits. */
  work() {
    if (this.closed || !this.linked) return;
    this.write();
    void this.bring();
  }
  /** Seals the papers of the books that have no document yet. Nothing happens to one that has. */
  private write() {
    let unit: Unit | undefined;
    for (const d of waitingDocs(this.books.db)) {
      const n = d.zatca.again ?? 0,
        x = this.store.one<Row>('SELECT * FROM einvoices WHERE doc = ? AND n = ?', d.id, n);
      if (x) {
        // The answer came, and the server stopped before it was in the books
        if (x.state !== 'waiting' && x.state !== 'replaced') this.tell(x);
        continue;
      }
      unit ??= this.unit('production');
      if (!unit) return;
      this.issue(d, n, unit);
    }
  }
  private issue(d: TaxDoc, n: number, unit: Unit) {
    const { db } = this.books,
      last = this.last(unit.serial),
      icv = (last?.icv ?? 0) + 1,
      uuid = randomUUID();
    let x, sealed;
    try {
      x = toEInvoice(db, d, { uuid, icv, pih: last?.hash ?? FIRST_HASH });
      sealed = seal(x, unit.key, unit.certificate);
    } catch (e) {
      this.books.own(
        `zatca-${d.id}-${n}-unwritten`,
        'zatcaAnswer',
        { id: d.id, status: 'rejected', error: forPeople(e) },
        SYSTEM,
      );
      return;
    }
    this.store.run(
      'INSERT INTO einvoices (doc, n, unit, icv, uuid, kind, hash, code, xml, made) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ...[d.id, n, unit.serial, icv, uuid, x.kind, sealed.hash, sealed.qr, packed(sealed.xml), now()],
    );
    const seq = Object.fromEntries(Object.entries(db.seq).filter(([k]) => /^(INV|CN)-/.test(k)));
    this.vault.reached = { serial: unit.serial, icv, seq };
    // Somebody waits for this one, so it is tried at once, whatever happened to the ones before
    this.until = 0;
  }
  /** Brings the documents away one by one, the full invoices first: their customers wait for the paper. */
  private async bring() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let x = this.next(); x; x = this.next()) await this.send(x);
    } catch (e) {
      console.error('Sending to ZATCA failed:', e);
      this.until = Date.now() + LONG;
    }
    this.busy = false;
    this.rest();
  }
  private next(): Row | undefined {
    if (this.closed || !this.linked || Date.now() < this.until) return undefined;
    const x = this.store.one<Row>(
      `SELECT * FROM einvoices WHERE state = 'waiting' AND due <= ?
       ORDER BY min(tries, 1), kind = 'simplified', seq LIMIT 1`,
      Date.now(),
    );
    if (!x) return undefined;
    const z = taxDoc(this.books.db, x.doc)?.zatca;
    if (z?.status === 'pending' && (z.again ?? 0) === x.n) return x;
    this.store.run("UPDATE einvoices SET state = 'replaced' WHERE seq = ?", x.seq);
    return this.next();
  }
  /** Sets the clock for what is still waiting. */
  private rest() {
    this.look();
    clearTimeout(this.timer);
    const due = this.store.one<{ due: number | null }>("SELECT min(due) AS due FROM einvoices WHERE state = 'waiting'")?.due;
    if (this.closed || !this.linked || typeof due !== 'number') return;
    const wait = Math.max(this.until, due) - Date.now();
    this.timer = setTimeout(() => void this.bring(), Math.min(Math.max(wait, 1000), LONG)).unref();
  }

  private async send(x: Row) {
    const unit = this.unit('production'),
      // A document goes in the name of the unit that sealed it
      own = this.open(this.store.one<UnitRow>('SELECT * FROM units WHERE serial = ?', x.unit));
    if (!unit) return this.halt('لا توجد على هذا السيرفر شهادة صالحة من زاتكا');
    if (!own) return this.replace(x);
    const paper = { hash: x.hash, uuid: x.uuid, xml: text(x.xml) };
    let way: 'clear' | 'report' = x.kind === 'standard' ? 'clear' : 'report',
      said: Said | undefined;
    try {
      said = await this.gate[way]('production', own, paper);
      if (said.status === 303 && way === 'clear') {
        // The authority has switched its approval off for now: a full invoice is told about like the others
        this.note(x, way, said);
        way = 'report';
        said = await this.gate.report('production', own, paper);
      }
    } catch (e) {
      if (!(e instanceof NoLine)) throw e;
      this.note(x, way, undefined, e.message);
      if (!this.closed) this.later(x);
      return;
    }
    // The company's file is closed by now, and the same document is sent again at the next start
    if (this.closed) return;
    this.note(x, way, said);
    const { status, body } = said,
      list = remarks(said);
    if ([200, 202, 208, 409].includes(status)) {
      const back = typeof body.clearedInvoice === 'string' ? Buffer.from(body.clearedInvoice, 'base64').toString('utf8') : '';
      return this.settle(x, way === 'clear' ? 'cleared' : 'reported', list, back);
    }
    if (status === 400) return this.settle(x, 'rejected', list);
    if (status === 401 || status === 403) {
      if (own.serial !== unit.serial) return this.replace(x);
      this.later(x);
      return this.halt(NOT_TAKEN);
    }
    this.later(x, list);
  }
  private halt(why: string) {
    this.shut = why;
    this.until = Date.now() + LONG;
  }
  private later(x: Row, list: Remark[] = []) {
    const tries = x.tries + 1,
      due = Date.now() + WAITS[Math.min(tries, WAITS.length) - 1] * 1000;
    this.store.run('UPDATE einvoices SET tries = ?, due = ?, answer = ? WHERE seq = ?', tries, due, JSON.stringify(list), x.seq);
    // The next one would fare the same while the line is down. One that alone makes trouble does not hold up the others for long
    this.silent++;
    this.until = Date.now() + Math.min(this.silent * 5, 60) * 1000;
  }
  /** Its unit is gone, or the authority takes nothing from it any more: the paper goes out anew in the name of the present one. */
  private replace(x: Row) {
    const r = this.books.own(`zatca-${x.doc}-${x.n}-replaced`, 'zatcaAgain', { id: x.doc }, SYSTEM);
    if (!r.ok) throw new Error(r.error);
    this.write();
  }
  private note(x: Row, way: string, said?: Said, line = '') {
    const detail = said
      ? remarks(said)
          .map(r => r.code || r.text)
          .join(', ')
      : line;
    this.store.run(
      'INSERT INTO sendings (paper, at, way, status, ms, detail) VALUES (?, ?, ?, ?, ?, ?)',
      ...[x.seq, now(), way, said?.status ?? 0, said?.ms ?? 0, detail.slice(0, 500)],
    );
  }
  /** The authority has answered. Its word is kept first, and then goes into the books. */
  private settle(x: Row, state: Answer['status'], list: Remark[], back = '') {
    const answer = JSON.stringify(list);
    this.store.run(
      'UPDATE einvoices SET state = ?, tries = tries + 1, answer = ?, back = ?, back_code = ? WHERE seq = ?',
      ...[state, answer, back ? packed(back) : null, (back && codeIn(back)) || null, x.seq],
    );
    this.tell({ ...x, state, answer });
    this.shut = '';
    this.until = 0;
    // The line is back, and everything that waited for it goes
    if (this.silent > 1) this.hurry();
    this.silent = 0;
  }
  private hurry() {
    this.store.run("UPDATE einvoices SET due = 0 WHERE state = 'waiting'");
    this.until = 0;
    this.silent = 0;
  }
  private tell(x: Row) {
    const error = inWords(JSON.parse(x.answer ?? '[]')).slice(0, 1500) || 'رفضتها زاتكا بدون سبب مكتوب',
      p = { id: x.doc, status: x.state, ...(x.state === 'rejected' ? { error } : {}) } as Answer,
      r = this.books.own(`zatca-${x.doc}-${x.n}-${x.state}`, 'zatcaAnswer', p, SYSTEM);
    if (!r.ok) console.error(`The answer about ${x.doc} did not get into the books: ${r.error}`);
  }

  // ---------- what the screens ask ----------
  /** For the manager: how the link stands. */
  state() {
    const { invoices, creditNotes } = this.books.db,
      count = (s: ZatcaInfo['status']) => [...invoices, ...creditNotes].filter(d => d.zatca.status === s).length,
      about = (env: Env) => {
        const row = this.newest(env);
        return row && { made: row.made, ends: row.ends.slice(0, 10), usable: !!this.unit(env) };
      };
    return {
      link: about('production'),
      trial: about('simulation'),
      tried: this.tried,
      step: this.step,
      failed: this.failed || undefined,
      // Whether the step or the failure belongs to the trial or to the real link
      asked: this.asked,
      waiting: count('pending'),
      cleared: count('cleared'),
      reported: count('reported'),
      last: this.store.one('SELECT at, status, ms FROM sendings ORDER BY seq DESC LIMIT 1'),
      trouble: this.trouble,
      behind: this.behind || undefined,
      moved: this.moved || undefined,
    };
  }
  /** Why the papers of the company do not get through, or nothing. */
  private get trouble() {
    if (!this.linked) return undefined;
    if (this.behind) return 'رجعت دفاتر أقدم من آخر فاتورة أُرسلت لزاتكا. اربط هذا السيرفر من جديد';
    if (!this.unit('production')) return 'لا توجد على هذا السيرفر شهادة صالحة من زاتكا. اربطه من جديد';
    return this.shut || (this.silent > 3 ? 'زاتكا لا تجيب الآن. الفواتير محفوظة، وتُرسل وحدها عندما يعود الاتصال' : undefined);
  }
  private look() {
    const now = this.closed ? this.told : this.needs;
    if (now === this.told) return;
    this.told = now;
    this.onNeeds?.();
  }
  /** Whether the manager has something to do: nothing gets through, or the certificate ends soon. */
  get needs() {
    if (!this.linked) return undefined;
    if (!this.unit('production') || this.shut) return 'link' as const;
    return this.newest('production')!.ends < new Date(Date.now() + SOON * 86400_000).toISOString()
      ? ('soon' as const)
      : undefined;
  }
  private latest = (doc: string) => this.store.one<Row>('SELECT * FROM einvoices WHERE doc = ? ORDER BY n DESC LIMIT 1', doc);
  /** For the paper and the page of one document. */
  paper(doc: string) {
    const x = this.latest(doc);
    if (!x) return {};
    return {
      ...{ uuid: x.uuid, icv: x.icv, hash: x.hash, made: x.made, state: x.state, tries: x.tries, code: x.back_code ?? x.code },
      remarks: JSON.parse(x.answer ?? '[]') as Remark[],
      sendings: this.store.all('SELECT at, way, status, detail FROM sendings WHERE paper = ? ORDER BY seq DESC LIMIT 5', x.seq),
    };
  }
  /** The file of one document, under the name that the authority asks for. An approved one is the authority's own version. */
  file(doc: string) {
    const x = this.latest(doc);
    return x && asFile(x);
  }
  countOf = (from: string, to: string) => this.store.one<{ n: number }>(`SELECT count(*) AS n ${MADE}`, from, `${to}~`)!.n;
  /** All that was sealed in these days. What the authority did not take stands apart: the chain has it, and the count of the unit. */
  *archive(from: string, to: string): Generator<Packed> {
    for (const { seq } of this.store.all<{ seq: number }>(`SELECT seq ${MADE} ORDER BY seq`, from, `${to}~`)) {
      const x = this.store.one<Row>('SELECT * FROM einvoices WHERE seq = ?', seq)!,
        file = asFile(x);
      yield x.state === 'cleared' || x.state === 'reported'
        ? file
        : { ...file, name: `${x.state}/${x.n ? file.name.replace(/\.xml$/, `-${x.n}.xml`) : file.name}` };
    }
  }
}
const MADE = 'FROM einvoices WHERE made >= ? AND made < ?';
function asFile(x: Row): Packed {
  const xml = text(x.back ?? x.xml),
    issued = /<cbc:IssueDate>([\d-]+)<\/cbc:IssueDate>\s*<cbc:IssueTime>([\d:]+)/.exec(xml),
    at = issued ? `${issued[1]}T${issued[2]}` : `${x.made}:00`,
    vat = /<cbc:CompanyID>(\d{15})</.exec(xml)?.[1] ?? '';
  return { name: `${vat}_${at.replace(/[-:]/g, '')}_${x.doc}.xml`, at, body: Buffer.from(xml) };
}
