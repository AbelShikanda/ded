import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Target, Pencil, Trash2, CheckCircle2, PauseCircle, PlayCircle, XCircle, TrendingUp, Flag, Link2, History, Search, ListTodo } from 'lucide-react';
import type { GoalMilestone, GoalStatus, Subtask } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { createGoal, updateGoal, addGoalUpdate, setGoalStatus, milestoneProgress, type GoalInput } from '../features/goals/model';
import { isTaskOpen } from '../features/tasks/model';
import { newId } from '../lib/ids';
import { todayStr } from '../lib/dates';
import { Modal, ConfirmDialog, EmptyState, toast } from '../components/ui';
import type { StoredGoal } from '../lib/db';

const statusLabel: Record<GoalStatus, string> = { active: 'Active', paused: 'Paused', completed: 'Completed', abandoned: 'Abandoned' };
const statusClass = (s: GoalStatus) => s === 'active' ? 'pill accent' : s === 'completed' ? 'pill' : s === 'abandoned' ? 'pill danger' : 'pill warn';

function GoalModal({ goal, onClose }: { goal: StoredGoal | null; onClose: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [category, setCategory] = useState(goal?.category ?? 'General');
  const [startDate, setStartDate] = useState(goal?.startDate ?? '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [progress, setProgress] = useState(goal?.progress ?? 0);
  const [milestones, setMilestones] = useState<GoalMilestone[]>(goal?.milestones ?? []);
  const [updates, setUpdates] = useState(goal?.updates ?? []);
  const [updateText, setUpdateText] = useState('');
  const [updateProgress, setUpdateProgress] = useState(goal?.progress ?? 0);
  const [saving, setSaving] = useState(false);

  const addMilestone = () => setMilestones((m) => [...m, { id: newId('mls'), title: '', done: false, dueDate: null }]);
  const patchMilestone = (id: string, patch: Partial<GoalMilestone>) => setMilestones((m) => m.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const removeMilestone = (id: string) => setMilestones((m) => m.filter((x) => x.id !== id));
  const auto = milestoneProgress({ milestones });

  const save = async () => {
    if (!title.trim()) { toast('Give the goal a title.', 'warning'); return; }
    setSaving(true);
    try {
      const ms = milestones.filter((m) => m.title.trim()).map((m) => ({ ...m, title: m.title.trim() }));
      if (goal) {
        await updateGoal(user.id, goal, { title: title.trim(), description, category: category.trim() || 'General', startDate: startDate || null, targetDate: targetDate || null, progress, milestones: ms });
        toast('Goal saved.', 'success');
      } else {
        const input: GoalInput = { title: title.trim(), description, category: category.trim() || 'General', startDate: startDate || null, targetDate: targetDate || null, milestones: ms };
        await createGoal(user.id, input);
        toast('Goal created.', 'success');
      }
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save goal.', 'danger'); } finally { setSaving(false); }
  };

  const logUpdate = async () => {
    if (!goal || !updateText.trim()) return;
    await addGoalUpdate(user.id, goal, updateText.trim(), updateProgress);
    const now = new Date().toISOString();
    setUpdates((u) => [...u, { at: now, text: updateText.trim(), progress: updateProgress }]);
    setProgress(updateProgress); setUpdateText('');
    toast('Progress update logged.', 'success');
  };

  return (
    <Modal wide title={goal ? 'Edit goal' : 'New goal'} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      {goal && <button className="btn btn-primary" onClick={() => void logUpdate()} disabled={!updateText.trim()}>Log progress update</button>}
      <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : goal ? 'Save goal' : 'Create goal'}</button>
    </>}>
      <div className="form-grid">
        <div className="field span-2"><label htmlFor="goal-title">Title</label><input id="goal-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What do you want to achieve?" autoFocus /></div>
        <div className="field span-2"><label htmlFor="goal-desc">Description / why it matters</label><textarea id="goal-desc" className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="field"><label htmlFor="goal-cat">Category</label><input id="goal-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)} list="goal-categories" /><datalist id="goal-categories">{['General', 'Career', 'Business', 'Health', 'Finance', 'Learning', 'Relationships', 'Personal growth'].map((c) => <option key={c} value={c} />)}</datalist></div>
        <div className="field"><label htmlFor="goal-progress">Progress ({progress}%)</label><input id="goal-progress" type="range" min={0} max={100} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--accent)' }} /><div className="tiny faint">{auto !== null && auto !== progress ? <>Milestones suggest {auto}%. <button type="button" className="link-btn" onClick={() => setProgress(auto)}>Use {auto}%</button></> : 'Drag to set overall progress.'}</div></div>
        <div className="field"><label htmlFor="goal-start">Start date</label><input id="goal-start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="goal-target">Target date</label><input id="goal-target" type="date" className="input" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} /></div>
        <div className="field span-2">
          <div className="row between"><label>Milestones</label><button type="button" className="btn btn-sm" onClick={addMilestone}><Plus size={12} /> Add milestone</button></div>
          {milestones.length === 0 && <div className="tiny faint">Optional checkpoints that roll up into progress.</div>}
          <div className="stack-sm" style={{ marginTop: 6 }}>{milestones.map((m) => (
            <div className="row" key={m.id} style={{ gap: 6 }}>
              <input type="checkbox" checked={m.done} onChange={(e) => patchMilestone(m.id, { done: e.target.checked })} aria-label="Milestone done" />
              <input className="input input-sm grow" placeholder="Milestone" value={m.title} onChange={(e) => patchMilestone(m.id, { title: e.target.value })} />
              <input type="date" className="input input-sm" style={{ width: 145 }} value={m.dueDate ?? ''} onChange={(e) => patchMilestone(m.id, { dueDate: e.target.value || null })} aria-label="Milestone due date" />
              <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeMilestone(m.id)} aria-label="Remove milestone"><XCircle size={14} /></button>
            </div>
          ))}</div>
        </div>
        {goal && (
          <>
            <div className="field span-2">
              <label htmlFor="goal-update">New progress update</label>
              <textarea id="goal-update" className="input" rows={2} value={updateText} onChange={(e) => setUpdateText(e.target.value)} placeholder="What moved forward? What’s blocking? (saved with “Log progress update”)" />
              <div className="row" style={{ gap: 8, marginTop: 6 }}><span className="small muted">Progress after update:</span><input type="range" min={0} max={100} step={5} value={updateProgress} onChange={(e) => setUpdateProgress(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--accent)' }} /><span className="pill">{updateProgress}%</span></div>
            </div>
            <div className="field span-2">
              <label><History size={12} style={{ verticalAlign: -2 }} /> Progress log ({updates.length})</label>
              {updates.length === 0 ? <div className="tiny faint">No updates yet. Log a short update to build a narrative of progress.</div> : (
                <div className="stack-sm" style={{ maxHeight: 190, overflow: 'auto' }}>{[...updates].reverse().map((u, i) => (
                  <div key={i} className="card" style={{ padding: '8px 10px' }}><div className="row between"><span className="tiny muted">{new Date(u.at).toLocaleString()}</span><span className="pill">{u.progress}%</span></div><div className="small" style={{ marginTop: 3 }}>{u.text}</div></div>
                ))}</div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function GoalsPage() {
  const user = useAuthStore((s) => s.user)!;
  const allGoals = useDataStore((s) => s.goals);
  const allTasks = useDataStore((s) => s.tasks);
  const entries = useDataStore((s) => s.entries);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const goals = useMemo(() => allGoals.filter((g) => g.ownerId === user.id && !g.deletedAt) as StoredGoal[], [allGoals, user.id]);
  const tasks = useMemo(() => allTasks.filter((t) => t.ownerId === user.id && !t.deletedAt), [allTasks, user.id]);
  const today = todayStr();
  const [filter, setFilter] = useState<'all' | GoalStatus>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ goal: StoredGoal | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoredGoal | null>(null);

  useEffect(() => {
    const id = searchParams.get('goal');
    if (id) { const g = goals.find((x) => x.id === id); if (g) setEditing({ goal: g }); const next = new URLSearchParams(searchParams); next.delete('goal'); setSearchParams(next, { replace: true }); }
  }, [searchParams, goals, setSearchParams]);

  const counts = useMemo(() => ({ active: goals.filter((g) => g.status === 'active').length, paused: goals.filter((g) => g.status === 'paused').length, completed: goals.filter((g) => g.status === 'completed').length, abandoned: goals.filter((g) => g.status === 'abandoned').length }), [goals]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return goals.filter((g) => (filter === 'all' || g.status === filter) && (!q || `${g.title} ${g.description} ${g.category}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'));
  }, [goals, filter, search]);

  const changeStatus = async (g: StoredGoal, status: GoalStatus) => { await setGoalStatus(user.id, g, status); toast(`Goal marked ${statusLabel[status].toLowerCase()}.`, 'success'); };
  const confirmDelete = async () => { const g = deleteTarget; setDeleteTarget(null); if (!g) return; await updateGoal(user.id, g, { deletedAt: new Date().toISOString() } as any); toast('Goal deleted.', 'info'); };

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Direction</div>
          <h1 className="page-title">Goals</h1>
          <div className="page-sub">Longer-horizon outcomes with milestones and a progress log. Link tasks and diary entries to see how daily work adds up.</div>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={() => setEditing({ goal: null })}><Plus size={15} /> New goal</button></div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        {(['active', 'paused', 'completed', 'abandoned'] as GoalStatus[]).map((s) => (
          <button key={s} className="card stat-card" style={{ textAlign: 'left', cursor: 'pointer', borderColor: filter === s ? 'var(--accent)' : undefined }} onClick={() => setFilter(filter === s ? 'all' : s)}>
            <div className="stat-label" style={{ textTransform: 'uppercase', letterSpacing: '.08em', fontSize: 11 }}>{statusLabel[s]}</div>
            <div className="stat-value">{counts[s]}</div>
          </button>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 12 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="searchbox grow" style={{ minWidth: 220 }}><Search size={15} /><input className="input" placeholder="Search goals…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search goals" /></div>
          {filter !== 'all' && <button className="btn btn-sm" onClick={() => setFilter('all')}>Show all statuses</button>}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Target size={28} />} title={goals.length === 0 ? 'No goals yet' : 'No goals in this view'} action={<button className="btn btn-primary" onClick={() => setEditing({ goal: null })}><Plus size={14} /> Set a goal</button>}>
          {goals.length === 0 ? 'Write down what you’re working toward this quarter or year. Break it into milestones, then link daily tasks and diary entries to measure momentum.' : 'Try another status or clear the search.'}
        </EmptyState>
      ) : (
        <div className="grid grid-2">
          {filtered.map((g) => {
            const done = g.progress >= 100 || g.status === 'completed';
            const linked = tasks.filter((t) => t.goalId === g.id);
            const openLinked = linked.filter(isTaskOpen);
            const msDone = (g.milestones ?? []).filter((m) => m.done).length;
            const overdue = g.status === 'active' && !!g.targetDate && g.targetDate < today;
            return (
              <div className="card" key={g.id} style={{ padding: 18 }}>
                <div className="row between top" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className={statusClass(g.status)}>{statusLabel[g.status]}</span>
                    {g.category && <span className="tag">{g.category}</span>}
                    {overdue && <span className="pill danger">Past target date</span>}
                  </div>
                  <div className="row" style={{ gap: 2 }}>
                    <button className="icon-btn" style={{ width: 30, height: 30 }} title="Edit goal" onClick={() => setEditing({ goal: g })}><Pencil size={14} /></button>
                    <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete goal" onClick={() => setDeleteTarget(g)}><Trash2 size={14} /></button>
                  </div>
                </div>
                <button className="link-btn" style={{ display: 'block', textAlign: 'left', color: 'inherit' }} onClick={() => setEditing({ goal: g })}><h3 style={{ fontSize: 22, marginTop: 8 }}>{g.title}</h3></button>
                {g.description && <p className="small muted" style={{ marginTop: 5, whiteSpace: 'pre-wrap' }}>{g.description.length > 200 ? g.description.slice(0, 200) + '…' : g.description}</p>}
                <div style={{ marginTop: 14 }}>
                  <div className="row between" style={{ marginBottom: 5 }}><span className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>Progress</span><span style={{ fontWeight: 700, color: done ? 'var(--success, var(--accent))' : 'var(--accent)' }}>{g.progress}%</span></div>
                  <div className="progress"><div className="progress-bar" style={{ width: `${Math.min(100, Math.max(0, g.progress))}%` }} /></div>
                </div>
                <div className="row wrap" style={{ gap: 6, marginTop: 11 }}>
                  {g.startDate && <span className="pill">Start {g.startDate}</span>}
                  {g.targetDate && <span className={`pill ${overdue ? 'danger' : ''}`}><Flag size={10} /> Target {g.targetDate}</span>}
                  {(g.milestones?.length ?? 0) > 0 && <span className="pill">{msDone}/{g.milestones.length} milestones</span>}
                  {linked.length > 0 && <span className="pill"><ListTodo size={10} /> {openLinked.length} open task{openLinked.length === 1 ? '' : 's'} linked</span>}
                  {(g.entryIds?.length ?? 0) > 0 && <span className="pill"><Link2 size={10} /> {g.entryIds.length} linked entr{g.entryIds.length === 1 ? 'y' : 'ies'}</span>}
                  {(g.updates?.length ?? 0) > 0 && <span className="pill"><TrendingUp size={10} /> {g.updates.length} update{g.updates.length === 1 ? '' : 's'}</span>}
                </div>
                {(g.milestones?.length ?? 0) > 0 && (
                  <div className="stack-sm" style={{ marginTop: 11 }}>
                    {g.milestones.slice(0, 4).map((m) => (
                      <label key={m.id} className={`row small ${m.done ? 'muted' : ''}`} style={{ gap: 6, cursor: 'pointer', textDecoration: m.done ? 'line-through' : undefined }}>
                        <input type="checkbox" checked={m.done} onChange={async (e) => { const next = g.milestones.map((x) => x.id === m.id ? { ...x, done: e.target.checked } : x); await updateGoal(user.id, g, { milestones: next }); }} />
                        <span className="grow">{m.title}</span>{m.dueDate && <span className="tiny faint">{m.dueDate}</span>}
                      </label>
                    ))}
                    {g.milestones.length > 4 && <span className="tiny faint">+{g.milestones.length - 4} more in the goal editor</span>}
                  </div>
                )}
                {g.updates?.length > 0 && <div className="small muted" style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}><TrendingUp size={11} /> {new Date(g.updates[g.updates.length - 1].at).toLocaleDateString()}: {g.updates[g.updates.length - 1].text.slice(0, 120)}{g.updates[g.updates.length - 1].text.length > 120 ? '…' : ''}</div>}
                <div className="row wrap" style={{ gap: 5, marginTop: 12 }}>
                  {g.status === 'active' && <><button className="btn btn-sm" onClick={() => void changeStatus(g, 'completed')}><CheckCircle2 size={12} /> Complete</button><button className="btn btn-sm" onClick={() => void changeStatus(g, 'paused')}><PauseCircle size={12} /> Pause</button><button className="btn btn-sm" onClick={() => void changeStatus(g, 'abandoned')}><XCircle size={12} /> Abandon</button></>}
                  {g.status === 'paused' && <><button className="btn btn-sm" onClick={() => void changeStatus(g, 'active')}><PlayCircle size={12} /> Resume</button><button className="btn btn-sm" onClick={() => void changeStatus(g, 'abandoned')}><XCircle size={12} /> Abandon</button></>}
                  {(g.status === 'completed' || g.status === 'abandoned') && <button className="btn btn-sm" onClick={() => void changeStatus(g, 'active')}><PlayCircle size={12} /> Reopen</button>}
                  <button className="btn btn-sm" onClick={() => navigate(`/tasks?new=1&goal=${g.id}`)}><ListTodo size={12} /> Add task</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && <GoalModal goal={editing.goal} onClose={() => setEditing(null)} />}
      {deleteTarget && <ConfirmDialog title="Delete goal?" message={`“${deleteTarget.title}” and its milestones and progress log will be removed. Linked tasks stay, but lose the goal link on next edit.`} confirmLabel="Delete goal" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}
