export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export interface AICompletionRequest {
  model: string;
  messages: AIMessage[];
  maxTokens?: number;
  temperature?: number;
  /** OpenCode-specific selection */
  opencodeProviderId?: string;
}
export interface AICompletionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
}
export interface AdapterCredentials {
  apiKey: string;
  baseUrl: string;
  model: string;
  settings: Record<string, unknown>;
}
export interface AIProviderAdapter {
  id: string;
  complete(creds: AdapterCredentials, req: AICompletionRequest): Promise<AICompletionResult>;
  test(creds: AdapterCredentials): Promise<{ reply: string; model: string }>;
}
export class AIProviderError extends Error {
  provider: string;
  status?: number;
  retryable: boolean;
  constructor(provider: string, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.provider = provider;
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
  }
}
export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 90_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw new Error('Request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
export async function readJsonSafe(res: Response): Promise<any> {
  const text = await res.text();
  try { return text ? JSON.parse(text) : {}; } catch { return { raw: text.slice(0, 500) }; }
}
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
