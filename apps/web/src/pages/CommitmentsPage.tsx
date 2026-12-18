import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Handshake, Pencil, Trash2, CheckCircle2, XCircle, RotateCcw, CalendarClock, ListTodo, History, Search } from 'lucide-react';
import type { CommitmentMadeBy, CommitmentStatus } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { createCommitment, updateCommitment, setCommitmentStatus, type CommitmentInput } from '../features/commitments/model';
import { createTask } from '../features/tasks/model';
import { todayStr } from '../lib/dates';
import { Modal, ConfirmDialog, EmptyState, toast } from '../components/ui';
import type { StoredCommitment } from '../lib/db';

const statusLabel: Record<CommitmentStatus, string> = { open: 'Open', fulfilled: 'Fulfilled', cancelled: 'Cancelled' };
const statusClass = (s: CommitmentStatus) => s === 'open' ? 'pill accent' : s === 'fulfilled' ? 'pill' : 'pill danger';

function CommitmentModal({ commitment, onClose }: { commitment: StoredCommitment | null; onClose: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const [description, setDescription] = useState(commitment?.description ?? '');
  const [person, setPerson] = useState(commitment?.person ?? '');
  const [organization, setOrganization] = useState(commitment?.organization ?? '');
  const [madeBy, setMadeBy] = useState<CommitmentMadeBy>(commitment?.madeBy ?? 'me');
  const [expectedDate, setExpectedDate] = useState(commitment?.expectedDate ?? '');
  const [followUpDate, setFollowUpDate] = useState(commitment?.followUpDate ?? '');
  const [notes, setNotes] = useState(commitment?.notes ?? '');
  const [status, setStatus] = useState<CommitmentStatus>(commitment?.status ?? 'open');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!description.trim()) { toast('Describe the commitment.', 'warning'); return; }
    setSaving(true);
    try {
      if (commitment) {
        await updateCommitment(user.id, commitment, { description: description.trim(), person, organization, madeBy, expectedDate: expectedDate || null, followUpDate: followUpDate || null, notes, status });
        toast('Commitment updated.', 'success');
      } else {
        const input: CommitmentInput = { description: description.trim(), person, organization, madeBy, expectedDate: expectedDate || null, followUpDate: followUpDate || null, notes };
        await createCommitment(user.id, input);
        toast('Commitment recorded.', 'success');
      }
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save commitment.', 'danger'); } finally { setSaving(false); }
  };

  return (
    <Modal title={commitment ? 'Edit commitment' : 'Record a commitment'} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : commitment ? 'Save changes' : 'Save commitment'}</button>
    </>}>
      <div className="form-grid">
        <div className="field span-2"><label htmlFor="cmt-desc">What was promised?</label><textarea id="cmt-desc" className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Send the revised proposal to Sarah by Friday" autoFocus /></div>
        <div className="field"><label htmlFor="cmt-person">Person</label><input id="cmt-person" className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Name" /></div>
        <div className="field"><label htmlFor="cmt-org">Organization</label><input id="cmt-org" className="input" value={organization} onChange={(e) => setOrganization(e.target.value)} placeholder="Company / team" /></div>
        <div className="field span-2">
          <label>Direction</label>
          <div className="segmented" style={{ alignSelf: 'flex-start' }}><button type="button" className={madeBy === 'me' ? 'active' : ''} onClick={() => setMadeBy('me')}>I promised</button><button type="button" className={madeBy === 'them' ? 'active' : ''} onClick={() => setMadeBy('them')}>They promised me</button></div>
          <div className="hint" style={{ marginTop: 5 }}>{madeBy === 'me' ? 'Something you owe to someone else.' : 'Something someone else committed to do for you.'}</div>
        </div>
        <div className="field"><label htmlFor="cmt-expected">Expected date</label><input id="cmt-expected" type="date" className="input" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="cmt-followup">Follow-up date</label><input id="cmt-followup" type="date" className="input" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} /></div>
        {commitment && <div className="field span-2"><label htmlFor="cmt-status">Status</label><select id="cmt-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as CommitmentStatus)}>{(['open', 'fulfilled', 'cancelled'] as CommitmentStatus[]).map((s) => <option key={s} value={s}>{statusLabel[s]}</option>)}</select></div>}
        <div className="field span-2"><label htmlFor="cmt-notes">Notes</label><textarea id="cmt-notes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Context, conditions, what “done” looks like…" /></div>
        {commitment && commitment.history?.length > 0 && (
          <div className="field span-2"><label><History size={12} style={{ verticalAlign: -2 }} /> History</label><div className="stack-sm">{commitment.history.map((h, i) => <div key={i} className="small"><span className="muted">{new Date(h.at).toLocaleString()}</span> — {h.action.replace(/_/g, ' ')}{h.detail ? `: ${h.detail}` : ''}</div>)}</div></div>
        )}
      </div>
    </Modal>
  );
}

