export function newId(prefix: string): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID()}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
export function diaryDateId(ownerId: string, date: string): string {
  return `dd_${date}_${ownerId}`;
}
export function wordCount(text: string): number {
  const clean = text.replace(/<[^>]+>/g, ' ').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
export function stripHtml(html: string): string {
  const tmp = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (tmp) { tmp.innerHTML = html; return (tmp.textContent || '').replace(/\s+/g, ' ').trim(); }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
export function truncate(s: string, n: number): string {
  const clean = (s || '').replace(/\s+/g, ' ').trim();
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean;
}
export function uid(prefix = 'id'): string { return newId(prefix); }
