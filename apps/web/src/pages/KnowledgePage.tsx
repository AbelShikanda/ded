import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Lightbulb, FileUp, Search, Pencil, Trash2, CheckCircle2, XCircle, Share2, Loader2, RefreshCw, Eye, Upload, ShieldCheck, FileText, Clock, AlertTriangle } from 'lucide-react';
import { DEFAULT_PRIVACY, type KnowledgeDocument, type KnowledgeItem, type KnowledgeItemType, type PrivacyFlags, type ShareableResourceType } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { api, ApiError } from '../api/client';
import { saveRecord } from '../lib/records';
import { newId } from '../lib/ids';
import { nowIso, db, type StoredKnowledgeItem, type StoredKnowledgeDocument, type StoredEntry } from '../lib/db';
import { saveEntry } from '../features/diary/model';
import { approveKnowledgeEntry, entryTextForKnowledge, mergeKnowledgeDocument } from '../features/knowledge/model';
import { emitDataChange } from '../lib/events';
import { Modal, ConfirmDialog, EmptyState, TagInput, PrivacyControls, toast, Markdown } from '../components/ui';
import { ShareDialog } from '../components/ShareDialog';
import { titleCase, formatBytes, humanize } from '../lib/format';

const ITEM_TYPES: KnowledgeItemType[] = ['personal_profile', 'professional_profile', 'product', 'service', 'idea', 'reference', 'note'];
const TYPE_PLURAL: Record<KnowledgeItemType, string> = { personal_profile: 'Personal profiles', professional_profile: 'Professional profiles', product: 'Products', service: 'Services', idea: 'Ideas', reference: 'References', note: 'Notes' };

function ItemModal({ item, onClose }: { item: StoredKnowledgeItem | null; onClose: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const [type, setType] = useState<KnowledgeItemType>(item?.type ?? 'note');
  const [title, setTitle] = useState(item?.title ?? '');
  const [category, setCategory] = useState(item?.category ?? 'General');
  const [content, setContent] = useState(item?.content ?? '');
  const [tags, setTags] = useState<string[]>(item?.tags ?? []);
  const [privacy, setPrivacy] = useState<PrivacyFlags>({ ...DEFAULT_PRIVACY, ...(item?.privacy ?? {}) });
  const [status, setStatus] = useState<'approved' | 'draft'>(item?.status ?? 'approved');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!title.trim()) { toast('Give the knowledge item a title.', 'warning'); return; }
    setSaving(true);
    try {
      const now = nowIso();
      if (item) {
        await saveRecord('knowledge_items', { ...item, type, title: title.trim(), category: category.trim() || 'General', content, tags, privacy, status, updatedAt: now } as any, user.id);
        toast('Knowledge item saved.', 'success');
      } else {
        const next: KnowledgeItem = { id: newId('kni'), createdAt: now, updatedAt: now, deletedAt: null, type, title: title.trim(), content, tags, category: category.trim() || 'General', sourceEntryId: null, status, privacy, metadata: {} };
        await saveRecord('knowledge_items', next as any, user.id);
        toast('Knowledge item added.', 'success');
      }
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save item.', 'danger'); } finally { setSaving(false); }
  };

  return (
    <Modal wide title={item ? 'Edit knowledge item' : 'New knowledge item'} onClose={onClose} footer={<><button className="btn" onClick={onClose} disabled={saving}>Cancel</button><button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : item ? 'Save changes' : 'Add item'}</button></>}>
      <div className="form-grid">
        <div className="field"><label htmlFor="ki-type">Type</label><select id="ki-type" className="input" value={type} onChange={(e) => setType(e.target.value as KnowledgeItemType)}>{ITEM_TYPES.map((t) => <option key={t} value={t}>{TYPE_PLURAL[t].replace(/s$/, '').replace(/ies$/, 'y')}</option>)}</select></div>
        <div className="field"><label htmlFor="ki-status">Status</label><select id="ki-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as 'approved' | 'draft')}><option value="approved">Approved — available to AI if allowed</option><option value="draft">Draft — not used by AI yet</option></select></div>
        <div className="field span-2"><label htmlFor="ki-title">Title</label><input id="ki-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Company boilerplate, Bio, Product X specs, Pricing policy" autoFocus /></div>
        <div className="field span-2"><label htmlFor="ki-cat">Category</label><input id="ki-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)} list="ki-categories" /><datalist id="ki-categories">{['General', 'Profile', 'Products', 'Services', 'Ideas', 'References', 'Playbooks', 'Policies'].map((c) => <option key={c} value={c} />)}</datalist></div>
        <div className="field span-2"><label htmlFor="ki-content">Content</label><textarea id="ki-content" className="input" rows={10} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write the knowledge you want your future self and authorized AI to be able to use. Markdown or plain text." /></div>
        <div className="field span-2"><label>Tags</label><TagInput value={tags} onChange={setTags} /></div>
        <div className="field span-2"><label>Privacy & AI access</label><PrivacyControls value={privacy} onChange={setPrivacy} /><div className="hint" style={{ marginTop: 6 }}>Knowledge items are only usable by AI and the Knowledgebase when <b>approved</b> and <b>AI-accessible</b>. Leave <b>restricted</b> on for sensitive reference material you keep for yourself.</div></div>
      </div>
    </Modal>
  );
}

