import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AttachmentRef, DiaryBlock, DiaryEntry, PrivacyFlags } from '@ded/shared';
import { DEFAULT_PRIVACY, isKbEligible } from '@ded/shared';
import { Save, X, Trash2, History, Paperclip, FileText, CheckCircle2, BookOpen, Clock, Link as LinkIcon, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { db, nowIso, type StoredEntry, type StoredEntryVersion } from '../lib/db';
import { saveEntry, deleteEntry, snapshotEntryVersion, restoreEntryVersion } from '../features/diary/model';
import { storeAndUploadFile } from '../lib/records';
import { newId, stripHtml, wordCount } from '../lib/ids';
import { blankToNull, formatDateTime, nowTimeStr } from '../lib/dates';
import { RichTextEditor } from './RichTextEditor';
import { BlockEditor } from './BlockEditor';
import { Modal, PrivacyControls, TagInput, ConfirmDialog, toast } from './ui';

interface Draft {
  title: string; time: string; contentHtml: string; contentText: string; mode: 'rich' | 'blocks'; blocks: DiaryBlock[];
  categories: string[]; tags: string[]; people: string[]; status: 'draft' | 'published'; archived: boolean;
  privacy: PrivacyFlags; knowledgeStatus: DiaryEntry['knowledgeStatus']; attachments: AttachmentRef[];
  linkedTaskIds: string[]; linkedCommitmentIds: string[]; linkedGoalIds: string[];
}

function draftFromEntry(entry: StoredEntry | null | undefined, defaultPrivacy?: PrivacyFlags): Draft {
  if (entry) {
    return {
      title: entry.title, time: entry.time ?? '', contentHtml: entry.contentHtml, contentText: entry.contentText, mode: entry.mode, blocks: entry.blocks ?? [],
      categories: entry.categories ?? [], tags: entry.tags ?? [], people: entry.people ?? [], status: entry.status, archived: entry.archived,
      privacy: { ...DEFAULT_PRIVACY, ...(entry.privacy ?? {}) }, knowledgeStatus: entry.knowledgeStatus,
      attachments: entry.attachments ?? [], linkedTaskIds: entry.linkedTaskIds ?? [], linkedCommitmentIds: entry.linkedCommitmentIds ?? [], linkedGoalIds: entry.linkedGoalIds ?? [],
    };
  }
  return {
    title: '', time: nowTimeStr(), contentHtml: '', contentText: '', mode: 'rich', blocks: [], categories: [], tags: [], people: [],
    status: 'draft', archived: false, privacy: { ...DEFAULT_PRIVACY, ...(defaultPrivacy ?? {}) }, knowledgeStatus: 'none', attachments: [],
    linkedTaskIds: [], linkedCommitmentIds: [], linkedGoalIds: [],
  };
}

interface Props {
  entry?: StoredEntry | null;
  date: string | null;
  defaultPrivacy?: PrivacyFlags;
  focusTitle?: boolean;
  onClose: () => void;
  onCreated?: (entry: StoredEntry) => void;
  onDeleted?: (id: string) => void;
}

export function EntryEditor({ entry, date, defaultPrivacy, focusTitle, onClose, onCreated, onDeleted }: Props) {
  const user = useAuthStore((s) => s.user);
  const mode = useAuthStore((s) => s.mode);
  const entryVersions = useDataStore((s) => s.entry_versions);
  const tasks = useDataStore((s) => s.tasks);
  const commitments = useDataStore((s) => s.commitments);
  const goals = useDataStore((s) => s.goals);
  const [draft, setDraft] = useState<Draft>(() => draftFromEntry(entry, defaultPrivacy));
  const draftRef = useRef(draft);
  const dateRef = useRef(date);
  const idRef = useRef<string | null>(entry?.id ?? null);
  const createdRef = useRef<boolean>(Boolean(entry));
  const seqRef = useRef(0);
  const savedSeqRef = useRef(0);
  const dirtyRef = useRef(false);
  const deletedRef = useRef(false);
  const aliveRef = useRef(true);
  const lastSavedRef = useRef<StoredEntry | null>(null);
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingSavesRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCreatedRef = useRef(onCreated);
  const [savedAt, setSavedAt] = useState<string | null>(entry?.updatedAt ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => { onCreatedRef.current = onCreated; }, [onCreated]);

  useEffect(() => {
    if (focusTitle) setTimeout(() => titleRef.current?.focus(), 60);
  }, [focusTitle]);

  const update = useCallback((patch: Partial<Draft>) => {
    seqRef.current += 1; dirtyRef.current = true;
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      draftRef.current = next;
      return next;
    });
  }, []);

  const persist = useCallback((opts: { manual?: boolean } = {}): Promise<StoredEntry | null> => {
    const run = async (): Promise<StoredEntry | null> => {
      if (deletedRef.current) return null;
      const uid = useAuthStore.getState().user?.id;
      if (!uid) return null;
      const d = draftRef.current;
      const seq = seqRef.current;
      if (!idRef.current && !d.title.trim() && !d.contentText.trim() && !d.blocks.some((b) => (b.text ?? '').trim() || (b.items ?? []).some((i) => i.text.trim()))) {
        if (opts.manual) toast('Nothing to save yet — add a title or some content.', 'info');
        return null;
      }
      if (idRef.current && seq === savedSeqRef.current && !opts.manual) return lastSavedRef.current;
      pendingSavesRef.current += 1;
      if (aliveRef.current) { setSaving(true); setError(null); }
      try {
        const saved = await saveEntry(uid, {
          id: idRef.current ?? undefined, date: dateRef.current,
          title: d.title, time: blankToNull(d.time), contentHtml: d.contentHtml, contentText: d.contentText || stripHtml(d.contentHtml),
          mode: d.mode, blocks: d.blocks, categories: d.categories, tags: d.tags, people: d.people, status: d.status, archived: d.archived,
          privacy: d.privacy, knowledgeStatus: d.knowledgeStatus, attachments: d.attachments,
          linkedTaskIds: d.linkedTaskIds, linkedCommitmentIds: d.linkedCommitmentIds, linkedGoalIds: d.linkedGoalIds,
        });
        idRef.current = saved.id;
        lastSavedRef.current = saved;
        savedSeqRef.current = seq;
        dirtyRef.current = seqRef.current !== seq;
        if (!createdRef.current) { createdRef.current = true; if (aliveRef.current) onCreatedRef.current?.(saved); }
        if (aliveRef.current) setSavedAt(saved.updatedAt);
        return saved;
      } catch (err: any) {
        if (aliveRef.current) setError(err?.message ?? 'Could not save entry');
        return null;
      } finally {
        pendingSavesRef.current -= 1;
        if (aliveRef.current && pendingSavesRef.current === 0) setSaving(false);
      }
    };
    const task = saveQueueRef.current.then(run, run);
    saveQueueRef.current = task.catch(() => undefined);
    return task;
  }, []);

  const flushOnLeave = useCallback(async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (dirtyRef.current) await persist();
    if (deletedRef.current) return;
    const uid = useAuthStore.getState().user?.id;
    const id = idRef.current;
    if (uid && id) {
      const row = await db.entries.get(id) as StoredEntry | undefined;
      if (row && row.ownerId === uid && !row.deletedAt) await snapshotEntryVersion(uid, row, 'autosave').catch(() => {});
    }
  }, [persist]);

  useEffect(() => {
    if (!dirtyRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void persist();
    }, 900);
    return () => {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [draft, persist]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      if (dirtyRef.current && !deletedRef.current) void flushOnLeave();
    };
  }, [flushOnLeave]);

  const close = async () => { await flushOnLeave(); onClose(); };

  const saveVersionNow = async () => {
    await persist();
    const uid = useAuthStore.getState().user?.id; const id = idRef.current;
    if (!uid || !id) return;
    const row = await db.entries.get(id) as StoredEntry | undefined;
    if (row) { const v = await snapshotEntryVersion(uid, row, 'manual'); if (v) toast(`Version ${v.versionNumber} saved.`, 'success'); }
  };

  const trash = async () => {
    const uid = useAuthStore.getState().user?.id; const id = idRef.current;
    deletedRef.current = true;
    dirtyRef.current = false;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (!uid || !id) { onClose(); return; }
    await saveQueueRef.current.catch(() => undefined);
    await deleteEntry(uid, id);
    toast('Entry moved to trash.', 'info');
    onDeleted?.(id); setConfirmDelete(false); onClose();
  };

  const versions: StoredEntryVersion[] = useMemo(
    () => entryVersions.filter((v) => v.entryId === (idRef.current ?? entry?.id)).sort((a, b) => b.versionNumber - a.versionNumber),
    [entryVersions, entry?.id]
  );

  const addAttachment = async (file: File) => {
    if (!user) return;
    if (file.size > 40 * 1024 * 1024) { toast('Attachment is larger than 40 MB.', 'error'); return; }
    setUploading(true);
    try {
      const stored = await storeAndUploadFile(user.id, file, file.name, file.type || 'application/octet-stream', mode);
      update({ attachments: [...draftRef.current.attachments, stored] });
      toast('Attachment added.', 'success');
    } catch (err: any) { toast(err?.message ?? 'Attachment failed', 'error'); }
    finally { setUploading(false); }
  };

  const createTaskFromEntry = async () => {
    const uid = useAuthStore.getState().user?.id; if (!uid) return;
    await persist();
    const d = draftRef.current;
    const now = nowIso();
    const title = d.title.trim() || d.contentText.trim().split(/\n/)[0]?.slice(0, 90) || 'Follow up from entry';
    const { saveRecord } = await import('../lib/records');
    const taskId = newId('tsk');
    await saveRecord('tasks', {
      id: taskId, createdAt: now, updatedAt: now, deletedAt: null,
      title, description: d.contentText.slice(0, 400), dueDate: date, dueTime: null, priority: 'medium', status: 'not_started',
      category: 'General', tags: d.tags.slice(0, 5), subtasks: [], attachments: [], entryId: idRef.current, goalId: d.linkedGoalIds[0] ?? null,
      recurrence: null, completedAt: null, history: [{ at: now, action: 'created', detail: 'Created from entry' }],
    } as any, uid);
    update({ linkedTaskIds: [...d.linkedTaskIds, taskId] });
    toast('Task created and linked to this entry.', 'success');
  };

  const canPropose = isKbEligible(draft.privacy);
  const wordTotal = wordCount(draft.contentText || stripHtml(draft.contentHtml));

  return (
    <div className={`entry-editor ${focusTitle ? 'focused' : ''}`}>
      <div className="row wrap between">
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="pill accent"><Clock size={11} /> {draft.time ? draft.time.slice(0, 5) : 'Entry'}</span>
          <div className="segmented" role="group" aria-label="Editor mode">
            <button type="button" className={draft.mode === 'rich' ? 'active' : ''} onClick={() => update({ mode: 'rich' })}>Rich text</button>
            <button type="button" className={draft.mode === 'blocks' ? 'active' : ''} onClick={() => update({ mode: 'blocks' })}>Blocks</button>
          </div>
          <select className="select input-sm" style={{ width: 'auto' }} value={draft.status} onChange={(e) => update({ status: e.target.value as Draft['status'] })} aria-label="Entry status">
            <option value="draft">Draft</option><option value="published">Published</option>
          </select>
          {draft.status === 'published' && <span className="pill success"><CheckCircle2 size={11} /> Published</span>}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <span className="tiny muted">{saving ? 'Saving…' : dirtyRef.current ? 'Unsaved changes' : savedAt ? `Saved ${formatDateTime(savedAt)}` : ''}</span>
          <button type="button" className="icon-btn" title="Close editor" onClick={() => void close()}><X size={17} /></button>
        </div>
      </div>

      {error && <div className="auth-error" style={{ marginBottom: 0 }}>{error}</div>}

      <input ref={titleRef} className="input" style={{ fontSize: 17, fontFamily: 'var(--font-serif)', fontWeight: 600 }} placeholder="Entry title" value={draft.title} onChange={(e) => update({ title: e.target.value })} />
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="row small muted" style={{ gap: 6 }}>
          <Clock size={13} /> Time
          <input className="input input-sm" style={{ width: 94 }} type="time" value={draft.time} onChange={(e) => update({ time: e.target.value })} />
        </label>
        <span className="tiny muted">{wordTotal} words</span>
      </div>

      {draft.mode === 'rich' ? (
        <RichTextEditor value={draft.contentHtml} onChange={(html, text) => update({ contentHtml: html, contentText: text })} placeholder="Write your entry…" minHeight={170} onUploadingChange={setUploading} />
      ) : (
        <BlockEditor value={draft.blocks} onChange={(blocks) => update({ blocks })} onUploadingChange={setUploading} />
      )}

      <div className="grid grid-2">
        <div className="field"><label>Categories</label><TagInput value={draft.categories} onChange={(categories) => update({ categories })} placeholder="Work, Personal…" /></div>
        <div className="field"><label>Tags</label><TagInput value={draft.tags} onChange={(tags) => update({ tags })} placeholder="#idea, #decision…" /></div>
      </div>
      <div className="field"><label>People</label><TagInput value={draft.people} onChange={(people) => update({ people })} placeholder="People mentioned" /></div>

      <div className="row wrap between">
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}><Paperclip size={13} /> {uploading ? 'Uploading…' : 'Attach file'}</button>
          <input ref={fileInputRef} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addAttachment(f); }} />
          <button type="button" className="btn btn-sm" onClick={() => void createTaskFromEntry()}><CheckCircle2 size={13} /> Task from entry</button>
          <button type="button" className={`btn btn-sm ${showPrivacy ? 'active' : ''}`} onClick={() => setShowPrivacy((v) => !v)}><BookOpen size={13} /> Privacy & AI {showPrivacy ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
          <button type="button" className="btn btn-sm" onClick={() => setShowLinks((v) => !v)}><LinkIcon size={13} /> Links ({draft.linkedTaskIds.length + draft.linkedCommitmentIds.length + draft.linkedGoalIds.length})</button>
        </div>
        <label className="check"><input type="checkbox" checked={draft.archived} onChange={(e) => update({ archived: e.target.checked })} /> Archived</label>
      </div>

      {draft.attachments.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {draft.attachments.map((a) => (
            <span className="tag" key={a.id}><FileText size={12} /> {a.name} <button type="button" className="link-btn" style={{ color: 'inherit', display: 'inline-flex' }} onClick={() => update({ attachments: draft.attachments.filter((x) => x.id !== a.id) })} aria-label={`Remove ${a.name}`}><X size={11} /></button></span>
          ))}
        </div>
      )}

      {showLinks && (
        <div className="card flat stack-sm" style={{ background: 'var(--panel-2)' }}>
          <div className="field">
            <label>Link goals</label>
            <div className="row wrap" style={{ gap: 5 }}>
              {goals.filter((g) => g.status === 'active').map((g) => (
                <label className="check" key={g.id}><input type="checkbox" checked={draft.linkedGoalIds.includes(g.id)} onChange={(e) => update({ linkedGoalIds: e.target.checked ? [...draft.linkedGoalIds, g.id] : draft.linkedGoalIds.filter((x) => x !== g.id) })} /> {g.title}</label>
              ))}
              {goals.length === 0 && <span className="small muted">No goals yet.</span>}
            </div>
          </div>
          <div className="field">
            <label>Linked tasks</label>
            {draft.linkedTaskIds.length ? (
              <div className="row wrap" style={{ gap: 5 }}>{draft.linkedTaskIds.map((id) => <span className="tag" key={id}>{tasks.find((t) => t.id === id)?.title ?? 'Task'}<button type="button" className="link-btn" style={{ color: 'inherit', display: 'inline-flex' }} onClick={() => update({ linkedTaskIds: draft.linkedTaskIds.filter((x) => x !== id) })}><X size={11} /></button></span>)}</div>
            ) : <span className="small muted">No linked tasks. Use “Task from entry” to create one.</span>}
          </div>
          <div className="field">
            <label>Linked commitments</label>
            {draft.linkedCommitmentIds.length ? (
              <div className="row wrap" style={{ gap: 5 }}>{draft.linkedCommitmentIds.map((id) => <span className="tag" key={id}>{commitments.find((c) => c.id === id)?.description ?? 'Commitment'}<button type="button" className="link-btn" style={{ color: 'inherit', display: 'inline-flex' }} onClick={() => update({ linkedCommitmentIds: draft.linkedCommitmentIds.filter((x) => x !== id) })}><X size={11} /></button></span>)}</div>
            ) : (
              <select className="select input-sm" value="" onChange={(e) => { if (e.target.value) update({ linkedCommitmentIds: [...draft.linkedCommitmentIds, e.target.value] }); }}>
                <option value="">Link a commitment…</option>
                {commitments.filter((c) => c.status === 'open' && !draft.linkedCommitmentIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.person ? c.person + ': ' : ''}{c.description}</option>)}
              </select>
            )}
          </div>
        </div>
      )}

      {showPrivacy && (
        <div className="card flat stack-sm" style={{ background: 'var(--panel-2)' }}>
          <PrivacyControls value={draft.privacy} onChange={(privacy) => update({ privacy })} />
          <hr className="divider" style={{ margin: '6px 0' }} />
          <div className="row wrap between">
            <div>
              <div className="small" style={{ fontWeight: 500 }}>Knowledgebase review</div>
              <div className="hint">
                {draft.knowledgeStatus === 'pending' && 'Waiting for your review in the Knowledgebase review queue.'}
                {draft.knowledgeStatus === 'approved' && 'Approved and added to your Knowledgebase.'}
                {draft.knowledgeStatus === 'rejected' && 'Not added to the Knowledgebase.'}
                {draft.knowledgeStatus === 'none' && (canPropose ? 'Propose this entry for the Knowledgebase review queue.' : 'Enable “Knowledgebase-eligible” above to propose this entry.')}
              </div>
            </div>
            {draft.knowledgeStatus === 'none' && (
              <button type="button" className="btn btn-sm" disabled={!canPropose} onClick={() => update({ knowledgeStatus: 'pending' })}>Propose to Knowledgebase</button>
            )}
            {(draft.knowledgeStatus === 'pending' || draft.knowledgeStatus === 'approved' || draft.knowledgeStatus === 'rejected') && (
              <button type="button" className="btn btn-sm" onClick={() => update({ knowledgeStatus: 'none' })}>Reset</button>
            )}
          </div>
        </div>
      )}

      <div className="row wrap between" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn btn-primary" onClick={() => void persist({ manual: true })} disabled={saving}><Save size={14} /> Save entry</button>
          <button type="button" className="btn" onClick={() => void saveVersionNow()}><History size={14} /> Save version</button>
          <button type="button" className="btn" onClick={() => setShowHistory(true)}>History{versions.length ? ` (${versions.length})` : ''}</button>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</button>
          <button type="button" className="btn" onClick={() => void close()}>Close</button>
        </div>
      </div>

      {showHistory && (
        <Modal title="Entry history" onClose={() => setShowHistory(false)} wide>
          {versions.length === 0 ? <div className="muted small">No saved versions yet. Versions are created when you click “Save version”, close the editor, or restore an older version.</div> : (
            <div className="stack-sm" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
              {versions.map((v) => (
                <div className="version-row" key={v.id}>
                  <div className="grow">
                    <div><strong>v{v.versionNumber}</strong> · {v.title || 'Untitled'} <span className="pill" style={{ marginLeft: 6 }}>{v.source}</span></div>
                    <div className="hint">{formatDateTime(v.createdAt)} · {wordCount(v.contentText)} words</div>
                    <div className="small muted truncate" style={{ marginTop: 3 }}>{stripHtml(v.contentHtml).slice(0, 140) || (v.blocks ?? []).map((b) => b.text).filter(Boolean).join(' ').slice(0, 140) || '—'}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={async () => {
                    const uid = useAuthStore.getState().user?.id; if (!uid) return;
                    const restored = await restoreEntryVersion(uid, v);
                    if (restored) {
                      const next = draftFromEntry(restored as StoredEntry);
                      seqRef.current += 1; savedSeqRef.current = seqRef.current; lastSavedRef.current = restored;
                      draftRef.current = next; dirtyRef.current = false; setDraft(next); setError(null); setSavedAt(restored.updatedAt);
                      setShowHistory(false); toast(`Restored version ${v.versionNumber}.`, 'success');
                    }
                  }}>Restore</button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
      {confirmDelete && (
        <ConfirmDialog title="Delete this entry?" message="The entry will be removed from your diary and Inbox and deleted from the server on the next sync (a conflict copy is kept if the same entry was changed elsewhere)." confirmLabel="Delete entry" danger busy={false} onCancel={() => setConfirmDelete(false)} onConfirm={() => void trash()} />
      )}
    </div>
  );
}
