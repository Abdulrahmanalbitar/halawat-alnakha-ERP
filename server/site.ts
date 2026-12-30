import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPE: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const TEXT = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest']);
const digest = (b: Buffer | string) => createHash('sha256').update(b).digest('base64');

export interface Page {
  type: string;
  body: Buffer;
  /** The same, packed. Pictures and fonts are packed already. */
  gzip?: Buffer;
  tag: string;
  /** The name changes with the content, so a browser may keep it for good. */
  forever: boolean;
}
/**
 * The screens, read once from the folder of a build. The first page gets a mark that tells the app it runs from the company's
 * server and in which version, and only the scripts of this folder may run in it.
 */
export function readSite(folder: string) {
  const pages = new Map<string, Page>(),
    add = (path: string, body: Buffer) => {
      const ext = extname(path);
      pages.set(path, {
        type: TYPE[ext] ?? 'application/octet-stream',
        body,
        gzip: TEXT.has(ext) ? gzipSync(body, { level: 9 }) : undefined,
        tag: `"${digest(body).slice(0, 22)}"`,
        forever: path.startsWith('/assets/'),
      });
    };
  for (const f of readdirSync(folder, { recursive: true, withFileTypes: true }))
    if (f.isFile()) {
      const full = join(f.parentPath, f.name);
      add(full.slice(folder.length).replaceAll('\\', '/').replace(/^\/*/, '/'), readFileSync(full));
    }
  const raw = pages.get('/index.html')?.body.toString();
  if (!raw) throw new Error(`لا توجد شاشات النظام في المجلد ${folder}`);
  const version = digest(raw)
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 12),
    html = raw.replace('<head>', `<head>\n    <meta name="hn-server" content="${version}" />`),
    inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${digest(m[1])}'`);
  add('/index.html', Buffer.from(html));
  pages.set('/', pages.get('/index.html')!);
  const rules = [
    "default-src 'self'",
    ["script-src 'self'", ...inline].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return { pages, version, rules };
}
