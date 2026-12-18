import { describe, expect, it } from 'vitest';
import { evaluateAiAvailability } from '../availability';
import { capabilityOn } from '../../../hooks/useAi';

function status(overrides: Record<string, any> = {}) {
  return {
    enabled: true, recordAccess: true, capabilities: {}, primaryProviderId: 'aip_1', fallbackProviderId: null,
    providers: [{ id: 'aip_1', provider: 'openai', label: 'OpenAI', model: 'gpt-test' }],
    configured: true, monthlyTokenLimit: 200000, monthUsageTokens: 12, ...overrides,
  } as any;
}

describe('evaluateAiAvailability', () => {
  it('explains local-mode unavailability', () => {
    expect(evaluateAiAvailability('local', { enabled: true }, status())).toMatchObject({ available: false, reason: expect.stringMatching(/local demo mode/i) });
  });

  it('reports AI switched off before checking provider state', () => {
    expect(evaluateAiAvailability('server', { enabled: false }, status())).toMatchObject({ available: false, reason: expect.stringMatching(/switched off/i) });
  });

  it('distinguishes loading from a failed status check', () => {
    expect(evaluateAiAvailability('server', { enabled: true }, null, true)).toMatchObject({ available: false, reason: expect.stringMatching(/Checking/i) });
    expect(evaluateAiAvailability('server', { enabled: true }, null, false)).toMatchObject({ available: false, reason: expect.stringMatching(/could not be confirmed/i) });
  });

  it('requires server record access, a configured provider and a primary provider', () => {
    expect(evaluateAiAvailability('server', { enabled: true }, status({ enabled: false }))).toMatchObject({ available: false, reason: expect.stringMatching(/record access is disabled/i) });
    expect(evaluateAiAvailability('server', { enabled: true }, status({ configured: false }))).toMatchObject({ available: false, reason: expect.stringMatching(/No AI provider/i) });
    expect(evaluateAiAvailability('server', { enabled: true }, status({ primaryProviderId: null }))).toMatchObject({ available: false, reason: expect.stringMatching(/No primary/i) });
    expect(evaluateAiAvailability('server', { enabled: true }, status())).toEqual({ available: true, reason: null });
  });
});

describe('capabilityOn', () => {
  it('requires both local preference and server-reported capability', () => {
    const prefs = { capabilities: { personalAssistant: true, research: false } } as any;
    expect(capabilityOn(prefs, status({ capabilities: { personalAssistant: true, research: true } }), 'personalAssistant')).toBe(true);
    expect(capabilityOn(prefs, status({ capabilities: { personalAssistant: true } }), 'research')).toBe(false);
    expect(capabilityOn(prefs, status({ capabilities: { personalAssistant: false } }), 'personalAssistant')).toBe(false);
    expect(capabilityOn(prefs, null, 'personalAssistant')).toBe(true);
  });
});
