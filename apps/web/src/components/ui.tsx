import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { X, Info, CheckCircle2, AlertTriangle, Plus } from 'lucide-react';
import { DEFAULT_PRIVACY, type PrivacyFlags } from '@ded/shared';
import { renderMarkdown } from '../lib/markdown';

// ---------- Toasts ----------
export type ToastKind = 'info' | 'success' | 'error' | 'warning' | 'danger';
export interface ToastItem { id: string; message: string; kind: ToastKind; }
let toastSeq = 0;
const toastListeners = new Set<(items: ToastItem[]) => void>();
let toastItems: ToastItem[] = [];
function notifyToastListeners() { for (const l of toastListeners) l([...toastItems]); }
export function toast(message: string, kind: ToastKind = 'info', ms = 4200): void {
  const id = `t_${++toastSeq}`;
  toastItems = [...toastItems, { id, message, kind }];
  notifyToastListeners();
  setTimeout(() => { toastItems = toastItems.filter((t) => t.id !== id); notifyToastListeners(); }, ms);
}
export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const l = (next: ToastItem[]) => setItems(next);
    toastListeners.add(l); l(toastItems);
    return () => { toastListeners.delete(l); };
  }, []);
  if (!items.length) return null;
  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'danger' ? 'error' : t.kind}`}>
          {t.kind === 'success' ? <CheckCircle2 size={16} /> : t.kind === 'error' || t.kind === 'danger' || t.kind === 'warning' ? <AlertTriangle size={16} /> : <Info size={16} />}
          <span className="grow">{t.message}</span>
          <button aria-label="Dismiss" onClick={() => { toastItems = toastItems.filter((x) => x.id !== t.id); notifyToastListeners(); }}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((el) => el.offsetParent !== null);
    const initial = dialog?.querySelector<HTMLElement>('[autofocus]') ?? focusables()[0] ?? dialog;
    initial?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); dialog?.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-header">
          <div className="modal-title" id={titleId}>{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div>{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, busy, onConfirm, onCancel }: { title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal title={title} onClose={onCancel} footer={<>
      <button className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
      <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</button>
    </>}>
      <div className="muted" style={{ fontSize: 13.5 }}>{message}</div>
    </Modal>
  );
}

// ---------- Markdown ----------
export function Markdown({ md, className = '' }: { md: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(md), [md]);
  return <div className={`md ${className}`} dangerouslySetInnerHTML={{ __html: html }} onClick={(e) => {
    const a = (e.target as HTMLElement).closest('a');
    if (a && a.getAttribute('href')?.startsWith('http')) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
  }} />;
}

// ---------- Privacy controls ----------
export const PRIVACY_HELP: Record<keyof PrivacyFlags, { label: string; help: string }> = {
  aiAccessible: { label: 'AI-accessible', help: 'Your configured AI providers may use this record as context. Restricted records are always excluded.' },
  kbEligible: { label: 'Knowledgebase-eligible', help: 'This record can be proposed for the Knowledgebase (you still approve each proposal in the review queue).' },
  shareable: { label: 'Shareable', help: 'Allows sharing this record with another account (view, comment or edit).' },
  restricted: { label: 'Restricted', help: 'Maximum privacy: excluded from AI and knowledgebase regardless of other settings. Sharing requires explicit confirmation.' },
};
export function PrivacyControls({ value, onChange, compact }: { value: PrivacyFlags | undefined | null; onChange: (next: PrivacyFlags) => void; compact?: boolean }) {
  const v: PrivacyFlags = { ...DEFAULT_PRIVACY, ...(value ?? {}) };
  const toggle = (key: keyof PrivacyFlags, checked: boolean) => onChange({ ...v, [key]: checked });
  const keys: (keyof PrivacyFlags)[] = compact ? ['aiAccessible', 'restricted'] : ['aiAccessible', 'kbEligible', 'shareable', 'restricted'];
  return (
    <div>
      {keys.map((key) => (
        <div className="privacy-row" key={key}>
          <div className="grow">
            <div className="label">{PRIVACY_HELP[key].label}</div>
            {!compact && <div className="hint">{PRIVACY_HELP[key].help}</div>}
          </div>
          <label className="check" style={{ marginTop: 2 }}>
            <input type="checkbox" checked={Boolean(v[key])} onChange={(e) => toggle(key, e.target.checked)} aria-label={PRIVACY_HELP[key].label} />
          </label>
        </div>
      ))}
      {v.restricted && <div className="hint" style={{ marginTop: 8 }}>Restricted records are never sent to AI providers and never proposed for the Knowledgebase.</div>}
    </div>
  );
}

// ---------- Tag input ----------
export function TagInput({ value, onChange, placeholder = 'Add and press Enter' }: { value: string[]; onChange: (next: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('');
  const commit = (raw: string) => {
    const parts = raw.split(',').map((s) => s.trim().replace(/^#/, '')).filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const p of parts) if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
    onChange(next); setDraft('');
  };
  return (
    <div>
      <div className="row wrap" style={{ gap: 5, marginBottom: value.length ? 6 : 0 }}>
        {value.map((t) => (
          <span className="tag" key={t}>{t}<button className="link-btn" style={{ color: 'inherit', display: 'inline-flex', padding: 0 }} onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}><X size={11} /></button></span>
        ))}
      </div>
      <input className="input input-sm" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(draft); }
        else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
      }} onBlur={() => commit(draft)} />
    </div>
  );
}

// ---------- Small building blocks ----------
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--accent)', marginBottom: 10 }}>{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="loading-block"><span className="spinner" /> {label}</div>;
}
export function Check({ checked }: { checked: boolean }) {
  return <span style={{ display: 'inline-flex', color: checked ? 'var(--success)' : 'var(--faint)' }}><CheckCircle2 size={14} /></span>;
}
export function AddTagButton({ onClick, label }: { onClick: () => void; label: string }) {
  return <button className="btn btn-sm" onClick={onClick}><Plus size={13} /> {label}</button>;
}
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
export function useAutoResize(ref: React.RefObject<HTMLTextAreaElement>, value: string, max = 180) {
  useEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(max, el.scrollHeight)}px`;
  }, [ref, value, max]);
}
