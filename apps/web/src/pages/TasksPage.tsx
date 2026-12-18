import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, CheckSquare, Trash2, Repeat, CalendarDays, Flag, Target, Paperclip, History, Upload, X, Pencil, Link2 } from 'lucide-react';
import type { Recurrence, Subtask, TaskPriority, TaskStatus } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { createTask, updateTask, setTaskCompleted, updateTaskStatus, isTaskOpen, taskPriorityLabel, taskStatusLabel, type TaskInput } from '../features/tasks/model';
import { newId } from '../lib/ids';
import { storeAndUploadFile } from '../lib/records';
import { addDays, humanRecurrence, nextOccurrenceDate, todayStr } from '../lib/dates';
import { Modal, ConfirmDialog, EmptyState, TagInput, toast } from '../components/ui';
import { AttachmentMedia } from '../components/AttachmentMedia';
import type { StoredTask, StoredGoal } from '../lib/db';

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const PRIORITY_ORDER: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const STATUSES: TaskStatus[] = ['not_started', 'in_progress', 'waiting', 'completed', 'cancelled'];
const FREQS: Recurrence['freq'][] = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'];

function prioClass(p: TaskPriority) { return p === 'urgent' ? 'pill danger' : p === 'high' ? 'pill warn' : p === 'low' ? 'pill' : 'pill accent'; }

interface FormState {
  title: string; description: string; dueDate: string; dueTime: string; priority: TaskPriority; category: string; tags: string[]; goalId: string;
  freq: '' | Recurrence['freq']; interval: number; until: string; subtasks: Subtask[];
}
const emptyForm = (): FormState => ({ title: '', description: '', dueDate: '', dueTime: '', priority: 'medium', category: 'General', tags: [], goalId: '', freq: '', interval: 1, until: '', subtasks: [] });

