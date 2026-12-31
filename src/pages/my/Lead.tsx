import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ban, CalendarPlus, FileText, Pencil, UserPlus, UserRound } from 'lucide-react';
import type { LeadHeat } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { ContactLog } from '../../components/visits/ContactLog';
import { LOST, placeText } from '../../components/visits';
import { Badge, NotThere, cn } from '../../components/ui';
import { Fresh, Reasons } from '../../components/my/doc';
import { Act, Block, Chip, ChipWrap, Fact, Group, Page, Reach, Row, RowIcon } from '../../components/my/parts';
import { PlanVisit } from '../../components/my/plan';
import { TODAY, dayName, diffDays, fmtDate, fmtDateShort, relDays } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { HEAT, OPEN_STAGES, STAGE, isOpenLead } from '../../lib/plan';
import { QUOTE_STATE, quoteState, totalsOf } from '../../lib/salesOrders';
import { useFresh } from './fresh';

/** Somebody who does not buy from us yet: how far it is, what comes next, and the button that makes him a customer. */
export default function Lead() {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    fresh = useFresh(),
    { id } = useParams(),
    [sheet, setSheet] = useState<'plan' | 'lost'>(),
    l = db.leads.find(x => x.id === id && !x.guest);
  if (!l)
    return (
      <Page title="عميل محتمل" parent="/my/customers?show=leads">
        <NotThere title="هذا العميل ليس في قائمتك" list="رجوع إلى المحتملين" to="/my/customers?show=leads" />
      </Page>
    );
  const open = isOpenLead(l),
    at = OPEN_STAGES.indexOf(l.stage),
    due = l.nextDate ? diffDays(l.nextDate, TODAY) : undefined,
    quotes = db.quotes.filter(q => q.leadId === l.id),
    log = db.visits.filter(v => v.leadId === l.id && (v.status === 'done' || v.status === 'skipped')),
    next = db.visits.find(v => v.leadId === l.id && (v.status === 'planned' || v.status === 'next') && v.date >= TODAY);
  return (
    <Page
      title={l.name}
      sub={[l.type, placeText(l)].filter(Boolean).join(' · ')}
      parent="/my/customers?show=leads"
      action={
        open &&
        may('leadSave') && (
          <button
            aria-label="تعديل البيانات"
            onClick={() => nav(`/my/new?edit=${l.id}`)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-plum-800 shadow-card active:bg-plum-50"
          >
            <Pencil className="h-[18px] w-[18px]" />
          </button>
        )
      }
      footer={
        open ? (
          <Act
            op="leadConvert"
            look="ok"
            className="w-full"
            icon={<UserPlus className="h-5 w-5" />}
            onClick={() => nav(`/my/new?lead=${l.id}`)}
          >
            وافق، افتح له حساباً
          </Act>
        ) : l.customerId ? (
          <Act className="w-full" icon={<UserRound className="h-5 w-5" />} onClick={() => nav(`/my/customers/${l.customerId}`)}>
            ملفه كعميل
          </Act>
        ) : undefined
      }
    >
      {fresh && <Fresh title="أضفته إلى المحتملين" />}
      <Block>
        {open ? (
          <>
            <div className="flex gap-1.5">
              {OPEN_STAGES.map((s, i) => (
                <button
                  key={s}
                  aria-pressed={i === at}
                  disabled={!may('leadSave')}
                  onClick={() => i !== at && void act('leadSave', { lead: { ...l, stage: s } })}
                  className="flex-1 pb-1 pt-2 text-center"
                >
                  <span className={cn('block h-1.5 rounded-full', i <= at ? 'bg-plum-700' : 'bg-line-2')} />
                  <span className={cn('mt-2 block text-xs leading-4', i === at ? 'font-semibold text-plum-800' : 'text-ink-3')}>
                    {STAGE[s]}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-3 rounded-2xl bg-gold-50 px-3.5 py-2.5 text-sm leading-6 text-gold-700">
              الخطوة القادمة: <b className="font-semibold">{l.action || 'غير محددة'}</b>
              {l.nextDate && (
                <span className={cn(due! < 0 && 'text-bad')}>
                  {' '}
                  ({due! < 2 ? relDays(due!) : `${dayName(l.nextDate)} ${fmtDateShort(l.nextDate)}`})
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <RowIcon tone={l.stage === 'won' ? 'ok' : 'neutral'}>{l.stage === 'won' ? <UserPlus /> : <Ban />}</RowIcon>
            <div>
              <div className="text-[15px] font-semibold">{STAGE[l.stage]}</div>
              <div className="text-[13px] text-ink-3">
                {[l.lostReason, l.closedAt && fmtDate(l.closedAt)].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Fact label="متوقع شهرياً">{l.monthly ? `${money0(l.monthly)} ر.س` : '—'}</Fact>
          <Fact label="المسؤول">{l.contact || '—'}</Fact>
        </div>
        <div className="mt-3.5">
          <Reach v={{ customerId: '', leadId: l.id }} />
        </div>
      </Block>
      {open && (
        <>
          <div className="mt-3 flex gap-2.5">
            <Act
              op="visitAdd"
              look="plain"
              className="flex-1"
              icon={<CalendarPlus className="h-5 w-5 text-gold-700" />}
              onClick={() => setSheet('plan')}
            >
              زيارة
            </Act>
            <Act
              op="quoteSave"
              look="plain"
              className="flex-1"
              icon={<FileText className="h-5 w-5 text-ai" />}
              onClick={() => nav(`/my/order?kind=quote&lead=${l.id}`)}
            >
              عرض سعر
            </Act>
          </div>
          {may('leadSave') && (
            <>
              <Group>اهتمامه</Group>
              <ChipWrap>
                {(Object.keys(HEAT) as LeadHeat[]).map(k => (
                  <Chip
                    key={k}
                    on={l.heat === k}
                    onClick={() => l.heat !== k && void act('leadSave', { lead: { ...l, heat: k } })}
                  >
                    {HEAT[k].label}
                  </Chip>
                ))}
              </ChipWrap>
            </>
          )}
        </>
      )}
      {(next || quotes.length > 0) && (
        <Block flush className="mt-4 divide-y divide-line overflow-hidden">
          {next && (
            <Row
              icon={
                <RowIcon tone="gold">
                  <CalendarPlus />
                </RowIcon>
              }
              title={`زيارة ${next.date === TODAY ? 'اليوم' : `${dayName(next.date)} ${fmtDateShort(next.date)}`}`}
              sub={<span className="num">{next.plannedTime}</span>}
              onClick={() => nav(`/my/visits/${next.id}`)}
            />
          )}
          {quotes.map(q => {
            const s = QUOTE_STATE[quoteState(db, q)];
            return (
              <Row
                key={q.id}
                icon={
                  <RowIcon tone="ai">
                    <FileText />
                  </RowIcon>
                }
                title={`عرض سعر ${fmtDateShort(q.date)}`}
                sub={<Badge tone={s.tone}>{s.label}</Badge>}
                end={money0(totalsOf(q.lines).total)}
                onClick={() => nav(`/my/orders/${q.id}`)}
              />
            );
          })}
        </Block>
      )}
      {l.note && (
        <Block className="mt-4" title="ملاحظة">
          <p className="text-sm leading-6 text-ink-2">{l.note}</p>
        </Block>
      )}
      {log.length > 0 && (
        <Block className="mt-4" title="آخر ما حدث">
          <ContactLog visits={log} limit={6} empty="" />
        </Block>
      )}
      {open && (
        <Act
          op="leadLost"
          look="bad"
          className="mt-4 w-full !border-0 !bg-transparent"
          icon={<Ban className="h-[18px] w-[18px]" />}
          onClick={() => setSheet('lost')}
        >
          لم يكتمل
        </Act>
      )}
      {!open && l.stage === 'lost' && (
        <Act
          op="leadSave"
          look="plain"
          className="mt-4 w-full"
          onClick={() => void act('leadSave', { lead: { ...l, stage: 'contact', closedAt: undefined, lostReason: undefined } })}
        >
          نحاول معه من جديد
        </Act>
      )}
      {sheet === 'plan' && <PlanVisit who={{ customerId: '', leadId: l.id }} onClose={() => setSheet(undefined)} />}
      {sheet === 'lost' && (
        <Reasons
          title="لماذا لم يكتمل؟"
          sub="يبقى في السجل، وتقدر تفتحه من جديد لاحقاً"
          reasons={LOST}
          yes="إغلاق"
          onYes={async reason => {
            if ((await act('leadLost', { id: l.id, reason })).ok) setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      )}
    </Page>
  );
}
