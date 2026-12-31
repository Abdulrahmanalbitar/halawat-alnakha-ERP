import './clock';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Books, ChangedFigures } from './books';
import { Door } from './door';
import { serve } from './http';
import { Keeper } from './keeper';
import { openParcel } from './parcel';
import { Store } from './store';
import { Updates } from './updates';
import { Envoy } from './zatca/envoy';

/**
 * The company's server: one program and one folder.
 *
 *   node server.mjs                     starts it
 *   node server.mjs password <login>    gives someone a new first password (stop the server before)
 *   node server.mjs code-off <login>    takes the second step off an account whose phone is lost
 *   node server.mjs check               reads the books and says whether they are whole
 *   node server.mjs open <copy> <file>  opens a copy from outside with its key (KEY in the environment) into a new company file
 *
 * Settings come from the environment: PORT, HOST, DATA (folder of the company's file), APP (folder of the screens), COPIES (where
 * a closed copy goes each night: a folder outside this machine, or an address that takes files with PUT), CODE (for the first
 * set-up, when nobody can read what the server prints) and SITE, the address on the internet when a program in front of this one
 * holds the certificate. Then only that program can reach this one, unless HOST says otherwise. UPDATES is where the newest version
 * is named, when the machine can bring it. ZATCA is another address in place of the tax authority's, for tests only. OPEN is for a
 * trial on somebody's own computer: it opens the browser, and takes another port when this one is not free.
 */
const folder = dirname(fileURLToPath(import.meta.url)),
  env = process.env,
  data = resolve(env.DATA ?? join(folder, 'data')),
  [, , command, login, target] = process.argv;
let port = Number(env.PORT ?? 8080);

if (new Date().getTimezoneOffset() !== -180) stop('The clock of this machine could not be set to Riyadh time.');
// The company's file is for the account that runs this program, and for nobody else on the machine
process.umask(0o077);
if (command === 'open') {
  if (!login || !target || !env.KEY) stop('Say which copy to open, the new file for it, and its key in KEY.');
  if (existsSync(target)) stop(`${target} is there already. Choose another name.`);
  await openParcel(login, target, env.KEY).catch(e =>
    stop(/ENOENT|not a copy/.test(String(e)) ? String(e) : 'The key does not fit, or the copy is damaged.'),
  );
  console.log(`Opened into ${target}. To work with it, put it in the DATA folder as company.db.`);
  process.exit(0);
}
mkdirSync(data, { recursive: true });

const store = open(),
  door = new Door(store);
if (command === 'password' || command === 'code-off') {
  const p = door.find('login', (login ?? '').toLowerCase());
  if (!p) stop(`No user is called "${login ?? ''}".`);
  else if (command === 'password') console.log(`New password of ${p.login}: ${await door.renew(p.id, p, 'server')}`);
  else {
    door.noCode(p.id, p, 'server');
    console.log(`${p.login} enters with the password alone now.`);
  }
  store.close();
} else {
  const books = read();
  if (command === 'check') {
    console.log(`${books.v} entries, ${store.broken ? `changed by hand at entry ${store.broken}` : 'whole'}.`);
    store.close();
  } else if (command) stop(`Unknown command "${command}".`);
  else start(books);
}

function start(books: Books) {
  const keeper = new Keeper(data, store, books, env.COPIES && (/^https?:/.test(env.COPIES) ? env.COPIES : resolve(env.COPIES))),
    updates = env.UPDATES ? new Updates(folder, data, env.UPDATES) : undefined,
    envoy = new Envoy(data, store, books, env.ZATCA),
    { server, close } = serve(books, door, keeper, envoy, {
      app: resolve(env.APP ?? join(folder, 'app')),
      site: env.SITE,
      near,
      updates,
    }),
    listen = () => server.listen(port, env.HOST ?? (env.SITE ? '127.0.0.1' : '0.0.0.0'));
  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EADDRINUSE') stop(e.message);
    if (!env.OPEN || port >= 8099) stop(`Port ${port} is taken: the system may be running already.`);
    port++;
    listen();
  });
  server.on('listening', () => {
    console.log(env.SITE ? `Open: ${env.SITE}` : ['Open on this computer:', `  http://localhost:${port}`].join('\n'));
    if (!env.SITE && near().length) console.log(['From a phone on the same Wi-Fi:', ...near().map(x => `  ${x}`)].join('\n'));
    if (door.empty) console.log(`Code for the first set-up: ${door.setupCode}`);
    if (store.broken) console.error(`WARNING: the log was changed by hand at entry ${store.broken}.`);
    if (env.OPEN) browse();
  });
  listen();
  if (env.CODE && door.empty && !door.choose(env.CODE)) stop('CODE has to be 12 letters or digits at least.');
  const tick = () => {
    void keeper.tick();
    void updates?.look();
    envoy.work();
  };
  tick();
  const night = setInterval(tick, 5 * 60000);
  const end = async () => {
    clearInterval(night);
    envoy.close();
    await close();
    if (books.v) books.mark();
    store.close();
    process.exit(0);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(s, () => void end());
}
/** The addresses of this computer, first the one that a phone most probably reaches: other programs add networks of their own. */
function near() {
  const odd = (name: string, at: string) =>
    2 * Number(/virtual|vmware|vethernet|wsl|docker|^br-|vpn|tailscale/i.test(name)) + Number(!at.startsWith('192.168.'));
  return Object.entries(networkInterfaces())
    .flatMap(([name, list = []]) =>
      list
        .filter(x => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'))
        .map(x => [odd(name, x.address), x.address] as const),
    )
    .sort(([a], [b]) => a - b)
    .map(([, at]) => `http://${at}:${port}`);
}
/** Opens the system in the browser of a Windows computer. */
function browse() {
  if (process.platform === 'win32')
    spawn('cmd', ['/c', 'start', '', `http://localhost:${port}`], { stdio: 'ignore', detached: true }).unref();
}
function open() {
  try {
    return new Store(join(data, 'company.db'));
  } catch (e) {
    if (!/locked|busy/i.test(String(e))) return stop(`The company's file does not open: ${e}`);
    if (!env.OPEN) return stop('The system is running already. Stop it first.');
    browse();
    return stop('The system is open already, in its other window.');
  }
}
function read() {
  try {
    return new Books(store);
  } catch (e) {
    return stop(
      e instanceof ChangedFigures
        ? `This version of the program changes the company's figures, so it did not start. Go back to the version before it.\n${e.message}`
        : String(e),
    );
  }
}
function stop(why: string): never {
  console.error(why);
  process.exit(1);
}
