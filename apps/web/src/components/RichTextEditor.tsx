import { useCallback, useEffect, useRef, useState } from 'react';
import { Bold, Italic, Underline, Strikethrough, List, ListOrdered, Quote, Minus, Link2, Image as ImageIcon, Heading1, Heading2, Heading3 } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { storeAndUploadFile } from '../lib/records';
import { toast } from './ui';

interface Props {
  value: string;
  onChange: (html: string, text: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  minHeight?: number;
  editable?: boolean;
  toolbar?: boolean;
  onUploadingChange?: (busy: boolean) => void;
}

export function RichTextEditor({ value, onChange, onBlur, placeholder = 'Write…', autoFocus, minHeight = 180, editable = true, toolbar = true, onUploadingChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(value);
  const [active, setActive] = useState<Record<string, boolean>>({});
  const user = useAuthStore((s) => s.user);
  const mode = useAuthStore((s) => s.mode);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (document.activeElement === el && value === lastEmitted.current) return;
    if (el.innerHTML !== (value || '')) el.innerHTML = value || '';
    lastEmitted.current = value;
  }, [value]);

  useEffect(() => {
    if (autoFocus && ref.current) {
      ref.current.focus();
      const sel = window.getSelection(); const range = document.createRange();
      range.selectNodeContents(ref.current); range.collapse(false); sel?.removeAllRanges(); sel?.addRange(range);
    }
  }, [autoFocus]);

  const emit = useCallback(() => {
    const el = ref.current; if (!el) return;
    let html = el.innerHTML;
    if (html === '<br>' || html === '<p><br></p>' || html === '<div><br></div>') html = '';
    lastEmitted.current = html;
    onChange(html, el.innerText ?? el.textContent ?? '');
  }, [onChange]);

  const updateActive = useCallback(() => {
    if (!editable) return;
    try {
      const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
      setActive({ bold: q('bold'), italic: q('italic'), underline: q('underline'), strikeThrough: q('strikeThrough'), insertUnorderedList: q('insertUnorderedList'), insertOrderedList: q('insertOrderedList') });
    } catch { /* ignore */ }
  }, [editable]);

  useEffect(() => {
    document.addEventListener('selectionchange', updateActive);
    return () => document.removeEventListener('selectionchange', updateActive);
  }, [updateActive]);

  const exec = (cmd: string, arg?: string) => {
    ref.current?.focus();
    try { document.execCommand('styleWithCSS', false, 'false'); } catch { /* ignore */ }
    document.execCommand(cmd, false, arg);
    emit(); updateActive();
  };
  const formatBlock = (tag: string) => {
    ref.current?.focus();
    try { document.execCommand('formatBlock', false, `<${tag}>`); } catch { /* ignore */ }
    emit(); updateActive();
  };
  const insertLink = () => {
    const url = window.prompt('Link URL (https://…)');
    if (!url) return;
    const safe = /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    exec('createLink', safe);
  };
  const insertImageFile = async (file: File) => {
    if (!user) return;
    if (!file.type.startsWith('image/')) { toast('Please choose an image file.', 'error'); return; }
    if (file.size > 12 * 1024 * 1024) { toast('Image is larger than 12 MB. Choose a smaller image or use the Document block for large files.', 'error'); return; }
    onUploadingChange?.(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Could not read image'));
        reader.readAsDataURL(file);
      });
      const stored = await storeAndUploadFile(user.id, file, file.name || 'image', file.type, mode);
      ref.current?.focus();
      document.execCommand('insertHTML', false, `<img src="${dataUrl}" data-file-id="${stored.id}" alt="${file.name.replace(/"/g, '')}"><p><br></p>`);
      emit();
    } catch (err: any) { toast(err?.message ?? 'Image insert failed', 'error'); }
    finally { onUploadingChange?.(false); }
  };

  return (
    <div className="rich-editor">
      {editable && toolbar && (
        <div className="rich-toolbar" role="toolbar" aria-label="Formatting">
          <button type="button" className={active.bold ? 'active' : ''} title="Bold (Ctrl+B)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}><Bold size={14} /></button>
          <button type="button" className={active.italic ? 'active' : ''} title="Italic (Ctrl+I)" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}><Italic size={14} /></button>
          <button type="button" className={active.underline ? 'active' : ''} title="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')}><Underline size={14} /></button>
          <button type="button" className={active.strikeThrough ? 'active' : ''} title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('strikeThrough')}><Strikethrough size={14} /></button>
          <span className="sep" />
          <button type="button" title="Heading 1" onMouseDown={(e) => e.preventDefault()} onClick={() => formatBlock('h1')}><Heading1 size={15} /></button>
          <button type="button" title="Heading 2" onMouseDown={(e) => e.preventDefault()} onClick={() => formatBlock('h2')}><Heading2 size={15} /></button>
          <button type="button" title="Heading 3" onMouseDown={(e) => e.preventDefault()} onClick={() => formatBlock('h3')}><Heading3 size={15} /></button>
          <button type="button" title="Paragraph" onMouseDown={(e) => e.preventDefault()} onClick={() => formatBlock('p')} style={{ fontSize: 11, fontWeight: 600 }}>¶</button>
          <span className="sep" />
          <button type="button" className={active.insertUnorderedList ? 'active' : ''} title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')}><List size={15} /></button>
          <button type="button" className={active.insertOrderedList ? 'active' : ''} title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertOrderedList')}><ListOrdered size={15} /></button>
          <button type="button" title="Quote" onMouseDown={(e) => e.preventDefault()} onClick={() => formatBlock('blockquote')}><Quote size={14} /></button>
          <button type="button" title="Divider" onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertHorizontalRule')}><Minus size={15} /></button>
          <span className="sep" />
          <button type="button" title="Insert link" onMouseDown={(e) => e.preventDefault()} onClick={insertLink}><Link2 size={14} /></button>
          <button type="button" title="Insert image" onMouseDown={(e) => e.preventDefault()} onClick={() => fileInput.current?.click()}><ImageIcon size={14} /></button>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void insertImageFile(f); }} />
        </div>
      )}
      <div
        ref={ref}
        className="rich-text"
        contentEditable={editable}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        data-placeholder={placeholder}
        style={{ minHeight }}
        onInput={emit}
        onBlur={() => { emit(); onBlur?.(); }}
        onPaste={(e) => {
          if (!editable) return;
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          if (text) document.execCommand('insertText', false, text);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); exec('bold'); }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); exec('italic'); }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') { e.preventDefault(); exec('underline'); }
        }}
      />
    </div>
  );
}
