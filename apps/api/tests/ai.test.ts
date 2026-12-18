import { describe, it, expect, afterEach, vi } from 'vitest';
import { createTestApp, h, makeEntry, pushOps, registerUser, nowIso, type TestCtx } from './helpers.js';
import { extractActions } from '../src/services/ai/prompts.js';

let ctx: TestCtx;
afterEach(async () => { vi.unstubAllGlobals(); if (ctx) await ctx.cleanup(); });

function openAiResponse(content: string, model = 'gpt-test') {
  return new Response(JSON.stringify({
    model,
    choices: [{ message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 120, completion_tokens: 45 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

async function setupConversation(app: TestCtx, cookie: string, convId: string, messageId: string, text: string) {
  const now = nowIso();
  const res = await pushOps(app, cookie, [
    { entity: 'ai_conversations', id: convId, op: 'upsert', baseVersion: 0, data: { id: convId, createdAt: now, updatedAt: now, deletedAt: null, title: 'Test chat', archived: false } },
    { entity: 'ai_messages', id: messageId, op: 'upsert', baseVersion: 0, data: { id: messageId, createdAt: now, updatedAt: now, deletedAt: null, conversationId: convId, role: 'user', content: text, sources: [], actions: [] } },
  ]);
  expect(res.errors).toHaveLength(0);
}

describe('AI provider layer', () => {
  it('runs provider-independent chat with authorized context, citations, actions and usage', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await pushOps(ctx, u.cookie, [
      { entity: 'entries', id: 'ent_visible', op: 'upsert', baseVersion: 0, data: makeEntry('ent_visible', { title: 'Alpha kickoff', contentText: 'We discussed the ALPHA PROJECT launch with Maria.', contentHtml: '<p>We discussed the ALPHA PROJECT launch with Maria.</p>', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false } }) },
      { entity: 'entries', id: 'ent_secret', op: 'upsert', baseVersion: 0, data: makeEntry('ent_secret', { title: 'Secret medical note', contentText: 'SECRET_MEDICAL_DETAIL that must not leak.', contentHtml: '<p>SECRET_MEDICAL_DETAIL</p>', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: true } }) },
      { entity: 'entries', id: 'ent_noai', op: 'upsert', baseVersion: 0, data: makeEntry('ent_noai', { title: 'No AI note', contentText: 'PRIVATE_NO_AI_MARKER', contentHtml: '<p>PRIVATE_NO_AI_MARKER</p>', privacy: { aiAccessible: false, kbEligible: false, shareable: false, restricted: false } }) },
    ]);
    const provRes = await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'openai', label: 'My OpenAI', model: 'gpt-test', apiKey: 'sk-test-secret-1234' } });
    expect(provRes.statusCode).toBe(201);
    expect(provRes.json().provider.hasKey).toBe(true);
    expect(JSON.stringify(provRes.json())).not.toContain('sk-test-secret-1234');

    await setupConversation(ctx, u.cookie, 'conv_1', 'msg_1', 'What did I discuss about the alpha project?');

    let captured: any = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      captured = { url, body: JSON.parse(init.body), headers: init.headers };
      return openAiResponse('You discussed the ALPHA PROJECT launch with Maria [S1].\n\n```actions\n{"actions":[{"type":"create_task","summary":"Follow up with Maria","params":{"title":"Follow up with Maria","priority":"high"}}]}\n```');
    }));

    const res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_1' } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.content).toContain('ALPHA PROJECT launch');
    expect(body.content).not.toContain('```actions');
    expect(body.actions).toHaveLength(1);
    expect(body.actions[0].type).toBe('create_task');
    expect(body.actions[0].needsConfirmation).toBe(true);
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0].title).toBe('Alpha kickoff');
    expect(body.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    // Only authorized context reached the provider
    expect(captured.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(captured.headers.authorization).toBe('Bearer sk-test-secret-1234');
    const systemMsg = captured.body.messages[0].content as string;
    expect(systemMsg).toContain('ALPHA PROJECT');
    expect(systemMsg).not.toContain('SECRET_MEDICAL_DETAIL');
    expect(systemMsg).not.toContain('PRIVATE_NO_AI_MARKER');

    const usage = await ctx.app.inject({ method: 'GET', url: '/api/ai/usage', headers: h(u.cookie) });
    expect(usage.json().month.totalTokens).toBe(165);
    expect(usage.json().month.requests).toBe(1);
  });

  it('respects global AI toggle, capability flags, record access and limits', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_x', op: 'upsert', baseVersion: 0, data: makeEntry('ent_x', { contentText: 'MARKER_NEVER_SENT', contentHtml: 'MARKER_NEVER_SENT' }) }]);
    await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'openai', model: 'gpt-test', apiKey: 'sk-test' } });
    await setupConversation(ctx, u.cookie, 'conv_2', 'msg_2', 'Summarize my diary');

    let called = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { called += 1; return openAiResponse('Answer without records.'); }));

    // Global recordAccess off -> no personal records in context
    let res = await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { recordAccess: false } } } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_2' } });
    expect(res.statusCode).toBe(200);
    const lastCall = (globalThis.fetch as any).mock.calls.at(-1);
    expect(lastCall[1].body).not.toContain('MARKER_NEVER_SENT');
    expect(called).toBe(1);

    // Capability off -> 403
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { capabilities: { personalAssistant: false } } } } });
    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_2' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('capability_disabled');

    // AI globally off -> 403
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { enabled: false } } } });
    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_2' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('ai_disabled');

    // Limit reached -> 429
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { enabled: true, capabilities: { personalAssistant: true }, monthlyTokenLimit: 10 } } } });
    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_2' } });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('ai_limit_reached');
  });

  it('falls back to secondary provider and reports provider errors', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await setupConversation(ctx, u.cookie, 'conv_3', 'msg_3', 'Hello');
    const p1 = await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'openai', label: 'Primary', model: 'bad-model', apiKey: 'sk-primary' } });
    const p2 = await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'anthropic', label: 'Fallback', model: 'claude-test', apiKey: 'sk-fallback' } });
    const id1 = p1.json().provider.id;
    const id2 = p2.json().provider.id;
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { primaryProviderId: id1, fallbackProviderId: id2, recordAccess: false } } } });

    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls += 1;
      if (url.includes('openai.com')) {
        return new Response(JSON.stringify({ error: { message: 'primary down' } }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
      // Anthropic response
      return new Response(JSON.stringify({ model: 'claude-test', content: [{ type: 'text', text: 'Fallback reply.' }], usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    let res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_3' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().provider).toBe('anthropic');
    expect(res.json().content).toBe('Fallback reply.');
    expect(res.json().providerLabel).toBe('Fallback');
    expect(calls).toBe(2);

    // Both failing -> 502 with clear error
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'down' } }), { status: 503, headers: { 'content-type': 'application/json' } })));
    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_3' } });
    expect(res.statusCode).toBe(502);
    expect(['provider_unavailable','ai_provider_error']).toContain(res.json().error.code);
  });

  it('requests OpenCode through its native session API, not OpenAI format', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await setupConversation(ctx, u.cookie, 'conv_4', 'msg_4', 'Hello OpenCode');
    await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'opencode', model: 'gpt-5', apiKey: 'server-pw', settings: { opencodeProviderId: 'opencode' } } });
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { recordAccess: false } } } });
    const calls: { url: string; method: string; body?: any; auth?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.authorization });
      if (url.endsWith('/session') && init.method === 'POST') {
        return new Response(JSON.stringify({ id: 'ses_opencode_1' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/session/ses_opencode_1/message') && init.method === 'POST') {
        return new Response(JSON.stringify({ info: { tokens: { input: 20, output: 8 } }, parts: [{ type: 'text', text: 'Hello from OpenCode.' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (init.method === 'DELETE') return new Response('{}', { status: 200 });
      return new Response('{}', { status: 404 });
    }));
    const res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_4' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().content).toBe('Hello from OpenCode.');
    expect(res.json().provider).toBe('opencode');
    expect(calls[0].url).toContain('/session');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].auth).toBe(`Basic ${Buffer.from('opencode:server-pw').toString('base64')}`);
    const msgCall = calls.find((c) => c.url.includes('/message'))!;
    expect(msgCall.body.model).toEqual({ providerID: 'opencode', modelID: 'gpt-5' });
    expect(msgCall.body.parts[0].type).toBe('text');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('analyzes authorized records with citations and respects restricted privacy', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await pushOps(ctx, u.cookie, [
      { entity: 'entries', id: 'ent_an_ok', op: 'upsert', baseVersion: 0, data: makeEntry('ent_an_ok', { title: 'Quarterly review', contentText: 'Revenue grew 18 percent this quarter.', contentHtml: '<p>Revenue grew 18 percent this quarter.</p>', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false } }) },
      { entity: 'entries', id: 'ent_an_secret', op: 'upsert', baseVersion: 0, data: makeEntry('ent_an_secret', { title: 'Restricted therapy note', contentText: 'DO_NOT_SEND_THERAPY_NOTE', contentHtml: '<p>DO_NOT_SEND_THERAPY_NOTE</p>', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: true } }) },
    ]);
    await ctx.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(u.cookie), payload: { provider: 'openai', label: 'Analysis OpenAI', model: 'gpt-test', apiKey: 'sk-analyze' } });
    let captured: any = null;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      captured = JSON.parse(init.body);
      return openAiResponse('Revenue grew 18 percent this quarter [S1].\n\nInference: momentum is positive.');
    }));

    const res = await ctx.app.inject({ method: 'POST', url: '/api/ai/analyze', headers: h(u.cookie), payload: { capability: 'historicalAnalysis', prompt: 'Analyze revenue performance over the quarter.', includeRecords: true, includeKnowledge: false, includeDocuments: false } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.content).toContain('Revenue grew 18 percent');
    expect(body.content).not.toContain('DO_NOT_SEND_THERAPY_NOTE');
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0].title).toBe('Quarterly review');
    expect(body.consultedCount).toBe(1);
    expect(body.provider).toBe('openai');
    expect(body.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    const systemMsg = captured.messages[0].content as string;
    expect(systemMsg).toContain('Quarterly review');
    expect(systemMsg).not.toContain('DO_NOT_SEND_THERAPY_NOTE');
    expect(captured.messages[1].content).toBe('Analyze revenue performance over the quarter.');

    const usage = await ctx.app.inject({ method: 'GET', url: '/api/ai/usage', headers: h(u.cookie) });
    expect(usage.json().month.requests).toBe(1);

    const invalid = await ctx.app.inject({ method: 'POST', url: '/api/ai/analyze', headers: h(u.cookie), payload: { capability: 'not_a_capability', prompt: 'Analyze this' } });
    expect(invalid.statusCode).toBe(400);
    const disabled = await ctx.app.inject({ method: 'POST', url: '/api/ai/analyze', headers: h(u.cookie), payload: { capability: 'dailyBriefing', prompt: 'Analyze this' } });
    expect(disabled.statusCode).toBe(400);
  });

  it('returns ai_not_configured when no provider exists and parses action extraction safely', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await setupConversation(ctx, u.cookie, 'conv_5', 'msg_5', 'Hi');
    const res = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', headers: h(u.cookie), payload: { conversationId: 'conv_5' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('ai_not_configured');

    const parsed = extractActions('Answer [S1]\n```actions\n{"actions":[{"type":"create_task","params":{"title":"Do it"}},{"type":"evil","params":{}}]}\n```');
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.content).toBe('Answer [S1]');
    const plain = extractActions('Just an answer\n```json\n{"foo":1}\n```');
    expect(plain.actions).toHaveLength(0);
    expect(plain.content).toContain('Just an answer');
  });
});
