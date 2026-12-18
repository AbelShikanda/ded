import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, BookOpen, FileText, CheckSquare, Handshake, Target, Lightbulb, FileUp, FileBarChart, X, Sparkles } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { searchAll, type SearchResult, type SearchType } from '../lib/search';
import { EmptyState } from '../components/ui';

const TYPE_META: Record<SearchType, { label: string; icon: JSX.Element }> = {
  diary: { label: 'Diary page', icon: <BookOpen size={14} /> }, entry: { label: 'Entry', icon: <FileText size={14} /> }, task: { label: 'Task', icon: <CheckSquare size={14} /> },
  commitment: { label: 'Commitment', icon: <Handshake size={14} /> }, goal: { label: 'Goal', icon: <Target size={14} /> }, knowledge: { label: 'Knowledge item', icon: <Lightbulb size={14} /> },
  document: { label: 'Document', icon: <FileUp size={14} /> }, report: { label: 'Report', icon: <FileBarChart size={14} /> },
};
const TYPES: SearchType[] = ['diary', 'entry', 'task', 'commitment', 'goal', 'knowledge', 'document', 'report'];

export function SearchPage() {
  const user = useAuthStore((s) => s.user)!;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [debounced, setDebounced] = useState(query);
  const [activeType, setActiveType] = useState<'all' | SearchType>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const store = useDataStore();

  useEffect(() => { const t = setTimeout(() => setDebounced(query), 180); return () => clearTimeout(t); }, [query]);
  useEffect(() => {
    const cur = searchParams.get('q') ?? '';
    if (debounced !== cur) { const next = new URLSearchParams(searchParams); if (debounced) next.set('q', debounced); else next.delete('q'); setSearchParams(next, { replace: true }); }
  }, [debounced, searchParams, setSearchParams]);

  const mine = <T extends { ownerId: string; deletedAt?: string | null }>(rows: T[]) => rows.filter((r) => r.ownerId === user.id && !r.deletedAt);
  const source = useMemo(() => ({
    diary_dates: mine(store.diary_dates), entries: mine(store.entries), tasks: mine(store.tasks), commitments: mine(store.commitments), goals: mine(store.goals),
    knowledge_items: mine(store.knowledge_items), knowledge_documents: mine(store.knowledge_documents), reports: mine(store.reports),
  }), [store.diary_dates, store.entries, store.tasks, store.commitments, store.goals, store.knowledge_items, store.knowledge_documents, store.reports, user.id]);

  const allResults = useMemo(() => searchAll(debounced, source, 120), [debounced, source]);
  const counts = useMemo(() => { const c: Partial<Record<SearchType, number>> = {}; for (const r of allResults) c[r.type] = (c[r.type] ?? 0) + 1; return c; }, [allResults]);
  const results = activeType === 'all' ? allResults : allResults.filter((r) => r.type === activeType);
  const suggestions = ['proposal', 'meeting', 'follow up', 'reflection', 'goal', 'idea'];

  return (
    <div style={{ maxWidth: 940 }}>
      <div className="page-header">
        <div>
          <div className="eyebrow">Find anything</div>
          <h1 className="page-title">Search</h1>
          <div className="page-sub">Instant search across your diary pages, entries, tasks, commitments, goals, knowledge and reports — entirely on this device.</div>
        </div>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 16 }}>
        <div className="searchbox"><Search size={18} /><input ref={inputRef} className="input" style={{ fontSize: 16 }} placeholder="Search people, projects, phrases, tags…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search all records" />{query && <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="Clear search"><X size={15} /></button>}</div>
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
          <button className={`chip ${activeType === 'all' ? 'active' : ''}`} onClick={() => setActiveType('all')}>All {allResults.length > 0 && <span className="pill">{allResults.length}</span>}</button>
          {TYPES.filter((t) => (counts[t] ?? 0) > 0 || activeType === t).map((t) => <button key={t} className={`chip ${activeType === t ? 'active' : ''}`} onClick={() => setActiveType(t)}>{TYPE_META[t].label}s <span className="pill">{counts[t] ?? 0}</span></button>)}
        </div>
      </div>

      {!debounced.trim() ? (
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ color: 'var(--accent)', marginBottom: 8 }}><Search size={30} /></div>
          <h3 style={{ fontSize: 22 }}>Search your second brain</h3>
          <p className="muted" style={{ maxWidth: 520, margin: '8px auto 0' }}>Results are ranked by relevance in titles and text. Everything you can see in your diary, tasks, goals, knowledgebase and reports is included. Shared-with-you items aren’t searched locally.</p>
          <div className="row wrap center" style={{ gap: 6, marginTop: 16 }}>{suggestions.map((s) => <button key={s} className="chip" onClick={() => setQuery(s)}>{s}</button>)}</div>
          <div className="hint" style={{ marginTop: 18 }}>Looking for AI-powered “ask your diary” research? Open <Link to="/intelligence" className="link">Intelligence</Link>.</div>
        </div>
      ) : results.length === 0 ? (
        <EmptyState icon={<Search size={26} />} title={`No results for “${debounced.trim()}”`}>Try fewer or shorter words, a different spelling, or check the type filters above. Tasks, diary text, knowledge items and reports are all searched locally.</EmptyState>
      ) : (
        <div className="stack-sm">
          <div className="small muted">{results.length} result{results.length === 1 ? '' : 's'} for “{debounced.trim()}”{activeType !== 'all' ? ` in ${TYPE_META[activeType].label}s` : ''}</div>
          {results.map((r: SearchResult) => (
            <Link key={`${r.type}:${r.id}`} to={r.route} className="card search-result" style={{ display: 'flex', gap: 12, padding: 14, textDecoration: 'none', color: 'inherit' }}>
              <div style={{ color: 'var(--accent)', marginTop: 2 }}>{TYPE_META[r.type].icon}</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{r.title || 'Untitled'}</div>
                  <div className="row" style={{ gap: 6 }}>{r.date && <span className="pill">{r.date}</span>}<span className="pill">{TYPE_META[r.type].label}</span></div>
                </div>
                {r.snippet && <div className="small muted" style={{ marginTop: 4, lineHeight: 1.55 }}>{r.snippet}</div>}
              </div>
            </Link>
          ))}
          <div className="hint" style={{ marginTop: 8 }}><Sparkles size={12} style={{ verticalAlign: -2 }} /> Tip: use the AI Assistant or Knowledgebase research for natural-language questions across many records. Local search is exact-word matching. <button className="link-btn" onClick={() => navigate('/intelligence')}>Open Intelligence</button></div>
        </div>
      )}
    </div>
  );
}
