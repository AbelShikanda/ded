import { useEffect, useState } from 'react';
import { FileText, Volume2 } from 'lucide-react';
import { api } from '../api/client';
import { getLocalFile } from '../lib/records';
import { useAuthStore } from '../state/auth';

export function useAttachmentUrl(attachmentId: string | null | undefined): string | null {
  const user = useAuthStore((s) => s.user);
  const mode = useAuthStore((s) => s.mode);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoked = false; let objectUrl: string | null = null;
    if (!attachmentId || !user) { setUrl(null); return; }
    (async () => {
      const local = await getLocalFile(user.id, attachmentId);
      if (local && !revoked) {
        objectUrl = URL.createObjectURL(local.blob);
        setUrl(objectUrl);
        return;
      }
      if (mode === 'server' && !attachmentId.startsWith('fil_') && !revoked) setUrl(api.files.url(attachmentId));
      else if (mode === 'server' && !revoked) setUrl(api.files.url(attachmentId));
      else if (!revoked) setUrl(null);
    })().catch(() => { if (!revoked) setUrl(null); });
    return () => { revoked = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachmentId, user?.id, mode]);
  return url;
}

export function AttachmentMedia({ attachmentId, kind, name }: { attachmentId?: string | null; kind: 'image' | 'audio'; name?: string }) {
  const url = useAttachmentUrl(attachmentId);
  if (!attachmentId) {
    return <div className="small muted" style={{ padding: '10px 0' }}>{kind === 'image' ? 'No image attached yet.' : 'No audio attached yet.'}</div>;
  }
  if (!url) {
    return <div className="row small muted" style={{ padding: '6px 0' }}>{kind === 'image' ? <FileText size={14} /> : <Volume2 size={14} />} {name || 'Attachment unavailable on this device (binary not stored here).'}</div>;
  }
  if (kind === 'image') return <img src={url} alt={name || 'Attachment'} style={{ maxWidth: '100%', maxHeight: 340, borderRadius: 8, display: 'block' }} />;
  return <audio controls src={url} style={{ width: '100%', maxWidth: 380 }} />;
}
