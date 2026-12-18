import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AI_CAPABILITIES, AI_PROVIDER_CATALOG, normalizePrivacy, type ProposedAction, type SourceRef,
  type UserPreferences, isAiEligible,
} from '@ded/shared';
import type { AppContext } from '../context.js';
import { audit, getAuth, requireAuth } from '../lib/http.js';
import { parseBody } from '../lib/validate.js';
import { badRequest, conflict, HttpError, notFound } from '../lib/errors.js';
import { decryptSecret, encryptSecret, maskSecret } from '../lib/crypto.js';
import { getAdapter } from '../services/ai/index.js';
import { buildSystemPrompt, extractActions, extractCitedSources } from '../services/ai/prompts.js';
import { loadUserPrefs, monthUsageTokens, runUserCompletion, type CapabilityKey } from '../services/ai/run.js';
import { buildUserContext } from '../services/context.js';
import { getOwnedRow, listOwnedRows, rowToData } from '../services/sync.js';

const capabilityKeyByLabel: Record<string, CapabilityKey> = {
  personalAssistant: 'personalAssistant', diaryAssist: 'diaryAssist', dailyBriefing: 'dailyBriefing',
  historicalAnalysis: 'historicalAnalysis', knowledgeRetrieval: 'knowledgeRetrieval',
  research: 'research', recommendations: 'recommendations', reportGeneration: 'reportGeneration',
};

