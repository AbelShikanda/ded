import { describe, expect, it } from 'vitest';
import { clampText, formatBytes, humanize, initials, plural, titleCase } from '../format';

describe('format helpers', () => {
  it('humanizes identifiers', () => {
    expect(titleCase('in_progress')).toBe('In Progress');
    expect(humanize('not_started')).toBe('Not Started');
    expect(humanize(null)).toBe('');
    expect(humanize('weekly_review')).toBe('Weekly Review');
  });

  it('builds initials safely', () => {
    expect(initials('Ada Lovelace Byron')).toBe('AL');
    expect(initials('abel')).toBe('A');
    expect(initials('')).toBe('?');
  });

  it('pluralizes', () => {
    expect(plural(1, 'entry')).toBe('1 entry');
    expect(plural(2, 'entry')).toBe('2 entrys');
    expect(plural(2, 'entry', 'entries')).toBe('2 entries');
  });

  it('formats bytes and clamps text', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(clampText('hello world', 5)).toBe('hell…');
    expect(clampText('hey', 5)).toBe('hey');
  });
});
