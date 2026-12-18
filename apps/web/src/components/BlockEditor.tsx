import { useRef, useState } from 'react';
import type { BlockType, DiaryBlock } from '@ded/shared';
import { GripVertical, X, Plus, ChevronUp, ChevronDown, Image as ImageIcon, FileText, Mic, Square, Link2, Quote, ListChecks, Heading, Type, BookMarked } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { storeAndUploadFile } from '../lib/records';
import { newId } from '../lib/ids';
import { AttachmentMedia } from './AttachmentMedia';
import { toast } from './ui';

const BLOCK_LABELS: Record<BlockType, string> = {
  text: 'Text', heading: 'Heading', checklist: 'Checklist', quote: 'Quote', image: 'Image', document: 'Document', link: 'Link', voice: 'Voice note', reference: 'Reference',
};
const BLOCK_ICONS: Record<BlockType, JSX.Element> = {
  text: <Type size={12} />, heading: <Heading size={12} />, checklist: <ListChecks size={12} />, quote: <Quote size={12} />,
  image: <ImageIcon size={12} />, document: <FileText size={12} />, link: <Link2 size={12} />, voice: <Mic size={12} />, reference: <BookMarked size={12} />,
};

function makeBlock(type: BlockType): DiaryBlock {
  const id = newId('blk');
  switch (type) {
    case 'heading': return { id, type, text: '', level: 2 };
    case 'checklist': return { id, type, items: [{ id: newId('itm'), text: '', done: false }] };
    case 'quote': return { id, type, text: '', attribution: '' };
    case 'image': return { id, type, caption: '' };
    case 'document': return { id, type, text: '', caption: '' };
    case 'link': return { id, type, text: '', url: '' };
    case 'voice': return { id, type, text: '' };
    case 'reference': return { id, type, refId: '', caption: '' };
    default: return { id, type: 'text', text: '' };
  }
}

