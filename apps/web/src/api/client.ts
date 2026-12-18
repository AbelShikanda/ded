import type {
  AIProviderPublic, DiaryDate, KnowledgeDocument, ProposedAction, SharePermission, ShareableResourceType,
  SourceRef, SyncPullResult, SyncPushOp, SyncPushResult, UserPreferences,
} from '@ded/shared';

export type AppMode = 'server' | 'local';
export const API_BASE: string = ((import.meta as any).env?.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  timeoutMs?: number;
  keepalive?: boolean;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.formData ? 'POST' : 'GET');
  const headers: Record<string, string> = { 'x-requested-with': 'ded-web' };
  let body: BodyInit | undefined;
  if (opts.formData) body = opts.formData;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const controller = new AbortController();
  const timeout = opts.timeoutMs ?? 100_000;
  const timer = setTimeout(() => controller.abort(), timeout);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body, credentials: 'include', signal: controller.signal, keepalive: opts.keepalive });
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') throw new ApiError(0, 'timeout', 'The server took too long to respond. Please try again.');
    throw new ApiError(0, 'network_error', 'Unable to reach the server. Check your connection and try again.');
  }
  clearTimeout(timer);
  const text = await res.text();
  let data: any = null;
  if (text) { try { data = JSON.parse(text); } catch { data = { raw: text }; } }
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(res.status, err?.code ?? 'request_failed', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return data as T;
}

