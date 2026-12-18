import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Inbox, Pencil, Trash2, Share2, CalendarDays, Archive, RotateCcw, Check } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { deleteEntry, saveEntry } from '../features/diary/model';
import { sanitizeRichHtml } from '../lib/markdown';
import { escapeHtml } from '../features/diary/model';
import { blockToMarkdown } from '../features/diary/model';
import { formatMediumDate, todayStr } from '../lib/dates';
import { EntryEditor } from '../components/EntryEditor';
import { ShareDialog } from '../components/ShareDialog';
import { ConfirmDialog, EmptyState, toast } from '../components/ui';
import type { StoredEntry } from '../lib/db';

export function InboxPage() {
  const user = useAuthStore((s) => s.user)!;
  const entries = useDataStore((s) => s.entries);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [editorKey, setEditorKey] = useState(0);
  const [editorEntry, setEditorEntry] = useState<StoredEntry | null | undefined>(undefined);
  const [shareEntry, setShareEntry] = useState<StoredEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoredEntry | null>(null);
  const [assignDates, setAssignDates] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);

  const undated = useMemo(() => entries.filter((e) => e.date === null).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')), [entries]);
  const active = undated.filter((e) => !e.archived);
  const archived = undated.filter((e) => e.archived);

  const sharedHandled = useRef(false);
  useEffect(() => {
    if (sharedHandled.current) return;
    const sharedTitle = searchParams.get('title');
    const sharedText = searchParams.get('text');
    const sharedUrl = searchParams.get('url');
    if (!sharedTitle && !sharedText && !sharedUrl) { sharedHandled.current = false; return; }
    sharedHandled.current = true;
    const body = [sharedText, sharedUrl ? `Link: ${sharedUrl}` : ''].filter(Boolean).join('\n\n');
    const title = (sharedTitle || (sharedText ? sharedText.split('\n')[0].slice(0, 80) : '') || (sharedUrl ? 'Shared link' : 'Shared note')).trim();
    void (async () => {
      try {
        await saveEntry(user.id, {
          date: null, title, contentText: body, contentHtml: body ? `<p>${escapeHtml(body).replace(/\n/g, '<br/>')}</p>` : '',
          categories: ['Shared'], tags: ['shared'], status: 'draft',
        });
        toast('Shared item saved to your Inbox.', 'success');
      } catch (e: any) {
        toast(e?.message ?? 'Could not save the shared item.', 'danger');
      } finally {
        const next = new URLSearchParams(searchParams); next.delete('title'); next.delete('text'); next.delete('url');
        navigate(`/inbox${next.toString() ? `?${next.toString()}` : ''}`, { replace: true });
      }
    })();
  }, [searchParams, navigate, user.id]);

  useEffect(() => {
    const id = searchParams.get('entry'); if (!id) return;
    if (editorEntry === undefined) { const found = entries.find((e) => e.id === id && !e.deletedAt); if (found) { setEditorEntry(found); setEditorKey((k) => k + 1); } }
    const next = new URLSearchParams(searchParams); next.delete('entry');
    navigate(`/inbox${next.toString() ? `?${next.toString()}` : ''}`, { replace: true });
  }, [searchParams, entries, editorEntry, navigate]);

  const assignToDate = async (entry: StoredEntry) => {
    const date = assignDates[entry.id] || todayStr();
    await saveEntry(user.id, { id: entry.id, date });
    toast(`Entry “${entry.title || 'Untitled'}” filed under ${formatMediumDate(date)}.`, 'success');
  };
  const setArchived = async (entry: StoredEntry, archivedFlag: boolean) => {
    await saveEntry(user.id, { id: entry.id, date: entry.date, archived: archivedFlag });
    toast(archivedFlag ? 'Entry archived.' : 'Entry restored to Inbox.', 'info');
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return; const id = deleteTarget.id; setDeleteTarget(null);
    await deleteEntry(user.id, id);
    if (editorEntry && editorEntry.id === id) setEditorEntry(undefined);
    toast('Entry deleted.', 'info');
  };
  const openNew = () => { setEditorEntry(null); setEditorKey((k) => k + 1); };
  const openEdit = (e: StoredEntry) => { setEditorEntry(e); setEditorKey((k) => k + 1); };

  const card = (e: StoredEntry) => (
    <div className="card" key={e.id} style={{ padding: 16 }}>
      <div className="row between top wrap" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          {e.time && <span className="pill accent">{e.time.slice(0, 5)}</span>}
          <span className="pill">{e.status === 'published' ? 'Published' : 'Draft'}</span>
          {e.privacy?.restricted && <span className="pill danger">Restricted</span>}
          {e.knowledgeStatus === 'pending' && <span className="pill warn">KB review</span>}
          {e.archived && <span className="pill">Archived</span>}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn btn-sm" onClick={() => openEdit(e)}><Pencil size={12} /> Edit</button>
          <button className="btn btn-sm" onClick={() => setShareEntry(e)}><Share2 size={12} /> Share</button>
          <button className="icon-btn" style={{ width: 28, height: 28 }} title={e.archived ? 'Restore' : 'Archive'} onClick={() => void setArchived(e, !e.archived)}>{e.archived ? <RotateCcw size={14} /> : <Archive size={14} />}</button>
          <button className="icon-btn" style={{ width: 28, height: 28, color: 'var(--muted)' }} title="Delete" onClick={() => setDeleteTarget(e)}><Trash2 size={14} /></button>
        </div>
      </div>
      <h3 style={{ fontSize: 21, marginTop: 9 }}>{e.title || 'Untitled entry'}</h3>
      <div className="serif" style={{ fontSize: 15.5, lineHeight: 1.65, marginTop: 6, maxHeight: 220, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(e.mode === 'blocks' && e.blocks?.length ? e.blocks.map((b) => `<p>${escapeHtml(blockToMarkdown(b))}</p>`).join('') : e.contentHtml || `<p>${escapeHtml(e.contentText)}</p>`) }} />
      {(e.tags?.length > 0 || e.people?.length > 0) && <div className="row wrap" style={{ gap: 5, marginTop: 10 }}>{e.tags?.map((t) => <span className="tag" key={t}>#{t}</span>)}{e.people?.map((p) => <span className="tag" key={p}>@ {p}</span>)}</div>}
      <div className="row wrap" style={{ gap: 8, marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <span className="small muted row" style={{ gap: 5 }}><CalendarDays size={13} /> File under</span>
        <input type="date" className="input input-sm" style={{ width: 150 }} value={assignDates[e.id] ?? todayStr()} onChange={(ev) => setAssignDates((d) => ({ ...d, [e.id]: ev.target.value }))} aria-label="Assign date" />
        <button className="btn btn-sm btn-primary" onClick={() => void assignToDate(e)}><Check size={12} /> Move to diary</button>
        <span className="tiny faint" style={{ marginLeft: 'auto' }}>{e.wordCount} words · updated {new Date(e.updatedAt).toLocaleString()}</span>
      </div>
    </div>
  );

  return (
    <div style={{ maxWidth: 920 }}>
      <div className="page-header">
        <div>
          <div className="eyebrow">Journal</div>
          <h1 className="page-title">Entry Inbox</h1>
          <div className="page-sub">Undated captures — thoughts, ideas, meeting notes and quick jottings waiting to be filed on a diary page. Nothing is lost; everything can be dated, edited, shared or archived.</div>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={openNew}><Plus size={15} /> New inbox entry</button></div>
      </div>

      <div className="stack">
        {editorEntry !== undefined && (
          <EntryEditor key={editorKey} entry={editorEntry} date={null} focusTitle={editorEntry === null}
            onCreated={() => toast('Entry saved to Inbox.', 'success')} onDeleted={() => setEditorEntry(undefined)} onClose={() => setEditorEntry(undefined)} />
        )}
        {active.length === 0 && editorEntry === undefined && (
          <EmptyState icon={<Inbox size={28} />} title="Your Inbox is empty" action={<button className="btn btn-primary" onClick={openNew}><Plus size={14} /> Capture a thought</button>}>
            Use the Inbox for anything you want to write down quickly without choosing a date. Later, file it under a diary page so it joins that day’s story.
          </EmptyState>
        )}
        {active.map(card)}
        {archived.length > 0 && (
          <div>
            <button className="btn btn-sm" onClick={() => setShowArchived((v) => !v)}><Archive size={13} /> {showArchived ? 'Hide' : 'Show'} archived ({archived.length})</button>
            {showArchived && <div className="stack" style={{ marginTop: 12 }}>{archived.map(card)}</div>}
          </div>
        )}
      </div>

      {shareEntry && <ShareDialog resourceType="entry" resourceId={shareEntry.id} resourceTitle={shareEntry.title || 'Untitled entry'} onClose={() => setShareEntry(null)} />}
      {deleteTarget && <ConfirmDialog title="Delete this entry?" message={`“${deleteTarget.title || 'Untitled entry'}” will be permanently removed from your Inbox and from the server on next sync.`} confirmLabel="Delete entry" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}
