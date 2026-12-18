import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Search, BarChart3, Loader2, Save, Trash2, Lightbulb, FileText, BookOpen, CheckSquare, Handshake, Target, Tags, TrendingUp, Settings2 } from 'lucide-react';
import { AI_CAPABILITIES, DEFAULT_PRIVACY, type SourceRef } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { useAiStatus } from '../hooks/useAi';
import { api, ApiError, type AICompletionResponse } from '../api/client';
import { saveRecord } from '../lib/records';
import { newId } from '../lib/ids';
import { nowIso, type StoredReport } from '../lib/db';
import { todayStr, addDays } from '../lib/dates';
import { AiResponse } from '../components/AiResponse';
import { EmptyState, Modal, toast } from '../components/ui';

interface SessionResult { id: string; label: string; at: string; response: AICompletionResponse; prompt: string; }

export function IntelligencePage() {
  const user = useAuthStore((s) => s.user)!;
  const store = useDataStore();
  const ai = useAiStatus();
  const [tab, setTab] = useState<'research' | 'analyze'>('research');
  const [query, setQuery] = useState('');
  const [instructions, setInstructions] = useState('');
  const [scope, setScope] = useState({ records: true, knowledge: true, documents: true });
  const [capability, setCapability] = useState('historicalAnalysis');
  const [prompt, setPrompt] = useState('');
  const [includeRecords, setIncludeRecords] = useState(true);
  const [includeKnowledge, setIncludeKnowledge] = useState(true);
  const [includeDocuments, setIncludeDocuments] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [savingResult, setSavingResult] = useState<SessionResult | null>(null);
  const [saveTitle, setSaveTitle] = useState('');

  const mine = <T extends { ownerId: string; deletedAt?: string | null }>(rows: T[]) => rows.filter((r) => r.ownerId === user.id && !r.deletedAt);
  const insights = useMemo(() => {
    const entries = mine(store.entries); const diaries = mine(store.diary_dates); const tasks = mine(store.tasks); const goals = mine(store.goals);
    const commitments = mine(store.commitments); const items = mine(store.knowledge_items); const docs = mine(store.knowledge_documents);
    const done = tasks.filter((t) => t.status === 'completed').length;
    const activeGoals = goals.filter((g) => g.status === 'active');
    const openCommitments = commitments.filter((c) => c.status === 'open');
    const overdue = openCommitments.filter((c) => (c.expectedDate && c.expectedDate < todayStr()) || (c.followUpDate && c.followUpDate < todayStr())).length;
    const tagCounts = new Map<string, number>();
    const bump = (t: string) => { const k = t.trim(); if (k) tagCounts.set(k, (tagCounts.get(k) ?? 0) + 1); };
    entries.forEach((e) => (e.tags ?? []).forEach(bump)); diaries.forEach((d) => (d.tags ?? []).forEach(bump)); tasks.forEach((t) => (t.tags ?? []).forEach(bump)); items.forEach((k) => (k.tags ?? []).forEach(bump)); docs.forEach((k) => (k.tags ?? []).forEach(bump));
    const topTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const cut = addDays(todayStr(), -29);
    const recentEntries = entries.filter((e) => e.date && e.date >= cut).length;
    const words = entries.reduce((sum, e) => sum + (e.wordCount ?? 0), 0);
    const avgGoal = activeGoals.length ? Math.round(activeGoals.reduce((s, g) => s + (g.progress ?? 0), 0) / activeGoals.length) : 0;
    return { entries: entries.length, diaries: diaries.length, recentEntries, words, tasksTotal: tasks.length, done, completion: tasks.length ? Math.round((done / tasks.length) * 100) : 0, activeGoals, avgGoal, openCommitments: openCommitments.length, overdue, approvedItems: items.filter((k) => k.status === 'approved').length, draftItems: items.filter((k) => k.status === 'draft').length, docsReady: docs.filter((d) => d.processingStatus === 'ready').length, topTags, goals, commitments, tasks };
  }, [store.entries, store.diary_dates, store.tasks, store.goals, store.commitments, store.knowledge_items, store.knowledge_documents, user.id]);

  const runResearch = async () => {
    if (!query.trim()) { toast('Enter a research question.', 'warning'); return; }
    if (!scope.records && !scope.knowledge && !scope.documents) { toast('Choose at least one source scope.', 'warning'); return; }
    setBusy(true); setError(null);
    try {
      const res = await api.ai.research({ query: query.trim(), instructions: instructions.trim() || undefined, scope });
      setResults((r) => [{ id: newId('int'), label: `Research: ${query.trim().slice(0, 60)}`, at: nowIso(), response: res, prompt: query.trim() }, ...r].slice(0, 12));
    } catch (e: any) { setError(e instanceof ApiError ? e.message : 'Research request failed.'); } finally { setBusy(false); }
  };
  const runAnalyze = async () => {
    if (!prompt.trim()) { toast('Write a prompt or question to analyse.', 'warning'); return; }
    setBusy(true); setError(null);
    try {
      const res = await api.ai.analyze({ capability, prompt: prompt.trim(), includeRecords, includeKnowledge, includeDocuments });
      setResults((r) => [{ id: newId('int'), label: `${AI_CAPABILITIES.find((c) => c.id === capability)?.label ?? capability}: ${prompt.trim().slice(0, 50)}`, at: nowIso(), response: res, prompt: prompt.trim() }, ...r].slice(0, 12));
    } catch (e: any) { setError(e instanceof ApiError ? e.message : 'Analysis request failed.'); } finally { setBusy(false); }
  };
  const openSave = (r: SessionResult) => { setSavingResult(r); setSaveTitle(r.label); };
  const saveResultAsReport = async () => {
    const r = savingResult; if (!r) return;
    const now = nowIso();
    const today = todayStr();
    const report: StoredReport = { id: newId('rep'), ownerId: user.id, serverVersion: 0, createdAt: now, updatedAt: now, deletedAt: null, title: saveTitle.trim() || r.label, kind: 'custom', periodStart: addDays(today, -30), periodEnd: today, contentMarkdown: r.response.content, sources: (r.response.sources ?? []) as SourceRef[], generatedBy: 'ai', privacy: { ...DEFAULT_PRIVACY, aiAccessible: false } };
    await saveRecord('reports', report as any, user.id);
    setSavingResult(null); toast('Saved to Reports.', 'success');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Intelligence</div>
          <h1 className="page-title">Research & Analysis</h1>
          <div className="page-sub">Explore patterns across your own records and approved knowledgebase with citations. Deterministic insights work offline; AI research uses your configured provider and only includes sources you authorise.</div>
        </div>
        <div className="page-actions"><Link to="/settings?tab=ai" className="btn"><Settings2 size={14} /> AI settings</Link></div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '12px 16px', borderColor: ai.available ? undefined : 'var(--warning, var(--border))' }}>
        <div className="row wrap between" style={{ gap: 8 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className={`pill ${ai.available ? 'accent' : 'warn'}`}><Sparkles size={11} /> {ai.loading ? 'Checking AI status…' : ai.available ? 'AI assistant ready' : 'AI research unavailable'}</span>
            {ai.available && ai.status && <span className="small muted">Primary: <b>{ai.status.providers.find((p) => p.id === ai.status!.primaryProviderId)?.label ?? ai.status.providers.find((p) => p.id === ai.status!.primaryProviderId)?.provider ?? 'configured'}</b>{ai.status.fallbackProviderId ? ' · fallback configured' : ''} · {ai.status.monthUsageTokens.toLocaleString()}/{ai.status.monthlyTokenLimit.toLocaleString()} tokens this month</span>}
          </div>
          {!ai.available && ai.reason && <span className="small" style={{ color: 'var(--warning, var(--muted))' }}>{ai.reason}</span>}
        </div>
      </div>

      {!ai.available && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row" style={{ gap: 8, color: 'var(--muted)' }}><Lightbulb size={16} /><div className="small">AI research and analysis need a connected account with a configured provider. You can still use the deterministic insights below — they are computed locally from your records with no external calls.</div></div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between wrap" style={{ gap: 8, marginBottom: 12 }}>
          <div><div className="card-title" style={{ fontSize: 20 }}><BarChart3 size={17} style={{ verticalAlign: -2 }} /> Deterministic insights</div><div className="small muted" style={{ marginTop: 3 }}>Local statistics, no AI involved — a grounded picture of your activity.</div></div>
          <Link to="/reports" className="btn btn-sm"><FileText size={13} /> Turn into a report</Link>
        </div>
        <div className="grid grid-4" style={{ gap: 10 }}>
          <div className="card stat-card" style={{ background: 'var(--bg-soft)' }}><div className="stat-label">Diary pages</div><div className="stat-value">{insights.diaries}</div><div className="tiny faint">{insights.entries} entries · {insights.recentEntries} in last 30 days</div></div>
          <div className="card stat-card" style={{ background: 'var(--bg-soft)' }}><div className="stat-label">Words written</div><div className="stat-value">{insights.words.toLocaleString()}</div><div className="tiny faint">across all entries</div></div>
          <div className="card stat-card" style={{ background: 'var(--bg-soft)' }}><div className="stat-label">Task completion</div><div className="stat-value">{insights.completion}%</div><div className="tiny faint">{insights.done} of {insights.tasksTotal} tasks completed</div></div>
          <div className="card stat-card" style={{ background: 'var(--bg-soft)' }}><div className="stat-label">Open commitments</div><div className="stat-value" style={{ color: insights.overdue ? 'var(--danger)' : undefined }}>{insights.openCommitments}</div><div className="tiny faint">{insights.overdue} overdue · {insights.activeGoals.length} active goals</div></div>
        </div>
        <div className="grid grid-2" style={{ marginTop: 12 }}>
          <div className="card" style={{ padding: 12 }}>
            <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}><Tags size={13} style={{ verticalAlign: -2 }} /> Most-used tags</div>
            {insights.topTags.length === 0 ? <div className="tiny faint">No tags yet — tag entries, tasks and knowledge items to see themes emerge.</div> : <div className="row wrap" style={{ gap: 5 }}>{insights.topTags.map(([tag, n]) => <span className="tag" key={tag}>#{tag} <span className="faint">×{n}</span></span>)}</div>}
          </div>
          <div className="card" style={{ padding: 12 }}>
            <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}><TrendingUp size={13} style={{ verticalAlign: -2 }} /> Active goals · average {insights.avgGoal}%</div>
            {insights.activeGoals.length === 0 ? <div className="tiny faint">No active goals. Set one in Goals to track long-term progress.</div> : <div className="stack-sm">{insights.activeGoals.slice(0, 4).map((g) => <div key={g.id}><div className="row between small"><span>{g.title}{g.targetDate ? <span className="faint"> · target {g.targetDate}</span> : null}</span><span>{g.progress}%</span></div><div className="progress" style={{ marginTop: 3 }}><div className="progress-bar" style={{ width: `${g.progress}%` }} /></div></div>)}</div>}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
          <span className="pill"><FileText size={11} /> {insights.diaries} diary pages</span>
          <span className="pill"><BookOpen size={11} /> {insights.entries} entries</span>
          <span className="pill"><CheckSquare size={11} /> {insights.tasksTotal} tasks</span>
          <span className="pill"><Handshake size={11} /> {insights.openCommitments} open commitments</span>
          <span className="pill"><Target size={11} /> {insights.goals.length} goals</span>
          <span className="pill"><Lightbulb size={11} /> {insights.approvedItems} approved / {insights.draftItems} draft knowledge items</span>
          <span className="pill"><FileText size={11} /> {insights.docsReady} ready documents</span>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 14 }}>
        <button className={`tab ${tab === 'research' ? 'active' : ''}`} onClick={() => setTab('research')}><Search size={14} /> Research workspace</button>
        <button className={`tab ${tab === 'analyze' ? 'active' : ''}`} onClick={() => setTab('analyze')}><BarChart3 size={14} /> Analysis & briefing</button>
      </div>

      {tab === 'research' ? (
        <div className="card">
          <div className="stack-sm">
            <div className="field"><label htmlFor="int-query">Research question</label><textarea id="int-query" className="input" rows={3} placeholder="e.g. What themes recur in my reflections about delegation over the last quarter? What commitments are still unresolved with Acme?" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
            <div className="field"><label htmlFor="int-instructions">Additional instructions (optional)</label><input id="int-instructions" className="input" placeholder="Tone, format, focus…" value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
            <div className="field">
              <label>Allowed sources</label>
              <div className="row wrap" style={{ gap: 12 }}>
                <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={scope.records} onChange={(e) => setScope((s) => ({ ...s, records: e.target.checked }))} /> Diary, tasks, commitments & goals <span className="tiny faint">(AI-accessible only)</span></label>
                <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={scope.knowledge} onChange={(e) => setScope((s) => ({ ...s, knowledge: e.target.checked }))} /> Approved knowledge items</label>
                <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={scope.documents} onChange={(e) => setScope((s) => ({ ...s, documents: e.target.checked }))} /> Approved documents</label>
              </div>
              <div className="hint" style={{ marginTop: 4 }}>Restricted records are never sent to AI. Only approved knowledgebase items/documents marked AI-accessible are searched. Citations appear as [S#] with a source list.</div>
            </div>
            {error && <div className="small" style={{ color: 'var(--danger)' }}>{error}</div>}
            <div className="row" style={{ gap: 8 }}><button className="btn btn-primary" onClick={() => void runResearch()} disabled={busy || !ai.available}>{busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {busy ? 'Researching…' : 'Run research'}</button>{!ai.available && <span className="small muted">Configure an AI provider in Settings → AI Assistant to use research.</span>}</div>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="stack-sm">
            <div className="field"><label htmlFor="int-cap">Capability</label><select id="int-cap" className="input" value={capability} onChange={(e) => setCapability(e.target.value)}>{AI_CAPABILITIES.filter((c) => ['historicalAnalysis', 'recommendations', 'research', 'personalAssistant', 'knowledgeRetrieval', 'diaryAssist'].includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.label} — {c.description}</option>)}</select></div>
            <div className="field"><label htmlFor="int-prompt">Prompt</label><textarea id="int-prompt" className="input" rows={4} placeholder="e.g. Analyse my last 60 days: where did my time and attention go, what patterns are emerging, and what should I adjust?" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></div>
            <div className="row wrap" style={{ gap: 12 }}>
              <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={includeRecords} onChange={(e) => setIncludeRecords(e.target.checked)} /> Include authorized records</label>
              <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={includeKnowledge} onChange={(e) => setIncludeKnowledge(e.target.checked)} /> Include approved knowledge items</label>
              <label className="row small" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={includeDocuments} onChange={(e) => setIncludeDocuments(e.target.checked)} /> Include approved documents</label>
            </div>
            {error && <div className="small" style={{ color: 'var(--danger)' }}>{error}</div>}
            <div className="row" style={{ gap: 8 }}><button className="btn btn-primary" onClick={() => void runAnalyze()} disabled={busy || !ai.available}>{busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {busy ? 'Analysing…' : 'Run analysis'}</button>{!ai.available && <span className="small muted">Configure an AI provider to run analysis.</span>}</div>
          </div>
        </div>
      )}

      {results.length === 0 ? (
        <div style={{ marginTop: 16 }}><EmptyState icon={<Sparkles size={26} />} title="No results in this session yet">{ai.available ? 'Ask a research question or run an analysis. Results stay on this page for the session — save the best ones to Reports so they sync and persist.' : 'AI results will appear here once a provider is configured. Deterministic insights above are always available.'}</EmptyState></div>
      ) : (
        <div className="stack" style={{ marginTop: 16 }}>
          <div className="small muted">Session results ({results.length}) — newest first. Not persisted unless saved to Reports.</div>
          {results.map((r) => (
            <div className="card" key={r.id} style={{ padding: 16 }}>
              <div className="row between wrap" style={{ gap: 8, marginBottom: 8 }}>
                <div><div className="small" style={{ fontWeight: 600 }}>{r.label}</div><div className="tiny faint">{new Date(r.at).toLocaleString()}{r.response.consultedCount !== undefined ? ` · consulted ${r.response.consultedCount} source${r.response.consultedCount === 1 ? '' : 's'}` : ''}</div></div>
                <div className="row" style={{ gap: 4 }}><button className="btn btn-sm" onClick={() => openSave(r)}><Save size={13} /> Save as report</button><button className="icon-btn" style={{ width: 30, height: 30 }} title="Dismiss result" onClick={() => setResults((rs) => rs.filter((x) => x.id !== r.id))}><Trash2 size={14} /></button></div>
              </div>
              <AiResponse response={{ content: r.response.content, sources: r.response.sources, actions: r.response.actions, provider: r.response.providerLabel ?? r.response.provider, model: r.response.model }} answerLabel="Intelligence" />
            </div>
          ))}
        </div>
      )}

      {savingResult && (
        <Modal title="Save result as report" onClose={() => setSavingResult(null)} footer={<><button className="btn" onClick={() => setSavingResult(null)}>Cancel</button><button className="btn btn-primary" onClick={() => void saveResultAsReport()} disabled={!saveTitle.trim()}>Save to Reports</button></>}>
          <div className="field"><label htmlFor="save-res-title">Report title</label><input id="save-res-title" className="input" value={saveTitle} onChange={(e) => setSaveTitle(e.target.value)} autoFocus /></div>
          <div className="hint" style={{ marginTop: 8 }}>Saved with its sources, marked as AI-generated and not AI-accessible/shareable by default. You can change those in the report editor.</div>
        </Modal>
      )}
    </div>
  );
}