export function KnowledgePage() {
  const user = useAuthStore((s) => s.user)!;
  const mode = useAuthStore((s) => s.mode);
  const store = useDataStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const mine = <T extends { ownerId: string; deletedAt?: string | null }>(rows: T[]) => rows.filter((r) => r.ownerId === user.id && !r.deletedAt);
  const items = useMemo(() => mine(store.knowledge_items) as StoredKnowledgeItem[], [store.knowledge_items, user.id]);
  const docs = useMemo(() => mine(store.knowledge_documents) as StoredKnowledgeDocument[], [store.knowledge_documents, user.id]);
  const entries = useMemo(() => mine(store.entries) as StoredEntry[], [store.entries, user.id]);
  const pendingEntries = useMemo(() => entries.filter((e) => e.knowledgeStatus === 'pending'), [entries]);

  const [tab, setTab] = useState<'items' | 'review' | 'documents'>('items');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | KnowledgeItemType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'draft'>('all');
  const [editing, setEditing] = useState<StoredKnowledgeItem | null | undefined>(undefined);
  const [deleteItem, setDeleteItem] = useState<StoredKnowledgeItem | null>(null);
  const [approvingEntry, setApprovingEntry] = useState<Record<string, boolean>>({});
  const approvingEntryRef = useRef<Record<string, boolean>>({});
  const [deleteDoc, setDeleteDoc] = useState<StoredKnowledgeDocument | null>(null);
  const [rejectEntry, setRejectEntry] = useState<StoredEntry | null>(null);
  const [sharing, setSharing] = useState<{ type: ShareableResourceType; id: string; title: string } | null>(null);
  const [viewingDoc, setViewingDoc] = useState<{ doc: StoredKnowledgeDocument; chunks: { chunk_index: number; content: string }[]; text: string } | null>(null);
  const [loadingDoc, setLoadingDoc] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [upTitle, setUpTitle] = useState(''); const [upCategory, setUpCategory] = useState('General'); const [upTags, setUpTags] = useState<string[]>([]); const [upPrivacy, setUpPrivacy] = useState<PrivacyFlags>({ ...DEFAULT_PRIVACY, kbEligible: true });

  const refreshDocs = useCallback(async () => {
    if (mode !== 'server') return;
    setRefreshing(true);
    try {
      const { documents } = await api.knowledge.listDocuments();
      for (const d of documents) {
        const existing = await db.knowledge_documents.get(d.id) as StoredKnowledgeDocument | undefined;
        await db.knowledge_documents.put(mergeKnowledgeDocument(existing, d as any, user.id));
      }
      const remoteIds = new Set(documents.map((d) => d.id));
      for (const local of docs) if (!remoteIds.has(local.id) && !local.deletedAt) await db.knowledge_documents.delete(local.id);
      emitDataChange(user.id, ['knowledge_documents']);
    } catch { /* offline or local cache — keep what we have */ } finally { setRefreshing(false); }
  }, [mode, user.id, docs]);
  useEffect(() => {
    if (mode !== 'server') return;
    void (async () => {
      try {
        const { documents } = await api.knowledge.listDocuments();
        for (const d of documents) {
          const existing = await db.knowledge_documents.get(d.id) as StoredKnowledgeDocument | undefined;
          await db.knowledge_documents.put(mergeKnowledgeDocument(existing, d as any, user.id));
        }
        emitDataChange(user.id, ['knowledge_documents']);
      } catch { /* ignore */ }
    })();
  }, [mode, user.id]);

  useEffect(() => {
    const itemId = searchParams.get('item'); const docId = searchParams.get('document');
    if (itemId) { const it = items.find((x) => x.id === itemId); if (it) setEditing(it); }
    if (docId) { const d = docs.find((x) => x.id === docId); if (d) void openDoc(d); }
    if (itemId || docId) { const next = new URLSearchParams(searchParams); next.delete('item'); next.delete('document'); setSearchParams(next, { replace: true }); }
  }, [searchParams, setSearchParams, items, docs]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((k) => (typeFilter === 'all' || k.type === typeFilter) && (statusFilter === 'all' || k.status === statusFilter) && (!q || `${k.title} ${k.content} ${k.category} ${(k.tags ?? []).join(' ')}`.toLowerCase().includes(q))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [items, search, typeFilter, statusFilter]);
  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => !q || `${d.title} ${d.filename} ${d.category} ${(d.tags ?? []).join(' ')} ${d.extractedText?.slice(0, 20000) ?? ''}`.toLowerCase().includes(q)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [docs, search]);

  const approveEntry = async (e: StoredEntry) => {
    if (approvingEntryRef.current[e.id]) return;
    approvingEntryRef.current[e.id] = true;
    setApprovingEntry((a) => ({ ...a, [e.id]: true }));
    try {
      const { created } = await approveKnowledgeEntry(user.id, e);
      toast(created ? 'Entry approved and added to the Knowledgebase.' : 'Entry was already in the Knowledgebase.', 'success');
    } catch (err: any) {
      toast(err?.message ?? 'Could not approve entry.', 'danger');
    } finally {
      delete approvingEntryRef.current[e.id];
      setApprovingEntry((a) => { const next = { ...a }; delete next[e.id]; return next; });
    }
  };
  const confirmRejectEntry = async () => { const e = rejectEntry; setRejectEntry(null); if (!e) return; await saveEntry(user.id, { id: e.id, date: e.date, knowledgeStatus: 'rejected' }); toast('Entry rejected — not added to Knowledgebase.', 'info'); };
  const setItemStatus = async (k: StoredKnowledgeItem, status: 'approved' | 'draft') => { await saveRecord('knowledge_items', { ...k, status, privacy: status === 'approved' ? { ...k.privacy } : { ...k.privacy } } as any, user.id); toast(status === 'approved' ? 'Knowledge item approved.' : 'Moved back to draft.', 'success'); };
  const confirmDeleteItem = async () => { const k = deleteItem; setDeleteItem(null); if (!k) return; await saveRecord('knowledge_items', { ...k, deletedAt: nowIso() } as any, user.id); toast('Knowledge item deleted.', 'info'); };

  const onPickFile = (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    if (mode !== 'server') { toast('Document processing needs the connected server. In local mode, add a knowledge item instead.', 'warning'); if (fileRef.current) fileRef.current.value = ''; return; }
    setPendingFile(f); setUpTitle(f.name.replace(/\.[^.]+$/, '')); setUpCategory('General'); setUpTags([]); setUpPrivacy({ ...DEFAULT_PRIVACY, kbEligible: true });
  };
  const uploadDoc = async () => {
    if (!pendingFile) return;
    setUploading(true);
    try {
      const res = await api.knowledge.uploadDocument(pendingFile, { title: upTitle.trim() || pendingFile.name, category: upCategory.trim() || 'General', tags: upTags, privacy: upPrivacy });
      const existing = await db.knowledge_documents.get(res.document.id) as StoredKnowledgeDocument | undefined;
      await db.knowledge_documents.put(mergeKnowledgeDocument(existing, res.document as any, user.id, res.version));
      emitDataChange(user.id, ['knowledge_documents']);
      toast('Document uploaded and processed.', 'success'); setPendingFile(null);
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Upload failed.', 'danger'); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const reprocessDoc = async (d: StoredKnowledgeDocument) => {
    setLoadingDoc(d.id);
    try {
      const result = await api.knowledge.reprocessDocument(d.id);
      const detail = await api.knowledge.getDocument(d.id);
      const existing = await db.knowledge_documents.get(d.id) as StoredKnowledgeDocument | undefined;
      await db.knowledge_documents.put(mergeKnowledgeDocument(existing, detail.document as any, user.id));
      emitDataChange(user.id, ['knowledge_documents']);
      toast(result.processingStatus === 'ready' ? 'Document reprocessed.' : 'Reprocessing failed — see document details.', result.processingStatus === 'ready' ? 'success' : 'warning');
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not reprocess document.', 'danger'); } finally { setLoadingDoc(null); }
  };
  const openDoc = async (d: StoredKnowledgeDocument) => {
    if (mode !== 'server') { setViewingDoc({ doc: d, chunks: [], text: d.extractedText || '' }); return; }
    setLoadingDoc(d.id);
    try { const res = await api.knowledge.getDocument(d.id); setViewingDoc({ doc: { ...(res.document as any), ownerId: user.id, serverVersion: 0 }, chunks: res.chunks, text: res.document.extractedText || '' }); }
    catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not load document.', 'danger'); } finally { setLoadingDoc(null); }
  };
  const confirmDeleteDoc = async () => {
    const d = deleteDoc; setDeleteDoc(null); if (!d) return;
    if (mode === 'server') { try { await api.knowledge.deleteDocument(d.id); } catch (e: any) { if (!(e instanceof ApiError && e.status === 404)) { toast(e instanceof ApiError ? e.message : 'Could not delete document.', 'danger'); return; } } }
    await db.knowledge_documents.delete(d.id); emitDataChange(user.id, ['knowledge_documents']); toast('Document deleted.', 'info');
  };
  const statusPill = (d: StoredKnowledgeDocument) => d.processingStatus === 'ready' ? <span className="pill accent"><CheckCircle2 size={10} /> Ready</span> : d.processingStatus === 'failed' ? <span className="pill danger"><AlertTriangle size={10} /> Failed</span> : d.processingStatus === 'processing' ? <span className="pill warn"><Loader2 size={10} className="spin" /> Processing</span> : <span className="pill warn"><Clock size={10} /> Pending</span>;
  const knowledgePreview = (e: StoredEntry) => {
    const text = entryTextForKnowledge(e);
    return text.length > 260 ? `${text.slice(0, 260)}…` : text;
  };

  const tabBtn = (key: typeof tab, label: string, icon: JSX.Element, count?: number) => <button className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>{icon} {label}{count !== undefined && <span className="pill" style={{ marginLeft: 4 }}>{count}</span>}</button>;

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Second brain</div>
          <h1 className="page-title">Knowledgebase</h1>
          <div className="page-sub">Your curated facts, profiles, products, ideas and reference documents. Nothing enters automatically — entries you propose go to a review queue, and only approved, AI-accessible knowledge is ever used by the assistant.</div>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} /> New knowledge item</button>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 14 }}>
        {tabBtn('items', 'Knowledge items', <Lightbulb size={14} />, items.length)}
        {tabBtn('review', 'Review queue', <ShieldCheck size={14} />, pendingEntries.length + items.filter((k) => k.status === 'draft').length)}
        {tabBtn('documents', 'Documents', <FileUp size={14} />, docs.length)}
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 12 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="searchbox grow" style={{ minWidth: 220 }}><Search size={15} /><input className="input" placeholder={tab === 'documents' ? 'Search documents, filenames, extracted text…' : 'Search knowledge items…'} value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search knowledgebase" /></div>
          {tab === 'items' && <>
            <select className="input" style={{ width: 200 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} aria-label="Type filter"><option value="all">All types</option>{ITEM_TYPES.map((t) => <option key={t} value={t}>{TYPE_PLURAL[t].replace(/s$/, '').replace(/ies$/, 'y')}</option>)}</select>
            <select className="input" style={{ width: 150 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} aria-label="Status filter"><option value="all">All statuses</option><option value="approved">Approved</option><option value="draft">Draft</option></select>
          </>}
          {tab === 'documents' && <button className="btn" onClick={() => void refreshDocs()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? 'spin' : ''} /> Refresh</button>}
        </div>
      </div>

      {tab === 'items' && (
        filteredItems.length === 0 ? (
          <EmptyState icon={<Lightbulb size={28} />} title={items.length === 0 ? 'Your Knowledgebase is empty' : 'No knowledge items match'} action={<button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={14} /> Add knowledge item</button>}>
            {items.length === 0 ? 'Add stable knowledge you’ll reuse — personal and professional profiles, product or service descriptions, ideas and references. You can also propose diary entries for the Knowledgebase from the entry editor; they arrive in the Review queue.' : 'Try another type or status, or clear the search.'}
          </EmptyState>
        ) : (
          <div className="grid grid-2">
            {filteredItems.map((k) => (
              <div className="card" key={k.id} style={{ padding: 16 }}>
                <div className="row between top" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 5 }}>
                    <span className="pill accent">{ITEM_TYPES.includes(k.type) ? TYPE_PLURAL[k.type].replace(/s$/, '').replace(/ies$/, 'y') : humanize(k.type)}</span>
                    <span className={`pill ${k.status === 'approved' ? '' : 'warn'}`}>{k.status === 'approved' ? 'Approved' : 'Draft'}</span>
                    {k.privacy?.restricted && <span className="pill danger">Restricted</span>}
                    {k.privacy?.aiAccessible ? <span className="pill">AI-accessible</span> : <span className="pill">Not for AI</span>}
                    {k.privacy?.shareable && <span className="pill">Shareable</span>}
                  </div>
                  <div className="row" style={{ gap: 2 }}>
                    <button className="icon-btn" style={{ width: 30, height: 30 }} title="Share" onClick={() => setSharing({ type: 'knowledge_item', id: k.id, title: k.title })}><Share2 size={14} /></button>
                    <button className="icon-btn" style={{ width: 30, height: 30 }} title="Edit" onClick={() => setEditing(k)}><Pencil size={14} /></button>
                    <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete" onClick={() => setDeleteItem(k)}><Trash2 size={14} /></button>
                  </div>
                </div>
                <h3 style={{ fontSize: 19, marginTop: 8 }}>{k.title}</h3>
                {k.category && k.category !== 'General' && <span className="tag" style={{ marginTop: 4 }}>{k.category}</span>}
                <div className="small muted" style={{ marginTop: 7, whiteSpace: 'pre-wrap', maxHeight: 110, overflow: 'hidden' }}>{k.content ? (k.content.length > 360 ? k.content.slice(0, 360) + '…' : k.content) : 'No content yet.'}</div>
                {(k.tags?.length ?? 0) > 0 && <div className="row wrap" style={{ gap: 5, marginTop: 9 }}>{k.tags.map((t) => <span className="tag" key={t}>#{t}</span>)}</div>}
                <div className="row wrap" style={{ gap: 6, marginTop: 11 }}>
                  {k.status === 'draft' ? <button className="btn btn-sm btn-primary" onClick={() => void setItemStatus(k, 'approved')}><CheckCircle2 size={13} /> Approve</button> : <button className="btn btn-sm" onClick={() => void setItemStatus(k, 'draft')}>Move to draft</button>}
                  {k.sourceEntryId && <span className="pill"><FileText size={10} /> from entry</span>}
                  <span className="tiny faint" style={{ marginLeft: 'auto' }}>updated {new Date(k.updatedAt).toLocaleDateString()}</span>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'review' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 18 }}><ShieldCheck size={16} style={{ verticalAlign: -2 }} /> Proposed from diary entries <span className="pill" style={{ marginLeft: 6 }}>{pendingEntries.length}</span></div>
            <div className="hint" style={{ marginBottom: 10 }}>Entries you proposed are waiting here. Approve to copy their text into a Knowledge item; the original entry stays unchanged. Reject to keep nothing.</div>
            {pendingEntries.length === 0 ? <div className="small muted">No proposed entries waiting for review.</div> : (
              <div className="stack-sm">{pendingEntries.map((e) => (
                <div className="card" key={e.id} style={{ padding: 14 }}>
                  <div className="row between top wrap" style={{ gap: 8 }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 5, marginBottom: 4 }}><span className="pill warn">Pending review</span>{e.date && <span className="pill">{e.date}</span>}{e.archived && <span className="pill">Archived</span>}</div>
                      <div style={{ fontWeight: 600 }}>{e.title || 'Untitled entry'}</div>
                      <div className="small muted" style={{ marginTop: 4 }}>{knowledgePreview(e)}</div>
                    </div>
                    <div className="row" style={{ gap: 5 }}><button className="btn btn-sm btn-primary" disabled={Boolean(approvingEntry[e.id])} onClick={() => void approveEntry(e)}><CheckCircle2 size={13} /> {approvingEntry[e.id] ? 'Approving…' : 'Approve'}</button><button className="btn btn-sm" disabled={Boolean(approvingEntry[e.id])} onClick={() => setRejectEntry(e)}><XCircle size={13} /> Reject</button></div>
                  </div>
                </div>
              ))}</div>
            )}
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 18 }}><Lightbulb size={16} style={{ verticalAlign: -2 }} /> Draft knowledge items <span className="pill" style={{ marginLeft: 6 }}>{items.filter((k) => k.status === 'draft').length}</span></div>
            <div className="hint" style={{ marginBottom: 10 }}>Drafts are not used by AI or treated as approved knowledge until you approve them.</div>
            {items.filter((k) => k.status === 'draft').length === 0 ? <div className="small muted">No draft knowledge items.</div> : (
              <div className="stack-sm">{items.filter((k) => k.status === 'draft').map((k) => (
                <div className="row between wrap card" key={k.id} style={{ padding: 12, gap: 8 }}>
                  <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{k.title}</div><div className="small muted">{(k.content || '').slice(0, 200)}{(k.content || '').length > 200 ? '…' : ''}</div></div>
                  <div className="row" style={{ gap: 5 }}><button className="btn btn-sm btn-primary" onClick={() => void setItemStatus(k, 'approved')}><CheckCircle2 size={13} /> Approve</button><button className="btn btn-sm" onClick={() => setEditing(k)}><Pencil size={13} /> Edit</button><button className="btn btn-sm" onClick={() => setDeleteItem(k)}><Trash2 size={13} /> Delete</button></div>
                </div>
              ))}</div>
            )}
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="stack">
          {mode !== 'server' && <div className="card"><div className="row" style={{ gap: 8, color: 'var(--muted)' }}><AlertTriangle size={16} /><div className="small">Uploading and extracting text from documents requires the connected server (PDF, DOCX, TXT, Markdown, CSV, XLSX and more). In local mode you can still create knowledge items as notes. Your data stays private on this device.</div></div></div>}
          <div className="card" style={{ padding: 16 }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <div><div className="card-title" style={{ fontSize: 18 }}><FileUp size={16} style={{ verticalAlign: -2 }} /> Upload a document</div><div className="small muted" style={{ marginTop: 3 }}>Documents are parsed and chunked for knowledgebase search and retrieval. You choose privacy flags before upload.</div></div>
              <label className={`btn btn-primary ${mode !== 'server' ? '' : ''}`} style={{ cursor: mode === 'server' ? 'pointer' : 'not-allowed', opacity: mode === 'server' ? 1 : .55 }}><Upload size={14} /> Choose file<input ref={fileRef} type="file" hidden disabled={mode !== 'server' || uploading} onChange={(e) => onPickFile(e.target.files)} accept=".pdf,.docx,.txt,.md,.markdown,.csv,.xlsx,.xls,.json,.html,.rtf" /></label>
            </div>
          </div>
          {filteredDocs.length === 0 ? (
            <EmptyState icon={<FileUp size={28} />} title={docs.length === 0 ? 'No documents yet' : 'No documents match'}>{docs.length === 0 ? (mode === 'server' ? 'Upload PDFs, Word documents, text files or spreadsheets to make their contents part of your Knowledgebase. Mark them AI-accessible when you want the assistant to quote them.' : 'Connect to the server to upload and process documents.') : 'Try a different search term.'}</EmptyState>
          ) : (
            <div className="stack">
              {filteredDocs.map((d) => (
                <div className="card" key={d.id} style={{ padding: 16 }}>
                  <div className="row between top wrap" style={{ gap: 10 }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 5, marginBottom: 5 }}>
                        {statusPill(d)}
                        <span className="pill"><FileText size={10} /> {d.filename}</span>
                        <span className="pill">{formatBytes(d.size ?? 0)}</span>
                        {d.category && d.category !== 'General' && <span className="tag">{d.category}</span>}
                        {d.privacy?.restricted && <span className="pill danger">Restricted</span>}
                        {d.privacy?.aiAccessible ? <span className="pill">AI-accessible</span> : <span className="pill">Not for AI</span>}
                        {d.privacy?.kbEligible ? <span className="pill">KB-eligible</span> : null}
                        {d.privacy?.shareable && <span className="pill">Shareable</span>}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: 17 }}>{d.title || d.filename}</div>
                      {d.processingStatus === 'ready' && <div className="small muted" style={{ marginTop: 3 }}>{d.textLength.toLocaleString()} characters · {d.chunkCount} chunk{d.chunkCount === 1 ? '' : 's'}</div>}
                      {d.processingStatus === 'failed' && <div className="small" style={{ color: 'var(--danger)', marginTop: 3 }}>{d.processingError || 'Extraction failed.'}</div>}
                      {(d.tags?.length ?? 0) > 0 && <div className="row wrap" style={{ gap: 5, marginTop: 7 }}>{d.tags.map((t) => <span className="tag" key={t}>#{t}</span>)}</div>}
                    </div>
                    <div className="row wrap" style={{ gap: 5, justifyContent: 'flex-end' }}>
                      <button className="btn btn-sm" onClick={() => void openDoc(d)} disabled={loadingDoc === d.id}>{loadingDoc === d.id ? <Loader2 size={13} className="spin" /> : <Eye size={13} />} View</button>
                      {mode === 'server' && <button className="btn btn-sm" onClick={() => void reprocessDoc(d)} disabled={loadingDoc === d.id}><RefreshCw size={13} /> Reprocess</button>}
                      <button className="btn btn-sm" onClick={() => setSharing({ type: 'document', id: d.id, title: d.title || d.filename })}><Share2 size={13} /> Share</button>
                      <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete document" onClick={() => setDeleteDoc(d)}><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {editing !== undefined && <ItemModal item={editing} onClose={() => setEditing(undefined)} />}
      {pendingFile && (
        <Modal title={`Upload “${pendingFile.name}”`} onClose={() => { if (!uploading) { setPendingFile(null); if (fileRef.current) fileRef.current.value = ''; } }} footer={<><button className="btn" onClick={() => { setPendingFile(null); if (fileRef.current) fileRef.current.value = ''; }} disabled={uploading}>Cancel</button><button className="btn btn-primary" onClick={() => void uploadDoc()} disabled={uploading}>{uploading ? <><Loader2 size={14} className="spin" /> Uploading & processing…</> : <><Upload size={14} /> Upload document</>}</button></>}>
          <div className="form-grid">
            <div className="field span-2"><label htmlFor="doc-title">Title</label><input id="doc-title" className="input" value={upTitle} onChange={(e) => setUpTitle(e.target.value)} autoFocus /></div>
            <div className="field span-2"><label htmlFor="doc-cat">Category</label><input id="doc-cat" className="input" value={upCategory} onChange={(e) => setUpCategory(e.target.value)} list="doc-categories" /><datalist id="doc-categories">{['General', 'Contracts', 'Playbooks', 'Notes', 'Research', 'Finance', 'Product'].map((c) => <option key={c} value={c} />)}</datalist></div>
            <div className="field span-2"><label>Tags</label><TagInput value={upTags} onChange={setUpTags} /></div>
            <div className="field span-2"><label>Privacy & AI access</label><PrivacyControls value={upPrivacy} onChange={setUpPrivacy} /><div className="hint" style={{ marginTop: 6 }}>Only approved documents that are <b>AI-accessible</b> and not <b>restricted</b> can be used by AI research. You can change these later in the document's file details.</div></div>
            <div className="field span-2"><div className="tiny faint">{pendingFile.name} · {formatBytes(pendingFile.size)}</div></div>
          </div>
        </Modal>
      )}
      {viewingDoc && (
        <Modal wide title={`${viewingDoc.doc.title || viewingDoc.doc.filename}`} onClose={() => setViewingDoc(null)}>
          <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>{statusPill(viewingDoc.doc)}<span className="pill">{viewingDoc.doc.filename}</span>{viewingDoc.doc.category && <span className="tag">{viewingDoc.doc.category}</span>}</div>
          {viewingDoc.doc.processingStatus !== 'ready' && <div className="small muted" style={{ marginBottom: 8 }}>{viewingDoc.doc.processingError || 'Document is not ready yet.'}</div>}
          {viewingDoc.chunks.length > 0 && <div style={{ marginBottom: 10 }}><div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 5 }}>Chunks ({viewingDoc.chunks.length})</div><div className="row wrap" style={{ gap: 5 }}>{viewingDoc.chunks.slice(0, 60).map((c) => <span className="pill" key={c.chunk_index} title={c.content.slice(0, 200)}>#{c.chunk_index + 1} · {c.content.slice(0, 40)}…</span>)}</div></div>}
          <div className="card" style={{ maxHeight: '52vh', overflow: 'auto' }}><div className="small" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{viewingDoc.text ? viewingDoc.text.slice(0, 60000) : 'No extracted text available.'}{viewingDoc.text.length > 60000 ? '\n\n… (truncated preview)' : ''}</div></div>
        </Modal>
      )}
      {sharing && <ShareDialog resourceType={sharing.type} resourceId={sharing.id} resourceTitle={sharing.title} onClose={() => setSharing(null)} />}
      {deleteItem && <ConfirmDialog title="Delete knowledge item?" message={`“${deleteItem.title}” will be removed from your Knowledgebase and no longer used by AI.`} confirmLabel="Delete item" danger onCancel={() => setDeleteItem(null)} onConfirm={() => void confirmDeleteItem()} />}
      {deleteDoc && <ConfirmDialog title="Delete document?" message={`“${deleteDoc.title || deleteDoc.filename}” and its extracted chunks will be permanently deleted${mode === 'server' ? ' from the server and' : ''} this device.`} confirmLabel="Delete document" danger onCancel={() => setDeleteDoc(null)} onConfirm={() => void confirmDeleteDoc()} />}
      {rejectEntry && <ConfirmDialog title="Reject proposed entry?" message={`The entry “${rejectEntry.title || 'Untitled'}” will be marked rejected and not added to the Knowledgebase. The diary entry itself is kept.`} confirmLabel="Reject" onCancel={() => setRejectEntry(null)} onConfirm={() => void confirmRejectEntry()} />}
    </div>
  );
}
