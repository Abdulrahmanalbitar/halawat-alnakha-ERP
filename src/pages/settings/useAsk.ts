import { useCallback, useEffect, useState } from 'react';
import { ask, Refused, useSession } from '../../data/remote';
import { useStore } from '../../data/store';

/** Something that only the server knows, such as who may enter. `again` asks for it anew, and so does coming back through the door. */
export function useAsk<T>(path: string) {
  const need = useSession(s => s.need),
    [data, setData] = useState<T>(),
    [error, setError] = useState(''),
    again = useCallback(async () => {
      try {
        setData(await ask<T>(path));
        setError('');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }, [path]);
  useEffect(() => {
    if (!need) void again();
  }, [again, need]);
  return { data, error, again };
}
/** Sends something, says how it went, and answers whether it went well. */
export async function tell<T = object>(path: string, body: unknown, done?: string): Promise<T | undefined> {
  const { toast } = useStore.getState();
  try {
    const r = await ask<T>(path, body);
    if (done) toast(done, 'ok');
    return r;
  } catch (e) {
    if (!(e instanceof Refused && e.need)) toast(e instanceof Error ? e.message : String(e), 'bad');
  }
}
