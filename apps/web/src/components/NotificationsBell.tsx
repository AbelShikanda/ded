import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Check, X, Clock, BellRing } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { activeNotifications, markAllNotificationsRead, markNotificationRead, dismissNotification, snoozeNotification } from '../lib/notifications';
import { formatRelativeTime } from '../lib/dates';

export function NotificationsBell() {
  const user = useAuthStore((s) => s.user);
  const notifications = useDataStore((s) => s.notifications);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const items = activeNotifications(notifications).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const unread = items.filter((n) => !n.readAt).length;

  const goto = async (n: typeof items[number]) => {
    if (!user) return;
    if (!n.readAt) await markNotificationRead(user.id, n.id);
    setOpen(false);
    if (n.kind === 'task') navigate(`/tasks?task=${n.linkedId ?? ''}`);
    else if (n.kind === 'commitment') navigate(`/commitments?commitment=${n.linkedId ?? ''}`);
    else if (n.kind === 'goal') navigate(`/goals?goal=${n.linkedId ?? ''}`);
    else navigate('/day');
  };

  if (!user) return null;
  return (
    <div className="menu-anchor" ref={ref}>
      <button className={`icon-btn ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-haspopup="true" aria-expanded={open}>
        {items.length > 0 ? <BellRing size={18} /> : <Bell size={18} />}
        {unread > 0 && <span className="dot" />}
      </button>
      {open && (
        <div className="menu wide" style={{ right: 0 }}>
          <div className="menu-head">
            <span>Notifications {unread > 0 ? `· ${unread} unread` : ''}</span>
            {unread > 0 && <button className="link-btn tiny" onClick={() => void markAllNotificationsRead(user.id)}>Mark all read</button>}
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            {items.length === 0 && <div className="small muted" style={{ padding: '14px 10px' }}>You’re all caught up. Reminders for diary, planning, reflection and due tasks will appear here.</div>}
            {items.slice(0, 30).map((n) => (
              <div key={n.id} className="menu-item" style={{ alignItems: 'flex-start', opacity: n.readAt ? .68 : 1 }}>
                <button className="link-btn grow" style={{ textAlign: 'left', color: 'inherit', display: 'block' }} onClick={() => void goto(n)}>
                  <div className="row" style={{ gap: 6 }}>
                    {!n.readAt && <span className="badge-dot on" style={{ background: 'var(--accent)' }} />}
                    <strong style={{ fontSize: 12.5, color: 'var(--text)' }}>{n.title}</strong>
                  </div>
                  <div className="small muted" style={{ marginTop: 2 }}>{n.body}</div>
                  <div className="tiny faint" style={{ marginTop: 2 }}>{formatRelativeTime(n.createdAt)} · <span className="pill" style={{ padding: '0 6px', fontSize: 10 }}>{n.category.replace('_', ' ')}</span></div>
                </button>
                <div className="row" style={{ gap: 2, flexShrink: 0 }}>
                  {!n.readAt && <button className="icon-btn" style={{ width: 24, height: 24 }} title="Mark read" aria-label={`Mark ${n.title} read`} onClick={() => void markNotificationRead(user.id, n.id)}><Check size={13} /></button>}
                  <button className="icon-btn" style={{ width: 24, height: 24 }} title="Snooze 30 minutes" aria-label={`Snooze ${n.title} for 30 minutes`} onClick={() => void snoozeNotification(user.id, n.id, 30)}><Clock size={13} /></button>
                  <button className="icon-btn" style={{ width: 24, height: 24 }} title="Dismiss" aria-label={`Dismiss ${n.title}`} onClick={() => void dismissNotification(user.id, n.id)}><X size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
