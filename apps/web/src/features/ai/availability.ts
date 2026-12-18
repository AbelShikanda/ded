import type { AIStatus } from '../../api/client';

export interface AiAvailability {
  available: boolean;
  reason: string | null;
}

export function evaluateAiAvailability(
  mode: 'server' | 'local',
  aiPrefs: { enabled: boolean },
  status: AIStatus | null,
  loading = false,
): AiAvailability {
  if (mode === 'local') {
    return { available: false, reason: 'AI features require the API server. In local demo mode your diary stays on this device and no AI provider is called.' };
  }
  if (!aiPrefs.enabled) return { available: false, reason: 'AI is switched off in Settings → AI Assistant.' };
  if (!status) {
    return {
      available: false,
      reason: loading ? 'Checking AI provider configuration…' : 'AI status could not be confirmed. Check your connection or open Settings → AI Assistant.',
    };
  }
  if (!status.enabled) return { available: false, reason: 'AI record access is disabled in Settings → AI Assistant.' };
  if (!status.configured) return { available: false, reason: 'No AI provider is configured yet. Add one in Settings → AI Assistant.' };
  if (!status.primaryProviderId) return { available: false, reason: 'No primary AI provider is selected. Configure one in Settings → AI Assistant.' };
  return { available: true, reason: null };
}
