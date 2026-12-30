import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, X, ArrowLeft, ShieldCheck, RotateCcw } from 'lucide-react';
import type { Suggestion } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { AIBadge, Button, cn, KV, Modal } from '../ui';

/** AI proposes, a person approves: nothing here runs until the button is pressed, and every decision is audited. */
export function SuggestionCard({ s, index, compact }: { s: Suggestion; index?: number; compact?: boolean }) {
  const act = useAct();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const done = s.status !== 'pending';
  return (
    <div className={cn('rounded-2xl border bg-white p-3.5 transition-all', done ? 'border-line opacity-60' : 'border-ai/15')}>
      <div className="flex items-start gap-2.5">
        {index !== undefined && (
          <span className="mt-0.5 rounded-full bg-ai px-2 py-0.5 text-2xs font-semibold text-white tabular-nums">
            {String(index).padStart(2, '0')}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-5 text-ink">{s.title}</div>
          {!compact && <div className="mt-1 text-xs leading-5 text-ink-3">{s.body}</div>}
          <div className="mt-2 inline-flex rounded-full bg-ok-bg px-2 py-0.5 text-2xs font-medium text-ok">{s.impact}</div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-1.5">
        {done ? (
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {s.status === 'approved' ? (
              <>
                <Check className="h-3.5 w-3.5 text-ok" />
                تم الاعتماد
              </>
            ) : (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                تم التجاهل
              </>
            )}
          </span>
        ) : (
          <>
            <Button size="sm" variant="dark" icon={<Check className="h-3.5 w-3.5" />} onClick={() => setOpen(true)}>
              اعتماد
            </Button>
            {s.link && (
              <Button size="sm" variant="outline" onClick={() => nav(s.link!)}>
                مراجعة
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => act('suggestion', { id: s.id, status: 'dismissed' })}>
              تجاهل
            </Button>
          </>
        )}
      </div>
      <ApproveModal s={s} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

export function ApproveModal({ s, open, onClose }: { s: Suggestion; open: boolean; onClose: () => void }) {
  const act = useAct();
  const nav = useNavigate();
  const [stamp, setStamp] = useState(false);
  const approve = () => {
    setStamp(true);
    setTimeout(() => {
      act('suggestion', { id: s.id, status: 'approved' });
      setStamp(false);
      onClose();
    }, 1000);
  };
  return (
    <Modal open={open} onClose={onClose} width={470}>
      <div className="flex items-start justify-between">
        <AIBadge />
        <button onClick={onClose} aria-label="إغلاق" className="text-ink-3">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 text-lg font-semibold leading-7">{s.title}؟</div>
      <div className="mt-1.5 text-sm leading-6 text-ink-3">{s.body}</div>
      <div className="relative mt-4 divide-y divide-line rounded-xl border border-line px-3">
        <KV k="الأثر المتوقع" v={s.impact} />
        <KV k="ثقة المساعد" v={`${Math.round(s.confidence * 100)}%`} />
        <KV k="من ينفّذ" v="النظام بعد اعتمادك" />
        {stamp && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="stamp animate-stamp bg-ok-bg text-2xl text-ok">✓ تم الاعتماد</div>
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-3">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        يُسجّل القرار في سجل التدقيق باسمك مع سبب الاقتراح ونتيجته.
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Button
          variant="danger"
          onClick={() => {
            act('suggestion', { id: s.id, status: 'dismissed' });
            onClose();
          }}
          icon={<X className="h-4 w-4" />}
        >
          رفض
        </Button>
        <div className="flex-1" />
        {s.link && (
          <Button
            onClick={() => {
              nav(s.link!);
              onClose();
            }}
            icon={<ArrowLeft className="h-4 w-4" />}
          >
            التفاصيل
          </Button>
        )}
        <Button variant="dark" onClick={approve} disabled={stamp} icon={<Check className="h-4 w-4" />}>
          اعتماد التنفيذ
        </Button>
      </div>
    </Modal>
  );
}
export function ModuleSuggestions({ module, title = 'اقتراحات المساعد' }: { module: Suggestion['module']; title?: string }) {
  const list = useDB().suggestions.filter(s => s.module === module);
  if (!list.length) return null;
  return (
    <div className="no-print rounded-2xl bg-ai-bg/70 p-3">
      <div className="mb-2 flex items-center justify-between">
        <AIBadge />
        <span className="text-2xs text-ink-3">{title}</span>
      </div>
      <div className="space-y-2">
        {list.map(s => (
          <SuggestionCard key={s.id} s={s} />
        ))}
      </div>
    </div>
  );
}
