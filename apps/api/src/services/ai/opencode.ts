import type { AIProviderAdapter, AdapterCredentials, AICompletionRequest, AICompletionResult } from './types.js';
import { AIProviderError, fetchWithTimeout, readJsonSafe } from './types.js';

/**
 * OpenCode server adapter.
 * Targets the native OpenCode HTTP server (`opencode serve`):
 *   POST /session                      -> create session
 *   POST /session/:id/message          -> send parts + model { providerID, modelID }
 *   DELETE /session/:id                -> cleanup
 * Authentication: HTTP Basic with username "opencode" and the server password
 * (OPENCODE_SERVER_PASSWORD) when a credential is configured.
 * OpenCode is NOT treated as an OpenAI-compatible endpoint.
 */
function unwrap(body: any): any {
  return body && typeof body === 'object' && 'data' in body && body.data ? body.data : body;
}

export class OpenCodeAdapter implements AIProviderAdapter {
  id = 'opencode';
  private headers(creds: AdapterCredentials, json = true): Record<string, string> {
    const h: Record<string, string> = {};
    if (json) h['content-type'] = 'application/json';
    if (creds.apiKey) h.authorization = `Basic ${Buffer.from(`opencode:${creds.apiKey}`).toString('base64')}`;
    return h;
  }
  private base(creds: AdapterCredentials): string {
    return (creds.baseUrl || 'http://127.0.0.1:4096').replace(/\/+$/, '');
  }
  async complete(creds: AdapterCredentials, req: AICompletionRequest): Promise<AICompletionResult> {
    const base = this.base(creds);
    if (!creds.model) throw new AIProviderError(this.id, 'OpenCode requires a model identifier (modelID).');
    const providerID = req.opencodeProviderId || String(creds.settings?.opencodeProviderId ?? 'opencode');
    let sessionId: string | null = null;
    try {
      let createRes: Response;
      try {
        createRes = await fetchWithTimeout(`${base}/session`, {
          method: 'POST',
          headers: this.headers(creds),
          body: JSON.stringify({ title: 'Digital Executive Diary' }),
        }, 30_000);
      } catch (err: any) {
        throw new AIProviderError(this.id, `Could not reach OpenCode server at ${base}: ${err?.message ?? 'network error'}`, { retryable: true });
      }
      const created = unwrap(await readJsonSafe(createRes));
      if (!createRes.ok) {
        const msg = created?.error?.message || created?.message || `HTTP ${createRes.status}`;
        throw new AIProviderError(this.id, `OpenCode session creation failed (${createRes.status}): ${String(msg).slice(0, 300)}`, { status: createRes.status });
      }
      sessionId = created?.id ?? created?.session?.id ?? null;
      if (!sessionId) throw new AIProviderError(this.id, 'OpenCode did not return a session id from POST /session.');

      const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const transcript = req.messages.filter((m) => m.role !== 'system')
        .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
        .join('\n\n');
      let msgRes: Response;
      try {
        msgRes = await fetchWithTimeout(`${base}/session/${encodeURIComponent(sessionId)}/message`, {
          method: 'POST',
          headers: this.headers(creds),
          body: JSON.stringify({
            model: { providerID, modelID: creds.model },
            ...(system ? { system } : {}),
            parts: [{ type: 'text', text: transcript || 'Continue.' }],
          }),
        }, 120_000);
      } catch (err: any) {
        throw new AIProviderError(this.id, `OpenCode message request failed: ${err?.message ?? 'network error'}`, { retryable: true });
      }
      const body = unwrap(await readJsonSafe(msgRes));
      if (!msgRes.ok) {
        const msg = body?.error?.message || body?.message || body?.name || `HTTP ${msgRes.status}`;
        throw new AIProviderError(this.id, `OpenCode returned ${msgRes.status}: ${String(msg).slice(0, 400)}`, { status: msgRes.status });
      }
      const parts = Array.isArray(body?.parts) ? body.parts : Array.isArray(body?.info?.parts) ? body.info.parts : [];
      const text = parts.filter((p: any) => p?.type === 'text' && typeof p.text === 'string').map((p: any) => p.text).join('\n');
      if (!text) throw new AIProviderError(this.id, 'OpenCode returned a response without text parts.');
      const tokens = body?.info?.tokens ?? body?.tokens ?? {};
      const inputTokens = Number(tokens.input ?? 0) + Number(tokens.cache?.read ?? 0);
      const outputTokens = Number(tokens.output ?? 0) + Number(tokens.reasoning ?? 0);
      return { text, inputTokens, outputTokens, model: creds.model };
    } finally {
      if (sessionId) {
        try {
          await fetchWithTimeout(`${base}/session/${encodeURIComponent(sessionId)}`, { method: 'DELETE', headers: this.headers(creds, false) }, 10_000);
        } catch { /* best-effort cleanup */ }
      }
    }
  }
  async test(creds: AdapterCredentials) {
    const res = await this.complete(creds, {
      model: creds.model,
      messages: [{ role: 'user', content: 'Reply with the single word: OK' }],
      maxTokens: 12,
      temperature: 0,
    });
    return { reply: res.text.slice(0, 80), model: res.model };
  }
}
