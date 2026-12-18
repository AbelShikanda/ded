import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus, Sparkles, RefreshCw, ArrowRight, BookOpen, Inbox, Brain, Sun } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { useAiStatus, capabilityOn } from '../hooks/useAi';
import { api } from '../api/client';
import { ensureDiaryDate, saveEntry, saveDiaryDate } from '../features/diary/model';
import { setTaskCompleted, createTask } from '../features/tasks/model';
import { formatLongDate, formatMediumDate, todayStr, daysUntil, addDays, formatTime, greetingForNow } from '../lib/dates';
import { newId, truncate } from '../lib/ids';
import { toast, Loading } from '../components/ui';
import { AiResponse, type AiContent } from '../components/AiResponse';
import { saveRecord } from '../lib/records';

export function MyDayPage() {
  const user = useAuthStore((s) => s.user)!;
  const prefs = useAuthStore((s) => s.preferences);
  const data = useDataStore();
  const ai = useAiStatus();
  const today = todayStr();
  const yesterday = addDays(today, -1);
  const [intention, setIntention] = useState('');
  const [intentionLoaded, setIntentionLoaded] = useState(false);
  const [newTask, setNewTask] = useState('');
  const [thought, setThought] = useState('');
  const [briefing, setBriefing] = useState<AiContent | null>(null);
  const [briefingBusy, setBriefingBusy] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const diary = data.diary_dates.find((d) => d.date === today);
  const yesterdayDiary = data.diary_dates.find((d) => d.date === yesterday);
  const recentEntries = useMemo(() => data.entries.filter((e) => !e.archived && (e.date === today || e.date === yesterday || e.date === null)).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 6), [data.entries, today, yesterday]);
  const openTasks = data.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
  const dueToday = openTasks.filter((t) => t.dueDate === today);
  const overdue = openTasks.filter((t) => t.dueDate && t.dueDate < today).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const upcoming = openTasks.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= addDays(today, 3)).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const noDate = openTasks.filter((t) => !t.dueDate).slice(0, 5);
  const dueCommitments = data.commitments.filter((c) => c.status === 'open' && ((c.expectedDate && c.expectedDate <= today) || (c.followUpDate && c.followUpDate <= today)));
  const upcomingCommitments = data.commitments.filter((c) => c.status === 'open' && ((c.expectedDate && c.expectedDate > today && c.expectedDate <= addDays(today, 3)) || (c.followUpDate && c.followUpDate > today && c.followUpDate <= addDays(today, 3))));
  const activeGoals = data.goals.filter((g) => g.status === 'active');
  const goalsDueSoon = activeGoals.filter((g) => g.targetDate && g.targetDate <= addDays(today, 14));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const rec = await ensureDiaryDate(user.id, today, { silent: true });
      if (!cancelled && !intentionLoaded) { setIntention(rec.intention ?? ''); setIntentionLoaded(true); }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [user.id, today, intentionLoaded]);

  const saveIntention = async () => {
    const rec = await ensureDiaryDate(user.id, today, { silent: true });
    if ((rec.intention ?? '') === intention) return;
    await saveDiaryDate(user.id, today, { intention });
    toast('Intention saved to today’s diary page.', 'success');
  };
  const addQuickTask = async () => {
    const title = newTask.trim(); if (!title) return;
    await createTask(user.id, { title, dueDate: today, priority: 'medium' });
    setNewTask(''); toast('Task added for today.', 'success');
  };
  const captureThought = async () => {
    const content = thought.trim(); if (!content) return;
    await saveEntry(user.id, { date: today, title: truncate(content.split(/\n/)[0], 60), contentText: content, contentHtml: `<p>${content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`, status: 'draft' });
    setThought(''); toast('Thought added to today’s entries.', 'success');
  };
  const generateBriefing = async () => {
    setBriefingBusy(true); setBriefingError(null);
    try {
      const res = await api.ai.briefing();
      setBriefing({ content: res.content, sources: res.sources, provider: res.provider, model: res.model });
    } catch (err: any) {
      setBriefingError(err?.message ?? 'Could not generate the briefing.');
    } finally { setBriefingBusy(false); }
  };
  const canBrief = ai.available && capabilityOn(prefs.ai, ai.status, 'dailyBriefing');

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">{formatLongDate(today)}</div>
          <h1 className="page-title">{greetingForNow(user.name)} — your day, composed.</h1>
          <div className="page-sub">A deterministic briefing from your own records. Nothing here is hidden from you: every item links back to its source.</div>
        </div>
        <div className="page-actions">
          <Link to={`/diary/${today}`} className="btn btn-primary"><BookOpen size={15} /> Open today’s diary</Link>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <div className="stat-card"><div className="stat-num">{dueToday.length + overdue.length}</div><div className="stat-label">Tasks needing attention</div></div>
        <div className="stat-card"><div className="stat-num">{dueCommitments.length}</div><div className="stat-label">Commitments due</div></div>
        <div className="stat-card"><div className="stat-num">{activeGoals.length}</div><div className="stat-label">Active goals</div></div>
        <div className="stat-card"><div className="stat-num">{data.entries.filter((e) => e.date === today && !e.archived).length}</div><div className="stat-label">Entries written today</div></div>
      </div>

      <div className="diary-layout">
        <div className="stack">
          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <span className="card-title">Today’s intention</span>
              <span className="pill accent"><Sun size={11} /> {diary?.title || 'Diary page ready'}</span>
            </div>
            <textarea className="textarea" rows={2} value={intention} onChange={(e) => setIntention(e.target.value)} onBlur={() => void saveIntention()} placeholder="What kind of day do you want to have? What matters most today?" />
            <div className="row between" style={{ marginTop: 8 }}>
              <span className="hint">Saved to your diary page automatically when you leave the field.</span>
              <Link to={`/diary/${today}`} className="small">Add reflection →</Link>
            </div>
          </div>

          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <span className="card-title">Priorities & tasks</span>
              <span className="pill">{dueToday.length} due today · {overdue.length} overdue</span>
            </div>
            <div className="input-row" style={{ marginBottom: 12 }}>
              <input className="input grow" value={newTask} onChange={(e) => setNewTask(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addQuickTask(); }} placeholder="Add a task for today…" />
              <button className="btn btn-primary" onClick={() => void addQuickTask()} disabled={!newTask.trim()}><Plus size={14} /> Add</button>
            </div>
            {overdue.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div className="eyebrow" style={{ color: 'var(--danger)', marginBottom: 6 }}>Overdue</div>
                <div className="stack-sm">{overdue.map((t) => (
                  <div className="list-row" key={t.id}>
                    <button className="check-round" onClick={() => void setTaskCompleted(user.id, t, true)} aria-label={`Complete ${t.title}`}><Check size={12} /></button>
                    <div className="grow"><div className="list-title">{t.title}</div><div className="list-sub">Due {formatMediumDate(t.dueDate as string)} · {t.category}</div></div>
                    <Link to="/tasks" className="btn btn-sm">Open</Link>
                  </div>
                ))}</div>
              </div>
            )}
            <div className="stack-sm">
              {dueToday.length === 0 && overdue.length === 0 && <div className="small muted">Nothing is due today. Add a task above or pull one forward from Tasks.</div>}
              {dueToday.map((t) => (
                <div className="list-row" key={t.id}>
                  <button className="check-round" onClick={() => void setTaskCompleted(user.id, t, true)} aria-label={`Complete ${t.title}`}><Check size={12} /></button>
                  <div className="grow"><div className="list-title">{t.title}</div><div className="list-sub">{t.dueTime ? formatTime(t.dueTime) + ' · ' : ''}{t.category} · {t.priority}</div></div>
                  {t.goalId && <span className="pill">goal</span>}
                </div>
              ))}
            </div>
            {upcoming.length > 0 && (
              <details style={{ marginTop: 12 }}>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Next 3 days ({upcoming.length})</summary>
                <div className="stack-sm" style={{ marginTop: 8 }}>{upcoming.map((t) => (
                  <div className="list-row" key={t.id} style={{ padding: '8px 10px' }}>
                    <button className="check-round" onClick={() => void setTaskCompleted(user.id, t, true)} aria-label={`Complete ${t.title}`}><Check size={12} /></button>
                    <div className="grow"><div className="list-title">{t.title}</div><div className="list-sub">{formatMediumDate(t.dueDate as string)}</div></div>
                  </div>
                ))}</div>
              </details>
            )}
            {noDate.length > 0 && (
              <details style={{ marginTop: 8 }}>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Unscheduled ({noDate.length})</summary>
                <div className="stack-sm" style={{ marginTop: 8 }}>{noDate.map((t) => (
                  <div className="list-row" key={t.id} style={{ padding: '8px 10px' }}>
                    <button className="check-round" onClick={() => void setTaskCompleted(user.id, t, true)} aria-label={`Complete ${t.title}`}><Check size={12} /></button>
                    <div className="grow"><div className="list-title">{t.title}</div></div>
                  </div>
                ))}</div>
              </details>
            )}
          </div>

          {dueCommitments.length > 0 && (
            <div className="card">
              <div className="row between" style={{ marginBottom: 10 }}><span className="card-title">Commitments to keep</span><Link to="/commitments" className="small">All commitments →</Link></div>
              <div className="stack-sm">
                {dueCommitments.map((c) => (
                  <div className="list-row" key={c.id}>
                    <div className="grow">
                      <div className="list-title">{c.description}</div>
                      <div className="list-sub">{c.madeBy === 'me' ? 'You owe' : `${c.person || 'They'} owes`} {c.person || c.organization || ''} · {c.expectedDate ? `expected ${formatMediumDate(c.expectedDate)}` : ''} {c.followUpDate ? `· follow up ${formatMediumDate(c.followUpDate)}` : ''}</div>
                    </div>
                    <Link to="/commitments" className="btn btn-sm">Open</Link>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <span className="card-title">AI briefing</span>
              {canBrief && <button className="btn btn-sm btn-primary" onClick={() => void generateBriefing()} disabled={briefingBusy}>{briefingBusy ? <><span className="spinner" style={{ width: 12, height: 12 }} /> Composing…</> : <><Sparkles size={13} /> {briefing ? 'Regenerate' : 'Generate briefing'}</>}</button>}
            </div>
            {!canBrief && (
              <div className="ai-disabled-note"><Brain size={14} /> {ai.reason ?? 'Daily briefings are switched off in Settings → AI & Privacy.'}{ai.mode === 'server' && <Link to="/settings?tab=ai" style={{ marginLeft: 'auto' }}>AI settings →</Link>}</div>
            )}
            {briefingError && <div className="auth-error" style={{ marginBottom: 10 }}>{briefingError}</div>}
            {briefing ? <AiResponse response={briefing} answerLabel="AI briefing" /> : canBrief ? (
              <p className="small muted" style={{ margin: 0 }}>Ask your configured AI provider for a short briefing on today’s priorities, commitments and open loops, grounded in your authorized records. Proposed actions will need your confirmation.</p>
            ) : null}
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Quick capture</div>
            <textarea className="textarea" rows={3} value={thought} onChange={(e) => setThought(e.target.value)} placeholder="A thought, decision or note for today…" />
            <button className="btn btn-sm btn-primary" style={{ marginTop: 8 }} onClick={() => void captureThought()} disabled={!thought.trim()}><Inbox size={13} /> Add to today’s entries</button>
          </div>
          <div className="card">
            <div className="row between" style={{ marginBottom: 8 }}><span className="card-title" style={{ fontSize: 17 }}>Goals in motion</span><Link to="/goals" className="small">All →</Link></div>
            {activeGoals.length === 0 && <div className="small muted">No active goals yet.</div>}
            {activeGoals.slice(0, 5).map((g) => (
              <div key={g.id} style={{ marginBottom: 11 }}>
                <div className="row between small"><Link to="/goals" className="truncate" style={{ color: 'var(--text)' }}>{g.title}</Link><span className="muted">{Math.round(g.progress)}%</span></div>
                <div className="progress" style={{ marginTop: 4 }}><span style={{ width: `${g.progress}%` }} /></div>
                {g.targetDate && <div className="tiny faint" style={{ marginTop: 3 }}>Target {formatMediumDate(g.targetDate)}{daysUntil(g.targetDate) !== null ? ` · ${daysUntil(g.targetDate)! < 0 ? `${Math.abs(daysUntil(g.targetDate)!)}d overdue` : daysUntil(g.targetDate) === 0 ? 'today' : `in ${daysUntil(g.targetDate)}d`}` : ''}</div>}
              </div>
            ))}
            {goalsDueSoon.length > 0 && <div className="hint" style={{ marginTop: 6 }}>{goalsDueSoon.length} goal target{goalsDueSoon.length > 1 ? 's' : ''} within 14 days.</div>}
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Yesterday & recent entries</div>
            {yesterdayDiary ? (
              <Link to={`/diary/${yesterday}`} className="mini-entry" style={{ marginBottom: 8 }}>
                <strong style={{ fontSize: 12.5 }}>{formatMediumDate(yesterday)} — {yesterdayDiary.title || 'Diary page'}</strong>
                <span className="small muted">{truncate(yesterdayDiary.eveningReflection || yesterdayDiary.highlights || yesterdayDiary.intention || yesterdayDiary.journalText || 'Open to review', 120)}</span>
              </Link>
            ) : <div className="small muted" style={{ marginBottom: 8 }}>No diary page for yesterday.</div>}
            {recentEntries.length === 0 && <div className="small muted">No entries yet. Use quick capture above or open the Inbox.</div>}
            <div className="stack-sm">{recentEntries.map((e) => (
              <Link key={e.id} to={e.date ? `/diary/${e.date}?entry=${e.id}` : `/inbox?entry=${e.id}`} className="mini-entry">
                <div className="row between"><strong style={{ fontSize: 12.5 }} className="truncate">{e.title || 'Untitled entry'}</strong><span className="pill" style={{ fontSize: 10 }}>{e.time ? e.time.slice(0, 5) : e.date ? formatMediumDate(e.date) : 'Inbox'}</span></div>
                <span className="small muted">{truncate(e.contentText, 90)}</span>
              </Link>
            ))}</div>
          </div>
          {upcomingCommitments.length > 0 && (
            <div className="card">
              <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Commitments ahead</div>
              <div className="stack-sm">{upcomingCommitments.map((c) => <Link key={c.id} to="/commitments" className="side-nav-row" style={{ padding: '6px 2px' }}><span className="grow small truncate">{c.person ? `${c.person}: ` : ''}{c.description}</span><span className="tiny faint nowrap">{formatMediumDate((c.expectedDate && c.expectedDate > today ? c.expectedDate : c.followUpDate) as string)}</span></Link>)}</div>
            </div>
          )}
        </aside>
      </div>
      <div className="row" style={{ marginTop: 18, display: 'none' }}><ArrowRight /><RefreshCw /><Loading /></div>
    </div>
  );
}
void newId; void saveRecord;
