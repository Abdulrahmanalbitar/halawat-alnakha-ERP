import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const NAME = /^\d{4}\.\d\d\.\d\d-[\da-f]{7,12}$/,
  MINUTE = 60_000;
const read = (file: string) => {
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      return '';
    }
  },
  age = (file: string) => {
    try {
      return Date.now() - statSync(file).mtimeMs;
    } catch {
      return Infinity;
    }
  };

/**
 * Which version of the program runs, which one is the newest, and the manager's wish to have it. The program may not change itself:
 * it leaves a mark in its folder, and the machine brings the newest version, or goes back when that one does not start. See
 * install/halawat.sh.
 */
export class Updates {
  readonly version: string;
  private newest = '';
  private looked = 0;
  /** Where the newest version is named: an address, or a file. */
  private from: string;
  /** Here the manager's wish is left, and there the machine says how it went. */
  private mark: string;
  private word: string;

  constructor(program: string, data: string, from: string) {
    this.version = read(join(program, 'VERSION'));
    this.from = from;
    this.mark = join(data, 'update');
    this.word = join(program, '../../update');
  }
  /** Whether to tell the manager. A version that did not start here is no news, though the page still lets him try it again. */
  get newer() {
    return !!this.newest && this.newest !== this.version && this.state().failed !== 'back';
  }
  /** Looks for the newest version, unless it did so a moment ago. Without an answer the last one counts. */
  async look(minutes = 6 * 60) {
    if (Date.now() - this.looked < minutes * MINUTE) return;
    this.looked = Date.now();
    try {
      const far = /^https?:/.test(this.from),
        text = far
          ? await (await fetch(this.from, { signal: AbortSignal.timeout(4000) })).text()
          : await readFile(this.from, 'utf8');
      if (NAME.test(text.trim())) this.newest = text.trim();
    } catch {
      // the next look comes by itself
    }
  }
  state() {
    const [word, version] = read(this.word).split(' '),
      waits = age(this.mark),
      said = age(this.word),
      busy = waits < 2 * MINUTE || (word === 'busy' && said < 10 * MINUTE);
    return {
      version: this.version,
      newest: this.newest,
      busy,
      /** How the last try ended when it did not end well: `back` when the new version did not start, `lost` when it did not arrive. */
      failed: busy
        ? undefined
        : word === 'back' && version === this.newest
          ? ('back' as const)
          : waits < Infinity || (word === 'lost' && said < 24 * 60 * MINUTE)
            ? ('lost' as const)
            : undefined,
    };
  }
  ask() {
    writeFileSync(this.mark, '');
  }
}