function todayLocal(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function sanitizeProvider(row: any) {
  let masked = '';
  let hasKey = false;
  if (row.api_key_enc) {
    hasKey = true;
    masked = '••••••••';
  }
  let settings: Record<string, unknown> = {};
  try { settings = JSON.parse(row.settings || '{}'); } catch { /* ignore */ }
  return {
    id: row.id, provider: row.provider, label: row.label, baseUrl: row.base_url, model: row.model,
    enabled: Boolean(row.enabled), hasKey, maskedKey: masked, settings, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export function registerAiRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;

  app.get('/providers', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const rows = db.prepare('SELECT * FROM ai_provider_configs WHERE user_id = ? ORDER BY created_at ASC').all(auth.userId) as any[];
    return { providers: rows.map(sanitizeProvider), catalog: AI_PROVIDER_CATALOG };
  });

  app.post('/providers', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({
      id: z.string().optional(),
      provider: z.enum(AI_PROVIDER_CATALOG.map((c) => c.id) as [string, ...string[]]),
      label: z.string().trim().max(120).optional(),
      baseUrl: z.string().trim().max(500).optional().nullable(),
      model: z.string().trim().max(200).optional(),
      apiKey: z.string().max(4000).optional(),
      clearKey: z.boolean().optional(),
      enabled: z.boolean().optional(),
      settings: z.record(z.unknown()).optional(),
    }), req.body);
    const catalog = AI_PROVIDER_CATALOG.find((c) => c.id === body.provider);
    if (!catalog) throw badRequest('Unknown provider');
    const now = new Date().toISOString();
    let id = body.id;
    let existing: any = null;
    if (id) {
      existing = db.prepare('SELECT * FROM ai_provider_configs WHERE id = ? AND user_id = ?').get(id, auth.userId);
      if (!existing) throw notFound('Provider configuration not found');
    }
    const baseUrl = body.baseUrl === undefined ? (existing?.base_url ?? catalog.defaultBaseUrl) : (body.baseUrl || null);
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw badRequest('Base URL must start with http:// or https://');
    const model = body.model === undefined ? (existing?.model ?? catalog.defaultModel) : body.model;
    const label = body.label === undefined ? (existing?.label ?? catalog.label) : body.label;
    let enc = existing?.api_key_enc ?? null;
    if (body.clearKey) enc = null;
    if (body.apiKey && body.apiKey.trim().length > 0) enc = encryptSecret(body.apiKey.trim(), config.appSecret);
    let settingsJson = existing?.settings ?? '{}';
    if (body.settings !== undefined) settingsJson = JSON.stringify(body.settings);
    const enabled = body.enabled === undefined ? (existing ? existing.enabled : 1) : body.enabled ? 1 : 0;
    if (existing) {
      db.prepare(`UPDATE ai_provider_configs SET provider = ?, label = ?, base_url = ?, model = ?, api_key_enc = ?, enabled = ?, settings = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
        .run(body.provider, label, baseUrl, model, enc, enabled, settingsJson, now, existing.id, auth.userId);
    } else {
      id = `aip_${crypto.randomUUID()}`;
      db.prepare(`INSERT INTO ai_provider_configs (id, user_id, provider, label, base_url, model, api_key_enc, enabled, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, auth.userId, body.provider, label, baseUrl, model, enc, enabled, settingsJson, now, now);
    }
    // Auto-select primary if none set
    const prefs = loadUserPrefs(db, auth.userId);
    if (!prefs.ai.primaryProviderId) {
      prefs.ai.primaryProviderId = id!;
      db.prepare('UPDATE user_preferences SET data = ?, updated_at = ? WHERE user_id = ?').run(JSON.stringify(prefs), now, auth.userId);
    }
    audit(db, auth.userId, 'ai_provider_saved', `${body.provider} (${label})`, req);
    const row = db.prepare('SELECT * FROM ai_provider_configs WHERE id = ?').get(id);
    return reply.code(existing ? 200 : 201).send({ provider: sanitizeProvider(row) });
  });

  app.delete('/providers/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM ai_provider_configs WHERE id = ? AND user_id = ?').get(id, auth.userId);
    if (!row) throw notFound('Provider configuration not found');
    db.prepare('DELETE FROM ai_provider_configs WHERE id = ? AND user_id = ?').run(id, auth.userId);
    const prefs = loadUserPrefs(db, auth.userId);
    let changed = false;
    if (prefs.ai.primaryProviderId === id) { prefs.ai.primaryProviderId = null; changed = true; }
    if (prefs.ai.fallbackProviderId === id) { prefs.ai.fallbackProviderId = null; changed = true; }
    if (changed) db.prepare('UPDATE user_preferences SET data = ?, updated_at = ? WHERE user_id = ?').run(JSON.stringify(prefs), new Date().toISOString(), auth.userId);
    return { ok: true };
  });

  app.post('/providers/:id/test', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM ai_provider_configs WHERE id = ? AND user_id = ?').get(id, auth.userId) as any;
    if (!row) throw notFound('Provider configuration not found');
    const catalog = AI_PROVIDER_CATALOG.find((c) => c.id === row.provider);
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(row.settings || '{}'); } catch { /* ignore */ }
    const creds = {
      apiKey: row.api_key_enc ? decryptSecret(row.api_key_enc, config.appSecret) : '',
      baseUrl: row.base_url || catalog?.defaultBaseUrl || '',
      model: row.model || catalog?.defaultModel || '',
      settings,
    };
    const started = Date.now();
    try {
      const adapter = getAdapter(row.provider);
      const result = await adapter.test(creds);
      return { ok: true, latencyMs: Date.now() - started, reply: result.reply, model: result.model, provider: row.provider };
    } catch (err: any) {
      return { ok: false, latencyMs: Date.now() - started, error: String(err?.message ?? 'Connection test failed').slice(0, 600), provider: row.provider };
    }
  });

  app.get('/usage', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const prefs = loadUserPrefs(db, auth.userId);
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
    const totals = db.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(input_tokens),0) AS input, COALESCE(SUM(output_tokens),0) AS output,
      COALESCE(SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END),0) AS successes FROM ai_usage WHERE user_id = ? AND created_at >= ?`).get(auth.userId, monthStart) as any;
    const recent = db.prepare('SELECT id, provider, model, capability, input_tokens, output_tokens, success, error, created_at FROM ai_usage WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(auth.userId) as any[];
    return {
      month: {
        requests: Number(totals.requests), inputTokens: Number(totals.input), outputTokens: Number(totals.output),
        totalTokens: Number(totals.input) + Number(totals.output), successes: Number(totals.successes),
        limit: prefs.ai.monthlyTokenLimit, usedPercent: prefs.ai.monthlyTokenLimit > 0 ? Math.min(100, Math.round(((Number(totals.input) + Number(totals.output)) / prefs.ai.monthlyTokenLimit) * 100)) : 0,
      },
      recent: recent.map((r) => ({ id: r.id, provider: r.provider, model: r.model, capability: r.capability, inputTokens: r.input_tokens, outputTokens: r.output_tokens, success: Boolean(r.success), error: r.error, createdAt: r.created_at })),
    };
  });

  app.get('/status', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const prefs = loadUserPrefs(db, auth.userId);
    const providers = db.prepare('SELECT * FROM ai_provider_configs WHERE user_id = ? AND enabled = 1 ORDER BY created_at ASC').all(auth.userId).map(sanitizeProvider);
    return {
      enabled: prefs.ai.enabled,
      recordAccess: prefs.ai.recordAccess,
      capabilities: prefs.ai.capabilities,
      primaryProviderId: prefs.ai.primaryProviderId,
      fallbackProviderId: prefs.ai.fallbackProviderId,
      providers: providers.map((p: any) => ({ id: p.id, provider: p.provider, label: p.label, model: p.model })),
      configured: providers.length > 0,
      monthlyTokenLimit: prefs.ai.monthlyTokenLimit,
      monthUsageTokens: monthUsageTokens(db, auth.userId),
    };
  });

  app.post('/chat', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({
      conversationId: z.string().min(1),
      capability: z.enum(['personalAssistant', 'diaryAssist', 'historicalAnalysis', 'research', 'recommendations', 'reportGeneration', 'dailyBriefing', 'knowledgeRetrieval']).default('personalAssistant'),
      maxContextChars: z.number().int().min(2000).max(80000).optional(),
    }), req.body);
    const conv = getOwnedRow(db, 'ai_conversations', auth.userId, body.conversationId);
    if (!conv || conv.deleted_at) throw notFound('Conversation not found');
    const msgRows = db.prepare(`SELECT * FROM ai_messages WHERE user_id = ? AND conversation_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`).all(auth.userId, body.conversationId) as any[];
    const messages = msgRows.map((r) => rowToData('ai_messages', r) as any).filter((m) => m.role === 'user' || m.role === 'assistant');
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'user') throw badRequest('The latest message in the conversation must be from the user.', 'no_user_message');
    const prefs = loadUserPrefs(db, auth.userId);
    const capabilityLabel = AI_CAPABILITIES.find((c) => c.id === body.capability)?.label ?? body.capability;
    const wantsKnowledge = prefs.ai.capabilities.knowledgeRetrieval && ['personalAssistant', 'knowledgeRetrieval', 'research', 'historicalAnalysis', 'recommendations', 'reportGeneration'].includes(body.capability);
    const context = buildUserContext(db, auth.userId, prefs, {
      query: last.content,
      includeRecords: true,
      includeKnowledge: wantsKnowledge,
      includeDocuments: wantsKnowledge,
      maxChars: body.maxContextChars,
    });
    const system = buildSystemPrompt({
      userName: auth.name, today: todayLocal(), capability: capabilityLabel,
      contextText: context.text, sources: context.sources, mode: 'assistant',
    });
    const history = messages.slice(-12).map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content) }));
    const result = await runUserCompletion(db, config, auth.userId, {
      capability: body.capability,
      capabilityLabel,
      messages: [{ role: 'system', content: system }, ...history],
      maxTokens: 1600,
    });
    const { content, actions } = extractActions(result.text);
    const sources = extractCitedSources(content, context.sources);
    return {
      content,
      actions,
      sources,
      provider: result.provider,
      providerLabel: result.providerLabel,
      model: result.model,
      usage: result.usage,
    };
  });

  app.post('/analyze', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({
      capability: z.enum(['diaryAssist', 'historicalAnalysis', 'knowledgeRetrieval', 'research', 'recommendations', 'reportGeneration']),
      prompt: z.string().trim().min(2).max(12000),
      includeRecords: z.boolean().default(true),
      includeKnowledge: z.boolean().default(true),
      includeDocuments: z.boolean().default(true),
      maxContextChars: z.number().int().min(2000).max(60000).optional(),
    }), req.body);
    const prefs = loadUserPrefs(db, auth.userId);
    const capabilityLabel = AI_CAPABILITIES.find((c) => c.id === body.capability)?.label ?? body.capability;
    const wantsKnowledge = prefs.ai.capabilities.knowledgeRetrieval && (body.includeKnowledge || body.includeDocuments);
    const context = buildUserContext(db, auth.userId, prefs, {
      query: body.prompt,
      includeRecords: body.includeRecords,
      includeKnowledge: wantsKnowledge && body.includeKnowledge,
      includeDocuments: wantsKnowledge && body.includeDocuments,
      maxChars: body.maxContextChars,
    });
    const system = buildSystemPrompt({
      userName: auth.name, today: todayLocal(), capability: capabilityLabel,
      contextText: context.text, sources: context.sources, mode: 'research',
    }) + `\n\nTASK\n${body.prompt}\n\nOnly use the source records above. Clearly label factual records, inferences and recommendations, and cite sources with [S#] labels.`;
    const result = await runUserCompletion(db, config, auth.userId, {
      capability: body.capability, capabilityLabel,
      messages: [{ role: 'system', content: system }, { role: 'user', content: body.prompt }],
      maxTokens: 1800,
    });
    const sources = extractCitedSources(result.text, context.sources);
    return { content: result.text, sources, provider: result.provider, model: result.model, usage: result.usage, consultedCount: context.sources.length };
  });

  app.post('/research', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({
      query: z.string().trim().min(2).max(4000),
      instructions: z.string().max(4000).optional(),
      scope: z.object({ records: z.boolean().default(true), knowledge: z.boolean().default(true), documents: z.boolean().default(true) }).default({ records: true, knowledge: true, documents: true }),
    }), req.body);
    const prefs = loadUserPrefs(db, auth.userId);
    const context = buildUserContext(db, auth.userId, prefs, {
      query: body.query,
      includeRecords: body.scope.records,
      includeKnowledge: body.scope.knowledge,
      includeDocuments: body.scope.documents,
    });
    const system = buildSystemPrompt({
      userName: auth.name, today: todayLocal(), capability: 'Research workspace',
      contextText: context.text, sources: context.sources, mode: 'research',
    }) + `\n\nRESEARCH REQUEST\nQuestion: ${body.query}${body.instructions ? `\nInstructions: ${body.instructions}` : ''}\n\nProduce a structured research brief with: Key findings, Evidence (with [S#] citations), Inferences (labeled), Recommended next steps, and Gaps or limitations. Only use the source records provided. Clearly state that this analysis uses the user's own authorized records and no external web sources.`;
    const result = await runUserCompletion(db, config, auth.userId, {
      capability: 'research', capabilityLabel: 'Research',
      messages: [{ role: 'system', content: system }, { role: 'user', content: body.query }],
      maxTokens: 2200,
    });
    const sources = extractCitedSources(result.text, context.sources);
    return { content: result.text, sources, provider: result.provider, model: result.model, usage: result.usage, consultedCount: context.sources.length };
  });

  app.post('/briefing', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const prefs = loadUserPrefs(db, auth.userId);
    const context = buildUserContext(db, auth.userId, prefs, { query: '', includeRecords: true, includeKnowledge: false, includeDocuments: false, maxChars: 14000 });
    const system = buildSystemPrompt({
      userName: auth.name, today: todayLocal(), capability: 'Daily briefing',
      contextText: context.text, sources: context.sources, mode: 'briefing',
    });
    const result = await runUserCompletion(db, config, auth.userId, {
      capability: 'dailyBriefing', capabilityLabel: 'Daily briefings',
      messages: [{ role: 'system', content: system }, { role: 'user', content: 'Prepare my daily briefing for today from my authorized records.' }],
      maxTokens: 700,
    });
    const sources = extractCitedSources(result.text, context.sources);
    return { content: result.text, sources, provider: result.provider, model: result.model, usage: result.usage };
  });
}
