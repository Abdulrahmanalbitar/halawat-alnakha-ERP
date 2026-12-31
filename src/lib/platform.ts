/**
 * The app runs in a normal browser tab, and also inside the sandboxed preview window on claude.ai. That window blocks printing
 * and direct downloads, and offers its own services through `window.claude`. Everywhere else `window.claude` is absent.
 */
export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}
export type AskClaude = (
  turns: Turn[],
  options: { cache: false; signal: AbortSignal; onText: (u: { text: string }) => void },
) => Promise<{ text: string; truncated: boolean }>;
interface Downloads {
  save(file: { filename: string; data: string | Blob }): Promise<unknown>;
}
interface PreviewHost {
  use(name: string): Promise<unknown>;
}

const inBrowser = typeof window !== 'undefined';
const host = inBrowser ? (window as unknown as { claude?: PreviewHost }).claude : undefined;
const service = <T>(name: string): Promise<T | null> =>
  host
    ? host
        .use(name)
        .then(s => (s as T) ?? null)
        .catch(() => null)
    : Promise.resolve(null);

/** True inside the preview window, where the browser ignores `window.print()` and `<a download>`. */
export const inPreview = inBrowser && !!host && window.self !== window.top;

/**
 * The address of a page of the system for another device, such as a phone. A file and a preview have none. This computer's own name
 * is no address either, so there it is the one that the server knows, `at`.
 */
export function appLink(path: string, at?: string) {
  if (!inBrowser || !/^https?:$/.test(location.protocol) || window.self !== window.top) return;
  const here = !/^(localhost|127\.|\[::1)/.test(location.hostname),
    from = here ? location.origin + location.pathname : at && `${at}/`;
  return from ? `${from}#${path}` : undefined;
}

/** Claude itself, on the viewer's own account. `null` outside the preview window: there the server will provide it. */
export const claudeService = () => service<AskClaude>('sample');

// Asked for at start-up, so that a click can save at once while the browser still counts it as the person's action.
const downloads = service<Downloads>('downloads');

export type SaveOutcome = 'saved' | 'declined' | 'blocked';
export async function saveFile(filename: string, data: string | Blob, type: string): Promise<SaveOutcome> {
  const d = await downloads;
  if (d) {
    try {
      await d.save({ filename, data });
      return 'saved';
    } catch (e) {
      return (e as { code?: string }).code === 'declined' ? 'declined' : 'blocked';
    }
  }
  if (inPreview) return 'blocked';
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}

/** A phone, where a file goes on to WhatsApp or the mail and not into a folder. */
export const sendsFiles = (file: File) =>
  inBrowser && !inPreview && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] });
/** Opens the phone's own list of where a file can go. A phone opens it only right after a touch, else it answers `late`. */
export async function sendFile(file: File): Promise<'sent' | 'closed' | 'late'> {
  try {
    await navigator.share({ files: [file], title: file.name });
    return 'sent';
  } catch (e) {
    return (e as DOMException).name === 'AbortError' ? 'closed' : 'late';
  }
}

/** Puts a text on the clipboard. The older way still works in windows that block the new one. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}
/** Lets the person choose a file and reads it as JSON. */
export const readJSON = async (f: File): Promise<unknown> => {
  try {
    return JSON.parse(await f.text());
  } catch {
    return undefined;
  }
};
