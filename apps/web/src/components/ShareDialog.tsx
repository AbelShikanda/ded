import { useCallback, useEffect, useState } from 'react';
import type { SharePermission, ShareableResourceType } from '@ded/shared';
import { Copy, Link2, Trash2, UserPlus, ShieldAlert, Clock } from 'lucide-react';
import { api, ApiError, type ShareEntry, type ShareHistoryEntry } from '../api/client';
import { useAuthStore } from '../state/auth';
import { Modal, toast } from './ui';
import { formatDateTime } from '../lib/dates';

export function ShareDialog({ resourceType, resourceId, resourceTitle, onClose, onChanged }: { resourceType: ShareableResourceType; resourceId: string; resourceTitle: string; onClose: () => void; onChanged?: () => void }) {
  const mode = useAuthStore((s) => s.mode);
  const [shares, setShares] = useState<ShareEntry[]>([]);
  const [history, setHistory] = useState<ShareHistoryEntry[]>([]);
  const [shareable, setShareable] = useState(true);
  const [restricted, setRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState<SharePermission>('view');
  const [confirmRestricted, setConfirmRestricted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (mode !== 'server') { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const res = await api.sharing.forResource(resourceType, resourceId);
      setShares(res.shares); setHistory(res.history); setShareable(res.shareable); setRestricted(res.restricted);
    } catch (err: any) { setError(err?.message ?? 'Could not load sharing details'); }
    finally { setLoading(false); }
  }, [mode, resourceType, resourceId]);
  useEffect(() => { void load(); }, [load]);

  const grant = async () => {
    if (!email.trim()) { setError('Enter the email address of the person you want to share with.'); return; }
    if (restricted && !confirmRestricted) { setError('This record is restricted. Confirm that you still want to share it.'); return; }
    setBusy(true); setError(null);
    try {
      await api.sharing.share({ resourceType, resourceId, granteeEmail: email.trim(), permission, confirmRestricted: restricted ? confirmRestricted : undefined });
      setEmail(''); setConfirmRestricted(false);
      toast('Shared successfully.', 'success');
      await load(); onChanged?.();
    } catch (err: any) { setError(err instanceof ApiError ? err.message : 'Sharing failed'); }
    finally { setBusy(false); }
  };
  const revoke = async (shareId: string) => {
    setBusy(true); setError(null);
    try { await api.sharing.revoke(shareId); toast('Access revoked.', 'info'); await load(); onChanged?.(); }
    catch (err: any) { setError(err?.message ?? 'Could not revoke access'); }
    finally { setBusy(false); }
  };
  const copyLink = async () => {
    const base = (import.meta as any).env?.BASE_URL ?? '/'; const url = `${window.location.origin}${base.replace(/\/*$/, '/')}shared?resource=${resourceType}:${resourceId}`;
    try { await navigator.clipboard.writeText(url); toast('Link copied. Recipients still need an account with access granted.', 'success'); }
    catch { toast('Could not copy to clipboard.', 'error'); }
  };

  return (
    <Modal title={<span className="row" style={{ gap: 8 }}><Link2 size={19} /> Share “{resourceTitle.slice(0, 48) || 'Untitled'}”</span>} onClose={onClose} wide>
      {mode !== 'server' ? (
        <div className="stack-sm">
          <div className="local-banner" style={{ marginBottom: 0 }}>You are in local demo mode. Sharing requires a server account — data on this device is never uploaded automatically.</div>
          <p className="small muted">Start the API server and sign in to a server account to share entries, reports, knowledge items and documents with other people, with view, comment or edit permissions.</p>
        </div>
      ) : loading ? <div className="loading-block"><span className="spinner" /> Loading sharing…</div> : (
        <div className="stack">
          {error && <div className="auth-error" style={{ marginBottom: 0 }}>{error}</div>}
          {!shareable && (
            <div className="local-banner" style={{ marginBottom: 0 }}><ShieldAlert size={15} style={{ flex: '0 0 15px', marginTop: 2 }} /> This record is not marked as shareable. Edit the record’s privacy settings and enable “Shareable” first.</div>
          )}
          {restricted && (
            <div className="local-banner" style={{ marginBottom: 0 }}>
              <ShieldAlert size={15} style={{ flex: '0 0 15px', marginTop: 2 }} />
              <div><strong>Restricted record.</strong> Sharing is always excluded from AI and the Knowledgebase. You must explicitly confirm each share.</div>
            </div>
          )}
          <div className="field">
            <label>Share with (email of an existing account)</label>
            <div className="input-row">
              <input className="input grow" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!shareable || busy} />
              <select className="select" style={{ width: 120 }} value={permission} onChange={(e) => setPermission(e.target.value as SharePermission)} disabled={!shareable || busy}>
                <option value="view">Can view</option><option value="comment">Can comment</option><option value="edit">Can edit</option>
              </select>
              <button className="btn btn-primary" onClick={() => void grant()} disabled={!shareable || busy}><UserPlus size={14} /> Share</button>
            </div>
            {restricted && <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={confirmRestricted} onChange={(e) => setConfirmRestricted(e.target.checked)} /> I understand this record is restricted and want to share it anyway</label>}
          </div>

          <div>
            <div className="label" style={{ marginBottom: 6 }}>People with access ({shares.length})</div>
            {shares.length === 0 ? <div className="small muted">Not shared with anyone yet.</div> : (
              <div className="stack-sm">
                {shares.map((s) => (
                  <div className="version-row" key={s.id}>
                    <div><strong>{s.grantee.name}</strong> <span className="muted small">{s.grantee.email}</span> <span className="pill" style={{ marginLeft: 6 }}>{s.permission}</span></div>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="tiny muted">{formatDateTime(s.createdAt)}</span>
                      <button className="btn btn-sm btn-danger" onClick={() => void revoke(s.id)} disabled={busy}><Trash2 size={12} /> Revoke</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="btn btn-sm" onClick={() => void copyLink()} style={{ alignSelf: 'flex-start' }}><Copy size={13} /> Copy shared link</button>

          {history.length > 0 && (
            <div>
              <div className="label" style={{ marginBottom: 6 }}><Clock size={12} style={{ verticalAlign: -1 }} /> Sharing history</div>
              <div className="stack-sm" style={{ maxHeight: 180, overflowY: 'auto' }}>
                {history.map((h) => (
                  <div className="tiny muted" key={h.id}>{formatDateTime(h.createdAt)} — <strong>{h.action}</strong> {h.granteeEmail} {h.permission ? `(${h.permission})` : ''} {h.detail}</div>
                ))}
              </div>
            </div>
          )}
          <div className="hint">Recipients see this record in their <strong>Shared</strong> area. Edit access lets them update the record; those edits sync back to you. Comments are visible to the owner and everyone with access.</div>
        </div>
      )}
    </Modal>
  );
}
