import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, FileBarChart, Trash2, Pencil, Share2, Download, Printer, Eye, Sparkles, RefreshCw, Loader2, Search } from 'lucide-react';
import type { SourceRef } from '@ded/shared';
import { DEFAULT_PRIVACY } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { useAiStatus } from '../hooks/useAi';
import { REPORT_KINDS, generateReportContent, type ReportKind, type ReportData } from '../features/reports/generate';
import { saveRecord } from '../lib/records';
import { newId } from '../lib/ids';
import { nowIso, type StoredReport } from '../lib/db';
import { startOfWeek, endOfWeek, startOfMonth, endOfMonth, todayStr, formatMediumDate, addDays } from '../lib/dates';
import { api, ApiError } from '../api/client';
import { downloadReportMarkdown, downloadReportDocx, downloadReportHtml, printReport } from '../lib/export';
import { Modal, ConfirmDialog, EmptyState, Markdown, toast } from '../components/ui';
import { ShareDialog } from '../components/ShareDialog';

const kindLabel = (k: string) => REPORT_KINDS.find((x) => x.id === k)?.label ?? k;

interface GenForm { kind: ReportKind; title: string; start: string; end: string; focusGoalId: string; titleTouched: boolean; }

function defaultRange(kind: ReportKind): { start: string; end: string } {
  const today = todayStr();
  if (kind === 'monthly_review') return { start: startOfMonth(today), end: endOfMonth(today) };
  if (kind === 'diary_digest') return { start: addDays(today, -29), end: today };
  if (kind === 'commitments') return { start: addDays(today, -30), end: addDays(today, 30) };
  return { start: startOfWeek(today), end: endOfWeek(today) };
}

function loadReportData(data: { diary_dates: any[]; entries: any[]; tasks: any[]; commitments: any[]; goals: any[]; knowledge_items: any[] }, ownerId: string): ReportData {
  const mine = <T extends { ownerId: string; deletedAt?: string | null }>(rows: T[]) => rows.filter((r) => r.ownerId === ownerId && !r.deletedAt);
  return { diary_dates: mine(data.diary_dates), entries: mine(data.entries), tasks: mine(data.tasks), commitments: mine(data.commitments), goals: mine(data.goals), knowledge_items: mine(data.knowledge_items) };
}

function GenerateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (r: StoredReport) => void }) {
  const user = useAuthStore((s) => s.user)!;
  const store = useDataStore();
  const ai = useAiStatus();
  const [form, setForm] = useState<GenForm>(() => { const r = defaultRange('weekly_review'); return { kind: 'weekly_review', title: '', start: r.start, end: r.end, focusGoalId: '', titleTouched: false }; });
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ title: string; markdown: string; sources: SourceRef[]; genBy: 'deterministic' | 'ai' } | null>(null);
  const goals = store.goals.filter((g) => g.ownerId === user.id && !g.deletedAt);
  const setKind = (kind: ReportKind) => { const r = defaultRange(kind); setForm((f) => ({ ...f, kind, start: r.start, end: r.end })); setPreview(null); };

  const generate = async () => {
    if (!form.start || !form.end || form.start > form.end) { toast('Choose a valid date range (start on or before end).', 'warning'); return; }
    setBusy(true);
    try {
      const data = loadReportData(store, user.id);
      const gen = generateReportContent(form.kind, form.start, form.end, data, { title: form.title || undefined, focusGoalId: form.focusGoalId || undefined });
      let markdown = gen.contentMarkdown; let genBy: 'deterministic' | 'ai' = 'deterministic';
      if (useAi) {
        try {
          const res = await api.ai.analyze({ capability: 'reportGeneration', prompt: `Improve and complete the following ${kindLabel(form.kind)} report for the period ${form.start} to ${form.end}. Keep all facts, dates and bullet structure accurate; add a short executive summary and thoughtful reflection. Return Markdown only.\n\nTitle: ${gen.title}\n\n${gen.contentMarkdown}`, includeRecords: false, includeKnowledge: false, includeDocuments: false });
          if (res.content && res.content.trim()) { markdown = res.content.trim(); genBy = 'ai'; toast(`Report drafted with ${res.providerLabel ?? res.provider} (${res.model}).`, 'success'); }
        } catch (e: any) { toast(e instanceof ApiError ? `AI enhancement failed: ${e.message} — kept deterministic version.` : 'AI enhancement failed — kept deterministic version.', 'warning'); }
      }
      const now = nowIso();
      const report: StoredReport = { id: newId('rep'), ownerId: user.id, serverVersion: 0, createdAt: now, updatedAt: now, deletedAt: null, title: form.title.trim() || gen.title, kind: form.kind, periodStart: form.start, periodEnd: form.end, contentMarkdown: markdown, sources: gen.sources, generatedBy: genBy, privacy: { ...DEFAULT_PRIVACY, aiAccessible: false } };
      await saveRecord('reports', report as any, user.id);
      setPreview({ title: report.title, markdown, sources: gen.sources, genBy });
      setBusy(false);
      onCreated(report);
    } catch (e: any) { toast(e?.message ?? 'Could not generate report.', 'danger'); setBusy(false); }
  };

  return (
    <Modal wide title="Generate a report" onClose={onClose}>
      {preview ? (
        <div className="stack">
          <div className="row wrap between" style={{ gap: 8 }}>
            <div><div className="eyebrow">Preview — saved to Reports</div><h2 className="display" style={{ fontSize: 26 }}>{preview.title}</h2></div>
            <div className="row" style={{ gap: 6 }}><button className="btn btn-primary" onClick={onClose}>Done</button></div>
          </div>
          <div className="card" style={{ maxHeight: '55vh', overflow: 'auto' }}><Markdown md={preview.markdown} /></div>
          <div className="hint">Generated {preview.genBy === 'ai' ? 'with AI assistance' : 'deterministically from your records'} with {preview.sources.length} source{preview.sources.length === 1 ? '' : 's'}. Open it from Reports to edit, share or export. It is marked not AI-accessible by default — change that in the report editor or privacy settings if you want the assistant to see it.</div>
        </div>
      ) : (
        <div className="form-grid">
          <div className="field span-2">
            <label>Report type</label>
            <div className="grid grid-2" style={{ gap: 6 }}>{REPORT_KINDS.map((k) => <button type="button" key={k.id} className="card" style={{ padding: 10, textAlign: 'left', cursor: 'pointer', borderColor: form.kind === k.id ? 'var(--accent)' : undefined }} onClick={() => setKind(k.id)}><div className="small" style={{ fontWeight: 600 }}>{k.label}</div><div className="tiny faint">{k.description}</div></button>)}</div>
          </div>
          <div className="field"><label htmlFor="rep-start">Period start</label><input id="rep-start" type="date" className="input" value={form.start} onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))} /></div>
          <div className="field"><label htmlFor="rep-end">Period end</label><input id="rep-end" type="date" className="input" value={form.end} onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))} /></div>
          <div className="field span-2"><label htmlFor="rep-title">Title (optional)</label><input id="rep-title" className="input" placeholder="Leave blank for an automatic title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value, titleTouched: true }))} /></div>
          {form.kind === 'goal_progress' && <div className="field span-2"><label htmlFor="rep-goal">Focus goal (optional)</label><select id="rep-goal" className="input" value={form.focusGoalId} onChange={(e) => setForm((f) => ({ ...f, focusGoalId: e.target.value }))}><option value="">All goals active in period</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></div>}
          <div className="field span-2">
            <label className="row" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={useAi} disabled={!ai.available} onChange={(e) => setUseAi(e.target.checked)} /> Enhance with AI after deterministic generation</label>
            <div className="hint" style={{ marginTop: 4 }}>{ai.available ? 'The report is first built from your own records, then sent to your configured AI provider to improve the narrative. Sources stay attached. Nothing is sent unless you tick this box.' : 'No AI provider is configured yet (Settings → AI Assistant). The deterministic report works fully offline.'}</div>
          </div>
          <div className="field span-2 row" style={{ justifyContent: 'flex-end', gap: 8 }}><button className="btn" onClick={onClose} disabled={busy}>Cancel</button><button className="btn btn-primary" onClick={() => void generate()} disabled={busy}>{busy ? <><Loader2 size={14} className="spin" /> Generating…</> : <><FileBarChart size={14} /> Generate report</>}</button></div>
        </div>
      )}
    </Modal>
  );
}

function ReportViewModal({ report, onClose, onEdit, onShare, onDelete }: { report: StoredReport; onClose: () => void; onEdit: () => void; onShare: () => void; onDelete: () => void }) {
  return (
    <Modal wide title={<span className="row" style={{ gap: 8 }}><FileBarChart size={18} /> {report.title}</span>} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Close</button><button className="btn btn-danger" onClick={onDelete}><Trash2 size={14} /> Delete</button><button className="btn" onClick={onShare}><Share2 size={14} /> Share</button><button className="btn btn-primary" onClick={onEdit}><Pencil size={14} /> Edit</button>
    </>}>
      <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
        <span className="pill accent">{kindLabel(report.kind)}</span>
        <span className="pill">{report.periodStart} → {report.periodEnd}</span>
        <span className="pill">{report.generatedBy === 'ai' ? 'AI-assisted' : report.generatedBy === 'manual' ? 'Manual' : 'Deterministic'}</span>
        {(report.sources?.length ?? 0) > 0 && <span className="pill">{report.sources.length} sources</span>}
        {report.privacy?.shareable ? <span className="pill">Shareable</span> : <span className="pill">Private (not shareable)</span>}
        {report.privacy?.restricted && <span className="pill danger">Restricted</span>}
      </div>
      <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
        <button className="btn btn-sm" onClick={() => downloadReportMarkdown(report)}><Download size={13} /> Markdown</button>
        <button className="btn btn-sm" onClick={() => downloadReportHtml(report)}><Download size={13} /> HTML</button>
        <button className="btn btn-sm" onClick={() => void downloadReportDocx(report)}><Download size={13} /> DOCX</button>
        <button className="btn btn-sm" onClick={() => printReport(report)}><Printer size={13} /> Print / PDF</button>
      </div>
      <div className="card" style={{ maxHeight: '58vh', overflow: 'auto' }}><Markdown md={report.contentMarkdown} /></div>
      {(report.sources?.length ?? 0) > 0 && <div style={{ marginTop: 12 }}><div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 5 }}>Sources used</div><div className="row wrap" style={{ gap: 5 }}>{report.sources.map((s, i) => <span key={i} className="pill" title={s.snippet ?? ''}>{s.kind.replace('_', ' ')}: {s.title}</span>)}</div></div>}
    </Modal>
  );
}

