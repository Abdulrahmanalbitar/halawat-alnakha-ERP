import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useDB } from '../../data/store';
import { IconButton, PageHeader, Tabs } from '../../components/ui';
import { PrintButton } from '../../components/common';
import { PrintSheet } from '../../components/print/PrintSheet';
import { TODAY, addMonths, fmtDate, fmtMonth, monthKey } from '../../lib/dates';
import { sees } from '../../lib/access';
import { taskState } from '../../lib/plan';
import { firstDay } from '../../lib/selectors';
import { Overview } from './plan/Overview';
import { Week } from './plan/Week';
import { Targets } from './plan/Targets';
import { Commission } from './plan/Commission';
import { Tasks } from './plan/Tasks';

type Tab = 'overview' | 'week' | 'targets' | 'commission' | 'tasks';
const NOW = monthKey(TODAY);
/** What each tab is called on paper, and whether it belongs to one month. */
const PAPER: Record<Tab, { title: string; monthly?: boolean; wide?: boolean }> = {
  overview: { title: 'إنجاز خطة المبيعات', monthly: true },
  week: { title: 'المتابعة الأسبوعية للمناديب', monthly: true, wide: true },
  targets: { title: 'توزيع أهداف المناديب', wide: true },
  commission: { title: 'عمولات المناديب', monthly: true, wide: true },
  tasks: { title: 'خطة 90 يوماً' },
};

export default function Plan() {
  const db = useDB(),
    [params, setParams] = useSearchParams(),
    late = db.tasks.filter(t => taskState(t) === 'late').length;
  const tabs = (
      [
        { value: 'overview', label: 'الإنجاز' },
        { value: 'week', label: 'المتابعة الأسبوعية' },
        { value: 'targets', label: 'توزيع الأهداف' },
        { value: 'commission', label: 'العمولات' },
        { value: 'tasks', label: 'خطة 90 يوماً', count: late || undefined },
      ] as { value: Tab; label: string; count?: number }[]
    ).filter(t => t.value !== 'commission' || sees(db, 'commissions')),
    tab = tabs.find(t => t.value === params.get('tab'))?.value ?? 'overview',
    first = monthKey(firstDay(db)),
    last = addMonths(NOW, -1),
    month = params.get('m') || (tab === 'commission' && last >= first ? last : NOW);
  const go = (x: { tab?: Tab; m?: string }) =>
    setParams(p => {
      if (x.tab) {
        p.set('tab', x.tab);
        p.delete('m');
      }
      if (x.m) p.set('m', x.m);
      return p;
    });
  const paper = PAPER[tab];
  return (
    <div>
      <PageHeader
        crumbs={['التوزيع', 'خطة المبيعات']}
        title="خطة المبيعات والأهداف"
        sub="الهدف والإنجاز والعمولة لكل مندوب، محسوبة من الفواتير والسندات والزيارات"
        actions={
          <>
            {tab !== 'targets' && tab !== 'tasks' && (
              <div className="flex items-center rounded-full border border-line-2 bg-white">
                <IconButton label="الشهر السابق" disabled={month <= first} onClick={() => go({ m: addMonths(month, -1) })}>
                  <ChevronRight className="h-4 w-4" />
                </IconButton>
                <span className="min-w-28 text-center text-sm font-medium">{fmtMonth(month)}</span>
                <IconButton label="الشهر التالي" disabled={month >= NOW} onClick={() => go({ m: addMonths(month, 1) })}>
                  <ChevronLeft className="h-4 w-4" />
                </IconButton>
              </div>
            )}
            <PrintButton />
          </>
        }
      />
      <Tabs className="no-print mb-4" value={tab} onChange={t => go({ tab: t })} items={tabs} />
      <PrintSheet title={paper.title} sub={paper.monthly ? fmtMonth(month) : `بتاريخ ${fmtDate(TODAY)}`} wide={paper.wide}>
        {tab === 'overview' && <Overview month={month} />}
        {tab === 'week' && <Week key={month} month={month} />}
        {tab === 'targets' && <Targets />}
        {tab === 'commission' && <Commission month={month} />}
        {tab === 'tasks' && <Tasks />}
      </PrintSheet>
    </div>
  );
}
