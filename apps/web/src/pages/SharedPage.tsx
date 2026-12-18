import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Users, RefreshCw, Trash2, MessageSquare, Send, ExternalLink, ShieldCheck, Share2, Eye, Pencil, Loader2, Lock } from 'lucide-react';
import type { ShareableResourceType } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { api, ApiError, type SharedItem, type GrantedShare } from '../api/client';
import { sanitizeRichHtml } from '../lib/markdown';
import { Modal, ConfirmDialog, EmptyState, Markdown, toast } from '../components/ui';
import { titleCase, humanize } from '../lib/format';
import type { StoredEntry, StoredReport } from '../lib/db';

const sharedTypeLabel: Record<string, string> = { entry: 'Diary entry', report: 'Report', knowledge_item: 'Knowledge item', document: 'Document' };
function permissionLabel(p: string) { return p === 'owner' ? 'Owner' : p === 'edit' ? 'Can edit' : p === 'comment' ? 'Can comment' : p === 'view' ? 'View only' : titleCase(p); }
function permissionIcon(p: string) { return p === 'edit' ? <Pencil size={11} /> : p === 'owner' ? <ShieldCheck size={11} /> : <Eye size={11} />; }

function SharedDetail({ type, id, initial, onClose, onChange }: { type: ShareableResourceType; id: string; initial?: SharedItem | null; onClose: () => void; onChange: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const [item, setItem] = useState<SharedItem | null>(initial ?? null);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [editTitle, setEditTitle] = useState(String(initial?.data?.title ?? ''));
  const [editText, setEditText] = useState(String(initial?.data?.contentText ?? initial?.data?.contentMarkdown ?? ''));
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { const it = await api.sharing.getShared(type, id); setItem(it); setEditTitle(String(it.data.title ?? '')); setEditText(String(it.data.contentText ?? it.data.contentMarkdown ?? '')); }
    catch (e: any) { setError(e instanceof ApiError ? e.message : 'Could not load this shared item.'); }
    finally { setLoading(false); }
  }, [type, id]);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);

  const addComment = async () => {
    if (!comment.trim()) return; setBusy(true);
    try { await api.sharing.addComment(type, id, comment.trim()); setComment(''); await load(); onChange(); }
    catch (e: any) { toast(e instanceof ApiError ? e.message : 'Comment failed.', 'danger'); } finally { setBusy(false); }
  };
  const deleteComment = async (cid: string) => { try { await api.sharing.deleteComment(cid); await load(); onChange(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not delete comment.', 'danger'); } };
  const saveEdit = async () => {
    setBusy(true);
    try {
      const patch: Record<string, unknown> = { title: editTitle };
      if (type === 'report') patch.contentMarkdown = editText; else if (type === 'entry') { patch.contentText = editText; patch.contentHtml = editText.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join(''); } else patch.content = editText;
      await api.sharing.updateSharedEntry(id, patch); toast('Changes saved for everyone.', 'success'); setEditing(false); await load(); onChange();
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not save changes.', 'danger'); } finally { setBusy(false); }
  };

  const d = item?.data ?? {};
  const canEdit = item?.permission === 'edit';
  const canComment = item?.permission !== 'owner';
  const title = String(d.title ?? d.description ?? d.date ?? 'Shared item');

  return (
    <Modal wide title={loading ? 'Loading shared item…' : item ? `${sharedTypeLabel[type] ?? titleCase(type)} · ${title}` : 'Shared item'} onClose={onClose}>
      {loading ? <div className="row muted small" style={{ gap: 8 }}><Loader2 size={16} className="spin" /> Loading…</div> : error ? <div className="card" style={{ borderColor: 'var(--danger)' }}><div style={{ color: 'var(--danger)', fontWeight: 600 }}>Unable to load</div><div className="small muted" style={{ marginTop: 4 }}>{error}</div><button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => void load()}>Try again</button></div> : item && (
        <div className="stack">
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="pill accent">{permissionIcon(item.permission)} {permissionLabel(item.permission)}</span>
            {item.owner && <span className="pill">From {item.owner.name}{item.owner.email ? ` <${item.owner.email}>` : ''}</span>}
            {d.date && <span className="pill">{String(d.date)}</span>}
            {item.updatedAt && <span className="tiny faint">updated {new Date(item.updatedAt).toLocaleString()}</span>}
            {item.permission === 'edit' && <span className="tiny faint">Edits are saved to the server and visible to the owner.</span>}
          </div>

          {editing && canEdit ? (
            <div className="stack-sm">
              <div className="field"><label htmlFor="shared-title">Title</label><input id="shared-title" className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></div>
              <div className="field"><label htmlFor="shared-text">Content</label><textarea id="shared-text" className="input" rows={10} value={editText} onChange={(e) => setEditText(e.target.value)} /></div>
              <div className="row" style={{ gap: 6 }}><button className="btn" onClick={() => setEditing(false)} disabled={busy}>Cancel</button><button className="btn btn-primary" onClick={() => void saveEdit()} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
            </div>
          ) : (
            <div className="shared-content">
              {type === 'entry' && (d.contentHtml ? <div className="serif" style={{ fontSize: 17, lineHeight: 1.75 }} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(String(d.contentHtml)) }} /> : <div className="serif" style={{ whiteSpace: 'pre-wrap', fontSize: 17, lineHeight: 1.75 }}>{String(d.contentText ?? '')}</div>)}
              {type === 'report' && <Markdown md={String(d.contentMarkdown ?? '')} />}
              {type === 'knowledge_item' && <div><div className="small muted" style={{ marginBottom: 6 }}>{humanize(String(d.type ?? ''))}{d.category ? ` · ${String(d.category)}` : ''}</div><div className="serif" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75 }}>{String(d.content ?? d.contentMarkdown ?? '')}</div></div>}
              {type === 'document' && <div><div className="small muted" style={{ marginBottom: 6 }}>{String(d.filename ?? '')} · {humanize(String(d.processingStatus ?? ''))}</div><div className="small" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, maxHeight: '45vh', overflow: 'auto' }}>{String(d.extractedText ?? 'No extracted text available.')}</div></div>}
              {d.tags?.length > 0 && <div className="row wrap" style={{ gap: 5, marginTop: 4 }}>{(d.tags as string[]).map((t) => <span className="tag" key={t}>#{t}</span>)}</div>}
              {canEdit && <div className="row" style={{ gap: 6, marginTop: 4 }}><button className="btn btn-sm" onClick={() => setEditing(true)}><Pencil size={13} /> Edit shared item</button></div>}
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="card-title" style={{ fontSize: 16, marginBottom: 8 }}><MessageSquare size={14} style={{ verticalAlign: -2 }} /> Comments {(item.comments?.length ?? 0) > 0 && <span className="pill" style={{ marginLeft: 4 }}>{item.comments!.length}</span>}</div>
            {(item.comments?.length ?? 0) === 0 && <div className="small faint">No comments yet.</div>}
            <div className="stack-sm">{(item.comments ?? []).map((c) => (
              <div key={c.id} className="card" style={{ padding: '9px 11px' }}>
                <div className="row between"><div className="small" style={{ fontWeight: 600 }}>{c.authorName}{c.authorId === user.id ? ' (you)' : ''} <span className="tiny faint" style={{ fontWeight: 400 }}>· {new Date(c.createdAt).toLocaleString()}</span></div>{c.authorId === user.id && <button className="icon-btn" style={{ width: 24, height: 24, color: 'var(--danger)' }} title="Delete comment" onClick={() => void deleteComment(c.id)}><Trash2 size={12} /></button>}</div>
                <div className="small" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{c.content}</div>
              </div>
            ))}</div>
            {canComment && <div className="row top" style={{ gap: 8, marginTop: 10 }}>
              <textarea className="input grow" rows={2} placeholder="Write a comment…" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Comment" />
              <button className="btn btn-primary" onClick={() => void addComment()} disabled={busy || !comment.trim()}><Send size={14} /> Post</button>
            </div>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function SharedPage() {
  const user = useAuthStore((s) => s.user)!;
  const mode = useAuthStore((s) => s.mode);
  const store = useDataStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const [withMe, setWithMe] = useState<SharedItem[]>([]);
  const [byMe, setByMe] = useState<GrantedShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ type: ShareableResourceType; id: string } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<GrantedShare | null>(null);

  const load = useCallback(async () => {
    if (mode !== 'server') { setLoading(false); return; }
    setLoading(true); setError(null);
    try { const [a, b] = await Promise.all([api.sharing.sharedWithMe(), api.sharing.grantedByMe()]); setWithMe(a.items); setByMe(b.items); }
    catch (e: any) { setError(e instanceof ApiError ? e.message : 'Could not load shared items. Check your connection.'); }
    finally { setLoading(false); }
  }, [mode]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const res = searchParams.get('resource');
    if (!res) return;
    const [type, ...rest] = res.split(':'); const id = rest.join(':');
    if (type && id) { setTab('in'); setDetail({ type: type as ShareableResourceType, id }); }
    const next = new URLSearchParams(searchParams); next.delete('resource'); setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const detailInitial = detail ? withMe.find((x) => x.resourceType === detail.type && x.resourceId === detail.id) ?? null : null;
  const revoke = async () => {
    const t = revokeTarget; setRevokeTarget(null); if (!t) return;
    try { await api.sharing.revoke(t.shareId); toast('Sharing revoked.', 'success'); await load(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not revoke access.', 'danger'); }
  };
  const openLocal = (g: GrantedShare) => {
    if (g.resourceType === 'entry') { const e = (store.entries as StoredEntry[]).find((x) => x.id === g.resourceId); navigate(e ? (e.date ? `/diary/${e.date}?entry=${e.id}` : `/inbox?entry=${e.id}`) : '/diary'); }
    else if (g.resourceType === 'report') { const r = (store.reports as StoredReport[]).find((x) => x.id === g.resourceId); navigate(r ? `/reports?report=${r.id}` : '/reports'); }
    else if (g.resourceType === 'knowledge_item') navigate(`/knowledge?item=${g.resourceId}`);
    else navigate(`/knowledge?document=${g.resourceId}`);
  };

  if (mode !== 'server') {
    return (
      <div style={{ maxWidth: 860 }}>
        <div className="page-header"><div><div className="eyebrow">Collaboration</div><h1 className="page-title">Shared</h1></div></div>
        <EmptyState icon={<Users size={28} />} title="Sharing needs a connected account">
          You’re in local (on-device) mode, so there’s no server to exchange shared entries with other people. Your data stays private on this device. Connect to your Digital Executive Diary server to share diary entries, reports, knowledge items and documents with view, comment or edit permissions.
        </EmptyState>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Collaboration</div>
          <h1 className="page-title">Shared</h1>
          <div className="page-sub">Diary entries, reports, knowledge items and documents you’ve shared with others — and things others have shared with you. Only records marked as shareable can be shared.</div>
        </div>
        <div className="page-actions"><button className="btn" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh</button></div>
      </div>

      <div className="tabs" style={{ marginBottom: 14 }}>
        <button className={`tab ${tab === 'in' ? 'active' : ''}`} onClick={() => setTab('in')}><Users size={14} /> Shared with me <span className="pill" style={{ marginLeft: 4 }}>{withMe.length}</span></button>
        <button className={`tab ${tab === 'out' ? 'active' : ''}`} onClick={() => setTab('out')}><Share2 size={14} /> Shared by me <span className="pill" style={{ marginLeft: 4 }}>{byMe.length}</span></button>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--danger)', marginBottom: 14 }}><div className="row between wrap" style={{ gap: 8 }}><span className="small" style={{ color: 'var(--danger)' }}>{error}</span><button className="btn btn-sm" onClick={() => void load()}>Retry</button></div></div>}

      {loading ? <div className="card row muted" style={{ gap: 8 }}><Loader2 size={16} className="spin" /> Loading shared items…</div> : tab === 'in' ? (
        withMe.length === 0 ? (
          <EmptyState icon={<Users size={28} />} title="Nothing shared with you yet">
            When someone shares a diary entry, report, knowledge item or document with your email address, it appears here. You’ll be able to read it, comment if allowed, and edit if they granted edit permission.
            <div className="hint" style={{ marginTop: 8 }}>To share your own records, open one and choose <b>Share</b>. First mark the record as shareable in its privacy settings.</div>
          </EmptyState>
        ) : (
          <div className="stack">
            {withMe.map((it) => (
              <button key={it.shareId} className="card card-hover" style={{ textAlign: 'left', cursor: 'pointer', padding: 16 }} onClick={() => setDetail({ type: it.resourceType, id: it.resourceId })}>
                <div className="row between top wrap" style={{ gap: 10 }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 6, marginBottom: 5 }}>
                      <span className="pill accent">{permissionIcon(it.permission)} {permissionLabel(it.permission)}</span>
                      <span className="pill">{sharedTypeLabel[it.resourceType] ?? it.resourceType}</span>
                      {it.data?.date && <span className="pill">{String(it.data.date)}</span>}
                      {it.comments?.length ? <span className="pill"><MessageSquare size={10} /> {it.comments.length}</span> : null}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 17 }}>{String(it.data?.title ?? it.data?.description ?? it.data?.date ?? `${titleCase(it.resourceType)} shared with you`)}</div>
                    <div className="small muted" style={{ marginTop: 3 }}>From {it.owner?.name ?? 'Unknown'}{it.owner?.email ? ` <${it.owner.email}>` : ''}{it.sharedAt ? ` · shared ${new Date(it.sharedAt).toLocaleDateString()}` : ''}</div>
                    {(it.data?.contentText || it.data?.contentMarkdown || it.data?.content) && <div className="small muted" style={{ marginTop: 6 }}>{String(it.data.contentText ?? it.data.contentMarkdown ?? it.data.content).slice(0, 180)}…</div>}
                  </div>
                  <span className="btn btn-sm"><Eye size={13} /> Open</span>
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        byMe.length === 0 ? (
          <EmptyState icon={<Share2 size={28} />} title="You haven’t shared anything yet">
            Open a diary entry, report, knowledge item or document, make sure it’s marked <b>shareable</b> in its privacy settings, then choose <b>Share</b> to invite someone by email. You can grant view-only, comment or edit access and revoke it at any time.
          </EmptyState>
        ) : (
          <div className="stack">
            {byMe.map((g) => (
              <div key={g.shareId} className="card" style={{ padding: 16 }}>
                <div className="row between top wrap" style={{ gap: 10 }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 6, marginBottom: 5 }}>
                      <span className="pill accent">{permissionIcon(g.permission)} {permissionLabel(g.permission)}</span>
                      <span className="pill">{sharedTypeLabel[g.resourceType] ?? g.resourceType}</span>
                      {!g.shareable && <span className="pill warn"><Lock size={10} /> no longer shareable</span>}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 17 }}>{g.title || titleCase(g.resourceType)}</div>
                    <div className="small muted" style={{ marginTop: 3 }}>Shared with <b>{g.grantee.name}</b> ({g.grantee.email}) · {new Date(g.sharedAt).toLocaleString()}</div>
                  </div>
                  <div className="row wrap" style={{ gap: 5 }}>
                    <button className="btn btn-sm" onClick={() => openLocal(g)}><ExternalLink size={13} /> Open</button>
                    <button className="btn btn-sm btn-danger" onClick={() => setRevokeTarget(g)}><Trash2 size={13} /> Revoke</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {detail && <SharedDetail type={detail.type} id={detail.id} initial={detailInitial} onClose={() => setDetail(null)} onChange={() => void load()} />}
      {revokeTarget && <ConfirmDialog title="Revoke sharing?" message={`${revokeTarget.grantee.name} (${revokeTarget.grantee.email}) will immediately lose access to “${revokeTarget.title || titleCase(revokeTarget.resourceType)}”.`} confirmLabel="Revoke access" danger onCancel={() => setRevokeTarget(null)} onConfirm={() => void revoke()} />}
    </div>
  );
}
