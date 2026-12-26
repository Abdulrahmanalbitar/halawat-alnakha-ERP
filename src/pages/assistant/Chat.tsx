import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUp, Info, Sparkles, Square } from 'lucide-react';
import { useDB } from '../../data/store';
import { Button, Card, cn } from '../../components/ui';
import { ask, isOpenEnded, type Answer } from '../../lib/assistant';
import { aiBrief } from '../../lib/aiBrief';
import { claudeService, type AskClaude, type Turn } from '../../lib/platform';

const QUICK = [
  'وين الشاحنة الآن؟',
  'شو رح تنتهي صلاحيته قريباً؟',
  'مين متأخر بالدفع؟',
  'كم بعنا هذا الأسبوع؟',
  'كم السيولة؟',
  'شو الأصناف الناقصة؟',
  'سند قبض من تموينات الواحة 5000',
  'أي وثائق لازم تتجدد؟',
];
/** Open questions that the rules cannot answer. Offered only where Claude is available. */
const OPEN = ['شو أهم 3 أشياء أركز عليها هالأسبوع؟', 'كيف أحسّن الهامش؟'];

interface ClaudeReply {
  text: string;
  state: 'busy' | 'done' | 'stopped' | 'failed';
  note?: string;
}
interface Msg {
  q: string;
  /** Computed from the store by fixed rules. */
  a: Answer | null;
  /** Written by Claude from a snapshot of the same data. */
  ai?: ClaudeReply;
}
const GONE = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
const failure = (code = '') =>
  GONE.includes(code)
    ? 'لم يُسمح باستخدام Claude في هذه النافذة. الأسئلة المعروفة تعمل بدونه.'
    : code === 'rate_limited'
      ? 'وصلت لحد استخدام Claude حالياً، جرّب بعد قليل.'
      : 'تعذّر الوصول إلى Claude، جرّب مرة ثانية.';

/** The last few exchanges, as Claude expects them, with the business snapshot first. */
const toTurns = (brief: string, before: Msg[], q: string): Turn[] => [
  { role: 'user', content: brief },
  ...before.slice(-4).flatMap((m): Turn[] => {
    const said = m.ai?.text || (m.a && !m.a.unknown ? m.a.text : '');
    return said
      ? [
          { role: 'user', content: m.q },
          { role: 'assistant', content: said },
        ]
      : [];
  }),
  { role: 'user', content: q },
];

