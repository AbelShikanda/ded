export function titleCase(s: string): string {
  return (s || '').replace(/(^|\s|_)([a-z])/g, (_m, p1: string, p2: string) => (p1 === '_' ? ' ' : p1) + p2.toUpperCase());
}
export function humanize(s: string | null | undefined): string {
  if (!s) return '';
  return titleCase(s.replace(/_/g, ' '));
}
export function initials(name: string): string {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}
export function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n === 1 ? singular : (pluralForm ?? singular + 's')}`;
}
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
export function clampText(s: string, n: number): string { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