let modePromise: Promise<AppMode> | null = null;
export async function detectMode(): Promise<AppMode> {
  if (modePromise) {
    const cached = await modePromise;
    if (cached === 'server') return cached;
    modePromise = null;
  }
  const probe = (async (): Promise<AppMode> => {
    if ((import.meta as any).env?.VITE_FORCE_LOCAL === 'true') return 'local';
    if ((import.meta as any).env?.VITE_DEMO_MODE === 'true' && !(import.meta as any).env?.VITE_API_URL) return 'local';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${API_BASE}/api/health`, { signal: controller.signal, credentials: 'omit' });
      clearTimeout(timer);
      if (res.ok) {
        const body = await res.json();
        if (body?.ok === true) return 'server';
      }
    } catch { /* no backend reachable */ }
    return 'local';
  })();
  modePromise = probe;
  const result = await probe;
  if (result !== 'server' && modePromise === probe) modePromise = null;
  return result;
}

// ---------- Shared server response types ----------
export interface ServerUser {
  id: string; name: string; email: string; emailVerified: boolean; mfaEnabled: boolean; hasPin: boolean; createdAt: string;
}
export interface AuthResponse {
  user: ServerUser; preferences: UserPreferences; mfaRequired: false;
  session: { id: string; expiresAt: string };
  devVerifyToken?: string; devVerifyUrl?: string;
  devResetToken?: string; devResetUrl?: string;
}
export interface SessionInfo {
  id: string; deviceName: string; deviceType: string; userAgent: string; ip: string;
  createdAt: string; lastSeenAt: string; expiresAt: string; revokedAt: string | null; current: boolean;
}
export interface SecurityEvent { id: string; type: string; detail: string; ip: string; userAgent: string; createdAt: string; }
export interface AIUsageMonth {
  requests: number; inputTokens: number; outputTokens: number; totalTokens: number; successes: number; limit: number; usedPercent: number;
}
export interface AIUsageRecent {
  id: string; provider: string; model: string; capability: string; inputTokens: number; outputTokens: number; success: boolean; error: string | null; createdAt: string;
}
export interface AIStatus {
  enabled: boolean; recordAccess: boolean; capabilities: Record<string, boolean>;
  primaryProviderId: string | null; fallbackProviderId: string | null;
  providers: { id: string; provider: string; label: string; model: string }[];
  configured: boolean; monthlyTokenLimit: number; monthUsageTokens: number;
}
export interface AICompletionResponse {
  content: string; actions?: ProposedAction[]; sources: SourceRef[]; provider: string; providerLabel?: string; model: string;
  usage: { inputTokens: number; outputTokens: number }; consultedCount?: number;
}
export interface SharedItem {
  shareId: string; permission: SharePermission | 'owner'; sharedAt?: string;
  resourceType: ShareableResourceType; resourceId: string; data: Record<string, any>;
  updatedAt?: string; owner: { id: string; name: string; email: string } | null;
  comments?: { id: string; content: string; authorId: string; authorName: string; createdAt: string }[];
}
export interface ShareEntry {
  id: string; permission: SharePermission; createdAt: string; grantee: { id: string; name: string; email: string };
}
export interface ShareHistoryEntry {
  id: string; action: string; permission: string | null; granteeEmail: string; detail: string; createdAt: string;
}
export interface GrantedShare {
  shareId: string; resourceType: ShareableResourceType; resourceId: string; permission: SharePermission;
  sharedAt: string; title: string; shareable: boolean; grantee: { id: string; name: string; email: string };
}
export interface CommentItem { id: string; content: string; authorId: string; authorName: string; createdAt: string; }

// ---------- API namespaces ----------
export const api = {
  auth: {
    register: (input: { name: string; email: string; password: string; deviceName?: string }) =>
      apiFetch<AuthResponse>('/api/auth/register', { body: input }),
    login: (input: { email: string; password: string; deviceName?: string }) =>
      apiFetch<AuthResponse | { mfaRequired: true; challenge: string }>('/api/auth/login', { body: input }),
    loginMfa: (input: { challenge: string; code: string; deviceName?: string }) =>
      apiFetch<AuthResponse>('/api/auth/login/mfa', { body: input }),
    logout: () => apiFetch<{ ok: true }>('/api/auth/logout', { body: {} }),
    logoutAll: () => apiFetch<{ ok: true }>('/api/auth/logout-all', { body: {} }),
    me: () => apiFetch<{ user: ServerUser; preferences: UserPreferences; profile: Record<string, unknown> }>('/api/auth/me'),
    verifyEmail: (token: string) => apiFetch<{ ok: true }>('/api/auth/verify-email', { body: { token } }),
    resendVerification: () => apiFetch<{ ok: true; alreadyVerified?: boolean; devVerifyToken?: string; devVerifyUrl?: string }>('/api/auth/resend-verification', { body: {} }),
    forgotPassword: (email: string) => apiFetch<{ ok: true; devResetToken?: string; devResetUrl?: string }>('/api/auth/forgot-password', { body: { email } }),
    resetPassword: (token: string, password: string) => apiFetch<{ ok: true }>('/api/auth/reset-password', { body: { token, password } }),
    changePassword: (currentPassword: string, newPassword: string) => apiFetch<{ ok: true }>('/api/auth/change-password', { body: { currentPassword, newPassword } }),
    setPin: (pin: string) => apiFetch<{ ok: true }>('/api/auth/pin', { body: { pin } }),
    changePin: (currentPin: string, newPin: string) => apiFetch<{ ok: true }>('/api/auth/pin', { method: 'PUT', body: { currentPin, newPin } }),
    removePin: (password: string) => apiFetch<{ ok: true }>('/api/auth/pin', { method: 'DELETE', body: { password } }),
    verifyPin: (pin: string) => apiFetch<{ valid: boolean; pinSet: boolean }>('/api/auth/pin/verify', { body: { pin } }),
    mfaSetup: () => apiFetch<{ secret: string; otpauthUri: string }>('/api/auth/mfa/setup', { body: {} }),
    mfaEnable: (code: string) => apiFetch<{ ok: true; recoveryCodes: string[] }>('/api/auth/mfa/enable', { body: { code } }),
    mfaDisable: (password: string, code: string) => apiFetch<{ ok: true }>('/api/auth/mfa/disable', { body: { password, code } }),
    sessions: () => apiFetch<{ sessions: SessionInfo[] }>('/api/auth/sessions'),
    revokeSession: (id: string) => apiFetch<{ ok: true }>(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    revokeOtherSessions: () => apiFetch<{ ok: true }>('/api/auth/sessions', { method: 'DELETE' }),
    securityEvents: () => apiFetch<{ events: SecurityEvent[] }>('/api/auth/security-events'),
  },
  account: {
    updateName: (name: string) => apiFetch<{ user: ServerUser }>('/api/account/name', { body: { name } }),
    getProfile: () => apiFetch<{ profile: Record<string, unknown>; updatedAt: string | null }>('/api/account/profile'),
    saveProfile: (profile: Record<string, unknown>) => apiFetch<{ ok: true }>('/api/account/profile', { method: 'PUT', body: { profile } }),
    getPreferences: () => apiFetch<{ preferences: UserPreferences }>('/api/account/preferences'),
    savePreferences: (preferences: UserPreferences) => apiFetch<{ preferences: UserPreferences }>('/api/account/preferences', { method: 'PUT', body: { preferences } }),
    exportData: () => apiFetch<any>('/api/account/export'),
    deleteAccount: (password: string) => apiFetch<{ ok: true }>('/api/account/', { method: 'DELETE', body: { password } }),
  },
  sync: {
    push: (ops: SyncPushOp[]) => apiFetch<SyncPushResult>('/api/sync/push', { body: { ops } }),
    pull: (cursor: number, limit = 300) => apiFetch<SyncPullResult>(`/api/sync/pull?cursor=${cursor}&limit=${limit}`),
  },
  files: {
    upload: (file: File | Blob, filename: string) => {
      const fd = new FormData();
      fd.append('file', file, filename);
      return apiFetch<{ file: { id: string; name: string; mime: string; size: number; storageKey: string } }>('/api/files', { formData: fd, timeoutMs: 180_000 });
    },
    delete: (id: string) => apiFetch<{ ok: true }>(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    url: (id: string) => `${API_BASE}/api/files/${encodeURIComponent(id)}`,
  },
  knowledge: {
    uploadDocument: (file: File, meta: { title: string; category: string; tags: string[]; privacy?: unknown }) => {
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('title', meta.title);
      fd.append('category', meta.category);
      fd.append('tags', JSON.stringify(meta.tags));
      if (meta.privacy) fd.append('privacy', JSON.stringify(meta.privacy));
      return apiFetch<{ document: KnowledgeDocument; version: number }>('/api/knowledge/documents', { formData: fd, timeoutMs: 180_000 });
    },
    listDocuments: () => apiFetch<{ documents: KnowledgeDocument[] }>('/api/knowledge/documents'),
    getDocument: (id: string) => apiFetch<{ document: KnowledgeDocument; chunks: { chunk_index: number; content: string }[] }>(`/api/knowledge/documents/${encodeURIComponent(id)}`),
    reprocessDocument: (id: string) => apiFetch<{ ok: true; processingStatus: string; processingError: string | null; chunkCount: number }>(`/api/knowledge/documents/${encodeURIComponent(id)}/reprocess`, { body: {} }),
    deleteDocument: (id: string) => apiFetch<{ ok: true }>(`/api/knowledge/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    search: (q: string) => apiFetch<{ results: any[] }>(`/api/knowledge/search?q=${encodeURIComponent(q)}`),
  },
  sharing: {
    share: (input: { resourceType: ShareableResourceType; resourceId: string; granteeEmail: string; permission: SharePermission; confirmRestricted?: boolean }) =>
      apiFetch<{ share: ShareEntry }>('/api/sharing', { body: input }),
    forResource: (type: ShareableResourceType, id: string) =>
      apiFetch<{ shares: ShareEntry[]; history: ShareHistoryEntry[]; shareable: boolean; restricted: boolean }>(`/api/sharing/resource/${type}/${encodeURIComponent(id)}`),
    revoke: (shareId: string) => apiFetch<{ ok: true }>(`/api/sharing/${encodeURIComponent(shareId)}`, { method: 'DELETE' }),
    grantedByMe: () => apiFetch<{ items: GrantedShare[] }>('/api/sharing/granted-by-me'),
    sharedWithMe: () => apiFetch<{ items: SharedItem[] }>('/api/sharing/shared-with-me'),
    getShared: (type: ShareableResourceType, id: string) => apiFetch<SharedItem>(`/api/sharing/shared/${type}/${encodeURIComponent(id)}`),
    updateSharedEntry: (id: string, patch: Record<string, unknown>) => apiFetch<{ ok: true }>(`/api/sharing/shared/entry/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }),
    addComment: (type: ShareableResourceType, id: string, content: string) =>
      apiFetch<{ comment: CommentItem }>(`/api/sharing/comments/${type}/${encodeURIComponent(id)}`, { body: { content } }),
    deleteComment: (commentId: string) => apiFetch<{ ok: true }>(`/api/sharing/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' }),
  },
  ai: {
    providers: () => apiFetch<{ providers: AIProviderPublic[]; catalog: any[] }>('/api/ai/providers'),
    saveProvider: (input: Record<string, unknown>) => apiFetch<{ provider: AIProviderPublic }>('/api/ai/providers', { body: input }),
    deleteProvider: (id: string) => apiFetch<{ ok: true }>(`/api/ai/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    testProvider: (id: string) => apiFetch<{ ok: boolean; latencyMs: number; reply?: string; model?: string; error?: string; provider: string }>(`/api/ai/providers/${encodeURIComponent(id)}/test`, { body: {}, timeoutMs: 120_000 }),
    usage: () => apiFetch<{ month: AIUsageMonth; recent: AIUsageRecent[] }>('/api/ai/usage'),
    status: () => apiFetch<AIStatus>('/api/ai/status'),
    chat: (conversationId: string, capability = 'personalAssistant', maxContextChars?: number) =>
      apiFetch<AICompletionResponse>('/api/ai/chat', { body: { conversationId, capability, maxContextChars } }),
    research: (input: { query: string; instructions?: string; scope: { records: boolean; knowledge: boolean; documents: boolean } }) =>
      apiFetch<AICompletionResponse>('/api/ai/research', { body: input, timeoutMs: 150_000 }),
    analyze: (input: { capability: string; prompt: string; includeRecords?: boolean; includeKnowledge?: boolean; includeDocuments?: boolean; maxContextChars?: number }) =>
      apiFetch<AICompletionResponse>('/api/ai/analyze', { body: input, timeoutMs: 150_000 }),
    briefing: () => apiFetch<AICompletionResponse>('/api/ai/briefing', { body: {} }),
  },
};

/** Download a file response (e.g. export) through fetch with credentials. */
export async function apiDownload(path: string, filename: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, { headers: { 'x-requested-with': 'ded-web' }, credentials: 'include' });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try { const j = await res.json(); message = j?.error?.message ?? message; } catch { /* ignore */ }
    throw new ApiError(res.status, 'download_failed', message);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export type { DiaryDate };
