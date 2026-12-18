import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { DiaryBlock, DiaryTemplate, PrivacyFlags, ShareableResourceType } from '@ded/shared';
import { ChevronLeft, ChevronRight, Plus, CalendarDays, Download, Printer, FileText, Share2, Pencil, Trash2, Layers, Shield, Save, X, BookOpen, Lock } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { db, nowIso, type StoredDiaryDate, type StoredEntry } from '../lib/db';
import { deleteEntry, diaryExportMarkdown, ensureDiaryDate, saveDiaryDate, templateToPatch, blockToMarkdown, escapeHtml } from '../features/diary/model';
import { saveRecord } from '../lib/records';
import { stripHtml, truncate, wordCount, newId } from '../lib/ids';
import { addDays, formatLongDate, formatShortDate, formatTime, isValidDateStr, todayStr, relativeDayLabel } from '../lib/dates';
import { sanitizeRichHtml } from '../lib/markdown';
import { downloadDiary, printMarkdown } from '../lib/export';
import { RichTextEditor } from '../components/RichTextEditor';
import { BlockEditor } from '../components/BlockEditor';
import { EntryEditor } from '../components/EntryEditor';
import { ShareDialog } from '../components/ShareDialog';
import { Modal, PrivacyControls, TagInput, ConfirmDialog, toast, EmptyState } from '../components/ui';
import { DEFAULT_PRIVACY } from '@ded/shared';

interface DiaryForm {
  title: string; intention: string; journalHtml: string; journalText: string; journalMode: 'rich' | 'blocks'; blocks: DiaryBlock[];
  highlights: string; accomplishments: string; outstanding: string; lessons: string; mood: number | null; rating: number | null;
  eveningReflection: string; tags: string[]; privacy: PrivacyFlags;
}
function formFromDiary(d: StoredDiaryDate): DiaryForm {
  return {
    title: d.title ?? '', intention: d.intention ?? '', journalHtml: d.journalHtml ?? '', journalText: d.journalText ?? '',
    journalMode: d.journalMode === 'blocks' ? 'blocks' : 'rich', blocks: d.blocks ?? [],
    highlights: d.highlights ?? '', accomplishments: d.accomplishments ?? '', outstanding: d.outstanding ?? '', lessons: d.lessons ?? '',
    mood: d.mood ?? null, rating: d.rating ?? null, eveningReflection: d.eveningReflection ?? '', tags: d.tags ?? [],
    privacy: { ...DEFAULT_PRIVACY, ...(d.privacy ?? {}) },
  };
}

