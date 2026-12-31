import { createHash } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Op } from '../src/data/ops';

/** An operation in the log, with what the person was told when it was recorded. */
export interface Entry extends Op {
  /** Given by the screen, so that an entry which is sent twice is recorded once. */
  id: string;
  ref?: string;
  message?: string;
}
export interface Person {
  id: string;
  /** What is typed at the door, in small letters. */
  login: string;
  name: string;
  role: string;
  active: number;
  /** Salted scrypt of the password. */
  pass: string;
  /** A password that someone else chose has to be changed first. */
  fresh: number;
  /** Secret of the second step, and whether it is asked for already. */
  totp: string | null;
  totp_on: number;
  /** Last 30-second step that was used, so that a code works once. */
  totp_step: number;
  /** Codes for a day without the phone, each hashed. */
  spare: string;
  created: string;
  seen: string | null;
  /** For a rep: his card in the books. He gets his own customers only. */
  rep: string | null;
}
export interface Session {
  /** Hash of the cookie: whoever reads this file cannot enter with it. */
  token: string;
  person: string;
  created: number;
  used: number;
  ends: number;
  stay: number;
  ip: string;
  agent: string;
}
export interface Happening {
  at: string;
  kind: string;
  person: string | null;
  name: string;
  ip: string;
  detail: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS ops (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, t TEXT NOT NULL, at TEXT NOT NULL, p TEXT NOT NULL,
  by_id TEXT, by_name TEXT, ip TEXT, ref TEXT, message TEXT, hash TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS ops_same BEFORE UPDATE ON ops BEGIN SELECT RAISE(ABORT, 'the log is never changed'); END;
CREATE TRIGGER IF NOT EXISTS ops_stay BEFORE DELETE ON ops BEGIN SELECT RAISE(ABORT, 'the log is never changed'); END;
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  pass TEXT NOT NULL, fresh INTEGER NOT NULL DEFAULT 0, totp TEXT, totp_on INTEGER NOT NULL DEFAULT 0,
  totp_step INTEGER NOT NULL DEFAULT 0, spare TEXT NOT NULL DEFAULT '[]', created TEXT NOT NULL, seen TEXT, rep TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), created INTEGER NOT NULL, used INTEGER NOT NULL,
  ends INTEGER NOT NULL, stay INTEGER NOT NULL, ip TEXT NOT NULL, agent TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, person TEXT, name TEXT NOT NULL, ip TEXT NOT NULL,
  detail TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS events_same BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'the log is never changed'); END;
