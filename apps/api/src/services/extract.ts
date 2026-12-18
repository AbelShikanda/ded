import path from 'node:path';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { extractText, getDocumentProxy } from 'unpdf';

export const SUPPORTED_DOCUMENT_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.csv', '.json', '.xlsx', '.xls', '.pptx', '.rtf'];

export function isSupportedDocument(filename: string, mime: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  if (SUPPORTED_DOCUMENT_EXTENSIONS.includes(ext)) return true;
  return ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'].includes(mime);
}

export async function extractDocumentText(filename: string, mime: string, buffer: Buffer): Promise<string> {
  const ext = path.extname(filename).toLowerCase();
  const baseMime = (mime || '').split(';')[0].trim().toLowerCase();

  if (['.txt', '.md', '.csv', '.json', '.rtf'].includes(ext) || baseMime.startsWith('text/') || baseMime === 'application/json') {
    return buffer.toString('utf8');
  }
  if (ext === '.pdf' || baseMime === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: true });
    return Array.isArray(result.text) ? result.text.join('\n\n') : String(result.text ?? '');
  }
  if (ext === '.docx' || baseMime.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value ?? '';
  }
  if (['.xlsx', '.xls'].includes(ext) || baseMime.includes('spreadsheetml') || baseMime === 'application/vnd.ms-excel') {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    return wb.SheetNames.map((name) => {
      const sheet = wb.Sheets[name];
      return `## ${name}\n${XLSX.utils.sheet_to_csv(sheet)}`;
    }).join('\n\n');
  }
  if (ext === '.pptx' || baseMime.includes('presentationml')) {
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    const parts: string[] = [];
    for (const name of slideNames) {
      const xml = await zip.files[name].async('string');
      const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1]));
      parts.push(texts.join(' '));
    }
    return parts.join('\n\n');
  }
  throw new Error(`Unsupported document format: ${ext || baseMime || 'unknown'}. Supported: ${SUPPORTED_DOCUMENT_EXTENSIONS.join(', ')}`);
}

function decodeXml(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export function chunkText(text: string, chunkSize = 1400, overlap = 180): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];
  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + chunkSize);
    if (end < cleaned.length) {
      const lastBreak = Math.max(cleaned.lastIndexOf('\n\n', end), cleaned.lastIndexOf('. ', end), cleaned.lastIndexOf(' ', end));
      if (lastBreak > start + chunkSize * 0.5) end = lastBreak + 1;
    }
    chunks.push(cleaned.slice(start, end).trim());
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}