export function ReportsPage() {
  const user = useAuthStore((s) => s.user)!;
  const all = useDataStore((s) => s.reports);
  const [searchParams, setSearchParams] = useSearchParams();
  const reports = useMemo(() => all.filter((r) => r.ownerId === user.id && !r.deletedAt) as StoredReport[], [all, user.id]);
  const [filterKind, setFilterKind] = useState<'all' | string>('all');
  const [search, setSearch] = useState('');
  const [generating, setGenerating] = useState(false);
  const [viewing, setViewing] = useState<StoredReport | null>(null);
  const [editing, setEditing] = useState<StoredReport | null>(null);
  const [editTitle, setEditTitle] = useState(''); const [editMd, setEditMd] = useState(''); const [editStart, setEditStart] = useState(''); const [editEnd, setEditEnd] = useState(''); const [editShareable, setEditShareable] = useState(false); const [editAi, setEditAi] = useState(false); const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState<StoredReport | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoredReport | null>(null);

  useEffect(() => {
    const id = searchParams.get('report');
    if (id) { const r = reports.find((x) => x.id === id); if (r) setViewing(r); const next = new URLSearchParams(searchParams); next.delete('report'); setSearchParams(next, { replace: true }); }
  }, [searchParams, reports, setSearchParams]);

  const filtered = useMemo(() => { const q = search.trim().toLowerCase(); return reports.filter((r) => (filterKind === 'all' || r.kind === filterKind) && (!q || `${r.title} ${r.contentMarkdown}`.toLowerCase().includes(q))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }, [reports, filterKind, search]);

  const openEdit = (r: StoredReport) => { setEditing(r); setEditTitle(r.title); setEditMd(r.contentMarkdown); setEditStart(r.periodStart ?? ''); setEditEnd(r.periodEnd ?? ''); setEditShareable(!!r.privacy?.shareable); setEditAi(!!r.privacy?.aiAccessible); setViewing(null); };
  const saveEdit = async () => {
    if (!editing) return; if (!editTitle.trim()) { toast('Report needs a title.', 'warning'); return; }
    setSaving(true);
    try {
      const next: StoredReport = { ...editing, serverVersion: editing.serverVersion ?? 0, title: editTitle.trim(), contentMarkdown: editMd, periodStart: editStart || null, periodEnd: editEnd || null, privacy: { ...editing.privacy, shareable: editShareable, aiAccessible: editAi }, generatedBy: 'manual' as const, updatedAt: nowIso() };
      await saveRecord('reports', next as any, user.id); toast('Report saved.', 'success'); setEditing(null);
    } catch (e: any) { toast(e?.message ?? 'Could not save report.', 'danger'); } finally { setSaving(false); }
  };
  const confirmDelete = async () => { const r = deleteTarget; setDeleteTarget(null); if (!r) return; if (viewing?.id === r.id) setViewing(null); await saveRecord('reports', { ...r, deletedAt: nowIso() } as any, user.id); toast('Report deleted.', 'info'); };

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Reflection</div>
          <h1 className="page-title">Reports</h1>
          <div className="page-sub">Weekly and monthly reviews, goal progress, commitment tracking and diary digests — generated deterministically from your own records, optionally enhanced by AI, and exportable to Markdown, HTML, DOCX or PDF.</div>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={() => setGenerating(true)}><Plus size={15} /> Generate report</button></div>
      </div>

      <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
        <button className={`chip ${filterKind === 'all' ? 'active' : ''}`} onClick={() => setFilterKind('all')}>All <span className="pill">{reports.length}</span></button>
        {REPORT_KINDS.map((k) => <button key={k.id} className={`chip ${filterKind === k.id ? 'active' : ''}`} onClick={() => setFilterKind(k.id)}>{k.label}</button>)}
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 12 }}>
        <div className="searchbox"><Search size={15} /><input className="input" placeholder="Search report titles and content…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search reports" /></div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<FileBarChart size={28} />} title={reports.length === 0 ? 'No reports yet' : 'No reports match'} action={<button className="btn btn-primary" onClick={() => setGenerating(true)}><Sparkles size={14} /> Generate your first report</button>}>
          {reports.length === 0 ? 'Start with a Weekly Review: it pulls together your diary pages, completed tasks, open commitments and goal progress for the week into a structured, editable report.' : 'Try another report type or clear the search.'}
        </EmptyState>
      ) : (
        <div className="grid grid-2">
          {filtered.map((r) => (
            <div className="card" key={r.id} style={{ padding: 16 }}>
              <div className="row between top wrap" style={{ gap: 8 }}>
                <div className="row wrap" style={{ gap: 5 }}>
                  <span className="pill accent">{kindLabel(r.kind)}</span>
                  <span className="pill">{r.periodStart} → {r.periodEnd}</span>
                  {r.generatedBy === 'ai' && <span className="pill"><Sparkles size={10} /> AI-assisted</span>}
                  {r.privacy?.shareable && <span className="pill">Shareable</span>}
                </div>
                <span className="tiny faint">{new Date(r.updatedAt).toLocaleDateString()}</span>
              </div>
              <h3 style={{ fontSize: 20, marginTop: 9 }}>{r.title}</h3>
              <div className="small muted" style={{ marginTop: 5, maxHeight: 66, overflow: 'hidden', lineHeight: 1.55 }}>{r.contentMarkdown.replace(/[#*`>_-]/g, '').split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 220)}…</div>
              <div className="row wrap" style={{ gap: 5, marginTop: 12 }}>
                <button className="btn btn-sm btn-primary" onClick={() => setViewing(r)}><Eye size={13} /> Open</button>
                <button className="btn btn-sm" onClick={() => openEdit(r)}><Pencil size={13} /> Edit</button>
                <button className="btn btn-sm" onClick={() => setSharing(r)}><Share2 size={13} /> Share</button>
                <button className="btn btn-sm" onClick={() => downloadReportMarkdown(r)}><Download size={13} /> MD</button>
                <button className="btn btn-sm" onClick={() => printReport(r)}><Printer size={13} /> Print</button>
                <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete report" onClick={() => setDeleteTarget(r)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {generating && <GenerateModal onClose={() => setGenerating(false)} onCreated={(r) => { toast(`Report “${r.title}” saved.`, 'success'); }} />}
      {viewing && <ReportViewModal report={viewing} onClose={() => setViewing(null)} onEdit={() => openEdit(viewing)} onShare={() => { setSharing(viewing); setViewing(null); }} onDelete={() => setDeleteTarget(viewing)} />}
      {editing && (
        <Modal wide title="Edit report" onClose={() => setEditing(null)} footer={<><button className="btn" onClick={() => setEditing(null)} disabled={saving}>Cancel</button><button className="btn btn-primary" onClick={() => void saveEdit()} disabled={saving}>{saving ? 'Saving…' : 'Save report'}</button></>}>
          <div className="form-grid">
            <div className="field span-2"><label htmlFor="edit-rep-title">Title</label><input id="edit-rep-title" className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></div>
            <div className="field"><label htmlFor="edit-rep-start">Period start</label><input id="edit-rep-start" type="date" className="input" value={editStart} onChange={(e) => setEditStart(e.target.value)} /></div>
            <div className="field"><label htmlFor="edit-rep-end">Period end</label><input id="edit-rep-end" type="date" className="input" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} /></div>
            <div className="field span-2"><label>Sharing</label><div className="stack-sm"><label className="row small" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={editShareable} onChange={(e) => setEditShareable(e.target.checked)} /> Allow this report to be shared with other people</label><label className="row small" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={editAi} onChange={(e) => setEditAi(e.target.checked)} /> Allow the AI assistant to use this report as context</label>{editShareable && <span className="tiny faint">After saving, use the Share button on the report card. Sharing is only available when connected to the server.</span>}</div></div>
            <div className="field span-2"><label htmlFor="edit-rep-md">Content (Markdown)</label><textarea id="edit-rep-md" className="input" rows={16} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }} value={editMd} onChange={(e) => setEditMd(e.target.value)} /></div>
          </div>
        </Modal>
      )}
      {sharing && <ShareDialog resourceType="report" resourceId={sharing.id} resourceTitle={sharing.title} onClose={() => setSharing(null)} />}
      {deleteTarget && <ConfirmDialog title="Delete report?" message={`“${deleteTarget.title}” will be removed from Reports on this device and synced to the server. Downloads already saved elsewhere are unaffected.`} confirmLabel="Delete report" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}
