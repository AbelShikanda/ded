import type { AIProviderAdapter, AdapterCredentials, AICompletionRequest, AICompletionResult } from './types.js';
import { AIProviderError, fetchWithTimeout, readJsonSafe } from './types.js';

export class GoogleAdapter implements AIProviderAdapter {
  id = 'google';
  async complete(creds: AdapterCredentials, req: AICompletionRequest): Promise<AICompletionResult> {
    if (!creds.apiKey) throw new AIProviderError(this.id, 'API key is not configured for Google Gemini.');
    if (!creds.model) throw new AIProviderError(this.id, 'No model selected for Google Gemini.');
    const base = (creds.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = req.messages.filter((m) => m.role !== 'system').map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: 'Continue.' }] });
    let res: Response;
    try {
      res = await fetchWithTimeout(`${base}/models/${encodeURIComponent(creds.model)}:generateContent?key=${encodeURIComponent(creds.apiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents,
          generationConfig: { maxOutputTokens: req.maxTokens ?? 1500, temperature: req.temperature ?? 0.3 },
        }),
      });
    } catch (err: any) {
      throw new AIProviderError(this.id, `Could not reach Google Gemini: ${err?.message ?? 'network error'}`, { retryable: true });
    }
    const body = await readJsonSafe(res);
    if (!res.ok) {
      const msg = body?.error?.message || body?.raw || `HTTP ${res.status}`;
      throw new AIProviderError(this.id, `Google Gemini returned ${res.status}: ${String(msg).slice(0, 400)}`, { status: res.status, retryable: res.status >= 500 || res.status === 429 });
    }
    const parts = body?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts) ? parts.map((p: any) => p.text ?? '').join('') : '';
    if (!text) throw new AIProviderError(this.id, 'Google Gemini returned an empty or unexpected response.');
    return {
      text,
      inputTokens: Number(body?.usageMetadata?.promptTokenCount ?? 0),
      outputTokens: Number(body?.usageMetadata?.candidatesTokenCount ?? 0),
      model: creds.model,
    };
  }
  async test(creds: AdapterCredentials) {
    const res = await this.complete(creds, { model: creds.model, messages: [{ role: 'user', content: 'Reply with the single word: OK' }], maxTokens: 12, temperature: 0 });
    return { reply: res.text.slice(0, 80), model: res.model };
  }
}
