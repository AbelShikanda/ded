import crypto from 'node:crypto';
import type { SourceRef } from '@ded/shared';

export const ACTION_PROTOCOL = `
ACTION PROTOCOL
You cannot change any record yourself. If the user asks you to create or schedule something, you may PROPOSE an action.
To propose actions, append a fenced code block with the language tag "actions" containing valid JSON:
\`\`\`actions
{"actions":[{"type":"create_task","summary":"Short description shown to the user","params":{...}}]}
\`\`\`
Allowed action types and params:
- create_entry: {title, date (YYYY-MM-DD or null), content, tags?: string[]}
- create_task: {title, dueDate?: YYYY-MM-DD|null, priority?: "low"|"medium"|"high"|"urgent", description?}
- create_reminder: {title, remindAt (ISO datetime), note?}
- create_commitment: {description, person?, organization?, madeBy: "me"|"them", expectedDate?: YYYY-MM-DD|null, followUpDate?: YYYY-MM-DD|null}
- update_goal: {goalId, progress?: number, note?}
- search_records: {query}
- generate_report: {kind, title?}
Only propose an action when the user clearly requests it. The user must confirm before anything is saved.
Never claim a record was already created, modified, shared or deleted.
`.trim();

export function buildSystemPrompt(params: {
  userName: string;
  today: string;
  capability: string;
  contextText: string;
  sources: SourceRef[];
  mode: 'assistant' | 'research' | 'briefing';
}): string {
  const { userName, today, capability, contextText, mode } = params;
  const role = mode === 'research'
    ? 'You are the research and intelligence analyst inside the user\'s Digital Executive Diary.'
    : mode === 'briefing'
      ? 'You are preparing a calm, focused daily briefing for the user inside their Digital Executive Diary.'
      : 'You are the personal assistant inside the user\'s Digital Executive Diary — a private diary companion and executive assistant.';

  return `${role}
User: ${userName}
Today's date: ${today}
Capability: ${capability}

STRICT RULES
1. Ground every statement about the user's life, records, commitments, tasks or goals in the SOURCE RECORDS below. Never invent facts, dates, progress, people or events.
2. Cite sources inline using their labels like [S1], [S2] wherever you rely on them.
3. Clearly separate (a) factual records, (b) inferred observations, and (c) recommendations. Label inferences and recommendations explicitly.
4. If the records do not contain the answer, say so plainly. Suggest what the user could record or search next.
5. Respect privacy: records not present in the sources are not authorized for this request. Never speculate about their contents.
6. Be concise, calm and professional. Use short paragraphs and bullet points where helpful. Use markdown.
7. When the user asks in another language, reply in that language.${mode === 'briefing' ? '\n8. The briefing should cover: priorities, deadlines, commitments awaiting a response, reminders, goal focus, and one reflection prompt. Keep it under 250 words and do not list empty categories.' : ''}

${mode === 'assistant' ? ACTION_PROTOCOL : ''}

SOURCE RECORDS (only these are authorized for this request):
${contextText || '(no matching records are available)'}
`.trim();
}

const ALLOWED_ACTION_TYPES = new Set(['create_entry', 'create_task', 'create_reminder', 'create_commitment', 'update_goal', 'search_records', 'generate_report']);

export function extractActions(text: string): { content: string; actions: Array<{ id: string; type: string; summary: string; params: Record<string, unknown>; needsConfirmation: true }> } {
  const actions: any[] = [];
  let cleaned = text;
  const fenceRe = /```(actions|json)\s*\n([\s\S]*?)```/gi;
  const matches = [...text.matchAll(fenceRe)];
  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[2]);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.actions) ? parsed.actions : null;
      if (!list) continue;
      const valid = list.filter((a: any) => a && typeof a === 'object' && ALLOWED_ACTION_TYPES.has(a.type) && a.params && typeof a.params === 'object');
      if (!valid.length) continue;
      // In "json" fences, only consume blocks that actually contain actions
      for (const a of valid.slice(0, 5)) {
        actions.push({
          id: `act_${crypto.randomUUID()}`,
          type: a.type,
          summary: String(a.summary ?? describeAction(a)).slice(0, 200),
          params: a.params,
          needsConfirmation: true as const,
        });
      }
      cleaned = cleaned.replace(m[0], '').trim();
    } catch {
      // not a valid action block; leave text untouched
    }
  }
  return { content: cleaned.trim(), actions };
}

function describeAction(a: any): string {
  switch (a.type) {
    case 'create_entry': return `Create diary entry: ${a.params?.title ?? 'Untitled'}`;
    case 'create_task': return `Create task: ${a.params?.title ?? 'Untitled'}`;
    case 'create_reminder': return `Schedule reminder: ${a.params?.title ?? ''}`;
    case 'create_commitment': return `Record commitment: ${a.params?.description ?? ''}`;
    case 'update_goal': return 'Update goal progress';
    case 'search_records': return `Search records: ${a.params?.query ?? ''}`;
    case 'generate_report': return `Generate report: ${a.params?.kind ?? ''}`;
    default: return 'Proposed action';
  }
}

export function extractCitedSources(content: string, sources: SourceRef[]): SourceRef[] {
  const cited = new Set<string>();
  for (const m of content.matchAll(/\[S(\d+)\]/g)) cited.add(`S${m[1]}`);
  return sources.filter((s) => cited.has(s.id));
}