export function Chat() {
  const db = useDB();
  const [msgs, setMsgs] = useState<Msg[]>([]),
    [q, setQ] = useState(''),
    [claude, setClaude] = useState<AskClaude | null>(null);
  const end = useRef<HTMLDivElement>(null),
    running = useRef<AbortController | null>(null);
  const busy = msgs.some(m => m.ai?.state === 'busy');

  useEffect(() => {
    let here = true;
    claudeService().then(s => here && s && setClaude(() => s));
    return () => {
      here = false;
      running.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (msgs.length) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [msgs]);

  const patch = (i: number, p: Partial<Msg>) => setMsgs(m => m.map((x, k) => (k === i ? { ...x, ...p } : x)));

  const askClaude = async (service: AskClaude, i: number, question: string, before: Msg[]) => {
    running.current?.abort();
    const ctl = (running.current = new AbortController());
    patch(i, { ai: { text: '', state: 'busy' } });
    try {
      const r = await service(toTurns(aiBrief(db), before, question), {
        cache: false,
        signal: ctl.signal,
        onText: u => patch(i, { ai: { text: u.text, state: 'busy' } }),
      });
      patch(i, { ai: { text: r.text, state: 'done', note: r.truncated ? 'توقف الجواب قبل نهايته لأنه طويل.' : undefined } });
    } catch (e) {
      const { code, text = '' } = e as { code?: string; text?: string };
      if (code && GONE.includes(code)) setClaude(null);
      patch(i, {
        ai: code === 'cancelled' ? { text, state: 'stopped', note: 'أوقفته.' } : { text, state: 'failed', note: failure(code) },
      });
    }
  };

  const send = (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const i = msgs.length,
      a = ask(db, question);
    setQ('');
    setMsgs(m => [...m, { q: question, a: null }]);
    if (claude && (a.unknown || isOpenEnded(question))) void askClaude(claude, i, question, msgs);
    else setTimeout(() => patch(i, { a }), 350);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(q);
  };

  return (
    <Card pad={false} className="flex min-h-[620px] flex-col overflow-hidden">
      <div className="flex-1 space-y-5 p-4 sm:p-6">
        {!msgs.length && (
          <div className="flex flex-col items-center py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ai-bg">
              <Sparkles className="h-7 w-7 text-ai" />
            </span>
            <div className="mt-4 text-xl font-semibold">اسأل عن أي شيء في شغلك</div>
            <div className="mt-1 text-sm text-ink-3">أو اطلب مستنداً: «سند قبض من تموينات الواحة 5000»</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className="space-y-3">
            <div className="flex">
              <div className="max-w-[80%] rounded-2xl rounded-ss-md bg-plum-800 px-4 py-2.5 text-sm text-white">{m.q}</div>
            </div>
            <div className="flex gap-3">
              <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ai-bg">
                <Sparkles className="h-4 w-4 text-ai" />
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                {m.a && <Reply a={m.a} />}
                {m.ai && <Written r={m.ai} />}
                {!m.a && !m.ai && <Dots />}
                {m.a && !m.ai && claude && (
                  <button
                    onClick={() => askClaude(claude, i, `${m.q}\nحلّل الجواب واشرح ما وراءه.`, msgs.slice(0, i))}
                    disabled={busy}
                    className="flex items-center gap-1.5 text-xs font-medium text-ai hover:underline disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    حلّلها أكثر مع Claude
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t border-line p-4">
        <div className="no-bar mb-3 flex gap-2 overflow-x-auto pb-1">
          {[...(claude ? OPEN : []), ...QUICK].map(x => (
            <button
              key={x}
              onClick={() => send(x)}
              disabled={busy}
              className="shrink-0 rounded-full border border-ai/20 bg-ai-bg/50 px-3 py-1.5 text-xs text-ai hover:bg-ai-bg disabled:opacity-50"
            >
              {x}
            </button>
          ))}
        </div>
        <form
          onSubmit={submit}
          className="flex items-center gap-2 rounded-2xl border border-line-2 bg-white p-1.5 focus-within:border-ai/50"
        >
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label="سؤالك"
            placeholder="اكتب سؤالك هنا..."
            className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm focus:outline-none"
          />
          {busy ? (
            <button
              type="button"
              aria-label="إيقاف"
              onClick={() => running.current?.abort()}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-white"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="إرسال"
              disabled={!q.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-ai text-white disabled:opacity-40"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
          )}
        </form>
        <div className="mt-2 flex items-start gap-1.5 text-2xs text-ink-4">
          <Info className="mt-px h-3 w-3 shrink-0" />
          {claude
            ? 'الأسئلة المعروفة تُحسب من بيانات النظام مباشرة. الأسئلة المفتوحة يكتبها Claude من نفس البيانات وتستهلك من حسابك، فراجع الرقم قبل القرار.'
            : 'يجيب الآن بقواعد ثابتة من بيانات النظام. الأسئلة المفتوحة تحتاج ربط Claude عبر الخادم.'}
        </div>
      </div>
    </Card>
  );
}

const Dots = () => (
  <div className="flex gap-1.5 pt-3" role="status" aria-label="يفكر">
    {[0, 1, 2].map(k => (
      <span key={k} className="h-2 w-2 animate-pulse rounded-full bg-ai/50" style={{ animationDelay: `${k * 150}ms` }} />
    ))}
  </div>
);

function Written({ r }: { r: ClaudeReply }) {
  return (
    <div className="rounded-2xl bg-ai-bg/50 px-4 py-3">
      <div className="mb-1 text-2xs font-semibold text-ai">Claude</div>
      {r.text ? <p className="whitespace-pre-line text-sm leading-7">{r.text}</p> : r.state === 'busy' && <Dots />}
      {r.note && <p className={cn('mt-1 text-xs', r.state === 'failed' ? 'text-bad' : 'text-ink-3')}>{r.note}</p>}
    </div>
  );
}

function Reply({ a }: { a: Answer }) {
  const nav = useNavigate();
  return (
    <>
      <p className="text-sm leading-7">{a.text}</p>
      {a.kpis && (
        <div className="flex flex-wrap gap-2">
          {a.kpis.map(k => (
            <div key={k.l} className="rounded-xl bg-canvas px-4 py-2">
              <div className="text-2xs text-ink-3">{k.l}</div>
              <div className="font-semibold">{k.v}</div>
            </div>
          ))}
        </div>
      )}
      {a.table && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-canvas text-ink-3">
                {a.table.head.map(h => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.table.rows.map((r, k) => (
                <tr key={k} className="border-t border-line">
                  {r.map((c, j) => (
                    <td key={j} className={cn('px-3 py-2', !j && 'font-medium')}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {a.links && (
        <div className="flex flex-wrap gap-2">
          {a.links.map(l => (
            <Button key={l.to} size="sm" variant={l.primary ? 'primary' : 'outline'} onClick={() => nav(l.to)}>
              {l.label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