export function BlockEditor({ value, onChange, onUploadingChange }: { value: DiaryBlock[]; onChange: (next: DiaryBlock[]) => void; onUploadingChange?: (busy: boolean) => void }) {
  const user = useAuthStore((s) => s.user);
  const mode = useAuthStore((s) => s.mode);
  const entries = useDataStore((s) => s.entries);
  const tasks = useDataStore((s) => s.tasks);
  const goals = useDataStore((s) => s.goals);
  const knowledge = useDataStore((s) => s.knowledge_items);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [recording, setRecording] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const patch = (id: string, changes: Partial<DiaryBlock>) => onChange(value.map((b) => (b.id === id ? { ...b, ...changes } : b)));
  const remove = (id: string) => onChange(value.filter((b) => b.id !== id));
  const clearDrag = () => { setDragIndex(null); setOverIndex(null); };
  const announceMove = (block: DiaryBlock, position: number) => {
    setAnnouncement(`${BLOCK_LABELS[block.type]} block moved to position ${position} of ${value.length}.`);
  };
  const move = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= value.length) return;
    const next = [...value]; [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
    announceMove(next[target], target + 1);
  };
  const startDrag = (e: React.DragEvent, index: number) => {
    setDragIndex(index); setOverIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-ded-block', String(index));
    e.dataTransfer.setData('text/plain', String(index));
  };
  const drop = (target: number, source?: number | null) => {
    const from = source ?? dragIndex;
    if (from === null || from === undefined || from === target || from < 0 || from >= value.length) { clearDrag(); return; }
    const next = [...value]; const [moved] = next.splice(from, 1); next.splice(target, 0, moved);
    onChange(next);
    announceMove(moved, target + 1);
    clearDrag();
  };

  const uploadInto = async (blockId: string, file: File, accept: string[], changes: (stored: { id: string; name: string; mime: string; size: number }) => Partial<DiaryBlock>, maxMb = 30) => {
    if (!user) return;
    if (!accept.some((a) => file.type.startsWith(a))) { toast('That file type is not supported here.', 'error'); return; }
    if (file.size > maxMb * 1024 * 1024) { toast(`File is larger than ${maxMb} MB.`, 'error'); return; }
    onUploadingChange?.(true);
    try {
      const stored = await storeAndUploadFile(user.id, file, file.name, file.type || 'application/octet-stream', mode);
      patch(blockId, { attachmentId: stored.id, ...changes(stored) });
    } catch (err: any) { toast(err?.message ?? 'Upload failed', 'error'); }
    finally { onUploadingChange?.(false); }
  };

  const toggleRecording = async (blockId: string) => {
    if (!user) return;
    if (recording === blockId) {
      recorderRef.current?.stop();
      setRecording(null);
      return;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast('Voice recording is not supported in this browser.', 'error'); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          onUploadingChange?.(true);
          try {
            const stored = await storeAndUploadFile(user.id, blob, `voice-note-${Date.now()}.webm`, blob.type, mode);
            patch(blockId, { attachmentId: stored.id });
            toast('Voice note saved locally.', 'success');
          } catch (err: any) { toast(err?.message ?? 'Could not save recording', 'error'); }
          finally { onUploadingChange?.(false); }
        }
      };
      recorderRef.current = rec; rec.start(); setRecording(blockId);
    } catch {
      toast('Microphone permission was denied or unavailable.', 'error');
    }
  };

  const refOptions = [
    ...entries.slice(0, 60).map((e) => ({ id: e.id, label: `Entry: ${e.title || 'Untitled'}${e.date ? ` (${e.date})` : ''}` })),
    ...tasks.slice(0, 60).map((t) => ({ id: t.id, label: `Task: ${t.title}` })),
    ...goals.slice(0, 40).map((g) => ({ id: g.id, label: `Goal: ${g.title}` })),
    ...knowledge.slice(0, 40).map((k) => ({ id: k.id, label: `Knowledge: ${k.title}` })),
  ];
  return (
    <div className="block-editor">
      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
      {value.map((b, i) => (
        <div
          key={b.id}
          className={`block-item ${dragIndex === i ? 'dragging' : ''} ${overIndex === i && dragIndex !== null ? 'drag-over' : ''}`}
          onDragOver={(e) => {
            if (dragIndex === null) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'move';
            if (overIndex !== i) setOverIndex(i);
          }}
          onDrop={(e) => {
            const raw = e.dataTransfer.getData('application/x-ded-block') || e.dataTransfer.getData('text/plain');
            const parsed = /^\d+$/.test(raw) ? Number(raw) : null;
            if (dragIndex === null && parsed === null) return;
            e.preventDefault();
            drop(i, dragIndex ?? parsed);
          }}
          onDragEnd={clearDrag}
        >
          <div className="block-tools">
            <span className="block-grip" draggable title="Drag to reorder" onDragStart={(e) => startDrag(e, i)} aria-hidden="true"><GripVertical size={14} /></span>
            <button type="button" title="Move up" aria-label={`Move ${BLOCK_LABELS[b.type]} block ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={13} /></button>
            <button type="button" title="Move down" aria-label={`Move ${BLOCK_LABELS[b.type]} block ${i + 1} down`} disabled={i === value.length - 1} onClick={() => move(i, 1)}><ChevronDown size={13} /></button>
            <button type="button" title="Remove block" aria-label={`Remove ${BLOCK_LABELS[b.type]} block ${i + 1}`} onClick={() => remove(b.id)}><X size={13} /></button>
          </div>
          {b.type === 'text' && (
            <textarea className="block-input" rows={2} placeholder="Write a note…" value={b.text ?? ''} onChange={(e) => patch(b.id, { text: e.target.value })} />
          )}
          {b.type === 'heading' && (
            <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
              <select className="select input-sm" style={{ width: 72, flex: '0 0 72px' }} value={b.level ?? 2} onChange={(e) => patch(b.id, { level: Number(e.target.value) as 1 | 2 | 3 })} aria-label="Heading level">
                <option value={1}>H1</option><option value={2}>H2</option><option value={3}>H3</option>
              </select>
              <input className={`block-input block-heading h${b.level ?? 2}`} placeholder="Heading" value={b.text ?? ''} onChange={(e) => patch(b.id, { text: e.target.value })} />
            </div>
          )}
          {b.type === 'checklist' && (
            <div>
              {(b.items ?? []).map((it) => (
                <div key={it.id} className={`checklist-row ${it.done ? 'done' : ''}`}>
                  <input type="checkbox" checked={it.done} onChange={(e) => patch(b.id, { items: (b.items ?? []).map((x) => x.id === it.id ? { ...x, done: e.target.checked } : x) })} aria-label="Checklist item done" />
                  <textarea className="block-input" rows={1} placeholder="Checklist item…" value={it.text} onChange={(e) => patch(b.id, { items: (b.items ?? []).map((x) => x.id === it.id ? { ...x, text: e.target.value } : x) })} />
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} title="Remove item" onClick={() => patch(b.id, { items: (b.items ?? []).filter((x) => x.id !== it.id) })}><X size={12} /></button>
                </div>
              ))}
              <button type="button" className="link-btn small" style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => patch(b.id, { items: [...(b.items ?? []), { id: newId('itm'), text: '', done: false }] })}><Plus size={12} /> Add item</button>
            </div>
          )}
          {b.type === 'quote' && (
            <div className="block-quote">
              <textarea className="block-input" rows={2} placeholder="A quote or passage…" value={b.text ?? ''} onChange={(e) => patch(b.id, { text: e.target.value })} />
              <input className="block-input attr" placeholder="Attribution (optional)" value={b.attribution ?? ''} onChange={(e) => patch(b.id, { attribution: e.target.value })} />
            </div>
          )}
          {b.type === 'image' && (
            <div className="stack-sm">
              <AttachmentMedia attachmentId={b.attachmentId} kind="image" name={b.caption} />
              <div className="row wrap">
                <label className="btn btn-sm"><ImageIcon size={13} /> {b.attachmentId ? 'Replace image' : 'Choose image'}
                  <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadInto(b.id, f, ['image/'], (s) => ({ caption: b.caption || s.name }), 12); }} />
                </label>
                <input className="input input-sm grow" placeholder="Caption" value={b.caption ?? ''} onChange={(e) => patch(b.id, { caption: e.target.value })} />
              </div>
            </div>
          )}
          {b.type === 'document' && (
            <div className="stack-sm">
              <div className="row wrap">
                <label className="btn btn-sm"><FileText size={13} /> {b.attachmentId ? 'Replace document' : 'Attach document'}
                  <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadInto(b.id, f, ['application/', 'text/', 'image/'], () => ({ text: f.name }), 40); }} />
                </label>
                <span className="small muted truncate grow">{b.text || (b.attachmentId ? 'Attached document' : 'PDF, DOCX, TXT, CSV, XLSX, images…')}</span>
              </div>
              <input className="input input-sm" placeholder="Caption" value={b.caption ?? ''} onChange={(e) => patch(b.id, { caption: e.target.value })} />
            </div>
          )}
          {b.type === 'link' && (
            <div className="stack-sm">
              <input className="input input-sm" placeholder="Label" value={b.text ?? ''} onChange={(e) => patch(b.id, { text: e.target.value })} />
              <input className="input input-sm" placeholder="https://…" value={b.url ?? ''} onChange={(e) => patch(b.id, { url: e.target.value })} />
              {b.url && <a className="small" href={/^https?:\/\//i.test(b.url) ? b.url : `https://${b.url}`} target="_blank" rel="noopener noreferrer">Open link ↗</a>}
            </div>
          )}
          {b.type === 'voice' && (
            <div className="stack-sm">
              <div className="row wrap">
                <button type="button" className={`btn btn-sm ${recording === b.id ? 'btn-danger' : ''}`} onClick={() => void toggleRecording(b.id)}>
                  {recording === b.id ? <><Square size={12} /> Stop recording</> : <><Mic size={13} /> {b.attachmentId ? 'Record again' : 'Record voice note'}</>}
                </button>
                {recording === b.id && <span className="pill danger"><span className="badge-dot err" /> Recording…</span>}
              </div>
              <AttachmentMedia attachmentId={b.attachmentId} kind="audio" name="Voice note" />
              <textarea className="block-input" rows={2} placeholder="Optional note or transcript…" value={b.text ?? ''} onChange={(e) => patch(b.id, { text: e.target.value })} />
            </div>
          )}
          {b.type === 'reference' && (
            <div className="stack-sm">
              <select className="select input-sm" value={b.refId ?? ''} onChange={(e) => {
                const id = e.target.value;
                const opt = refOptions.find((o) => o.id === id);
                patch(b.id, { refId: id, caption: opt ? opt.label : b.caption });
              }}>
                <option value="">Select a record to reference…</option>
                {refOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <input className="input input-sm" placeholder="Reference note" value={b.caption ?? ''} onChange={(e) => patch(b.id, { caption: e.target.value })} />
            </div>
          )}
        </div>
      ))}
      <div className="block-add">
        {(Object.keys(BLOCK_LABELS) as BlockType[]).map((type) => (
          <button type="button" key={type} onClick={() => onChange([...value, makeBlock(type)])}>{BLOCK_ICONS[type]} {BLOCK_LABELS[type]}</button>
        ))}
      </div>
    </div>
  );
}
