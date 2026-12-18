import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, h, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { vi.unstubAllGlobals(); if (ctx) await ctx.cleanup(); });

async function addProvider(app: TestCtx, cookie: string, apiKey = 'sk-provider-secret-1234') {
  const res = await app.app.inject({ method: 'POST', url: '/api/ai/providers', headers: h(cookie), payload: { provider: 'openai', label: 'Primary', model: 'gpt-test', apiKey } });
  expect(res.statusCode).toBe(201);
  return res.json().provider.id as string;
}

describe('AI disabled and provider failure regression', () => {
  it('blocks research, briefing and analysis when AI is globally off or capabilities are disabled', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await addProvider(ctx, u.cookie);

    let res = await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { enabled: false } } } });
    expect(res.statusCode).toBe(200);

    const requests = [
      { url: '/api/ai/research', payload: { query: 'What themes appeared this week?', scope: { records: true, knowledge: true, documents: true } } },
      { url: '/api/ai/briefing', payload: {} },
      { url: '/api/ai/analyze', payload: { capability: 'historicalAnalysis', prompt: 'Analyze my week' } },
    ];
    for (const req of requests) {
      res = await ctx.app.inject({ method: 'POST', url: req.url, headers: h(u.cookie), payload: req.payload });
      expect(res.statusCode, req.url).toBe(403);
      expect(res.json().error.code).toBe('ai_disabled');
    }

    res = await ctx.app.inject({
      method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie),
      payload: { preferences: { ai: { enabled: true, capabilities: { research: false, dailyBriefing: false, historicalAnalysis: false } } } },
    });
    expect(res.statusCode).toBe(200);

    for (const req of requests) {
      res = await ctx.app.inject({ method: 'POST', url: req.url, headers: h(u.cookie), payload: req.payload });
      expect(res.statusCode, req.url).toBe(403);
      expect(res.json().error.code).toBe('capability_disabled');
    }

    const status = await ctx.app.inject({ method: 'GET', url: '/api/ai/status', headers: h(u.cookie) });
    expect(status.statusCode).toBe(200);
    expect(status.json().enabled).toBe(true);
    expect(status.json().configured).toBe(true);
    expect(status.body).not.toContain('sk-provider-secret-1234');
  });

  it('returns a clear 502 for provider outages on briefing and research and records failed usage', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await addProvider(ctx, u.cookie, 'sk-secret-must-not-leak');
    await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { ai: { recordAccess: false } } } });

    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { message: 'upstream unavailable' } }), { status: 503, headers: { 'content-type': 'application/json' } });
    }));

    let res = await ctx.app.inject({ method: 'POST', url: '/api/ai/briefing', headers: h(u.cookie), payload: {} });
    expect(res.statusCode).toBe(502);
    expect(['provider_unavailable', 'provider_error', 'ai_provider_error']).toContain(res.json().error.code);
    expect(res.body).toContain('AI provider request failed');
    expect(res.body).not.toContain('sk-secret-must-not-leak');

    res = await ctx.app.inject({ method: 'POST', url: '/api/ai/research', headers: h(u.cookie), payload: { query: 'Review my commitments', scope: { records: true, knowledge: false, documents: false } } });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('sk-secret-must-not-leak');
    expect(calls).toBe(2);

    const usage = await ctx.app.inject({ method: 'GET', url: '/api/ai/usage', headers: h(u.cookie) });
    expect(usage.json().month).toMatchObject({ requests: 2, successes: 0, totalTokens: 0 });
    expect(usage.json().recent).toHaveLength(2);
    expect(usage.json().recent.every((r: any) => r.success === false)).toBe(true);
  });
});
