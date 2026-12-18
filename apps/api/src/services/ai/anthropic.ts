import type { AIProviderAdapter, AdapterCredentials, AICompletionRequest, AICompletionResult } from './types.js';
import { AIProviderError, fetchWithTimeout, readJsonSafe } from './types.js';

export class AnthropicAdapter implements AIProviderAdapter {
  id = 'anthropic';
  async complete(creds: AdapterCredentials, req: AICompletionRequest): Promise<AICompletionResult> {
    if (!creds.apiKey) throw new AIProviderError(this.id, 'API key is not configured for Anthropic.');
    if (!creds.model) throw new AIProviderError(this.id, 'No model selected for Anthropic.');
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const messages = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
    const base = (creds.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetchWithTimeout(`${base}/v1/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: creds.model,
          max_tokens: req.maxTokens ?? 1500,
          temperature: req.temperature ?? 0.3,
          system: system || undefined,
          messages: messages.length ? messages : [{ role: 'user', content: 'Continue.' }],
        }),
      });
    } catch (err: any) {
      throw new AIProviderError(this.id, `Could not reach Anthropic: ${err?.message ?? 'network error'}`, { retryable: true });
    }
    const body = await readJsonSafe(res);
    if (!res.ok) {
      const msg = body?.error?.message || body?.raw || `HTTP ${res.status}`;
      throw new AIProviderError(this.id, `Anthropic returned ${res.status}: ${String(msg).slice(0, 400)}`, { status: res.status, retryable: res.status >= 500 || res.status === 429 });
    }
    const text = Array.isArray(body?.content) ? body.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n') : '';
    if (!text) throw new AIProviderError(this.id, 'Anthropic returned an empty or unexpected response.');
    return {
      text,
      inputTokens: Number(body?.usage?.input_tokens ?? 0),
      outputTokens: Number(body?.usage?.output_tokens ?? 0),
      model: String(body?.model ?? creds.model),
    };
  }
  async test(creds: AdapterCredentials) {
    const res = await this.complete(creds, { model: creds.model, messages: [{ role: 'user', content: 'Reply with the single word: OK' }], maxTokens: 12, temperature: 0 });
    return { reply: res.text.slice(0, 80), model: res.model };
  }
}
