import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { markdownToDocxBlob, markdownToPlainLines, reportMarkdown, safeFilename } from '../export';

describe('report and document exports', () => {
  it('sanitizes filenames safely', () => {
    expect(safeFilename('Q4 Review: Final / v2')).toBe('q4-review-final-v2');
    expect(safeFilename('???')).toBe('document');
  });

  it('converts markdown into docx paragraph lines', () => {
    const lines = markdownToPlainLines('# Title\n\n- First [link](https://example.com)\n> A quote\nPlain body');
    expect(lines[0]).toEqual({ text: 'Title', heading: 1 });
    expect(lines[1]).toMatchObject({ text: 'First link', bullet: true });
    expect(lines[2]).toMatchObject({ text: 'A quote', quote: true });
    expect(lines[3]).toEqual({ text: 'Plain body' });
  });

  it('does not duplicate the report title when content already starts with it', () => {
    expect(reportMarkdown({ title: 'Weekly Review', contentMarkdown: '# Weekly Review\n\nBody text' } as any)).toBe('# Weekly Review\n\nBody text');
    expect(reportMarkdown({ title: 'Weekly Review', contentMarkdown: 'Body text' } as any)).toBe('# Weekly Review\n\nBody text');
    expect(reportMarkdown({ title: 'Weekly Review', contentMarkdown: '' } as any)).toBe('# Weekly Review');
  });

  it('creates a DOCX with the title only once whether markdown starts with an H1 or not', async () => {
    async function documentXml(title: string, markdown: string): Promise<string> {
      const blob = await markdownToDocxBlob(title, markdown);
      expect(blob.size).toBeGreaterThan(500);
      const zip = await JSZip.loadAsync(await blob.arrayBuffer());
      const file = zip.file('word/document.xml');
      expect(file).toBeTruthy();
      return file!.async('string');
    }
    const withHeading = await documentXml('Quarterly Report', '# Quarterly Report\n\n- One item\n\nBody');
    expect((withHeading.match(/Quarterly Report/g) ?? []).length).toBe(1);
    expect(withHeading).toContain('One item');
    const withoutHeading = await documentXml('Plain Report', 'Body without heading');
    expect((withoutHeading.match(/Plain Report/g) ?? []).length).toBe(1);
    expect(withoutHeading).toContain('Body without heading');
  });
});
