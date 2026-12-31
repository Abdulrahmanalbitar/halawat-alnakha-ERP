import type { Env } from './certificate';

/** Where the authority takes tax documents. Another address is for tests only. */
export const GATE = 'https://gw-fatoora.zatca.gov.sa/e-invoicing';
const PLACE: Record<Env, string> = { simulation: 'simulation', production: 'core' },
  /** Its answer often takes half a minute. */
  PATIENCE = 60_000,
  /** The longest answer that is read: an approved invoice of many pages is far smaller. */
  MOST = 20_000_000;

/** What a unit shows at the gate: the certificate that the authority gave it, and the secret that came with it. */
export interface Pass {
  token: string;
  secret: string;
}
export interface Paper {
  hash: string;
  uuid: string;
  xml: string;
}
/** One thing that the authority says about a document. */
export interface Remark {
  kind: 'error' | 'warning';
  code: string;
  text: string;
}
export interface Said {
  status: number;
  /** The answer as it came, for the record. */
  raw: string;
  body: Record<string, unknown>;
  ms: number;
}
/** No answer came at all: the line is down, here or there. */
export class NoLine extends Error {}

const plain = (x: unknown) => (typeof x === 'string' ? x : x === undefined || x === null ? '' : JSON.stringify(x));
/** The remarks of an answer. The authority writes them in more than one place, and one of its names has a letter missing. */
export function remarks({ body }: Said): Remark[] {
  const results = (body.validationResults ?? {}) as Record<string, unknown>,
    out: Remark[] = [],
    add = (kind: Remark['kind'], list: unknown) => {
      for (const x of Array.isArray(list) ? list : list ? [list] : []) {
        const { code, message, category } = (typeof x === 'object' && x ? x : { message: x }) as Record<string, unknown>;
        out.push({ kind, code: plain(code ?? category).slice(0, 80), text: plain(message ?? x).slice(0, 600) });
      }
    };
  add('error', results.errorMessages ?? results.erroMessages);
  add('error', body.errors);
  if (typeof body.message === 'string') add('error', { code: body.code, message: body.message });
  add('warning', results.warningMessages);
  return out;
}

/** The authority's service, as its developer manual describes it. */
export class Gate {
  private base: string;
  constructor(base = GATE) {
    this.base = base.replace(/\/+$/, '');
  }
  private async ask(env: Env, path: string, body: object, head: Record<string, string>): Promise<Said> {
    const began = Date.now();
    let r: Response, raw: string;
    try {
      r = await fetch(`${this.base}/${PLACE[env]}${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'ar',
          'Accept-Version': 'V2',
          'Content-Type': 'application/json',
          ...head,
        },
        // Where it sends us on, the answer itself says what to do, and nothing of the company goes to another address
        redirect: 'manual',
        signal: AbortSignal.timeout(PATIENCE),
      });
      raw = await r.text();
    } catch (e) {
      const { cause, name, message } = e as Error & { cause?: { code?: string } };
      throw new NoLine(name === 'TimeoutError' ? 'timeout' : (cause?.code ?? message));
    }
    if (raw.length > MOST) throw new NoLine('answer too long');
    let said: unknown;
    try {
      said = JSON.parse(raw);
    } catch {
      said = undefined;
    }
    return {
      status: r.status,
      raw,
      body: said && typeof said === 'object' && !Array.isArray(said) ? (said as Record<string, unknown>) : { errors: said },
      ms: Date.now() - began,
    };
  }
  private as = ({ token, secret }: Pass) => ({
    Authorization: `Basic ${Buffer.from(`${token}:${secret}`).toString('base64')}`,
  });
  private paper = (x: Paper) => ({ invoiceHash: x.hash, uuid: x.uuid, invoice: Buffer.from(x.xml).toString('base64') });

  /** The first certificate, for the code from the company's page on the Fatoora portal. It is good for the checks only. */
  first = (env: Env, csr: string, code: string) => this.ask(env, '/compliance', { csr }, { OTP: code });
  /** A document for the checks: it counts for nothing. */
  check = (env: Env, pass: Pass, x: Paper) => this.ask(env, '/compliance/invoices', this.paper(x), this.as(pass));
  /** The certificate for the real work, once every kind of document has passed the checks. */
  real = (env: Env, pass: Pass, request: string) =>
    this.ask(env, '/production/csids', { compliance_request_id: request }, this.as(pass));
  /** A full invoice goes there before the customer gets it, and comes back with the authority's own seal. */
  clear = (env: Env, pass: Pass, x: Paper) =>
    this.ask(env, '/invoices/clearance/single', this.paper(x), { ...this.as(pass), 'Clearance-Status': '1' });
  /** A simplified invoice is told about within a day. So is a full one while the authority has switched its approval off. */
  report = (env: Env, pass: Pass, x: Paper) =>
    this.ask(env, '/invoices/reporting/single', this.paper(x), { ...this.as(pass), 'Clearance-Status': '0' });
}