CREATE TRIGGER IF NOT EXISTS events_stay BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'the log is never changed'); END;
CREATE TABLE IF NOT EXISTS units (
  serial TEXT PRIMARY KEY, env TEXT NOT NULL, vat TEXT NOT NULL, made TEXT NOT NULL, key TEXT NOT NULL, token TEXT NOT NULL,
  secret TEXT NOT NULL, ends TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS einvoices (
  seq INTEGER PRIMARY KEY, doc TEXT NOT NULL, n INTEGER NOT NULL, unit TEXT NOT NULL REFERENCES units(serial),
  icv INTEGER NOT NULL, uuid TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, hash TEXT NOT NULL, code TEXT NOT NULL, xml BLOB NOT NULL,
  made TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0,
  answer TEXT, back_code TEXT, back BLOB, UNIQUE (doc, n), UNIQUE (unit, icv)
) STRICT;
CREATE TRIGGER IF NOT EXISTS einvoices_same BEFORE UPDATE OF seq, doc, n, unit, icv, uuid, kind, hash, code, xml, made ON einvoices
  BEGIN SELECT RAISE(ABORT, 'a sealed document is never changed'); END;
CREATE TRIGGER IF NOT EXISTS einvoices_stay BEFORE DELETE ON einvoices
  BEGIN SELECT RAISE(ABORT, 'a sealed document is never changed'); END;
CREATE TABLE IF NOT EXISTS sendings (
  seq INTEGER PRIMARY KEY, paper INTEGER NOT NULL REFERENCES einvoices(seq), at TEXT NOT NULL, way TEXT NOT NULL,
  status INTEGER NOT NULL, ms INTEGER NOT NULL, detail TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sendings_of ON sendings (paper);
CREATE INDEX IF NOT EXISTS einvoices_open ON einvoices (due) WHERE state = 'waiting';
`;

type Row = Record<string, string | number | null>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Every entry carries a seal over itself and the one before it, so a change made behind the system's back shows. */
const seal = (before: string, r: Row) => sha([before, r.seq, r.id, r.t, r.at, r.by_id, r.by_name, r.ip, r.p].join('\n'));

/** The file on the server's disk that holds the company's log, the people who may enter, and what happened at the door. */
export class Store {
  readonly sql: DatabaseSync;
  /** Number of the first entry whose seal does not fit, when somebody changed the file by hand. */
  broken = 0;
  private last = { seq: 0, hash: '' };

  constructor(file: string) {
    this.sql = new DatabaseSync(file);
    // One program at a time works on the file, and an entry is on the disk before anyone is told that it was saved
    this.sql.exec(
      'PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;',
    );
    this.sql.exec(SCHEMA);
    // Files from before the reps had accounts
    if (!this.all('PRAGMA table_info(people)').some(c => c.name === 'rep'))
      this.sql.exec('ALTER TABLE people ADD COLUMN rep TEXT');
  }
  all<T = Row>(q: string, ...x: SQLInputValue[]) {
    return this.sql.prepare(q).all(...x) as unknown as T[];
  }
  one<T = Row>(q: string, ...x: SQLInputValue[]) {
    return this.sql.prepare(q).get(...x) as unknown as T | undefined;
  }
  run(q: string, ...x: SQLInputValue[]) {
    return this.sql.prepare(q).run(...x);
  }
  /** All of it, or nothing. */
  together(f: () => void) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      f();
      this.sql.exec('COMMIT');
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }
  get(k: string) {
    return this.one<{ v: string }>('SELECT v FROM meta WHERE k = ?', k)?.v;
  }
  set(k: string, v: string) {
    this.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, v);
  }

  // ---------- the log ----------
  /** Reads the whole log and checks its seals. */
  load(): Op[] {
    let before = '',
      seq = 0;
    this.broken = 0;
    const ops = this.all('SELECT * FROM ops ORDER BY seq').map(r => {
      seq++;
      if (!this.broken && (r.seq !== seq || r.hash !== seal(before, r))) this.broken = seq;
      before = String(r.hash);
      return toOp(r);
    });
    this.last = { seq, hash: before };
    return ops;
  }
  add(e: Entry) {
    const r: Row = {
      seq: this.last.seq + 1,
      id: e.id,
      t: e.t,
      at: e.at,
      p: JSON.stringify(e.p),
      by_id: e.by?.id ?? null,
      by_name: e.by?.name ?? null,
      ip: e.ip ?? null,
      ref: e.ref ?? null,
      message: e.message ?? null,
    };
    r.hash = seal(this.last.hash, r);
    this.sql
      .prepare(
        `INSERT INTO ops (seq, id, t, at, p, by_id, by_name, ip, ref, message, hash)
         VALUES (:seq, :id, :t, :at, :p, :by_id, :by_name, :ip, :ref, :message, :hash)`,
      )
      .run(r);
    this.last = { seq: r.seq as number, hash: r.hash };
  }
  /** For new books, once the old ones are kept in a file of their own. Nothing else can take an entry out. */
  emptyLog() {
    this.together(() =>
      this.sql.exec(`
        DROP TABLE ops; DELETE FROM meta WHERE k = 'mark'; ${SCHEMA}`),
    );
  }
  /** The first letters of an entry's seal: two logs with the same entry at this place are the same up to here. */
  sealOf(seq: number) {
    const hash =
      seq === this.last.seq ? this.last.hash : this.one<{ hash: string }>('SELECT hash FROM ops WHERE seq = ?', seq)?.hash;
    return (hash ?? '').slice(0, 12);
  }
  /** What became of an entry that was sent before. */
  entry(id: string) {
    return this.one<{ seq: number; t: string; by: string | null; ref: string | null; message: string | null }>(
      'SELECT seq, t, by_id AS by, ref, message FROM ops WHERE id = ?',
      id,
    );
  }

  // ---------- the door ----------
  note(e: Happening) {
    this.run(
      'INSERT INTO events (at, kind, person, name, ip, detail) VALUES (?, ?, ?, ?, ?, ?)',
      e.at,
      e.kind,
      e.person,
      e.name,
      e.ip,
      e.detail,
    );
  }
  /** A copy of the whole file as it is now, without stopping anyone. */
  copyTo(file: string) {
    this.sql.prepare('VACUUM INTO ?').run(file);
  }
  close() {
    this.sql.close();
  }
}
const toOp = (r: Row): Op => ({
  t: String(r.t),
  at: String(r.at),
  p: JSON.parse(String(r.p)),
  ...(r.by_id ? { by: { id: String(r.by_id), name: String(r.by_name) } } : {}),
  ...(r.ip ? { ip: String(r.ip) } : {}),
});
