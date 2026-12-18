import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { chunkText, extractDocumentText, isSupportedDocument } from '../src/services/extract.js';

describe('document processing', () => {
  it('extracts text from plain, csv, xlsx and pptx', async () => {
    expect(await extractDocumentText('note.txt', 'text/plain', Buffer.from('Hello diary'))).toBe('Hello diary');
    expect(await extractDocumentText('sheet.csv', 'text/csv', Buffer.from('a,b\n1,2'))).toContain('a,b');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Value'], ['Revenue', 42]]), 'Summary');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const xlsxText = await extractDocumentText('report.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsxBuf);
    expect(xlsxText).toContain('Revenue');
    expect(xlsxText).toContain('42');

    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', '<p:sld><a:t>Slide One Title</a:t></p:sld>');
    zip.file('ppt/slides/slide2.xml', '<p:sld><a:t>Slide Two Body</a:t></p:sld>');
    const pptxBuf = await zip.generateAsync({ type: 'nodebuffer' });
    const pptxText = await extractDocumentText('deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pptxBuf);
    expect(pptxText).toContain('Slide One Title');
    expect(pptxText).toContain('Slide Two Body');
  });

  it('rejects unsupported formats and chunks long text with overlap', async () => {
    await expect(extractDocumentText('image.png', 'image/png', Buffer.from('x'))).rejects.toThrow(/Unsupported/);
    expect(isSupportedDocument('doc.pdf', 'application/pdf')).toBe(true);
    expect(isSupportedDocument('bad.exe', 'application/octet-stream')).toBe(false);
    const chunks = chunkText('Sentence one. '.repeat(400), 500, 50);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c) => c.length <= 510)).toBe(true);
  });
});