function EntryCard({ entry, onEdit, onShare, onDelete }: { entry: StoredEntry; onEdit: () => void; onShare: () => void; onDelete: () => void }) {
  const restricted = entry.privacy?.restricted;
  return (
    <div className="entry-card">
      <div className="row between top wrap" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          {entry.time && <span className="pill accent">{formatTime(entry.time)}</span>}
          <span className="pill">{entry.status === 'published' ? 'Published' : 'Draft'}</span>
          {entry.archived && <span className="pill">Archived</span>}
          {restricted && <span className="pill danger"><Lock size={10} /> Restricted</span>}
          {entry.knowledgeStatus === 'pending' && <span className="pill warn">KB review</span>}
          {entry.knowledgeStatus === 'approved' && <span className="pill success">In Knowledgebase</span>}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn btn-sm" onClick={onEdit}><Pencil size={12} /> Edit</button>
          <button className="btn btn-sm" onClick={onShare}><Share2 size={12} /> Share</button>
          <button className="icon-btn" style={{ width: 28, height: 28, color: 'var(--muted)' }} title="Delete entry" onClick={onDelete}><Trash2 size={14} /></button>
        </div>
      </div>
      <h3 style={{ fontSize: 20, marginTop: 9 }}>{entry.title || 'Untitled entry'}</h3>
      <div className="entry-content-clamp" style={{ marginTop: 6 }}>
        {entry.mode === 'blocks' && entry.blocks?.length ? (
          <div className="serif" style={{ fontSize: 15, lineHeight: 1.6 }}>{entry.blocks.map((b) => blockToMarkdown(b)).filter(Boolean).slice(0, 6).map((t, i) => <div key={i} style={{ whiteSpace: 'pre-wrap' }}>{t}</div>)}</div>
        ) : (
          <div className="serif" style={{ fontSize: 15.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(entry.contentHtml || `<p>${escapeHtml(entry.contentText)}</p>`) }} />
        )}
      </div>
      {(entry.tags?.length > 0 || entry.people?.length > 0 || entry.categories?.length > 0) && (
        <div className="row wrap" style={{ gap: 5, marginTop: 10 }}>
          {entry.categories?.map((c) => <span className="pill" key={`c-${c}`}>{c}</span>)}
          {entry.tags?.map((t) => <span className="tag" key={`t-${t}`}>#{t}</span>)}
          {entry.people?.map((p) => <span className="tag" key={`p-${p}`}>@ {p}</span>)}
        </div>
      )}
      <div className="tiny faint" style={{ marginTop: 9 }}>
        {entry.wordCount} words · updated {new Date(entry.updatedAt).toLocaleString()}
        {(entry.linkedTaskIds?.length || entry.linkedGoalIds?.length || entry.linkedCommitmentIds?.length) ? ` · links: ${entry.linkedTaskIds.length} tasks, ${entry.linkedCommitmentIds.length} commitments, ${entry.linkedGoalIds.length} goals` : ''}
        {entry.attachments?.length ? ` · ${entry.attachments.length} attachment${entry.attachments.length > 1 ? 's' : ''}` : ''}
      </div>
    </div>
  );
}

export function DiaryPage() {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user)!;
  const prefs = useAuthStore((s) => s.preferences);
  const mode = useAuthStore((s) => s.mode);
  const data = useDataStore();
  const today = todayStr();
  const selectedDate = isValidDateStr(params.date) ? params.date : today;

  const [form, setForm] = useState<DiaryForm | null>(null);
  const formRef = useRef<DiaryForm | null>(null);
  const dateRef = useRef(selectedDate);
  const seqRef = useRef(0);
  const dirtyRef = useRef(false);
  const aliveRef = useRef(true);
  const pendingSavesRef = useRef(0);
  const queuedRef = useRef<{ seq: number; promise: Promise<StoredDiaryDate | null> } | null>(null);
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');

  const [editorKey, setEditorKey] = useState(0);
  const [editorEntry, setEditorEntry] = useState<StoredEntry | null | undefined>(undefined);
  const [shareEntry, setShareEntry] = useState<StoredEntry | null>(null);
  const [deleteEntryTarget, setDeleteEntryTarget] = useState<StoredEntry | null>(null);

  const entries = useMemo(() => data.entries.filter((e) => e.date === selectedDate && !e.archived).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')), [data.entries, selectedDate]);
  const archivedEntries = useMemo(() => data.entries.filter((e) => e.date === selectedDate && e.archived), [data.entries, selectedDate]);
  const dayEntries = useMemo(() => [...entries, ...archivedEntries], [entries, archivedEntries]);
  const templates = useMemo(() => [...data.templates].sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.name.localeCompare(b.name)), [data.templates]);
  const recentPages = useMemo(() => data.diary_dates.filter((d) => d.journalText || d.title || d.highlights || d.eveningReflection).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12), [data.diary_dates]);
  const diaryFromStore = data.diary_dates.find((d) => d.date === selectedDate);

  const persist = useCallback((): Promise<StoredDiaryDate | null> => {
    const f = formRef.current;
    const date = dateRef.current;
    const seq = seqRef.current;
    if (!f || !dirtyRef.current) return Promise.resolve(null);
    if (queuedRef.current?.seq === seq) return queuedRef.current.promise;
    const run = async (): Promise<StoredDiaryDate | null> => {
      try {
        const saved = await saveDiaryDate(user.id, date, {
          title: f.title, intention: f.intention, journalHtml: f.journalHtml, journalText: f.journalText || stripHtml(f.journalHtml),
          journalMode: f.journalMode, blocks: f.blocks, highlights: f.highlights, accomplishments: f.accomplishments, outstanding: f.outstanding,
          lessons: f.lessons, mood: f.mood, rating: f.rating, eveningReflection: f.eveningReflection, tags: f.tags, privacy: f.privacy,
        }, { silent: true });
        if (dateRef.current === date) {
          if (seqRef.current === seq) dirtyRef.current = false;
          if (aliveRef.current) setSavedAt(saved.updatedAt);
        }
        return saved;
      } catch (err: any) {
        if (dateRef.current === date) dirtyRef.current = true;
        if (aliveRef.current) toast(err?.message ?? 'Could not save diary page', 'error');
        return null;
      }
    };
    pendingSavesRef.current += 1;
    if (aliveRef.current) setSaving(true);
    const task = saveQueueRef.current.then(run, run);
    saveQueueRef.current = task.catch(() => undefined);
    const tracked = task.finally(() => {
      pendingSavesRef.current -= 1;
      if (queuedRef.current?.seq === seq) queuedRef.current = null;
      if (aliveRef.current && pendingSavesRef.current === 0) setSaving(false);
    });
    queuedRef.current = { seq, promise: tracked };
    return tracked;
  }, [user.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (dirtyRef.current) await persist();
      const rec = await ensureDiaryDate(user.id, selectedDate, { silent: true });
      if (cancelled) return;
      const f = formFromDiary(rec);
      seqRef.current += 1;
      dateRef.current = selectedDate; formRef.current = f; dirtyRef.current = false;
      if (aliveRef.current) { setForm(f); setSavedAt(rec.updatedAt); }
    })().catch((err) => { if (aliveRef.current) toast(err?.message ?? 'Could not open diary page', 'error'); });
    return () => { cancelled = true; };
  }, [user.id, selectedDate, persist]);

  useEffect(() => {
    aliveRef.current = true;
    const flush = () => {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      if (dirtyRef.current) void persist();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      aliveRef.current = false;
      flush();
    };
  }, [persist]);

  useEffect(() => {
    setEditorEntry(undefined);
    setShareEntry(null);
    setDeleteEntryTarget(null);
  }, [selectedDate]);

  const update = (patch: Partial<DiaryForm>) => {
    const current = formRef.current; if (!current) return;
    const next = { ...current, ...patch };
    seqRef.current += 1;
    formRef.current = next; setForm(next); dirtyRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void persist();
    }, 800);
  };

  const changeDate = (date: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    void persist();
    setEditorEntry(undefined);
    navigate(`/diary/${date}`);
  };

  useEffect(() => {
    const entryId = searchParams.get('entry');
    if (!entryId) return;
    if (editorEntry === undefined) {
      const found = data.entries.find((e) => e.id === entryId && !e.deletedAt);
      if (found) { setEditorEntry(found); setEditorKey((k) => k + 1); }
    }
    const next = new URLSearchParams(searchParams); next.delete('entry');
    navigate(`/diary/${selectedDate}${next.toString() ? `?${next.toString()}` : ''}`, { replace: true });
  }, [searchParams, data.entries, editorEntry, selectedDate, navigate]);

  if (!form) return <div className="loading-block"><span className="spinner" /> Opening your diary page…</div>;

  const f = form;
  const wordTotal = wordCount(f.journalText || stripHtml(f.journalHtml) || f.blocks.map((b) => `${b.text ?? ''} ${(b.items ?? []).map((i) => i.text).join(' ')}`).join(' '));
  const titleForExport = f.title || formatLongDate(selectedDate);
  const exportDiary: StoredDiaryDate = diaryFromStore ? { ...diaryFromStore, ...f } : {
    id: `export_${selectedDate}`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), date: selectedDate, title: f.title, intention: f.intention,
    journalHtml: f.journalHtml, journalText: f.journalText, journalMode: f.journalMode, blocks: f.blocks, highlights: f.highlights, accomplishments: f.accomplishments,
    outstanding: f.outstanding, lessons: f.lessons, mood: f.mood, rating: f.rating, eveningReflection: f.eveningReflection, tags: f.tags, privacy: f.privacy, ownerId: user.id, serverVersion: 0,
  };

  const applyTemplate = async () => {
    const tpl = templates.find((t) => t.id === templateId); if (!tpl) return;
    await persist();
    const patch = templateToPatch(tpl);
    const cur = formRef.current!;
    const next: DiaryForm = {
      ...cur,
      title: cur.title || patch.title || '',
      intention: cur.intention || patch.intention || '',
      journalHtml: (cur.journalHtml || '') + (patch.journalHtml ?? ''),
      journalText: stripHtml((cur.journalHtml || '') + (patch.journalHtml ?? '')),
      blocks: [...cur.blocks, ...(patch.blocks ?? [])],
    };
    seqRef.current += 1;
    formRef.current = next; setForm(next); dirtyRef.current = true;
    await persist();
    toast(`Template “${tpl.name}” applied.`, 'success');
  };

  const saveAsTemplate = async () => {
    if (templateName.trim().length < 2) { toast('Give the template a name.', 'error'); return; }
    const now = nowIso();
    const tpl: DiaryTemplate = {
      id: newId('tpl'), createdAt: now, updatedAt: now, deletedAt: null,
      name: templateName.trim(), description: templateDesc.trim() || `Custom template saved from ${formatLongDate(selectedDate)}`, builtin: false,
      content: { dailyTitle: f.title || undefined, intention: f.intention || undefined, journalHtml: f.journalHtml || undefined, blocks: f.blocks.length ? f.blocks : undefined },
    };
    await saveRecord('templates', tpl as any, user.id);
    setSaveTemplateOpen(false); setTemplateName(''); setTemplateDesc('');
    toast('Template saved. It is available on every diary page.', 'success');
  };

  const confirmDeleteEntry = async () => {
    if (!deleteEntryTarget) return;
    const id = deleteEntryTarget.id;
    setDeleteEntryTarget(null);
    await deleteEntry(user.id, id);
    if (editorEntry && editorEntry.id === id) setEditorEntry(undefined);
    toast('Entry deleted.', 'info');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Diary</div>
          <h1 className="page-title">{relativeDayLabel(selectedDate)}</h1>
          <div className="page-sub">One continuous page per day — journal, structured reflection, entries and templates. {prefs.diary.showWordCount && <span>{wordTotal} words on this page.</span>}</div>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => changeDate(addDays(selectedDate, -1))} aria-label="Previous day"><ChevronLeft size={15} /> Previous</button>
          <input type="date" className="input input-sm" style={{ width: 150 }} value={selectedDate} onChange={(e) => { if (isValidDateStr(e.target.value)) changeDate(e.target.value); }} aria-label="Choose diary date" />
          <button className="btn" onClick={() => changeDate(addDays(selectedDate, 1))} aria-label="Next day">Next <ChevronRight size={15} /></button>
          {selectedDate !== today && <button className="btn btn-primary" onClick={() => changeDate(today)}><CalendarDays size={14} /> Today</button>}
        </div>
      </div>

      <div className="diary-layout">
        <div className="stack">
          <div className="paper" style={{ ['--font-scale' as any]: prefs.diary.fontScale }}>
            <div className="paper-head">
              <div className="row between wrap" style={{ gap: 8 }}>
                <div className="eyebrow">{formatLongDate(selectedDate)}</div>
                <div className="row" style={{ gap: 6 }}>
                  <span className="tiny" style={{ color: 'var(--paper-muted)' }}>{saving ? 'Saving…' : dirtyRef.current ? 'Unsaved changes' : savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not saved yet'}</span>
                  <div className="segmented" style={{ background: 'color-mix(in srgb, var(--paper-border) 45%, transparent)', borderColor: 'var(--paper-border)' }}>
                    <button type="button" className={f.journalMode === 'rich' ? 'active' : ''} onClick={() => update({ journalMode: 'rich' })}>Rich</button>
                    <button type="button" className={f.journalMode === 'blocks' ? 'active' : ''} onClick={() => update({ journalMode: 'blocks' })}>Blocks</button>
                  </div>
                </div>
              </div>
              <input className="paper-date" style={{ display: 'block', border: 'none', background: 'transparent', width: '100%', padding: 0 }} value={f.title} onChange={(e) => update({ title: e.target.value })} placeholder={`${formatLongDate(selectedDate)}`} aria-label="Diary page title" />
              <label className="paper-label">Intention for today</label>
              <input className="paper-title-input" style={{ fontSize: 18 }} value={f.intention} onChange={(e) => update({ intention: e.target.value })} placeholder="What matters most today?" />
            </div>

            <div className="paper-section">
              <div className="paper-section-title">Journal <span className="tiny" style={{ fontFamily: 'var(--font-body)', fontWeight: 400, color: 'var(--paper-muted)' }}>{wordTotal} words</span></div>
              {f.journalMode === 'rich' ? (
                <RichTextEditor value={f.journalHtml} onChange={(html, text) => update({ journalHtml: html, journalText: text })} placeholder="Write freely — the page is yours alone…" minHeight={220} />
              ) : (
                <BlockEditor value={f.blocks} onChange={(blocks) => update({ blocks })} />
              )}
            </div>

            <div className="paper-section">
              <div className="paper-section-title">Structured reflection</div>
              <div className="grid grid-2">
                <div><label className="paper-label">Highlights</label><textarea className="paper-textarea" rows={2} value={f.highlights} onChange={(e) => update({ highlights: e.target.value })} placeholder="What stood out today?" /></div>
                <div><label className="paper-label">Accomplishments</label><textarea className="paper-textarea" rows={2} value={f.accomplishments} onChange={(e) => update({ accomplishments: e.target.value })} placeholder="What did you move forward?" /></div>
                <div><label className="paper-label">Outstanding / open loops</label><textarea className="paper-textarea" rows={2} value={f.outstanding} onChange={(e) => update({ outstanding: e.target.value })} placeholder="What is still unfinished or unresolved?" /></div>
                <div><label className="paper-label">Lessons</label><textarea className="paper-textarea" rows={2} value={f.lessons} onChange={(e) => update({ lessons: e.target.value })} placeholder="What did today teach you?" /></div>
              </div>
              <div className="row wrap" style={{ gap: 24, marginTop: 16 }}>
                <div>
                  <label className="paper-label">Mood (1 low – 10 high)</label>
                  <div className="mood-picker">
                    {Array.from({ length: 10 }).map((_, i) => <button type="button" key={i} className={`mood-btn ${f.mood === i + 1 ? 'active' : ''}`} onClick={() => update({ mood: f.mood === i + 1 ? null : i + 1 })} title={`Mood ${i + 1}`}>{i + 1}</button>)}
                  </div>
                </div>
                <div>
                  <label className="paper-label">Day rating (1 – 10)</label>
                  <div className="mood-picker">
                    {Array.from({ length: 10 }).map((_, i) => <button type="button" key={i} className={`mood-btn ${f.rating === i + 1 ? 'active' : ''}`} onClick={() => update({ rating: f.rating === i + 1 ? null : i + 1 })} title={`Rating ${i + 1}`}>{i + 1}</button>)}
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 14 }}>
                <label className="paper-label">Evening reflection</label>
                <textarea className="paper-textarea" rows={4} value={f.eveningReflection} onChange={(e) => update({ eveningReflection: e.target.value })} placeholder="How did the day go? What would you do differently?" />
              </div>
              <div style={{ marginTop: 12 }}>
                <label className="paper-label">Tags</label>
                <TagInput value={f.tags} onChange={(tags) => update({ tags })} placeholder="family, work, travel…" />
              </div>
            </div>

            <div className="paper-section">
              <div className="row between wrap" style={{ gap: 8 }}>
                <div className="paper-section-title" style={{ marginBottom: 0 }}><Shield size={14} /> Privacy</div>
                <button type="button" className="btn btn-sm" onClick={() => setShowPrivacy((v) => !v)}>{showPrivacy ? 'Hide' : 'Configure'} privacy</button>
              </div>
              {showPrivacy && (
                <div style={{ marginTop: 10 }}>
                  <PrivacyControls value={f.privacy} onChange={(privacy) => update({ privacy })} />
                </div>
              )}
            </div>
          </div>

          <div className="stack">
            <div className="row between wrap">
              <div>
                <div className="section-title" style={{ marginBottom: 2 }}>Entries on this page</div>
                <div className="small muted">Timed notes, meeting records and captured thoughts. Entries can be shared, linked to tasks and proposed to the Knowledgebase.</div>
              </div>
              <button className="btn btn-primary" onClick={() => { setEditorEntry(null); setEditorKey((k) => k + 1); }}><Plus size={15} /> New entry</button>
            </div>

            {editorEntry !== undefined && (
              <EntryEditor key={editorKey} entry={editorEntry} date={selectedDate} defaultPrivacy={f.privacy} focusTitle={editorEntry === null}
                onCreated={() => { toast('Entry saved.', 'success'); }}
                onDeleted={() => { setEditorEntry(undefined); }} onClose={() => { setEditorEntry(undefined); }} />
            )}

            {entries.length === 0 && archivedEntries.length === 0 && editorEntry === undefined && (
              <EmptyState icon={<BookOpen size={26} />} title="No entries yet on this page" action={<button className="btn btn-primary" onClick={() => { setEditorEntry(null); setEditorKey((k) => k + 1); }}><Plus size={14} /> Write the first entry</button>}>
                Your journal above captures the day as one continuous page. Entries let you capture specific moments, decisions or conversations with their own titles, tags and sharing controls.
              </EmptyState>
            )}
            {entries.map((e) => <EntryCard key={e.id} entry={e} onEdit={() => { setEditorEntry(e); setEditorKey((k) => k + 1); }} onShare={() => setShareEntry(e)} onDelete={() => setDeleteEntryTarget(e)} />)}
            {archivedEntries.length > 0 && (
              <details>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Archived entries ({archivedEntries.length})</summary>
                <div className="stack" style={{ marginTop: 10 }}>{archivedEntries.map((e) => <EntryCard key={e.id} entry={e} onEdit={() => { setEditorEntry(e); setEditorKey((k) => k + 1); }} onShare={() => setShareEntry(e)} onDelete={() => setDeleteEntryTarget(e)} />)}</div>
              </details>
            )}
          </div>
        </div>

        <aside className="diary-side stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Templates</div>
            <div className="stack-sm">
              <select className="select input-sm" value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label="Choose template">
                <option value="">Choose a template…</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.builtin ? '' : '★ '}{t.name}</option>)}
              </select>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-sm btn-primary grow" disabled={!templateId} onClick={() => void applyTemplate()}><Layers size={13} /> Apply template</button>
              </div>
              <div className="hint">Templates append to the current page without replacing what you have written.</div>
              <button className="btn btn-sm" onClick={() => setSaveTemplateOpen(true)}><Save size={13} /> Save this page as template</button>
            </div>
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Export this page</div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn btn-sm" onClick={() => void downloadDiary(exportDiary, dayEntries, 'md')}><Download size={13} /> Markdown</button>
              <button className="btn btn-sm" onClick={() => void downloadDiary(exportDiary, dayEntries, 'html')}><Download size={13} /> HTML</button>
              <button className="btn btn-sm" onClick={() => void downloadDiary(exportDiary, dayEntries, 'docx')}><FileText size={13} /> DOCX</button>
              <button className="btn btn-sm" onClick={() => printMarkdown(titleForExport, diaryExportMarkdown(exportDiary, dayEntries))}><Printer size={13} /> Print / PDF</button>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>Print opens your browser’s print dialog — choose “Save as PDF” to create a PDF.</div>
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>Recent pages</div>
            {recentPages.length === 0 ? <div className="small muted">Pages you write will appear here for quick return.</div> : (
              <div className="stack-sm">
                {recentPages.map((p) => (
                  <Link key={p.id} to={`/diary/${p.date}`} className={`side-nav-row ${p.date === selectedDate ? 'active' : ''}`}>
                    <span className="grow truncate">{formatShortDate(p.date)} · {p.title || 'Untitled'}</span>
                    {p.mood !== null && p.mood !== undefined && <span className="tiny faint">mood {p.mood}</span>}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 17, marginBottom: 8 }}>On this page</div>
            <div className="kv"><span>Entries</span><span>{entries.length}</span></div>
            <div className="kv"><span>Words</span><span>{wordTotal}</span></div>
            <div className="kv"><span>Mood</span><span>{f.mood ?? '—'}</span></div>
            <div className="kv"><span>Rating</span><span>{f.rating ?? '—'}</span></div>
            <div className="kv"><span>Sharing</span><span>{f.privacy.shareable ? (f.privacy.restricted ? 'Shareable (restricted)' : 'Shareable') : 'Private'}</span></div>
            <div className="kv"><span>AI access</span><span>{f.privacy.restricted ? 'Excluded (restricted)' : f.privacy.aiAccessible ? 'Allowed' : 'Excluded'}</span></div>
          </div>
        </aside>
      </div>

      {shareEntry && <ShareDialog resourceType={'entry' as ShareableResourceType} resourceId={shareEntry.id} resourceTitle={shareEntry.title || 'Untitled entry'} onClose={() => setShareEntry(null)} />}
      {deleteEntryTarget && <ConfirmDialog title="Delete this entry?" message={`“${deleteEntryTarget.title || 'Untitled entry'}” will be removed from this page and on the server after sync.`} confirmLabel="Delete entry" danger onCancel={() => setDeleteEntryTarget(null)} onConfirm={() => void confirmDeleteEntry()} />}
      {saveTemplateOpen && (
        <Modal title="Save as template" onClose={() => setSaveTemplateOpen(false)} footer={<>
          <button className="btn" onClick={() => setSaveTemplateOpen(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void saveAsTemplate()}>Save template</button>
        </>}>
          <div className="stack">
            <div className="field"><label>Template name</label><input className="input" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="e.g. Client meeting day" /></div>
            <div className="field"><label>Description (optional)</label><input className="input" value={templateDesc} onChange={(e) => setTemplateDesc(e.target.value)} placeholder="When would you use this template?" /></div>
            <div className="hint">Saves the title, intention, journal content and blocks from this page as a reusable template.</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

