import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Send, Plus, MessageSquare, Trash2, Sparkles, BookOpen, Inbox, CheckSquare, Sun, Target, Handshake, Settings2 } from 'lucide-react';
import { AI_CAPABILITIES } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { useAiStatus, capabilityOn } from '../hooks/useAi';
import { api, ApiError } from '../api/client';
import { db, nowIso, type StoredAIConversation, type StoredAIMessage } from '../lib/db';
import { saveRecord, deleteRecord } from '../lib/records';
import { newId, truncate, stripHtml } from '../lib/ids';
import { formatLongDate, formatRelativeTime, greetingForNow, todayStr, daysUntil, formatMediumDate } from '../lib/dates';
import { searchAll } from '../lib/search';
import { syncNow } from '../lib/sync';
import { toast, Loading } from '../components/ui';
import { AiResponse } from '../components/AiResponse';
import { renderMarkdown } from '../lib/markdown';
import { updateMessageActionState } from '../features/ai/actions';

export function HomePage() {
  const user = useAuthStore((s) => s.user)!;
  const mode = useAuthStore((s) => s.mode);
  const prefs = useAuthStore((s) => s.preferences);
  const devVerify = useAuthStore((s) => s.devVerify);
  const data = useDataStore();
  const ai = useAiStatus();
  const navigate = useNavigate();
  const today = todayStr();

  const conversations = useMemo(
    () => data.ai_conversations.filter((c) => !c.archived).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 30),
    [data.ai_conversations]
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = conversations.find((c) => c.id === activeId) ?? null;
  const messages = useMemo(
    () => active ? data.ai_messages.filter((m) => m.conversationId === active.id).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')) : [],
    [data.ai_messages, active]
  );
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [capability, setCapability] = useState<string>('personalAssistant');
  const [localResults, setLocalResults] = useState<ReturnType<typeof searchAll> | null>(null);
  const [localQuery, setLocalQuery] = useState('');
  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = taRef.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(150, el.scrollHeight)}px`;
  }, [input]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, sending]);

  useEffect(() => {
    const onSearch = (e: Event) => { const q = (e as CustomEvent).detail?.q; if (q) { const next = new URLSearchParams(); next.set('q', q); navigate(`/search?${next.toString()}`); } };
    window.addEventListener('ded:search', onSearch);
    return () => window.removeEventListener('ded:search', onSearch);
  }, [navigate]);

  const todayDiary = data.diary_dates.find((d) => d.date === today);
  const todayTasks = data.tasks.filter((t) => t.dueDate === today && t.status !== 'completed' && t.status !== 'cancelled');
  const openTasksAll = data.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
  const overdue = openTasksAll.filter((t) => t.dueDate && t.dueDate < today);
  const commitmentsDue = data.commitments.filter((c) => c.status === 'open' && ((c.expectedDate && c.expectedDate <= today) || (c.followUpDate && c.followUpDate <= today)));
  const activeGoals = data.goals.filter((g) => g.status === 'active');

  const newConversation = async (): Promise<StoredAIConversation> => {
    const now = nowIso();
    const conv = { id: newId('conv'), createdAt: now, updatedAt: now, deletedAt: null, title: 'New conversation', archived: false };
    await saveRecord('ai_conversations', conv as any, user.id);
    setActiveId(conv.id);
    return conv as StoredAIConversation;
  };

  const runLocalSearch = (q: string) => {
    const results = searchAll(q, data, 12);
    setLocalResults(results); setLocalQuery(q);
  };

  const send = async (textArg?: string) => {
    const text = (textArg ?? input).trim();
    if (!text || sending) return;
    setInput(''); setLocalResults(null);
    if (!ai.available || !active) {
      // Either AI is unavailable or no conversation selected; local fallback search is always available.
      if (!active && ai.available) {
        await submitToAssistant(text, null);
        return;
      }
      runLocalSearch(text);
      setInput(text);
      return;
    }
    await submitToAssistant(text, active.id);
  };

  const submitToAssistant = async (text: string, conversationId: string | null) => {
    setSending(true);
    let convId = conversationId;
    try {
      const now = nowIso();
      if (!convId) {
        const conv = await newConversation();
        convId = conv.id;
      }
      const capOk = ai.status && ai.status.capabilities[capability] === false;
      const useCapability = capOk ? 'personalAssistant' : capability;
      await saveRecord('ai_conversations', { id: convId, title: truncate(text, 60), archived: false } as any, user.id, { bumpUpdatedAt: true });
      await saveRecord('ai_messages', {
        id: newId('msg'), createdAt: now, updatedAt: now, deletedAt: null,
        conversationId: convId, role: 'user', content: text, sources: [], actions: [],
      } as any, user.id);
      // Ensure the conversation and user message reach the server before the chat request.
      await syncNow();
      const res = await api.ai.chat(convId, useCapability);
      await saveRecord('ai_messages', {
        id: newId('msg'), createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
        conversationId: convId, role: 'assistant', content: res.content, sources: res.sources ?? [], actions: (res as any).actions ?? [],
      } as any, user.id);
      await saveRecord('ai_conversations', { id: convId, updatedAt: nowIso() } as any, user.id, { bumpUpdatedAt: false, silent: true });
    } catch (err: any) {
      const message = err instanceof ApiError ? err.message : (err?.message ?? 'The assistant could not respond.');
      if (convId || conversationId || activeId) {
        // Record the failure inline so the user sees what happened, including on the first message of a new conversation.
        try {
          const cid = convId ?? activeId ?? (await db.ai_conversations.where('ownerId').equals(user.id).toArray()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id;
          if (cid) await saveRecord('ai_messages', {
            id: newId('msg'), createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
            conversationId: cid, role: 'assistant', content: `**The assistant could not complete this request.**\n\n${message}\n\nYour message was saved. You can retry, or use Search to find matching records locally.`, sources: [], actions: [],
          } as any, user.id);
        } catch { /* ignore */ }
      } else {
        toast(message, 'error');
        runLocalSearch(text);
      }
    } finally { setSending(false); }
  };

  const removeConversation = async (id: string) => {
    await deleteRecord('ai_conversations', id, user.id);
    if (activeId === id) setActiveId(null);
  };

  const suggestions = ['What did I commit to this week?', 'Summarise my last three diary pages', 'What should I focus on today?', 'Review progress on my active goals'];

  return (
    <div>
      <div className="home-hero">
        <div className="row between top wrap">
          <div>
            <div className="eyebrow">{formatLongDate(today)}</div>
            <h1>{greetingForNow(user.name)}</h1>
            <p>{mode === 'local' ? 'Your private, local-first diary. Everything here is stored in this browser.' : 'A private place for your thinking, your commitments and the work that matters.'}</p>
          </div>
          <Link to="/day" className="btn btn-primary btn-lg"><Sun size={16} /> Open My Day</Link>
        </div>
      </div>

      {user && !user.emailVerified && devVerify?.url && (
        <div className="auth-info">
          <strong>Development mode:</strong> email delivery is not configured. <a href={devVerify.url.replace(/^http:\/\/localhost:5173/, '')} target="_blank" rel="noreferrer">Verify your email now</a> or resend from Settings → Security.
        </div>
      )}

      <div className="quick-actions">
        <Link to="/diary" className="quick-action"><BookOpen size={18} /><div><strong>{todayDiary?.title ? 'Continue today’s page' : 'Write in your diary'}</strong><div className="tiny muted">{todayDiary?.journalText ? truncate(todayDiary.journalText, 48) : 'Start today’s page'}</div></div></Link>
        <Link to="/inbox" className="quick-action"><Inbox size={18} /><div><strong>Quick capture</strong><div className="tiny muted">{data.entries.filter((e) => e.date === null && !e.archived).length} undated entries</div></div></Link>
        <Link to="/tasks" className="quick-action"><CheckSquare size={18} /><div><strong>{todayTasks.length ? `${todayTasks.length} task${todayTasks.length > 1 ? 's' : ''} due today` : 'Plan your tasks'}</strong><div className="tiny muted">{overdue.length ? `${overdue.length} overdue` : `${openTasksAll.length} open`}</div></div></Link>
        <Link to="/calendar" className="quick-action"><Target size={18} /><div><strong>{activeGoals.length} active goal{activeGoals.length === 1 ? '' : 's'}</strong><div className="tiny muted">{commitmentsDue.length} commitment{commitmentsDue.length === 1 ? '' : 's'} need attention</div></div></Link>
      </div>

      <div className="diary-layout">
        <div className="stack">
          <div className="card">
            <div className="row between wrap" style={{ marginBottom: 12 }}>
              <div className="row" style={{ gap: 8 }}>
                <Sparkles size={17} style={{ color: 'var(--accent)' }} />
                <span className="card-title">Personal Assistant</span>
                {ai.available && (
                  <select className="select input-sm" style={{ width: 'auto' }} value={capability} onChange={(e) => setCapability(e.target.value)} aria-label="Assistant capability">
                    {AI_CAPABILITIES.filter((c) => ['personalAssistant', 'diaryAssist', 'historicalAnalysis', 'recommendations', 'research'].includes(c.id)).map((c) => (
                      <option key={c.id} value={c.id} disabled={!capabilityOn(prefs.ai, ai.status, c.id as any)}>{c.label}</option>
                    ))}
                  </select>
                )}
              </div>
              <button className="btn btn-sm" onClick={() => { setActiveId(null); setLocalResults(null); }}><Plus size={13} /> New conversation</button>
            </div>

            {!ai.available && (
              <div className="ai-disabled-note" style={{ marginBottom: 12 }}>
                <Settings2 size={14} /> {ai.reason} {mode === 'server' && <Link to="/settings?tab=ai" style={{ marginLeft: 'auto' }}>Configure AI →</Link>}
              </div>
            )}

            {!active && messages.length === 0 && !localResults && (
              <div style={{ padding: '8px 0 4px' }}>
                <p className="serif" style={{ fontSize: 16, color: 'var(--text-2)', marginTop: 0 }}>
                  {ai.available
                    ? 'Ask about your diary, tasks, commitments, goals or knowledge. Answers cite the records they use, and any proposed actions wait for your confirmation.'
                    : 'The AI assistant needs a server account and a configured provider. Meanwhile you can search everything stored on this device.'}
                </p>
                <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                  {suggestions.map((s) => <button key={s} className="pill accent" style={{ padding: '5px 11px', fontSize: 12, cursor: 'pointer' }} onClick={() => { if (ai.available) { void submitToAssistant(s, null); } else { runLocalSearch(s); } }}>{s}</button>)}
                </div>
              </div>
            )}

            {!ai.available && localResults && (
              <div className="stack-sm" style={{ marginTop: 16 }}>
                <div className="small muted">Local search results for “{localQuery}”</div>
                {localResults.length === 0 ? <div className="small muted">No records matched. Try fewer or different words.</div> : localResults.map((r) => (
                  <Link to={r.route} key={`${r.type}-${r.id}`} className="mini-entry">
                    <div className="row between"><strong style={{ fontSize: 13 }}>{r.title}</strong><span className="pill">{r.type}</span></div>
                    <div className="small muted">{r.snippet}</div>
                  </Link>
                ))}
              </div>
            )}

            {(active || messages.length > 0) && (
              <div className="chat">
                {messages.map((m) => m.role === 'user' ? (
                  <div className="msg user" key={m.id}>
                    <div className="msg-avatar">{user.name.slice(0, 1).toUpperCase()}</div>
                    <div className="msg-body"><div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div></div>
                  </div>
                ) : (
                  <AiResponse key={m.id} response={{ content: m.content, sources: m.sources, actions: m.actions }} onActionChange={(actionId, patch) => updateMessageActionState(user.id, m.id, actionId, patch)} />
                ))}
                {sending && (
                  <div className="msg assistant"><div className="msg-avatar">D</div><div className="msg-body"><div className="row"><span className="spinner" /> <span className="small muted">Reviewing your authorized records…</span></div></div></div>
                )}
                <div ref={endRef} />
              </div>
            )}

            {localResults && active && (
              <div className="stack-sm" style={{ marginTop: 14 }}>
                <div className="small muted">Local fallback results for “{localQuery}”</div>
                {localResults.map((r) => <Link to={r.route} key={`${r.type}-${r.id}`} className="mini-entry"><strong style={{ fontSize: 13 }}>{r.title}</strong><div className="small muted">{r.snippet}</div></Link>)}
              </div>
            )}

            <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <textarea ref={taRef} rows={1} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} placeholder={ai.available ? 'Ask your assistant… (Enter to send, Shift+Enter for a new line)' : 'Search your diary and records locally…'} aria-label="Message your assistant" />
              <button className="btn btn-primary" type="submit" disabled={sending || !input.trim()} aria-label="Send"><Send size={15} /></button>
            </form>
            <div className="hint" style={{ marginTop: 7 }}>{ai.available ? 'Only records marked AI-accessible are shared with your configured provider. Restricted records are never included.' : 'Local search works entirely on-device with no network calls.'}</div>
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="row between" style={{ marginBottom: 8 }}>
              <span className="card-title" style={{ fontSize: 17 }}>Conversations</span>
              {active && <button className="btn btn-sm" onClick={() => setActiveId(null)}><Plus size={12} /> New</button>}
            </div>
            {conversations.length === 0 ? <div className="small muted">No conversations yet. Ask your first question to begin.</div> : (
              <div className="stack-sm" style={{ maxHeight: 340, overflowY: 'auto' }}>
                {conversations.map((c) => (
                  <div key={c.id} className="row" style={{ gap: 4 }}>
                    <button className={`mini-entry grow ${activeId === c.id ? 'active' : ''}`} onClick={() => { setActiveId(c.id); setLocalResults(null); }}>
                      <span className="row" style={{ gap: 6 }}><MessageSquare size={12} style={{ color: 'var(--accent)' }} /><strong className="truncate" style={{ fontSize: 12.5 }}>{c.title || 'Untitled'}</strong></span>
                      <span className="tiny faint">{formatRelativeTime(c.updatedAt)}</span>
                    </button>
                    <button className="icon-btn" style={{ width: 26, height: 26 }} title="Delete conversation" onClick={() => void removeConversation(c.id)}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Today</div>
            <div className="kv"><span>Diary page</span><span>{todayDiary ? (todayDiary.journalText ? 'Started' : 'Opened') : 'Not started'}</span></div>
            <div className="kv"><span>Tasks due today</span><span>{todayTasks.length}</span></div>
            <div className="kv"><span>Overdue tasks</span><span style={{ color: overdue.length ? 'var(--danger)' : undefined }}>{overdue.length}</span></div>
            <div className="kv"><span>Commitments needing attention</span><span>{commitmentsDue.length}</span></div>
            <div className="kv"><span>Active goals</span><span>{activeGoals.length}</span></div>
            {activeGoals.slice(0, 3).map((g) => (
              <div key={g.id} style={{ marginTop: 9 }}>
                <div className="row between small"><span className="truncate">{g.title}</span><span className="muted">{Math.round(g.progress)}%</span></div>
                <div className="progress" style={{ marginTop: 4 }}><span style={{ width: `${g.progress}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Coming up</div>
            {[...data.tasks.filter((t) => t.dueDate && t.dueDate > today && t.status !== 'completed' && t.status !== 'cancelled').map((t) => ({ date: t.dueDate as string, label: t.title, kind: 'task', id: t.id, to: '/tasks' })),
              ...data.commitments.filter((c) => c.status === 'open' && c.expectedDate && c.expectedDate >= today).map((c) => ({ date: c.expectedDate as string, label: `${c.madeBy === 'me' ? 'Owe' : 'From'} ${c.person || 'someone'}: ${c.description}`, kind: 'commitment', id: c.id, to: '/commitments' })),
              ...data.goals.filter((g) => g.status === 'active' && g.targetDate && g.targetDate >= today).map((g) => ({ date: g.targetDate as string, label: `Goal target: ${g.title}`, kind: 'goal', id: g.id, to: '/goals' }))]
              .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5).map((it) => (
                <Link key={`${it.kind}-${it.id}`} to={it.to} className="side-nav-row" style={{ padding: '6px 2px', alignItems: 'flex-start' }}>
                  <span className="grow"><span className="pill" style={{ marginRight: 6 }}>{formatMediumDate(it.date)}</span><span className="small">{truncate(it.label, 44)}</span></span>
                  <span className="tiny faint nowrap">{daysUntil(it.date) === 0 ? 'today' : daysUntil(it.date) === 1 ? 'tomorrow' : `in ${daysUntil(it.date)}d`}</span>
                </Link>
              ))}
            {data.tasks.filter((t) => t.dueDate && t.dueDate > today).length + data.commitments.filter((c) => c.status === 'open' && c.expectedDate && c.expectedDate >= today).length === 0 && <div className="small muted">Nothing scheduled ahead yet.</div>}
          </div>
        </aside>
      </div>
    </div>
  );
}

void Loading; void stripHtml; void renderMarkdown;
