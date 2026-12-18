import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import { renderMarkdown, markdownToPlain } from './markdown';
import { triggerBlobDownload } from '../api/client';
import type { DiaryDate, DiaryEntry, Report } from '@ded/shared';
import { diaryExportMarkdown } from '../features/diary/model';

export function safeFilename(name: string): string {
  return (name || 'document').replace(/[^a-z0-9\-_ ]/gi, '').trim().replace(/\s+/g, '-').toLowerCase() || 'document';
}

export function downloadMarkdown(filename: string, markdown: string): void {
  triggerBlobDownload(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${safeFilename(filename)}.md`);
}
export function downloadHtml(filename: string, title: string, markdown: string): void {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeTitle(title)}</title><style>body{font-family:Georgia,serif;max-width:760px;margin:48px auto;padding:0 24px;line-height:1.6;color:#1b1b1b}h1,h2,h3{font-family:'Times New Roman',serif}blockquote{border-left:3px solid #999;margin-left:0;padding-left:16px;color:#444}hr{border:none;border-top:1px solid #ccc}</style></head><body>${renderMarkdown(markdown)}</body></html>`;
  triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${safeFilename(filename)}.html`);
}
function escapeTitle(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function markdownToPlainLines(md: string): { text: string; heading?: 1 | 2 | 3; bullet?: boolean; quote?: boolean }[] {
  return (md || '').split(/\r?\n/).map((line) => {
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) return { text: markdownToPlain(h[2]), heading: h[1].length as 1 | 2 | 3 };
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    if (b) return { text: markdownToPlain(b[1]), bullet: true };
    const q = /^>\s?(.*)$/.exec(line);
    if (q) return { text: markdownToPlain(q[1]), quote: true };
    return { text: markdownToPlain(line) };
  }).filter((l) => l.text.length > 0 || l.heading);
}

export async function markdownToDocxBlob(title: string, markdown: string): Promise<Blob> {
  const children: Paragraph[] = [];
  const lines = markdownToPlainLines(markdown);
  const first = lines[0];
  const markdownStartsWithTitle = first?.heading === 1 && first.text.trim().toLowerCase() === title.trim().toLowerCase();
  if (!markdownStartsWithTitle) children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }));
  for (const line of lines) {
    if (!line.text) { children.push(new Paragraph({ text: '' })); continue; }
    if (line.heading === 1) children.push(new Paragraph({ text: line.text, heading: HeadingLevel.HEADING_1 }));
    else if (line.heading === 2) children.push(new Paragraph({ text: line.text, heading: HeadingLevel.HEADING_2 }));
    else if (line.heading === 3) children.push(new Paragraph({ text: line.text, heading: HeadingLevel.HEADING_3 }));
    else if (line.bullet) children.push(new Paragraph({ text: line.text, bullet: { level: 0 } }));
    else if (line.quote) children.push(new Paragraph({ children: [new TextRun({ text: line.text, italics: true })] }));
    else children.push(new Paragraph({ children: [new TextRun({ text: line.text })] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}

export async function downloadDocx(filename: string, title: string, markdown: string): Promise<void> {
  const blob = await markdownToDocxBlob(title, markdown);
  triggerBlobDownload(blob, `${safeFilename(filename)}.docx`);
}

export function printMarkdown(title: string, markdown: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed'; iframe.style.right = '0'; iframe.style.bottom = '0'; iframe.style.width = '0'; iframe.style.height = '0'; iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) { iframe.remove(); return; }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeTitle(title)}</title><style>
    @page { margin: 22mm 20mm; }
    body { font-family: Georgia, 'Times New Roman', serif; color: #111; line-height: 1.6; font-size: 12pt; }
    h1,h2,h3 { font-family: Georgia, serif; line-height: 1.25; }
    h1 { font-size: 22pt; margin: 0 0 12pt; } h2 { font-size: 15pt; margin: 18pt 0 6pt; } h3 { font-size: 13pt; margin: 14pt 0 4pt; }
    blockquote { border-left: 2pt solid #999; margin: 8pt 0; padding-left: 10pt; color: #444; }
    ul,ol { padding-left: 18pt; } li { margin: 2pt 0; }
    hr { border: none; border-top: 1pt solid #ccc; margin: 14pt 0; }
    table { border-collapse: collapse; width: 100%; } th,td { border: 1pt solid #bbb; padding: 4pt 6pt; text-align: left; }
  </style></head><body>${renderMarkdown(markdown)}</body></html>`);
  doc.close();
  const win = iframe.contentWindow;
  const cleanup = () => setTimeout(() => iframe.remove(), 1500);
  if (win) {
    win.onafterprint = cleanup;
    setTimeout(() => { try { win.focus(); win.print(); } catch { /* ignore */ } cleanup(); }, 250);
  }
}

export function reportMarkdown(report: Report): string {
  const title = (report.title || 'Report').trim();
  const heading = `# ${title}`;
  const body = (report.contentMarkdown || '').trim();
  if (!body) return heading;
  if (body.split(/\r?\n/, 1)[0].trim() === heading) return body;
  return `${heading}\n\n${body}`;
}
export function downloadReportMarkdown(report: Report): void {
  downloadMarkdown(report.title, reportMarkdown(report));
}
export async function downloadReportDocx(report: Report): Promise<void> {
  await downloadDocx(report.title, report.title, report.contentMarkdown || '');
}
export function printReport(report: Report): void { printMarkdown(report.title, report.contentMarkdown || ''); }
export function downloadReportHtml(report: Report): void { downloadHtml(report.title, report.title, report.contentMarkdown || ''); }

export function downloadDiary(date: DiaryDate, entries: DiaryEntry[], format: 'md' | 'html' | 'docx'): Promise<void> | void {
  const md = diaryExportMarkdown(date, entries);
  const name = `diary-${date.date}`;
  if (format === 'md') return downloadMarkdown(name, md);
  if (format === 'html') return downloadHtml(name, date.title || date.date, md);
  return downloadDocx(name, date.title || date.date, md);
}