export function CommitmentsPage() {
  const user = useAuthStore((s) => s.user)!;
  const all = useDataStore((s) => s.commitments);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const commitments = useMemo(() => all.filter((c) => c.ownerId === user.id && !c.deletedAt) as StoredCommitment[], [all, user.id]);
  const today = todayStr();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'open' | 'overdue' | 'fulfilled' | 'cancelled' | 'all'>('open');
  const [direction, setDirection] = useState<'all' | CommitmentMadeBy>('all');
  const [editing, setEditing] = useState<{ item: StoredCommitment | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoredCommitment | null>(null);

  useEffect(() => {
    const id = searchParams.get('commitment');
    if (id) { const c = commitments.find((x) => x.id === id); if (c) setEditing({ item: c }); const next = new URLSearchParams(searchParams); next.delete('commitment'); setSearchParams(next, { replace: true }); }
  }, [searchParams, commitments, setSearchParams]);

  const isOverdue = (c: StoredCommitment) => c.status === 'open' && ((c.expectedDate && c.expectedDate < today) || (c.followUpDate && c.followUpDate < today));
  const counts = {
    open: commitments.filter((c) => c.status === 'open').length,
    overdue: commitments.filter(isOverdue).length,
    fulfilled: commitments.filter((c) => c.status === 'fulfilled').length,
    cancelled: commitments.filter((c) => c.status === 'cancelled').length,
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commitments.filter((c) => {
      if (filter === 'overdue' ? !isOverdue(c) : filter !== 'all' && c.status !== filter) return false;
      if (direction !== 'all' && c.madeBy !== direction) return false;
      if (q && !`${c.description} ${c.person} ${c.organization} ${c.notes}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => {
      const aDate = a.expectedDate ?? a.followUpDate ?? '9999-12-31'; const bDate = b.expectedDate ?? b.followUpDate ?? '9999-12-31';
      return aDate.localeCompare(bDate) || b.createdAt.localeCompare(a.createdAt);
    });
  }, [commitments, search, filter, direction, today]);

  const mark = async (c: StoredCommitment, status: CommitmentStatus) => { await setCommitmentStatus(user.id, c, status); toast(status === 'fulfilled' ? 'Marked as fulfilled.' : status === 'cancelled' ? 'Commitment cancelled.' : 'Commitment reopened.', 'success'); };
  const toTask = async (c: StoredCommitment) => {
    const prefix = c.madeBy === 'me' ? 'Deliver: ' : 'Follow up: ';
    await createTask(user.id, { title: `${prefix}${c.description}`, description: [c.person, c.organization, c.notes].filter(Boolean).join(' · '), dueDate: c.followUpDate ?? c.expectedDate ?? today });
    toast('Task created from commitment.', 'success');
    navigate('/tasks');
  };
  const confirmDelete = async () => { const c = deleteTarget; setDeleteTarget(null); if (!c) return; await updateCommitment(user.id, c, { deletedAt: new Date().toISOString() } as any, 'deleted'); toast('Commitment deleted.', 'info'); };

  const tabs: { key: typeof filter; label: string; count: number }[] = [
    { key: 'open', label: 'Open', count: counts.open }, { key: 'overdue', label: 'Overdue', count: counts.overdue }, { key: 'fulfilled', label: 'Fulfilled', count: counts.fulfilled }, { key: 'cancelled', label: 'Cancelled', count: counts.cancelled }, { key: 'all', label: 'All', count: commitments.length },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Trust & follow-through</div>
          <h1 className="page-title">Commitment Tracker</h1>
          <div className="page-sub">Promises you made and promises made to you — with dates, follow-ups and a record of what happened.</div>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={() => setEditing({ item: null })}><Plus size={15} /> New commitment</button></div>
      </div>

      <div className="tabs" style={{ marginBottom: 12 }}>
        {tabs.map((t) => <button key={t.key} className={`tab ${filter === t.key ? 'active' : ''}`} onClick={() => setFilter(t.key)}>{t.label} <span className="pill" style={{ marginLeft: 4 }}>{t.count}</span></button>)}
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 12 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="searchbox grow" style={{ minWidth: 220 }}><Search size={15} /><input className="input" placeholder="Search commitments, people, organizations…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search commitments" /></div>
          <div className="segmented"><button className={direction === 'all' ? 'active' : ''} onClick={() => setDirection('all')}>Everyone</button><button className={direction === 'me' ? 'active' : ''} onClick={() => setDirection('me')}>I promised</button><button className={direction === 'them' ? 'active' : ''} onClick={() => setDirection('them')}>They promised</button></div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Handshake size={28} />} title={commitments.length === 0 ? 'No commitments recorded yet' : 'Nothing matches this view'} action={<button className="btn btn-primary" onClick={() => setEditing({ item: null })}><Plus size={14} /> Record a commitment</button>}>
          {commitments.length === 0 ? 'When you promise something — or someone promises you — capture it here with a date so it doesn’t get forgotten.' : 'Try another tab, direction filter, or clear the search.'}
        </EmptyState>
      ) : (
        <div className="stack">
          {filtered.map((c) => {
            const overdue = isOverdue(c);
            return (
              <div className="card" key={c.id} style={{ padding: 16 }}>
                <div className="row between top wrap" style={{ gap: 10 }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
                      <span className={statusClass(c.status)}>{statusLabel[c.status]}</span>
                      <span className="pill">{c.madeBy === 'me' ? 'I promised' : 'They promised me'}</span>
                      {overdue && <span className="pill danger">Overdue</span>}
                      {(c.person || c.organization) && <span className="small muted">{c.person}{c.person && c.organization ? ' · ' : ''}{c.organization}</span>}
                    </div>
                    <div className="serif" style={{ fontSize: 17.5, lineHeight: 1.5, textDecoration: c.status === 'cancelled' ? 'line-through' : undefined, opacity: c.status === 'cancelled' ? .65 : 1 }}>{c.description}</div>
                    {c.notes && <div className="small muted" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{c.notes}</div>}
                    <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
                      {c.expectedDate && <span className={`pill ${c.status === 'open' && c.expectedDate < today ? 'danger' : ''}`}><CalendarClock size={11} /> Expected {c.expectedDate === today ? 'today' : c.expectedDate}</span>}
                      {c.followUpDate && <span className={`pill ${c.status === 'open' && c.followUpDate < today ? 'danger' : c.followUpDate === today ? 'accent' : ''}`}><CalendarClock size={11} /> Follow up {c.followUpDate === today ? 'today' : c.followUpDate}</span>}
                    </div>
                  </div>
                  <div className="row wrap" style={{ gap: 4, justifyContent: 'flex-end', maxWidth: 290 }}>
                    {c.status === 'open' ? <>
                      <button className="btn btn-sm" onClick={() => void mark(c, 'fulfilled')}><CheckCircle2 size={13} /> Fulfilled</button>
                      <button className="btn btn-sm" onClick={() => void mark(c, 'cancelled')}><XCircle size={13} /> Cancel</button>
                    </> : <button className="btn btn-sm" onClick={() => void mark(c, 'open')}><RotateCcw size={13} /> Reopen</button>}
                    <button className="btn btn-sm" onClick={() => void toTask(c)} title="Create a task from this commitment"><ListTodo size={13} /> Task</button>
                    <button className="icon-btn" style={{ width: 30, height: 30 }} title="Edit" onClick={() => setEditing({ item: c })}><Pencil size={14} /></button>
                    <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete" onClick={() => setDeleteTarget(c)}><Trash2 size={14} /></button>
                  </div>
                </div>
                {c.history?.length > 0 && <div className="tiny faint" style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>{c.history.length} event{c.history.length === 1 ? '' : 's'} · last {c.history[c.history.length - 1].action.replace(/_/g, ' ')} on {new Date(c.history[c.history.length - 1].at).toLocaleDateString()}</div>}
              </div>
            );
          })}
        </div>
      )}

      {editing && <CommitmentModal commitment={editing.item} onClose={() => setEditing(null)} />}
      {deleteTarget && <ConfirmDialog title="Delete commitment?" message={`“${deleteTarget.description}” will be permanently removed from your tracker.`} confirmLabel="Delete" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}
