export type ISODate = string;

export function pad2(n: number): string { return String(n).padStart(2, '0'); }

export function toDateStr(d: Date): ISODate {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function todayStr(): ISODate { return toDateStr(new Date()); }
export function parseDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function isValidDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseDateStr(s);
  return !Number.isNaN(d.getTime()) && toDateStr(d) === s;
}
export function addMinutes(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 60_000);
}
export function addDays(s: ISODate, n: number): ISODate {
  const d = parseDateStr(s); d.setDate(d.getDate() + n); return toDateStr(d);
}
export function addMonths(s: ISODate, n: number): ISODate {
  const d = parseDateStr(s); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = daysInMonth(d.getFullYear(), d.getMonth());
  d.setDate(Math.min(day, last));
  return toDateStr(d);
}
export function addYears(s: ISODate, n: number): ISODate {
  return addMonths(s, n * 12);
}
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseDateStr(a).getTime() - parseDateStr(b).getTime()) / 86_400_000);
}
export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}
export function startOfWeek(s: ISODate, weekStartsOn: 0 | 1 = 1): ISODate {
  const d = parseDateStr(s);
  const day = d.getDay();
  const diff = (day - weekStartsOn + 7) % 7;
  d.setDate(d.getDate() - diff);
  return toDateStr(d);
}
export function endOfWeek(s: ISODate, weekStartsOn: 0 | 1 = 1): ISODate {
  return addDays(startOfWeek(s, weekStartsOn), 6);
}
export function startOfMonth(s: ISODate): ISODate {
  const d = parseDateStr(s); return toDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
}
export function endOfMonth(s: ISODate): ISODate {
  const d = parseDateStr(s); return toDateStr(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
export function startOfYear(s: ISODate): ISODate { return `${s.slice(0, 4)}-01-01`; }
export function endOfYear(s: ISODate): ISODate { return `${s.slice(0, 4)}-12-31`; }
export function eachDay(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  let cur = start; let guard = 0;
  while (cur <= end && guard < 4000) { out.push(cur); cur = addDays(cur, 1); guard += 1; }
  return out;
}
export function eachMonthOfYear(year: number): { year: number; month: number; start: ISODate; end: ISODate }[] {
  return Array.from({ length: 12 }, (_, m) => ({
    year, month: m,
    start: toDateStr(new Date(year, m, 1)),
    end: toDateStr(new Date(year, m + 1, 0)),
  }));
}
/** Returns 6 weeks (42 days) covering the month, aligned to the week start. */
export function getMonthGrid(year: number, monthIndex: number, weekStartsOn: 0 | 1 = 1): ISODate[] {
  const first = toDateStr(new Date(year, monthIndex, 1));
  const gridStart = startOfWeek(first, weekStartsOn);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function weekdayLong(s: ISODate): string { return WEEKDAYS_LONG[parseDateStr(s).getDay()]; }
export function weekdayShort(s: ISODate): string { return WEEKDAYS_SHORT[parseDateStr(s).getDay()]; }
export function monthName(monthIndex: number): string { return MONTHS[((monthIndex % 12) + 12) % 12]; }
export function monthShort(monthIndex: number): string { return monthName(monthIndex).slice(0, 3); }
export function formatLongDate(s: ISODate): string {
  const d = parseDateStr(s);
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function formatMediumDate(s: ISODate): string {
  const d = parseDateStr(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}
export function formatShortDate(s: ISODate): string {
  const d = parseDateStr(s);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function formatMonthYear(year: number, monthIndex: number): string {
  return `${MONTHS[monthIndex]} ${year}`;
}
export function relativeDayLabel(s: ISODate): string {
  const today = todayStr();
  const diff = diffDays(s, today);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return formatMediumDate(s);
}
export function blankToNull(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const t = v.trim();
  return t ? t : null;
}

export function nowTimeStr(): string {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h)) return t;
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(m || 0)} ${suffix}`;
}
export function nowDatetimeLocal(): string {
  const d = new Date();
  return `${toDateStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function datetimeLocalToISO(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}
export function isoToDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return nowDatetimeLocal();
  return `${toDateStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatMediumDate(toDateStr(d))}, ${formatTime(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`)}`;
}
export function formatRelativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.round(diff / 86_400_000)}d ago`;
  return formatMediumDate(toDateStr(new Date(t)));
}

export interface RecurrenceLike { freq: 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'; interval: number; until?: string | null; }

/** Next occurrence date strictly after `from` (a YYYY-MM-DD date). */
export function nextOccurrenceDate(rec: RecurrenceLike, from: ISODate): ISODate | null {
  const interval = Math.max(1, rec.interval || 1);
  let next: ISODate;
  switch (rec.freq) {
    case 'daily': next = addDays(from, interval); break;
    case 'weekdays': {
      let d = addDays(from, 1);
      for (let i = 0; i < 10; i++) {
        const day = parseDateStr(d).getDay();
        if (day !== 0 && day !== 6) break;
        d = addDays(d, 1);
      }
      next = d; break;
    }
    case 'weekly': next = addDays(from, 7 * interval); break;
    case 'monthly': next = addMonths(from, interval); break;
    case 'yearly': next = addYears(from, interval); break;
    default: return null;
  }
  if (rec.until && next > rec.until) return null;
  return next;
}

/** Advance an ISO datetime by a recurrence occurrence (for reminders). */
export function nextOccurrenceDateTime(rec: RecurrenceLike, fromIso: string): string | null {
  const fromDate = new Date(fromIso);
  if (Number.isNaN(fromDate.getTime())) return null;
  if (rec.freq === 'daily' || rec.freq === 'weekdays') {
    const d = new Date(fromDate);
    const interval = Math.max(1, rec.interval || 1);
    let guard = 0;
    do {
      if (rec.freq === 'weekdays') {
        d.setDate(d.getDate() + 1);
        while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
      } else {
        d.setDate(d.getDate() + interval);
      }
      guard += 1;
    } while (guard < 2 && rec.freq === 'weekdays' && d.getDay() === 0);
    if (rec.until && toDateStr(d) > rec.until) return null;
    return d.toISOString();
  }
  const nextDate = nextOccurrenceDate({ ...rec, until: null }, toDateStr(fromDate));
  if (!nextDate) return null;
  if (rec.until && nextDate > rec.until) return null;
  const out = parseDateStr(nextDate);
  out.setHours(fromDate.getHours(), fromDate.getMinutes(), fromDate.getSeconds(), 0);
  return out.toISOString();
}

export function humanRecurrence(rec: RecurrenceLike | null | undefined): string {
  if (!rec) return '';
  const n = rec.interval || 1;
  const unit = { daily: 'day', weekdays: 'weekday', weekly: 'week', monthly: 'month', yearly: 'year' }[rec.freq];
  if (rec.freq === 'weekdays') return 'Every weekday';
  return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
}

export function greetingForNow(name: string): string {
  const h = new Date().getHours();
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const first = name.trim().split(/\s+/)[0];
  return `${part}, ${first}`;
}

export function daysUntil(dateStr: ISODate | null | undefined): number | null {
  if (!dateStr) return null;
  return diffDays(dateStr, todayStr());
}
