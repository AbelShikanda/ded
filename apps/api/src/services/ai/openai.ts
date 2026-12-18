import type { AIProviderAdapter, AdapterCredentials, AICompletionRequest, AICompletionResult } from './types.js';
import { AIProviderError, fetchWithTimeout, readJsonSafe } from './types.js';

function endpoint(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export class OpenAICompatibleAdapter implements AIProviderAdapter {
  id: string;
  requiresKey: boolean;
  constructor(id: string, requiresKey: boolean) {
    this.id = id;
    this.requiresKey = requiresKey;
  }
  async complete(creds: AdapterCredentials, req: AICompletionRequest): Promise<AICompletionResult> {
    if (!creds.model) throw new AIProviderError(this.id, 'No model selected for this provider.');
    if (this.requiresKey && !creds.apiKey) throw new AIProviderError(this.id, 'API key is not configured for this provider.');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (creds.apiKey) headers.authorization = `Bearer ${creds.apiKey}`;
    let res: Response;
    try {
      res = await fetchWithTimeout(endpoint(creds.baseUrl || 'https://api.openai.com/v1', '/chat/completions'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: creds.model,
          messages: req.messages,
          max_tokens: req.maxTokens ?? 1500,
          temperature: req.temperature ?? 0.3,
        }),
      });
    } catch (err: any) {
      throw new AIProviderError(this.id, `Could not reach provider: ${err?.message ?? 'network error'}`, { retryable: true });
    }
    const body = await readJsonSafe(res);
    if (!res.ok) {
      const msg = body?.error?.message || body?.message || body?.raw || `HTTP ${res.status}`;
      throw new AIProviderError(this.id, `Provider returned ${res.status}: ${String(msg).slice(0, 400)}`, { status: res.status, retryable: res.status >= 500 || res.status === 429 });
    }
    const choice = body?.choices?.[0];
    const text = choice?.message?.content;
    if (typeof text !== 'string') {
      throw new AIProviderError(this.id, 'Provider returned an unexpected response shape (missing choices[0].message.content).');
    }
    return {
      text,
      inputTokens: Number(body?.usage?.prompt_tokens ?? 0),
      outputTokens: Number(body?.usage?.completion_tokens ?? 0),
      model: String(body?.model ?? creds.model),
    };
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
