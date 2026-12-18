import crypto from 'node:crypto';
import type { DB } from '../../db/index.js';
import type { AppConfig } from '../../config.js';
import type { AICapabilityFlags, UserPreferences } from '@ded/shared';
import { AI_PROVIDER_CATALOG, mergePreferences } from '@ded/shared';
import { decryptSecret } from '../../lib/crypto.js';
import { HttpError } from '../../lib/errors.js';
import { getAdapter, AIProviderError, estimateTokens, type AIMessage } from './index.js';

export type CapabilityKey = keyof AICapabilityFlags;

export function loadUserPrefs(db: DB, userId: string): UserPreferences {
  const row = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(userId) as any;
  return mergePreferences(row ? JSON.parse(row.data) : {});
}

export function monthUsageTokens(db: DB, userId: string): number {
  const start = new Date();
  const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)).toISOString();
  const row = db.prepare('SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS total FROM ai_usage WHERE user_id = ? AND created_at >= ?').get(userId, monthStart) as any;
  return Number(row?.total ?? 0);
}

function recordUsage(db: DB, userId: string, provider: string, model: string, capability: string, inputTokens: number, outputTokens: number, success: boolean, error?: string) {
  db.prepare(`INSERT INTO ai_usage (id, user_id, provider, model, capability, input_tokens, output_tokens, success, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(`use_${crypto.randomUUID()}`, userId, provider, model, capability, inputTokens, outputTokens, success ? 1 : 0, error ? error.slice(0, 500) : null, new Date().toISOString());
}

export interface ProviderRow {
  id: string;
  user_id: string;
  provider: string;
  label: string;
  base_url: string | null;
  model: string;
  api_key_enc: string | null;
  enabled: number;
  settings: string;
  created_at: string;
  updated_at: string;
}

export function resolveProviderCandidates(db: DB, prefs: UserPreferences, userId: string): ProviderRow[] {
  const rows = db.prepare('SELECT * FROM ai_provider_configs WHERE user_id = ? AND enabled = 1').all(userId) as ProviderRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: ProviderRow[] = [];
  const primary = prefs.ai.primaryProviderId ? byId.get(prefs.ai.primaryProviderId) : undefined;
  const fallback = prefs.ai.fallbackProviderId ? byId.get(prefs.ai.fallbackProviderId) : undefined;
  if (primary) out.push(primary);
  if (fallback && fallback.id !== primary?.id) out.push(fallback);
  for (const r of rows) {
    if (!out.find((x) => x.id === r.id)) out.push(r);
  }
  return out;
}

export interface CompletionResult {
  text: string;
  provider: string;
  providerId: string;
  providerLabel: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export async function runUserCompletion(
  db: DB, config: AppConfig, userId: string,
  params: { capability: CapabilityKey; capabilityLabel: string; messages: AIMessage[]; maxTokens?: number; temperature?: number }
): Promise<CompletionResult> {
  const prefs = loadUserPrefs(db, userId);
  if (!prefs.ai.enabled) {
    throw new HttpError(403, 'ai_disabled', 'AI features are disabled in your settings. Enable AI or use the deterministic tools instead.');
  }
  if (!prefs.ai.capabilities[params.capability]) {
    throw new HttpError(403, 'capability_disabled', `The AI capability "${params.capabilityLabel}" is disabled in your AI settings.`);
  }
  const limit = prefs.ai.monthlyTokenLimit;
  const used = monthUsageTokens(db, userId);
  if (limit > 0 && used >= limit) {
    throw new HttpError(429, 'ai_limit_reached', `Monthly AI usage limit reached (${used.toLocaleString()} / ${limit.toLocaleString()} tokens). Adjust the limit in Settings → AI.`);
  }
  const estimatedInput = params.messages.reduce((n, m) => n + estimateTokens(m.content), 0);
  if (limit > 0 && used + estimatedInput > limit) {
    throw new HttpError(429, 'ai_limit_reached', `This request would exceed your monthly AI usage limit (${used.toLocaleString()} / ${limit.toLocaleString()} tokens used).`);
  }
  const candidates = resolveProviderCandidates(db, prefs, userId);
  if (!candidates.length) {
    throw new HttpError(400, 'ai_not_configured', 'No AI provider is configured. Add a provider in Settings → AI, or use the deterministic tools without AI.');
  }
  const failures: string[] = [];
  let firstError: { status?: number; code?: string } = {};
  for (const row of candidates) {
    const catalog = AI_PROVIDER_CATALOG.find((c) => c.id === row.provider);
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(row.settings || '{}'); } catch { settings = {}; }
    const creds = {
      apiKey: row.api_key_enc ? decryptSecret(row.api_key_enc, config.appSecret) : '',
      baseUrl: row.base_url || catalog?.defaultBaseUrl || '',
      model: row.model || catalog?.defaultModel || '',
      settings,
    };
    const adapter = getAdapter(row.provider);
    const label = row.label || catalog?.label || row.provider;
    try {
      const result = await adapter.complete(creds, {
        model: creds.model,
        messages: params.messages,
        maxTokens: params.maxTokens ?? 1400,
        temperature: params.temperature ?? 0.25,
        opencodeProviderId: typeof settings.opencodeProviderId === 'string' ? settings.opencodeProviderId : undefined,
      });
      recordUsage(db, userId, row.provider, result.model || creds.model, params.capability, result.inputTokens, result.outputTokens, true);
      return { text: result.text, provider: row.provider, providerId: row.id, providerLabel: label, model: result.model || creds.model, usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens } };
    } catch (err: any) {
      const message = err instanceof AIProviderError ? err.message : `Provider request failed: ${err?.message ?? 'unknown error'}`;
      recordUsage(db, userId, row.provider, creds.model, params.capability, 0, 0, false, message);
      failures.push(`${label}: ${message}`);
      if (!firstError.status && err instanceof AIProviderError) firstError = { status: err.status, code: err.retryable ? 'provider_unavailable' : 'provider_error' };
      if (!firstError.code) firstError = { code: 'provider_error' };
    }
  }
  throw new HttpError(502, firstError.code ?? 'ai_provider_error', `AI provider request failed. ${failures.join(' | ')}`, { attempts: failures });
}