function TaskFormModal({ task, prefillDate, prefillGoalId, onClose }: { task: StoredTask | null; prefillDate?: string | null; prefillGoalId?: string | null; onClose: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const mode = useAuthStore((s) => s.mode);
  const goals = useDataStore((s) => s.goals).filter((g) => g.ownerId === user.id && !g.deletedAt) as StoredGoal[];
  const [form, setForm] = useState<FormState>(() => task ? {
    title: task.title, description: task.description, dueDate: task.dueDate ?? '', dueTime: task.dueTime ?? '', priority: task.priority, category: task.category || 'General', tags: task.tags ?? [], goalId: task.goalId ?? '',
    freq: task.recurrence?.freq ?? '', interval: task.recurrence?.interval ?? 1, until: task.recurrence?.until ?? '', subtasks: task.subtasks ?? [],
  } : { ...emptyForm(), dueDate: prefillDate ?? '', goalId: prefillGoalId ?? '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const existingAttachments = task?.attachments ?? [];
  const [attachments, setAttachments] = useState(existingAttachments);
  const subtaskProgress = form.subtasks.length ? `${form.subtasks.filter((s) => s.done).length}/${form.subtasks.length}` : null;
  const addSubtask = () => set('subtasks', [...form.subtasks, { id: newId('sub'), title: '', done: false }]);
  const patchSubtask = (id: string, patch: Partial<Subtask>) => set('subtasks', form.subtasks.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const removeSubtask = (id: string) => set('subtasks', form.subtasks.filter((s) => s.id !== id));

  const recurrence = (): Recurrence | null => form.freq ? { freq: form.freq, interval: Math.max(1, form.interval || 1), until: form.until || null } : null;

  const save = async () => {
    if (!form.title.trim()) { toast('Give the task a title.', 'warning'); return; }
    setSaving(true);
    try {
      const cleanSubtasks = form.subtasks.filter((s) => s.title.trim()).map((s) => ({ ...s, title: s.title.trim() }));
      if (task) {
        await updateTask(user.id, task, {
          title: form.title.trim(), description: form.description, dueDate: form.dueDate || null, dueTime: form.dueTime || null, priority: form.priority,
          category: form.category.trim() || 'General', tags: form.tags, goalId: form.goalId || null, recurrence: recurrence(), subtasks: cleanSubtasks, attachments,
        });
        toast('Task updated.', 'success');
      } else {
        const input: TaskInput = {
          title: form.title.trim(), description: form.description, dueDate: form.dueDate || null, dueTime: form.dueTime || null, priority: form.priority,
          category: form.category.trim() || 'General', tags: form.tags, goalId: form.goalId || null, recurrence: recurrence(), subtasks: cleanSubtasks,
        };
        await createTask(user.id, input);
        toast('Task created.', 'success');
      }
      onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save task.', 'danger'); } finally { setSaving(false); }
  };

  const upload = async (files: FileList | null) => {
    if (!task || !files?.length) return;
    setUploading(true);
    try {
      const next = [...attachments];
      for (const file of Array.from(files)) {
        const up = await storeAndUploadFile(user.id, file, file.name, file.type || 'application/octet-stream', mode);
        next.push({ id: up.id, name: up.name, mime: up.mime, size: up.size, storageKey: up.storageKey ?? null });
      }
      setAttachments(next);
      await updateTask(user.id, task, { attachments: next }, 'attachment added');
    } catch (e: any) { toast(e?.message ?? 'Upload failed.', 'danger'); } finally { setUploading(false); }
  };

  return (
    <Modal wide title={task ? 'Edit task' : 'New task'} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : task ? 'Save changes' : 'Create task'}</button>
    </>}>
      <div className="form-grid">
        <div className="field span-2"><label htmlFor="task-title">Title</label><input id="task-title" className="input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="What needs to be done?" autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save(); }} /></div>
        <div className="field span-2"><label htmlFor="task-desc">Description</label><textarea id="task-desc" className="input" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Context, links, next steps…" /></div>
        <div className="field"><label htmlFor="task-due">Due date</label><input id="task-due" type="date" className="input" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} /></div>
        <div className="field"><label htmlFor="task-time">Due time</label><input id="task-time" type="time" className="input" value={form.dueTime} onChange={(e) => set('dueTime', e.target.value)} /></div>
        <div className="field"><label htmlFor="task-priority">Priority</label><select id="task-priority" className="input" value={form.priority} onChange={(e) => set('priority', e.target.value as TaskPriority)}>{PRIORITIES.map((p) => <option key={p} value={p}>{taskPriorityLabel(p)}</option>)}</select></div>
        <div className="field"><label htmlFor="task-category">Category</label><input id="task-category" className="input" value={form.category} onChange={(e) => set('category', e.target.value)} list="task-categories" /><datalist id="task-categories">{['General', 'Work', 'Personal', 'Health', 'Finance', 'Learning', 'Family', 'Errands'].map((c) => <option key={c} value={c} />)}</datalist></div>
        <div className="field span-2"><label htmlFor="task-goal">Linked goal</label><select id="task-goal" className="input" value={form.goalId} onChange={(e) => set('goalId', e.target.value)}><option value="">None</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></div>
        <div className="field span-2"><label>Tags</label><TagInput value={form.tags} onChange={(v) => set('tags', v)} /></div>
        <div className="field span-2">
          <label htmlFor="task-freq">Recurrence</label>
          <div className="row wrap" style={{ gap: 8 }}>
            <select id="task-freq" className="input" style={{ maxWidth: 180 }} value={form.freq} onChange={(e) => set('freq', e.target.value as FormState['freq'])}><option value="">Does not repeat</option>{FREQS.map((f) => <option key={f} value={f}>{taskStatusLabel(f as any) === f ? f[0].toUpperCase() + f.slice(1) : f}</option>)}</select>
            {form.freq && <>
              <span className="small muted">every</span>
              <input type="number" min={1} className="input" style={{ width: 74 }} value={form.interval} onChange={(e) => set('interval', Number(e.target.value) || 1)} aria-label="Interval" />
              <span className="small muted">until</span>
              <input type="date" className="input" style={{ width: 160 }} value={form.until} onChange={(e) => set('until', e.target.value)} aria-label="Repeat until" />
            </>}
          </div>
          {recurrence() && <div className="tiny faint" style={{ marginTop: 4 }}><Repeat size={11} style={{ verticalAlign: -1 }} /> Next occurrence is created automatically when you complete this task. {humanRecurrence(recurrence())}</div>}
        </div>
        <div className="field span-2">
          <div className="row between"><label>Subtasks {subtaskProgress && <span className="pill" style={{ marginLeft: 6 }}>{subtaskProgress}</span>}</label><button className="btn btn-sm" type="button" onClick={addSubtask}><Plus size={12} /> Add subtask</button></div>
          {form.subtasks.length === 0 && <div className="tiny faint">Break the task into smaller steps.</div>}
          <div className="stack-sm" style={{ marginTop: 6 }}>{form.subtasks.map((s) => (
            <div className="row" key={s.id} style={{ gap: 6 }}>
              <input type="checkbox" checked={s.done} onChange={(e) => patchSubtask(s.id, { done: e.target.checked })} aria-label="Subtask done" />
              <input className="input input-sm grow" value={s.title} placeholder="Subtask title" onChange={(e) => patchSubtask(s.id, { title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSubtask(); } }} />
              <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => removeSubtask(s.id)} aria-label="Remove subtask"><X size={13} /></button>
            </div>
          ))}</div>
        </div>
        {task && (
          <div className="field span-2">
            <label>Attachments</label>
            <div className="stack-sm">
              {attachments.map((a) => <div className="row between" key={a.id}><AttachmentMedia attachmentId={a.id} kind={a.mime.startsWith('image/') ? 'image' : 'audio'} name={a.name} /><button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={async () => { const next = attachments.filter((x) => x.id !== a.id); setAttachments(next); await updateTask(user.id, task, { attachments: next }, 'attachment removed'); }} aria-label="Remove attachment"><X size={13} /></button></div>)}
              <label className="btn btn-sm" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}><Upload size={13} /> {uploading ? 'Uploading…' : 'Add attachment'}<input type="file" multiple hidden onChange={(e) => void upload(e.target.files)} disabled={uploading} /></label>
            </div>
          </div>
        )}
        {task && task.history?.length > 0 && (
          <div className="field span-2">
            <label><History size={12} style={{ verticalAlign: -2 }} /> History</label>
            <div className="stack-sm" style={{ maxHeight: 170, overflow: 'auto' }}>{[...task.history].reverse().map((h, i) => <div className="small" key={i}><span className="muted">{new Date(h.at).toLocaleString()}</span> — {h.action.replace(/_/g, ' ')}{h.detail ? `: ${h.detail}` : ''}</div>)}</div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function TasksPage() {
  const user = useAuthStore((s) => s.user)!;
  const goals = useDataStore((s) => s.goals);
  const allTasks = useDataStore((s) => s.tasks);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const tasks = useMemo(() => allTasks.filter((t) => t.ownerId === user.id && !t.deletedAt) as StoredTask[], [allTasks, user.id]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | TaskStatus>('open');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dueFilter, setDueFilter] = useState<'all' | 'today' | 'overdue' | 'week' | 'none'>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sort, setSort] = useState<'due' | 'priority' | 'created' | 'title'>('due');
  const [view, setView] = useState<'list' | 'board'>('list');
  const [editing, setEditing] = useState<{ task: StoredTask | null; prefillDate?: string | null; prefillGoalId?: string | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoredTask | null>(null);
  const today = todayStr();

  useEffect(() => {
    const id = searchParams.get('task');
    if (id) { const t = tasks.find((x) => x.id === id); if (t) setEditing({ task: t }); const next = new URLSearchParams(searchParams); next.delete('task'); setSearchParams(next, { replace: true }); }
    else if (searchParams.get('new')) { setEditing({ task: null, prefillDate: searchParams.get('date'), prefillGoalId: searchParams.get('goal') }); const next = new URLSearchParams(searchParams); next.delete('new'); next.delete('date'); next.delete('goal'); setSearchParams(next, { replace: true }); }
  }, [searchParams, tasks, setSearchParams]);

  const categories = useMemo(() => Array.from(new Set(tasks.map((t) => t.category).filter(Boolean))).sort(), [tasks]);
  const tags = useMemo(() => Array.from(new Set(tasks.flatMap((t) => t.tags ?? []))).sort(), [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = tasks.filter((t) => {
      if (statusFilter === 'open' ? !isTaskOpen(t) : statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (tagFilter !== 'all' && !(t.tags ?? []).includes(tagFilter)) return false;
      if (dueFilter !== 'all') {
        if (dueFilter === 'none' && t.dueDate) return false;
        if (dueFilter !== 'none') {
          if (!t.dueDate) return false;
          if (dueFilter === 'today' && t.dueDate !== today) return false;
          if (dueFilter === 'overdue' && (t.dueDate >= today || !isTaskOpen(t))) return false;
          if (dueFilter === 'week' && (t.dueDate < today || t.dueDate > addDays(today, 7))) return false;
        }
      }
      if (q && !(`${t.title} ${t.description} ${t.category} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(q))) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === 'priority') return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt);
      if (sort === 'title') return a.title.localeCompare(b.title);
      return (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') || (a.dueTime ?? '').localeCompare(b.dueTime ?? '') || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    });
    return list;
  }, [tasks, search, statusFilter, priorityFilter, categoryFilter, tagFilter, dueFilter, sort, today]);

  const openCount = tasks.filter(isTaskOpen).length;
  const overdueCount = tasks.filter((t) => isTaskOpen(t) && t.dueDate && t.dueDate < today).length;
  const doneToday = tasks.filter((t) => t.status === 'completed' && t.completedAt && t.completedAt.slice(0, 10) === today).length;
  const goalTitle = (id: string | null) => id ? goals.find((g) => g.id === id)?.title : null;

  const toggle = async (t: StoredTask, done: boolean) => {
    await setTaskCompleted(user.id, t, done);
    const next = done && t.recurrence ? nextOccurrenceDate(t.recurrence, t.dueDate ?? todayStr()) : null;
    toast(done ? (t.recurrence ? (next ? 'Completed — next occurrence scheduled.' : 'Completed — no further occurrences.') : 'Task completed.') : 'Task reopened.', 'success');
  };
  const changeStatus = async (t: StoredTask, status: TaskStatus) => { if (status === 'completed') await toggle(t, true); else await updateTaskStatus(user.id, t, status); };
  const confirmDelete = async () => { const t = deleteTarget; setDeleteTarget(null); if (!t) return; await updateTask(user.id, t, { deletedAt: new Date().toISOString() } as any, 'deleted'); toast('Task deleted.', 'info'); };
  const clearFilters = () => { setSearch(''); setStatusFilter('open'); setPriorityFilter('all'); setCategoryFilter('all'); setTagFilter('all'); setDueFilter('all'); };

  const taskCard = (t: StoredTask) => {
    const done = !isTaskOpen(t);
    const overdue = isTaskOpen(t) && !!t.dueDate && t.dueDate < today;
    const subs = t.subtasks ?? [];
    return (
      <div className="card" key={t.id} style={{ padding: 14, opacity: t.status === 'cancelled' ? .6 : 1 }}>
        <div className="row top" style={{ gap: 10 }}>
          <input type="checkbox" checked={t.status === 'completed'} onChange={(e) => void toggle(t, e.target.checked)} style={{ marginTop: 4 }} aria-label={`Mark ${t.title} complete`} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row wrap between" style={{ gap: 6 }}>
              <button className="link-btn" style={{ textAlign: 'left', fontWeight: 600, color: 'inherit', textDecoration: done ? 'line-through' : undefined, fontSize: 15 }} onClick={() => setEditing({ task: t })}>{t.title}</button>
              <div className="row" style={{ gap: 3 }}>
                <button className="icon-btn" style={{ width: 28, height: 28 }} title="Edit task" onClick={() => setEditing({ task: t })}><Pencil size={13} /></button>
                <button className="icon-btn" style={{ width: 28, height: 28, color: 'var(--danger)' }} title="Delete task" onClick={() => setDeleteTarget(t)}><Trash2 size={13} /></button>
              </div>
            </div>
            {t.description && <div className="small muted" style={{ marginTop: 3, whiteSpace: 'pre-wrap' }}>{t.description.length > 220 ? t.description.slice(0, 220) + '…' : t.description}</div>}
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              <span className={prioClass(t.priority)}><Flag size={10} /> {taskPriorityLabel(t.priority)}</span>
              {t.dueDate && <span className={`pill ${overdue ? 'danger' : t.dueDate === today ? 'accent' : ''}`}><CalendarDays size={10} /> {overdue ? 'Overdue · ' : ''}{t.dueDate === today ? 'Today' : t.dueDate === addDays(today, 1) ? 'Tomorrow' : t.dueDate}{t.dueTime ? ` ${t.dueTime.slice(0, 5)}` : ''}</span>}
              {t.category && t.category !== 'General' && <span className="tag">{t.category}</span>}
              {(t.tags ?? []).map((tag) => <span className="tag" key={tag}>#{tag}</span>)}
              {t.recurrence && <span className="pill"><Repeat size={10} /> {humanRecurrence(t.recurrence)}</span>}
              {t.goalId && goalTitle(t.goalId) && <span className="pill"><Target size={10} /> {goalTitle(t.goalId)}</span>}
              {t.entryId && <button className="link-btn tiny" onClick={() => navigate(`/inbox?entry=${t.entryId}`)}><Link2 size={10} /> source entry</button>}
              {subs.length > 0 && <span className="pill" title="Subtasks">{subs.filter((s) => s.done).length}/{subs.length} subtasks</span>}
              {(t.attachments?.length ?? 0) > 0 && <span className="pill"><Paperclip size={10} /> {t.attachments.length}</span>}
              {t.status !== 'completed' && t.status !== 'not_started' && t.status !== 'cancelled' && <span className="pill warn">{taskStatusLabel(t.status)}</span>}
            </div>
            {subs.length > 0 && (
              <div className="stack-sm" style={{ marginTop: 8 }}>{subs.map((s) => (
                <label key={s.id} className={`row small ${s.done ? 'muted' : ''}`} style={{ gap: 6, textDecoration: s.done ? 'line-through' : undefined, cursor: 'pointer' }}>
                  <input type="checkbox" checked={s.done} onChange={async (e) => { await updateTask(user.id, { ...t, subtasks: subs.map((x) => x.id === s.id ? { ...x, done: e.target.checked } : x) } as StoredTask, { subtasks: subs.map((x) => x.id === s.id ? { ...x, done: e.target.checked } : x) }); }} />
                  {s.title}
                </label>
              ))}</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Execution</div>
          <h1 className="page-title">Tasks</h1>
          <div className="page-sub">Capture commitments to yourself, plan by day, break work into subtasks, and repeat what matters.</div>
        </div>
        <div className="page-actions">
          <div className="segmented"><button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>List</button><button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')}>Board</button></div>
          <button className="btn btn-primary" onClick={() => setEditing({ task: null })}><Plus size={15} /> New task</button>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="card stat-card"><div className="stat-label">Open tasks</div><div className="stat-value">{openCount}</div></div>
        <div className="card stat-card"><div className="stat-label">Overdue</div><div className="stat-value" style={{ color: overdueCount ? 'var(--danger)' : undefined }}>{overdueCount}</div></div>
        <div className="card stat-card"><div className="stat-label">Completed today</div><div className="stat-value">{doneToday}</div></div>
        <div className="card stat-card"><div className="stat-label">Total</div><div className="stat-value">{tasks.length}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 12 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <input className="input" style={{ flex: '1 1 220px' }} placeholder="Search tasks…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tasks" />
          <select className="input" style={{ width: 150 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} aria-label="Status filter"><option value="open">Open</option><option value="all">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{taskStatusLabel(s)}</option>)}</select>
          <select className="input" style={{ width: 140 }} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as any)} aria-label="Priority filter"><option value="all">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{taskPriorityLabel(p)}</option>)}</select>
          <select className="input" style={{ width: 150 }} value={dueFilter} onChange={(e) => setDueFilter(e.target.value as any)} aria-label="Due filter"><option value="all">Any date</option><option value="today">Due today</option><option value="overdue">Overdue</option><option value="week">Next 7 days</option><option value="none">No date</option></select>
          <select className="input" style={{ width: 150 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Category filter"><option value="all">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <select className="input" style={{ width: 140 }} value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Tag filter"><option value="all">All tags</option>{tags.map((t) => <option key={t} value={t}>#{t}</option>)}</select>
          <select className="input" style={{ width: 150 }} value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label="Sort tasks"><option value="due">Sort: due date</option><option value="priority">Sort: priority</option><option value="created">Sort: newest</option><option value="title">Sort: title</option></select>
          <button className="btn btn-sm" onClick={clearFilters}>Clear</button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<CheckSquare size={28} />} title={tasks.length === 0 ? 'No tasks yet' : 'No tasks match these filters'} action={<button className="btn btn-primary" onClick={() => setEditing({ task: null })}><Plus size={14} /> New task</button>}>
          {tasks.length === 0 ? 'Turn intentions from your diary into concrete next steps. Tasks sync across devices and appear on your calendar and My Day.' : 'Try switching the status filter to “All statuses” or clearing filters.'}
        </EmptyState>
      ) : view === 'list' ? (
        <div className="stack">{filtered.map(taskCard)}</div>
      ) : (
        <div className="grid grid-4" style={{ alignItems: 'start' }}>
          {STATUSES.filter((s) => s !== 'cancelled').map((col) => {
            const list = filtered.filter((t) => t.status === col || (col === 'not_started' && t.status === 'cancelled'));
            return (
              <div key={col} className="card" style={{ padding: 10, background: 'var(--bg-soft)' }}>
                <div className="row between" style={{ padding: '2px 4px 8px' }}><span className="card-title" style={{ fontSize: 14 }}>{taskStatusLabel(col)}</span><span className="pill">{list.length}</span></div>
                <div className="stack-sm">
                  {list.map((t) => (
                    <div key={t.id} className="card" style={{ padding: 10, cursor: 'pointer' }} onClick={() => setEditing({ task: t })}>
                      <div className="row between" style={{ gap: 6 }}><span className="small" style={{ fontWeight: 600 }}>{t.title}</span><span className={prioClass(t.priority)}>{taskPriorityLabel(t.priority)}</span></div>
                      {t.dueDate && <div className="tiny muted" style={{ marginTop: 4 }}><CalendarDays size={10} /> {t.dueDate}{t.dueDate < today && isTaskOpen(t) ? ' · overdue' : ''}</div>}
                    </div>
                  ))}
                  {list.length === 0 && <div className="tiny faint" style={{ padding: 8 }}>Nothing here.</div>}
                </div>
              </div>
            );
          })}
          <div className="card" style={{ padding: 10 }}>
            <div className="card-title" style={{ fontSize: 14, marginBottom: 8 }}>Move quickly</div>
            <div className="hint">Open a task to change its status, add subtasks, attachments or recurrence. Completing a recurring task creates the next occurrence.</div>
          </div>
        </div>
      )}

      {editing && <TaskFormModal task={editing.task} prefillDate={editing.prefillDate} prefillGoalId={editing.prefillGoalId} onClose={() => setEditing(null)} />}
      {deleteTarget && <ConfirmDialog title="Delete task?" message={`“${deleteTarget.title}” will be removed from your task list and calendar. This syncs to all devices.`} confirmLabel="Delete task" danger onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}
