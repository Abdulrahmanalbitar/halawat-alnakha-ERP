import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { News } from '../../data/types';
import { useDB, useStore } from '../../data/store';
import { special } from '../../lib/access';
import { TODAY } from '../../lib/dates';
import { read, write } from '../../lib/local';
import { newsOf } from '../../lib/news';
import { scopeOf } from '../../lib/own';
import { memo } from '../../lib/selectors';
import { useRep } from './Frame';

/** The last thing that he has looked at, for each rep who uses this phone. */
const useMarks = create<Record<string, string>>(() => ({}));
/** How many of them, from the top, are new to him. The first time on a phone only what happened today is. */
export function unreadOf(list: News[], mark: string) {
  if (!mark) return list.filter(n => n.time.startsWith(TODAY)).length;
  const [time, id] = mark.split(' '),
    at = list.findIndex(n => n.id === id);
  return at < 0 ? list.filter(n => n.time > time).length : at;
}

/** What happened to his customers and papers without him. */
export function useNews() {
  const db = useDB(),
    rep = useRep(),
    // His account gets it with his books. For somebody else who looks at his phone it is worked out here
    list = memo(db, `news-${rep?.id}`, () =>
      db.news
        ? db.news.filter(n => n.by !== db.me.name)
        : rep
          ? newsOf(db, scopeOf(db, rep.id), rep.name.trim(), q => special(db, q).length > 0)
          : [],
    ),
    key = `hn-erp-news-${db.mode}-${rep?.id}`,
    mark = useMarks(s => s[key]) ?? read(key) ?? '',
    last = list.length ? `${list[0].time} ${list[0].id}` : '';
  return {
    list,
    unread: unreadOf(list, mark),
    /** He has seen them all. */
    seen: () => {
      if (!last || last === mark) return;
      write(key, last);
      useMarks.setState({ [key]: last });
    },
  };
}

/** Says it at once when something comes in while the app is open. */
export function NewsToast() {
  const { list } = useNews(),
    known = useRef<Set<string>>(undefined);
  useEffect(() => {
    const fresh = known.current ? list.filter(n => !known.current!.has(n.id)) : [];
    known.current = new Set(list.map(n => n.id));
    if (fresh.length) useStore.getState().toast(`${fresh[0].title}: ${fresh[0].text}`, 'info');
  }, [list]);
  return null;
}
