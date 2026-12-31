// Puts the company's server and its screens together, ready for a machine that has nothing else on it. Run it with `npm run pack`:
//   dist-pack/halawat-server.tar.gz   what install/halawat.sh brings to a Linux machine, with its .sha256 and VERSION beside it
//   dist-pack/halawat-windows.zip     only with `npm run pack -- windows`: to try the system on a Windows computer
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

/** The Node that the server runs on, from https://nodejs.org/dist/<version>/SHASUMS256.txt */
const NODE = {
  version: 'v26.15.1',
  x64: '382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae',
  arm64: '47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420',
  windows: 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e',
};
const root = join(import.meta.dirname, '..'),
  out = join(root, 'dist-pack'),
  sum = x => createHash('sha256').update(x).digest('hex'),
  run = (command, args, cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim();

for (const x of ['dist/index.html', 'dist-server/server.mjs'])
  if (!existsSync(join(root, x))) throw new Error(`${x} is missing. Run npm run build and npm run build:server first.`);
if (process.env.CI && process.version !== NODE.version)
  throw new Error(`The tests ran on Node ${process.version}, and the server runs on ${NODE.version}. Let both be the same.`);
rmSync(out, { recursive: true, force: true });

/** A zip file with everything in a folder. The usual tools do not say that a name is in Arabic, and Windows then shows signs. */
function zip(from, folder) {
  const parts = [],
    list = [];
  let at = 0;
  for (const x of readdirSync(join(from, folder), { recursive: true, withFileTypes: true }).filter(x => x.isFile())) {
    const path = join(x.parentPath, x.name),
      name = Buffer.from(relative(from, path).split(sep).join('/')),
      body = readFileSync(path),
      packed = deflateRawSync(body, { level: 9 }),
      // Version 2.0, names in UTF-8, deflate, 1 January 2026
      head = [20, 0x0800, 8, 0, 0x5c21, crc32(body), packed.length, body.length, name.length, 0],
      size = [2, 2, 2, 2, 2, 4, 4, 4, 2, 2],
      write = (mark, values, sizes) => {
        const b = Buffer.alloc(4 + sizes.reduce((a, b) => a + b));
        b.writeUInt32LE(mark);
        values.reduce((i, v, k) => b.writeUIntLE(v, i, sizes[k]), 4);
        return b;
      };
    parts.push(write(0x04034b50, head, size), name, packed);
    list.push(write(0x02014b50, [20, ...head, 0, 0, 0, 0, at], [2, ...size, 2, 2, 2, 4, 4]), name);
    at += 30 + name.length + packed.length;
  }
  const index = Buffer.concat(list),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(list.length / 2, 8);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, index, end]);
}

/** The program and its screens, the same everywhere. */
const program = folder => {
  mkdirSync(folder, { recursive: true });
  cpSync(join(root, 'dist-server/server.mjs'), join(folder, 'server.mjs'));
  cpSync(join(root, 'dist'), join(folder, 'app'), { recursive: true });
};

const linux = join(out, 'linux'),
  version = run('git', ['log', '-1', '--format=%cd-%h', '--date=format:%Y.%m.%d', '--abbrev=7']);
program(linux);
writeFileSync(join(linux, 'VERSION'), `${version}\n`);
writeFileSync(join(linux, 'NODE'), `${NODE.version} ${NODE.x64} ${NODE.arm64}\n`);
cpSync(join(root, 'install/halawat.sh'), join(linux, 'halawat.sh'));
run('tar', ['-czf', join(out, 'halawat-server.tar.gz'), '-C', linux, '.']);
writeFileSync(join(out, 'halawat-server.tar.gz.sha256'), `${sum(readFileSync(join(out, 'halawat-server.tar.gz')))}\n`);
// By this a server sees that there is a newer version
writeFileSync(join(out, 'VERSION'), `${version}\n`);
cpSync(join(root, 'install/halawat.sh'), join(out, 'halawat.sh'));
rmSync(linux, { recursive: true });

if (process.argv.includes('windows')) {
  const name = 'Halawat Alnakha ERP',
    folder = join(out, name),
    kept = join(root, 'node_modules/.cache', `node-${NODE.version}.exe`);
  if (!existsSync(kept)) {
    const r = await fetch(`https://nodejs.org/dist/${NODE.version}/win-x64/node.exe`);
    if (!r.ok) throw new Error(`nodejs.org: ${r.status}`);
    mkdirSync(join(kept, '..'), { recursive: true });
    writeFileSync(kept, Buffer.from(await r.arrayBuffer()));
  }
  if (sum(readFileSync(kept)) !== NODE.windows) {
    rmSync(kept);
    throw new Error('Node did not arrive whole. Try again.');
  }
  program(join(folder, 'program'));
  cpSync(kept, join(folder, 'program/node.exe'));
  // Windows wants its own line ends in what it runs
  const start = readFileSync(join(root, 'install/windows/start.bat'), 'utf8').replace(/\r?\n/g, '\r\n');
  writeFileSync(join(folder, 'تشغيل النظام.bat'), start);
  cpSync(join(root, 'install/windows/read-me.html'), join(folder, 'اقرأني أولاً.html'));
  writeFileSync(join(out, 'halawat-windows.zip'), zip(out, name));
  rmSync(folder, { recursive: true });
}
console.log(`${version} is in dist-pack`);
