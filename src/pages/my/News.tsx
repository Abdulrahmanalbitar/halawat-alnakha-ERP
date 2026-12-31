import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellRing,
  CalendarClock,
  ChevronLeft,
  ClipboardList,
  FileText,
  Gift,
  HandCoins,
  Receipt,
  Store,
  Tag,
  Target,
  type LucideIcon,
} from 'lucide-react';
import type { News as Item } from '../../data/types';
import { useOpens } from '../../data/store';
import { Empty, cn } from '../../components/ui';
import { Block, Group, Page, RowIcon } from '../../components/my/parts';
import { useNews } from '../../components/my/useNews';
import { TODAY, addDays, dayName, fmtDateShort } from '../../lib/dates';

const ICON: Record<Item['kind'], LucideIcon> = {
  quote: FileText,
  order: ClipboardList,
  sale: Receipt,
  money: HandCoins,
  visit: CalendarClock,
  customer: Store,
  offer: Gift,
  price: Tag,
  mine: Target,
};
const when = (d: string) => (d === TODAY ? 'اليوم' : d === addDays(TODAY, -1) ? 'أمس' : `${dayName(d)} ${fmtDateShort(d)}`);

/** What the office and the warehouse did for his customers, so that nobody has to call him about it. */
export default function News() {
  const { list, unread, seen } = useNews(),
    // What was new when he opened the page keeps its mark until he leaves, and so does what comes in meanwhile
    [old] = useState(() => new Set(list.slice(unread).map(n => n.id))),
    days = [...new Set(list.map(n => n.time.slice(0, 10)))];
  useEffect(seen);
  return (
    <Page title="الجديد" sub="ما سُجّل في المكتب والمستودع لعملائك" parent="/my">
      {!list.length && (
        <Empty
          icon={<BellRing className="h-6 w-6" />}
          title="لا جديد هذا الأسبوع"
          sub="هنا يظهر ما يخص عملاءك: موافقة على سعر، طلب صار جاهزاً، دفعة وصلت المكتب"
        />
      )}
      {days.map(d => (
        <div key={d}>
          <Group>{when(d)}</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {list
              .filter(n => n.time.startsWith(d))
              .map(n => (
                <Line key={n.id} n={n} fresh={!old.has(n.id)} />
              ))}
          </Block>
        </div>
      ))}
    </Page>
  );
}
function Line({ n, fresh }: { n: Item; fresh: boolean }) {
  const nav = useNavigate(),
    opens = useOpens()(n.to),
    Icon = ICON[n.kind];
  return (
    <button
      disabled={!opens}
      onClick={() => nav(n.to)}
      className={cn('flex w-full items-start gap-3 px-4 py-3 text-right', fresh && 'bg-gold-50/60', opens && 'active:bg-canvas')}
    >
      <span className="relative mt-0.5">
        <RowIcon tone={n.tone}>
          <Icon />
        </RowIcon>
        {fresh && <span className="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full bg-gold-400 ring-2 ring-white" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-6">{n.title}</span>
        <span className="block text-sm leading-6 text-ink-2">{n.text}</span>
        <span className="mt-0.5 block text-xs text-ink-3">
          <span className="num">{n.time.slice(11, 16)}</span> · {n.by}
        </span>
      </span>
      {opens && <ChevronLeft className="mt-3 h-4 w-4 shrink-0 text-ink-4" />}
    </button>
  );
}
