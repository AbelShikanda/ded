import { useState } from 'react';
import type { ProposedAction, SourceRef } from '@ded/shared';
import { Check, X, Sparkles, BookOpen } from 'lucide-react';
import { Markdown, toast } from './ui';
import { useAuthStore } from '../state/auth';
import { executeProposedAction } from '../features/ai/actions';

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

export function ActionCards({ actions }: { actions?: ProposedAction[] }) {
  const ownerId = useAuthStore((s) => s.user?.id ?? null);
  const [states, setStates] = useState<Record<string, { status: 'pending' | 'confirmed' | 'dismissed' | 'failed'; result?: string }>>({});
  if (!actions?.length) return null;
  return (
    <div>
      {actions.map((a) => {
        const st = states[a.id]?.status ?? a.status ?? 'pending';
        const result = states[a.id]?.result ?? a.result;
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
                  <button className="btn btn-primary btn-sm" disabled={!ownerId} onClick={async () => {
                    if (!ownerId) return;
                    try {
                      const msg = await executeProposedAction(ownerId, a);
                      setStates((s) => ({ ...s, [a.id]: { status: 'confirmed', result: msg } }));
                      toast(msg, 'success');
                    } catch (err: any) {
                      const msg = err?.message ?? 'Action failed';
                      setStates((s) => ({ ...s, [a.id]: { status: 'failed', result: msg } }));
                      toast(msg, 'error');
                    }
                  }}><Check size={13} /> Confirm</button>
                  <button className="btn btn-sm" onClick={() => setStates((s) => ({ ...s, [a.id]: { status: 'dismissed' } }))}><X size={13} /> Dismiss</button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AiResponse({ response, answerLabel = 'Assistant' }: { response: AiContent; answerLabel?: string }) {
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
        <ActionCards actions={response.actions} />
      </div>
    </div>
  );
}
