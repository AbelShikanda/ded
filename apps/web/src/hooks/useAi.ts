import { useCallback, useEffect, useState } from 'react';
import type { AICapabilityFlags } from '@ded/shared';
import { api, type AIStatus } from '../api/client';
import { useAuthStore } from '../state/auth';

export interface AiHook {
  mode: 'server' | 'local';
  status: AIStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  available: boolean;
  reason: string | null;
}

export function useAiStatus(): AiHook {
  const mode = useAuthStore((s) => s.mode);
  const prefs = useAuthStore((s) => s.preferences.ai);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [status, setStatus] = useState<AIStatus | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (mode !== 'server') { setStatus(null); return; }
    setLoading(true);
    try { setStatus(await api.ai.status()); }
    catch { setStatus(null); }
    finally { setLoading(false); }
  }, [mode]);

  useEffect(() => {
    if (userId) void refresh();
    const onChange = () => { void refresh(); };
    window.addEventListener('ded:ai-changed', onChange);
    return () => window.removeEventListener('ded:ai-changed', onChange);
  }, [userId, refresh]);

  let reason: string | null = null;
  if (mode === 'local') reason = 'AI features require the API server. In local demo mode your diary stays on this device and no AI provider is called.';
  else if (!prefs.enabled) reason = 'AI is switched off in Settings → AI & Privacy.';
  else if (status && !status.enabled) reason = 'AI record access is disabled in Settings → AI & Privacy.';
  else if (status && !status.configured) reason = 'No AI provider is configured yet. Add one in Settings → AI & Privacy.';
  else if (status && (!status.primaryProviderId)) reason = 'No primary AI provider is selected. Configure one in Settings → AI & Privacy.';

  return { mode, status, loading, refresh, available: mode === 'server' && Boolean(status?.configured) && Boolean(status?.primaryProviderId) && prefs.enabled && Boolean(status?.enabled), reason };
}

export function capabilityOn(prefs: { capabilities: AICapabilityFlags }, info: AIStatus | null, cap: keyof AICapabilityFlags): boolean {
  if (!prefs.capabilities[cap]) return false;
  if (info && info.capabilities && info.capabilities[cap] === false) return false;
  return true;
}
