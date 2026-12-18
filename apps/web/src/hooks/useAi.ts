import { useCallback, useEffect, useState } from 'react';
import type { AICapabilityFlags } from '@ded/shared';
import { api, type AIStatus } from '../api/client';
import { useAuthStore } from '../state/auth';
import { evaluateAiAvailability } from '../features/ai/availability';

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

  const availability = evaluateAiAvailability(mode, prefs, status, loading);
  return { mode, status, loading, refresh, ...availability };
}

export function capabilityOn(prefs: { capabilities: AICapabilityFlags }, info: AIStatus | null, cap: keyof AICapabilityFlags): boolean {
  if (!prefs.capabilities[cap]) return false;
  if (info && info.capabilities && info.capabilities[cap] === false) return false;
  return true;
}
