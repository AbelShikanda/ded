import { describe, expect, it } from 'vitest';
import {
  addDays, addMonths, addYears, daysInMonth, diffDays, eachDay, endOfMonth, endOfWeek,
  formatShortDate, formatTime, getMonthGrid, isValidDateStr, nextOccurrenceDate,
  parseDateStr, startOfMonth, startOfWeek, toDateStr,
} from '../dates';

describe('date helpers', () => {
  it('parses and formats local dates without UTC drift', () => {
    expect(toDateStr(parseDateStr('2026-03-01'))).toBe('2026-03-01');
    expect(formatShortDate('2026-03-07')).toBe('07/03/2026');
    expect(isValidDateStr('2026-02-30')).toBe(false);
    expect(isValidDateStr('2026-02-28')).toBe(true);
    expect(isValidDateStr('28/02/2026')).toBe(false);
  });

  it('adds days, months and years with month-end clamping', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28');
  });

  it('computes week/month boundaries and grid', () => {
    expect(startOfWeek('2026-12-18', 1)).toBe('2026-12-14');
    expect(endOfWeek('2026-12-18', 1)).toBe('2026-12-20');
    expect(startOfWeek('2026-12-18', 0)).toBe('2026-12-13');
    expect(startOfMonth('2026-12-18')).toBe('2026-12-01');
    expect(endOfMonth('2026-12-18')).toBe('2026-12-31');
    expect(daysInMonth(2024, 1)).toBe(29);
    const grid = getMonthGrid(2026, 11, 1);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2026-11-30');
    expect(grid).toContain('2026-12-31');
  });

  it('enumerates days and diffs dates', () => {
    expect(eachDay('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(diffDays('2026-12-18', '2026-12-16')).toBe(2);
  });

  it('formats 12-hour times', () => {
    expect(formatTime('00:05')).toBe('12:05 am');
    expect(formatTime('12:00')).toBe('12:00 pm');
    expect(formatTime('17:45')).toBe('5:45 pm');
    expect(formatTime(null)).toBe('');
  });

  describe('nextOccurrenceDate', () => {
    it('handles daily, weekly, monthly and yearly frequencies', () => {
      expect(nextOccurrenceDate({ freq: 'daily', interval: 1 }, '2026-12-18')).toBe('2026-12-19');
      expect(nextOccurrenceDate({ freq: 'daily', interval: 3 }, '2026-12-18')).toBe('2026-12-21');
      expect(nextOccurrenceDate({ freq: 'weekly', interval: 2 }, '2026-12-18')).toBe('2027-01-01');
      expect(nextOccurrenceDate({ freq: 'monthly', interval: 1 }, '2026-01-31')).toBe('2026-02-28');
      expect(nextOccurrenceDate({ freq: 'yearly', interval: 1 }, '2024-02-29')).toBe('2025-02-28');
    });

    it('skips weekends for weekdays recurrence', () => {
      expect(nextOccurrenceDate({ freq: 'weekdays', interval: 1 }, '2026-12-18')).toBe('2026-12-21');
      expect(nextOccurrenceDate({ freq: 'weekdays', interval: 1 }, '2026-12-17')).toBe('2026-12-18');
    });

    it('respects the until bound', () => {
      expect(nextOccurrenceDate({ freq: 'daily', interval: 1, until: '2026-12-18' }, '2026-12-18')).toBeNull();
      expect(nextOccurrenceDate({ freq: 'daily', interval: 1, until: '2026-12-19' }, '2026-12-18')).toBe('2026-12-19');
    });
  });
});
