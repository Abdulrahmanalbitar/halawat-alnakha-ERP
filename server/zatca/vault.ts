import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

/** What was sent out last, by the count of the unit that sent it and by the numbers of the papers. */
export interface Reached {
  serial: string;
  icv: number;
  seq: Record<string, number>;
}
interface Kept {
  key: string;
  reached?: Reached;
}
/**
 * The key to the company's seal lies beside its file and not in it. So a copy of the books, wherever it is, can be read but cannot
 * send anything to the authority in the company's name. It also remembers how far the documents have come: books that are put back
 * from an older copy would count from the wrong place.
 */
export class Vault {
  private file: string;
  private kept?: Kept;

  constructor(file: string) {
    this.file = file;
    if (existsSync(file)) this.kept = JSON.parse(readFileSync(file, 'utf8'));
  }
  private write(kept: Kept) {
    // Under another name first: half a file would lose the key
    writeFileSync(`${this.file}.part`, JSON.stringify(kept), { mode: 0o600, flush: true });
    renameSync(`${this.file}.part`, this.file);
    this.kept = kept;
  }
  get reached() {
    return this.kept?.reached;
  }
  set reached(reached: Reached | undefined) {
    this.write({ key: this.key, reached });
  }
  private get key() {
    if (!this.kept) this.write({ key: randomBytes(32).toString('base64') });
    return this.kept!.key;
  }
  close(text: string) {
    const nonce = randomBytes(12),
      lock = createCipheriv('aes-256-gcm', Buffer.from(this.key, 'base64'), nonce),
      closed = Buffer.concat([lock.update(text, 'utf8'), lock.final()]);
    return Buffer.concat([nonce, lock.getAuthTag(), closed]).toString('base64');
  }
  /** What was closed with this key, or nothing when it was closed on another machine. */
  open(closed: string) {
    if (!this.kept) return undefined;
    const b = Buffer.from(closed, 'base64');
    try {
      const lock = createDecipheriv('aes-256-gcm', Buffer.from(this.kept.key, 'base64'), b.subarray(0, 12));
      lock.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([lock.update(b.subarray(28)), lock.final()]).toString('utf8');
    } catch {
      return undefined;
    }
  }
}
