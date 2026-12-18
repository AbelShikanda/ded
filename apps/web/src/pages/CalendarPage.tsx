import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CalendarDays, BookOpen, CheckSquare, Handshake, Target, Bell, FileText, Plus } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import {
  addDays, addMonths, addYears, eachDay, eachMonthOfYear, endOfWeek, formatLongDate, formatMediumDate, formatMonthYear,
  getMonthGrid, monthName, parseDateStr, startOfMonth, startOfWeek, startOfYear, toDateStr, todayStr, weekdayShort,
} from '../lib/dates';
import { titleCase } from '../lib/format';

type View = 'day' | 'week' | 'month' | 'year';
interface CalItem { kind: 'diary' | 'entry' | 'task' | 'commitment' | 'goal' | 'reminder'; label: string; to: string; time?: string | null; done?: boolean; }

function useCalendarItems() {
  const data = useDataStore();
  return useMemo(() => {
    const map = new Map<string, CalItem[]>();
    const push = (date: string | null | undefined, item: CalItem) => { if (!date) return; const list = map.get(date) ?? []; list.push(item); map.set(date, list); return list; };
    for (const d of data.diary_dates) if (d.title || d.journalText || d.highlights || d.eveningReflection || d.intention) push(d.date, { kind: 'diary', label: d.title || 'Diary page', to: `/diary/${d.date}` });
    for (const e of data.entries) if (!e.archived) push(e.date, { kind: 'entry', label: e.title || 'Untitled entry', to: `/diary/${e.date}?entry=${e.id}`, time: e.time });
    for (const t of data.tasks) if (t.dueDate) push(t.dueDate, { kind: 'task', label: t.title, to: `/tasks?task=${t.id}`, time: t.dueTime, done: t.status === 'completed' || t.status === 'cancelled' });
    for (const c of data.commitments) { if (c.status === 'cancelled') continue; if (c.expectedDate) push(c.expectedDate, { kind: 'commitment', label: `Expected: ${c.person || 'Commitment'} — ${c.description}`, to: `/commitments?commitment=${c.id}` }); if (c.followUpDate && c.followUpDate !== c.expectedDate) push(c.followUpDate, { kind: 'commitment', label: `Follow up: ${c.person || c.description}`, to: `/commitments?commitment=${c.id}` }); }
    for (const g of data.goals) if (g.targetDate) push(g.targetDate, { kind: 'goal', label: `Goal target: ${g.title}`, to: `/goals?goal=${g.id}` });
    for (const r of data.reminders) if (r.enabled && !r.deletedAt) { const date = toDateStr(new Date(r.remindAt)); if (!Number.isNaN(new Date(r.remindAt).getTime())) push(date, { kind: 'reminder', label: r.title, to: '/settings?tab=reminders', time: `${String(new Date(r.remindAt).getHours()).padStart(2, '0')}:${String(new Date(r.remindAt).getMinutes()).padStart(2, '0')}` }); }
    for (const list of map.values()) list.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.kind.localeCompare(b.kind));
    return map;
  }, [data.diary_dates, data.entries, data.tasks, data.commitments, data.goals, data.reminders]);
}

const KIND_META: Record<CalItem['kind'], { label: string; icon: JSX.Element }> = {
  diary: { label: 'Diary', icon: <BookOpen size={13} /> }, entry: { label: 'Entry', icon: <FileText size={13} /> }, task: { label: 'Task', icon: <CheckSquare size={13} /> },
  commitment: { label: 'Commitment', icon: <Handshake size={13} /> }, goal: { label: 'Goal', icon: <Target size={13} /> }, reminder: { label: 'Reminder', icon: <Bell size={13} /> },
};

function ItemRow({ item }: { item: CalItem }) {
  return (
    <Link to={item.to} className="list-row" style={{ padding: '8px 10px', textDecoration: 'none', opacity: item.done ? .55 : 1 }}>
      <span style={{ color: 'var(--accent)', marginTop: 2 }}>{KIND_META[item.kind].icon}</span>
      <div className="grow">
        <div className={`list-title ${item.done ? '' : ''}`} style={{ fontSize: 13, textDecoration: item.done ? 'line-through' : undefined }}>{item.label}</div>
        <div className="list-sub">{KIND_META[item.kind].label}{item.time ? ` · ${item.time.slice(0, 5)}` : ''}</div>
      </div>
    </Link>
  );
}

