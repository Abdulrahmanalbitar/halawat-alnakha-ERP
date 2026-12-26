import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useDB } from '../data/store';
import { SuggestionCard } from '../components/ai';
import { Badge, PageHeader, Tabs } from '../components/ui';
import { Chat } from './assistant/Chat';
import { DecisionLog } from './assistant/DecisionLog';
import { ForecastTab } from './assistant/ForecastTab';

export default function Assistant() {
  const db = useDB(),
    [tab, setTab] = useState<'chat' | 'forecast' | 'log'>('chat');
  const pending = db.suggestions.filter(s => s.status === 'pending');
  return (
    <div>
      <PageHeader
        crumbs={['المساعد الذكي']}
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-ai" />
            المساعد الذكي
          </span>
        }
        sub="يقترح ويجيب من بيانات النظام، والقرار دائماً لك"
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'chat', label: 'اسأل واعتمد' },
          { value: 'forecast', label: 'توقع الطلب' },
          { value: 'log', label: 'سجل القرارات', count: db.suggestions.length - pending.length },
        ]}
      />
      {tab === 'chat' && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Chat />
          <div className="rounded-2xl bg-ai-bg/70 p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-sm font-semibold text-ai">بانتظار قرارك</span>
              <Badge tone="ai">{pending.length}</Badge>
            </div>
            <div className="space-y-2">
              {pending.map((s, i) => (
                <SuggestionCard key={s.id} s={s} index={i + 1} />
              ))}
              {!pending.length && <div className="py-10 text-center text-sm text-ink-3">لا توجد اقتراحات معلقة</div>}
            </div>
          </div>
        </div>
      )}
      {tab === 'forecast' && <ForecastTab />}
      {tab === 'log' && <DecisionLog />}
    </div>
  );
}
