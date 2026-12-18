import { useRef, useState } from 'react';
import type { ProposedAction, SourceRef } from '@ded/shared';
import { Check, X, Sparkles, BookOpen } from 'lucide-react';
import { Markdown, toast } from './ui';
import { useAuthStore } from '../state/auth';
import { executeProposedAction, type ActionStatePatch } from '../features/ai/actions';

export interface AiContent { content: string; sources?: SourceRef[]; actions?: ProposedAction[]; provider?: string; model?: string; }

export function SourcesList({ sources }: { sources?: SourceRef[] }) {
  if (!sources?.length) return null;
  return (
    <>
      <div className="row" style={{ gap: 5, marginTop: 10, color: 'var(--muted)', fontSize: 11 }}>
        <BookOpen size={12} /> Sources
      </div>
      <div className="sources">
        {sources.map((s, i) => <span className="source-chip" key={`${s.id}-${i}`} title={s.snippet || s.title}>[S{i + 1}] {s.title}{s.date ? ` · ${s.date}` : ''}</span>)}
      </div>
    </>
  );
}

export type ActionChangeHandler = (actionId: string, patch: ActionStatePatch) => void | Promise<void>;

export function ActionCards({ actions, onActionChange }: { actions?: ProposedAction[]; onActionChange?: ActionChangeHandler }) {
  const ownerId = useAuthStore((s) => s.user?.id ?? null);
  const [states, setStates] = useState<Record<string, ActionStatePatch>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const busyRef = useRef<Record<string, boolean>>({});
  if (!actions?.length) return null;

  const settle = (a: ProposedAction, patch: ActionStatePatch) => {
    setStates((s) => ({ ...s, [a.id]: patch }));
    void Promise.resolve(onActionChange?.(a.id, patch)).catch(() => {});
  };
  const confirm = async (a: ProposedAction) => {
    if (!ownerId || busyRef.current[a.id]) return;
    busyRef.current[a.id] = true;
    setBusy((b) => ({ ...b, [a.id]: true }));
    try {
      const result = await executeProposedAction(ownerId, a);
      settle(a, { status: 'confirmed', result });
      toast(result, 'success');
    } catch (err: any) {
      const result = err?.message ?? 'Action failed';
      settle(a, { status: 'failed', result });
      toast(result, 'error');
    } finally {
      delete busyRef.current[a.id];
      setBusy((b) => { const next = { ...b }; delete next[a.id]; return next; });
    }
  };
  const dismiss = (a: ProposedAction) => {
    if (busyRef.current[a.id]) return;
    settle(a, { status: 'dismissed', result: 'Dismissed — no changes were made.' });
  };

  return (
    <div>
      {actions.map((a) => {
        const st = states[a.id]?.status ?? a.status ?? 'pending';
        const result = states[a.id]?.result ?? a.result;
        const working = Boolean(busy[a.id]);
        return (
          <div key={a.id} className={`action-card ${st === 'confirmed' ? 'done' : st === 'dismissed' || st === 'failed' ? 'dismissed' : ''}`}>
            <Sparkles size={15} style={{ marginTop: 2, color: 'var(--accent)', flex: '0 0 15px' }} />
            <div className="grow">
              <div className="action-title">{a.summary || a.type.replace(/_/g, ' ')}</div>
              <div className="action-params">Proposed action · {a.type.replace(/_/g, ' ')} — nothing happens until you confirm.</div>
              {a.params && Object.keys(a.params).length > 0 && (
                <div className="action-params">{Object.entries(a.params).slice(0, 6).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ')}</div>
              )}
              {result && <div className="small" style={{ marginTop: 6 }}>{result}</div>}
              {st === 'pending' && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn btn-primary btn-sm" disabled={!ownerId || working} onClick={() => void confirm(a)}><Check size={13} /> {working ? 'Confirming…' : 'Confirm'}</button>
                  <button className="btn btn-sm" disabled={working} onClick={() => dismiss(a)}><X size={13} /> Dismiss</button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AiResponse({ response, answerLabel = 'Assistant', onActionChange }: { response: AiContent; answerLabel?: string; onActionChange?: ActionChangeHandler }) {
  return (
    <div className="msg assistant">
      <div className="msg-avatar">D</div>
      <div className="msg-body">
        <div className="row between" style={{ marginBottom: 6 }}>
          <span className="eyebrow">{answerLabel}</span>
          {response.provider && <span className="tiny muted">{response.provider}{response.model ? ` · ${response.model}` : ''}</span>}
        </div>
        <Markdown md={response.content || '_No content returned._'} />
        <SourcesList sources={response.sources} />
        <ActionCards actions={response.actions} onActionChange={onActionChange} />
      </div>
    </div>
  );
}