export function CalendarPage() {
  const prefs = useAuthStore((s) => s.preferences);
  const navigate = useNavigate();
  const today = todayStr();
  const [view, setView] = useState<View>(prefs.diary.calendarDefaultView || 'month');
  const [selected, setSelected] = useState(today);
  const [cursor, setCursor] = useState(today); // first day of shown period for month/year; any day in week for week
  const items = useCalendarItems();
  const weekStart = prefs.diary.startOfWeek ?? 1;

  const selectedDate = parseDateStr(selected);
  const year = selectedDate.getFullYear();
  const monthIndex = parseDateStr(startOfMonth(cursor)).getMonth();
  const cursorYear = parseDateStr(cursor).getFullYear();

  const go = (dir: -1 | 1) => {
    if (view === 'day') { const d = addDays(selected, dir); setSelected(d); setCursor(d); }
    else if (view === 'week') { const d = addDays(selected, dir * 7); setSelected(d); setCursor(d); }
    else if (view === 'month') { const next = addMonths(startOfMonth(cursor), dir); setCursor(next); }
    else { setCursor(addYears(startOfYear(cursor), dir)); }
  };
  const goToday = () => { setSelected(today); setCursor(today); };
  const pickDate = (date: string, switchToMonth = false) => { setSelected(date); if (switchToMonth) { setCursor(date); setView('month'); } };
  const periodLabel = view === 'day' ? formatLongDate(selected)
    : view === 'week' ? `${formatMediumDate(startOfWeek(selected, weekStart))} – ${formatMediumDate(endOfWeek(selected, weekStart))}`
    : view === 'month' ? formatMonthYear(parseDateStr(cursor).getFullYear(), monthIndex)
    : String(cursorYear);

  const monthDays = useMemo(() => getMonthGrid(parseDateStr(cursor).getFullYear(), parseDateStr(cursor).getMonth(), weekStart), [cursor, weekStart]);
  const weekDays = useMemo(() => eachDay(startOfWeek(selected, weekStart), endOfWeek(selected, weekStart)), [selected, weekStart]);
  const dayItems = items.get(selected) ?? [];
  const dowLabels = weekStart === 1 ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Journal</div>
          <h1 className="page-title">Calendar</h1>
          <div className="page-sub">Diary pages, entries, tasks, commitments, goal targets and reminders on one timeline.</div>
        </div>
        <div className="page-actions">
          <div className="segmented" role="group" aria-label="Calendar view">
            {(['day', 'week', 'month', 'year'] as View[]).map((v) => <button key={v} className={view === v ? 'active' : ''} onClick={() => { setView(v); if (v === 'month' || v === 'year') setCursor(selected); else setCursor(selected); }}>{titleCase(v)}</button>)}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '12px 16px' }}>
        <div className="row wrap between" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 6 }}>
            <button className="icon-btn" onClick={() => go(-1)} aria-label="Previous period"><ChevronLeft size={18} /></button>
            <button className="icon-btn" onClick={() => go(1)} aria-label="Next period"><ChevronRight size={18} /></button>
            <button className="btn btn-sm" onClick={goToday}><CalendarDays size={13} /> Today</button>
          </div>
          <div className="display" style={{ fontSize: 24, fontWeight: 600 }}>{periodLabel}</div>
          <div className="row" style={{ gap: 6 }}>
            <Link to={`/diary/${selected}`} className="btn btn-sm btn-primary"><BookOpen size={13} /> Open diary</Link>
            <Link to="/tasks" className="btn btn-sm"><Plus size={13} /> New task</Link>
          </div>
        </div>
      </div>

      {view === 'month' && (
        <div className="card" style={{ padding: 12 }}>
          <div className="cal-grid" style={{ marginBottom: 6 }}>
            {dowLabels.map((d) => <div className="cal-dow" key={d}>{d}</div>)}
          </div>
          <div className="cal-grid">
            {monthDays.map((date) => {
              const list = items.get(date) ?? [];
              const d = parseDateStr(date);
              const other = d.getMonth() !== monthIndex;
              return (
                <button key={date} type="button" className={`cal-cell ${other ? 'other-month' : ''} ${date === today ? 'today' : ''} ${date === selected ? 'selected' : ''}`} onClick={() => pickDate(date)} onDoubleClick={() => navigate(`/diary/${date}`)} title={`Open ${formatLongDate(date)}`}>
                  <span className="cal-daynum">{d.getDate()}</span>
                  {list.slice(0, 3).map((it, i) => <span key={i} className={`cal-chip ${it.kind}`}>{it.time ? `${it.time.slice(0, 5)} ` : ''}{it.label}</span>)}
                  {list.length > 3 && <span className="tiny faint">+{list.length - 3} more</span>}
                  {list.length > 0 && <span className="cal-dots">{list.slice(0, 6).map((it, i) => <span key={i} className={`cal-dot ${it.kind}`} />)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === 'week' && (
        <div className="cal-grid" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
          {weekDays.map((date) => {
            const list = items.get(date) ?? [];
            const d = parseDateStr(date);
            return (
              <div key={date} className={`card ${date === today ? '' : ''}`} style={{ padding: 10, borderColor: date === selected ? 'var(--accent)' : date === today ? 'var(--accent)' : undefined, minHeight: 150 }}>
                <button type="button" className="link-btn" style={{ display: 'block', textAlign: 'left', width: '100%', color: 'inherit' }} onClick={() => pickDate(date)}>
                  <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>{weekdayShort(date)}</div>
                  <div className="display" style={{ fontSize: 23, fontWeight: 600, color: date === today ? 'var(--accent)' : 'var(--text)' }}>{d.getDate()}</div>
                </button>
                <div className="stack-sm" style={{ marginTop: 6 }}>
                  {list.length === 0 && <span className="tiny faint">—</span>}
                  {list.map((it, i) => <Link key={i} to={it.to} className="cal-chip" style={{ display: 'block', textDecoration: 'none' }} title={it.label}>{it.kind === 'reminder' ? '⏰ ' : it.kind === 'task' ? '✓ ' : it.kind === 'goal' ? '◎ ' : it.kind === 'commitment' ? '🤝 ' : ''}{it.label}</Link>)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === 'day' && (
        <div className="grid grid-3">
          <div className="card" style={{ gridColumn: 'span 2' }}>
            <div className="row between" style={{ marginBottom: 10 }}>
              <span className="card-title">{formatLongDate(selected)}</span>
              <span className="pill">{dayItems.length} item{dayItems.length === 1 ? '' : 's'}</span>
            </div>
            {dayItems.length === 0 ? <div className="small muted">Nothing scheduled or written on this day. Open the diary page to begin.</div> : (
              <div className="stack-sm">{dayItems.map((it, i) => <ItemRow key={i} item={it} />)}</div>
            )}
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Day actions</div>
            <div className="stack-sm">
              <Link to={`/diary/${selected}`} className="btn btn-primary"><BookOpen size={14} /> Open diary page</Link>
              <Link to="/tasks" className="btn"><CheckSquare size={14} /> Manage tasks</Link>
              <Link to={`/day`} className="btn"><Target size={14} /> Go to My Day</Link>
            </div>
            <div className="hint" style={{ marginTop: 10 }}>Use the arrows or the Today button to step through days. Switch to Week, Month or Year for a wider view.</div>
          </div>
        </div>
      )}

      {view === 'year' && (
        <div className="stack">
          <div className="cal-year-grid">
            {eachMonthOfYear(cursorYear).map((m) => {
              const days = eachDay(m.start, m.end);
              const has = (date: string) => (items.get(date)?.length ?? 0) > 0;
              return (
                <div key={m.month} className="cal-mini-month">
                  <div className="row between" style={{ marginBottom: 6 }}>
                    <button className="link-btn small" style={{ fontWeight: 600 }} onClick={() => { setCursor(m.start); setView('month'); }}>{monthName(m.month)}</button>
                    <span className="tiny faint">{days.filter(has).length ? `${days.filter(has).length} active` : ''}</span>
                  </div>
                  <div className="cal-mini-grid">
                    {dowLabels.map((d) => <div key={d} className="tiny faint center">{d.slice(0, 1)}</div>)}
                    {Array.from({ length: (parseDateStr(m.start).getDay() - weekStart + 7) % 7 }).map((_, i) => <div key={`pad-${i}`} />)}
                    {days.map((date) => (
                      <button key={date} type="button" className={`cal-mini-day ${has(date) ? 'has' : ''} ${date === today ? 'today' : ''} ${date === selected ? 'selected' : ''}`} style={{ border: 'none', background: undefined }} onClick={() => pickDate(date, true)} title={formatMediumDate(date)}>{parseDateStr(date).getDate()}</button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="card">
            <div className="row between wrap" style={{ marginBottom: 8 }}>
              <span className="card-title" style={{ fontSize: 19 }}>{formatLongDate(selected)}</span>
              <Link to={`/diary/${selected}`} className="btn btn-sm btn-primary"><BookOpen size={13} /> Open diary page</Link>
            </div>
            {dayItems.length === 0 ? <div className="small muted">Nothing on this day. Click a highlighted date in a month above, or switch to Month view.</div> : <div className="stack-sm">{dayItems.map((it, i) => <ItemRow key={i} item={it} />)}</div>}
          </div>
        </div>
      )}

      {view === 'month' && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row between wrap" style={{ marginBottom: 10 }}>
            <div><div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.1em' }}>Selected day</div><div className="card-title">{formatLongDate(selected)}</div></div>
            <div className="row" style={{ gap: 6 }}>
              <Link to={`/diary/${selected}`} className="btn btn-sm btn-primary"><BookOpen size={13} /> Open diary page</Link>
              <Link to="/tasks" className="btn btn-sm"><Plus size={13} /> New task</Link>
            </div>
          </div>
          {dayItems.length === 0 ? <div className="small muted">Nothing on this day yet. Double-click a day to open its diary page directly.</div> : <div className="grid grid-2">{dayItems.map((it, i) => <ItemRow key={i} item={it} />)}</div>}
        </div>
      )}
    </div>
  );
}
