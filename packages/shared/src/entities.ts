import { z } from 'zod';
import { DEFAULT_PRIVACY, type PrivacyFlags } from './privacy.js';

export interface SyncMeta {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  version?: number;
  serverVersion?: number;
}

export interface AttachmentRef {
  id: string;
  name: string;
  mime: string;
  size: number;
  storageKey?: string | null;
}

export type EntryMode = 'rich' | 'blocks';
export type BlockType = 'text' | 'heading' | 'image' | 'checklist' | 'quote' | 'document' | 'link' | 'voice' | 'reference';
export interface DiaryBlock {
  id: string;
  type: BlockType;
  text?: string;
  level?: 1 | 2 | 3;
  items?: { id: string; text: string; done: boolean }[];
  url?: string;
  attachmentId?: string;
  refId?: string;
  caption?: string;
  attribution?: string;
}

export interface DiaryDate extends SyncMeta {
  date: string; // YYYY-MM-DD local calendar date
  title: string;
  intention: string;
  journalHtml: string;
  journalText: string;
  journalMode: EntryMode;
  blocks: DiaryBlock[];
  highlights: string;
  accomplishments: string;
  outstanding: string;
  lessons: string;
  mood: number | null;
  rating: number | null;
  eveningReflection: string;
  tags: string[];
  privacy: PrivacyFlags;
}

export type KnowledgeStatus = 'none' | 'pending' | 'approved' | 'rejected';
export interface DiaryEntry extends SyncMeta {
  date: string | null; // null => Entry Inbox (undated)
  time: string | null;
  title: string;
  contentHtml: string;
  contentText: string;
  mode: EntryMode;
  blocks: DiaryBlock[];
  categories: string[];
  tags: string[];
  people: string[];
  status: 'draft' | 'published';
  archived: boolean;
  privacy: PrivacyFlags;
  knowledgeStatus: KnowledgeStatus;
  attachments: AttachmentRef[];
  linkedTaskIds: string[];
  linkedCommitmentIds: string[];
  linkedGoalIds: string[];
  wordCount: number;
}

export interface EntryVersion extends SyncMeta {
  entryId: string;
  versionNumber: number;
  title: string;
  contentHtml: string;
  contentText: string;
  mode: EntryMode;
  blocks: DiaryBlock[];
  source: 'autosave' | 'manual' | 'conflict';
}

export type TaskStatus = 'not_started' | 'in_progress' | 'waiting' | 'completed' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type RecurrenceFreq = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
export interface Recurrence {
  freq: RecurrenceFreq;
  interval: number;
  until?: string | null;
}
export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}
export interface TaskHistoryEvent {
  at: string;
  action: string;
  detail?: string;
}
export interface Task extends SyncMeta {
  title: string;
  description: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  category: string;
  tags: string[];
  subtasks: Subtask[];
  attachments: AttachmentRef[];
  entryId: string | null;
  goalId: string | null;
  recurrence: Recurrence | null;
  completedAt: string | null;
  history: TaskHistoryEvent[];
}

export type CommitmentStatus = 'open' | 'fulfilled' | 'cancelled';
export type CommitmentMadeBy = 'me' | 'them';
export interface CommitmentHistoryEvent {
  at: string;
  action: string;
  detail?: string;
}
export interface Commitment extends SyncMeta {
  description: string;
  person: string;
  organization: string;
  madeBy: CommitmentMadeBy;
  expectedDate: string | null;
  status: CommitmentStatus;
  followUpDate: string | null;
  notes: string;
  entryIds: string[];
  taskIds: string[];
  history: CommitmentHistoryEvent[];
}

export type GoalStatus = 'active' | 'paused' | 'completed' | 'abandoned';
export interface GoalMilestone {
  id: string;
  title: string;
  done: boolean;
  dueDate: string | null;
}
export interface GoalUpdate {
  at: string;
  text: string;
  progress: number;
}
export interface Goal extends SyncMeta {
  title: string;
  description: string;
  category: string;
  startDate: string | null;
  targetDate: string | null;
  status: GoalStatus;
  progress: number;
  milestones: GoalMilestone[];
  entryIds: string[];
  updates: GoalUpdate[];
}

export type ReminderCategory =
  | 'diary'
  | 'planning'
  | 'reflection'
  | 'weekly_review'
  | 'monthly_review'
  | 'task'
  | 'commitment'
  | 'goal'
  | 'custom';
export interface Reminder extends SyncMeta {
  title: string;
  note: string;
  remindAt: string; // ISO datetime
  recurrence: Recurrence | null;
  category: ReminderCategory;
  linkedId: string | null;
  enabled: boolean;
  lastFiredAt: string | null;
}

export type KnowledgeItemType =
  | 'personal_profile'
  | 'professional_profile'
  | 'product'
  | 'service'
  | 'idea'
  | 'reference'
  | 'note';
export interface KnowledgeItem extends SyncMeta {
  type: KnowledgeItemType;
  title: string;
  content: string;
  tags: string[];
  category: string;
  sourceEntryId: string | null;
  status: 'approved' | 'draft';
  privacy: PrivacyFlags;
  metadata: Record<string, unknown>;
}

export type DocumentProcessingStatus = 'pending' | 'processing' | 'ready' | 'failed';
export interface KnowledgeDocument extends SyncMeta {
  title: string;
  filename: string;
  mimeType: string;
  size: number;
  category: string;
  tags: string[];
  processingStatus: DocumentProcessingStatus;
  processingError: string | null;
  textLength: number;
  chunkCount: number;
  extractedText: string;
  storageKey: string | null;
  privacy: PrivacyFlags;
}

export interface SourceRef {
  id: string;
  kind: 'entry' | 'diary_date' | 'task' | 'commitment' | 'goal' | 'knowledge_item' | 'document' | 'external';
  title: string;
  date?: string | null;
  snippet?: string;
}

export type ProposedActionType =
  | 'create_entry'
  | 'create_task'
  | 'create_reminder'
  | 'create_commitment'
  | 'update_goal'
  | 'search_records'
  | 'generate_report';

export interface ProposedAction {
  id: string;
  type: ProposedActionType;
  summary: string;
  params: Record<string, unknown>;
  needsConfirmation: true;
  status?: 'pending' | 'confirmed' | 'dismissed' | 'failed';
  result?: string;
}

export interface AIConversation extends SyncMeta {
  title: string;
  archived: boolean;
}
export interface AIMessage extends SyncMeta {
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: SourceRef[];
  actions: ProposedAction[];
}

export interface Report extends SyncMeta {
  title: string;
  kind: string;
  periodStart: string | null;
  periodEnd: string | null;
  contentMarkdown: string;
  sources: SourceRef[];
  generatedBy: 'ai' | 'deterministic' | 'manual';
  privacy: PrivacyFlags;
}

export interface DiaryTemplateContent {
  dailyTitle?: string;
  intention?: string;
  journalHtml?: string;
  gaps?: { title: string; placeholder: string }[];
  blocks?: DiaryBlock[];
}
export interface DiaryTemplate extends SyncMeta {
  name: string;
  description: string;
  builtin: boolean;
  content: DiaryTemplateContent;
}

export type SyncableEntityName =
  | 'diary_dates'
  | 'entries'
  | 'entry_versions'
  | 'tasks'
  | 'commitments'
  | 'goals'
  | 'reminders'
  | 'knowledge_items'
  | 'knowledge_documents'
  | 'ai_conversations'
  | 'ai_messages'
  | 'reports'
  | 'templates';

export type FieldType = 'text' | 'number' | 'bool' | 'json';
export interface EntityDefinition {
  table: string;
  fields: Record<string, FieldType>;
  maxLength?: number;
}

export const SYNC_ENTITIES: Record<SyncableEntityName, EntityDefinition> = {
  diary_dates: {
    table: 'diary_dates',
    fields: {
      date: 'text', title: 'text', intention: 'text', journalHtml: 'text', journalText: 'text',
      journalMode: 'text', blocks: 'json', highlights: 'text', accomplishments: 'text',
      outstanding: 'text', lessons: 'text', mood: 'number', rating: 'number',
      eveningReflection: 'text', tags: 'json', privacy: 'json',
    },
  },
  entries: {
    table: 'diary_entries',
    maxLength: 400000,
    fields: {
      date: 'text', time: 'text', title: 'text', contentHtml: 'text', contentText: 'text', mode: 'text',
      blocks: 'json', categories: 'json', tags: 'json', people: 'json', status: 'text', archived: 'bool',
      privacy: 'json', knowledgeStatus: 'text', attachments: 'json', linkedTaskIds: 'json',
      linkedCommitmentIds: 'json', linkedGoalIds: 'json', wordCount: 'number',
    },
  },
  entry_versions: {
    table: 'entry_versions',
    fields: {
      entryId: 'text', versionNumber: 'number', title: 'text', contentHtml: 'text', contentText: 'text',
      mode: 'text', blocks: 'json', source: 'text',
    },
  },
  tasks: {
    table: 'tasks',
    fields: {
      title: 'text', description: 'text', dueDate: 'text', dueTime: 'text', priority: 'text', status: 'text',
      category: 'text', tags: 'json', subtasks: 'json', attachments: 'json', entryId: 'text', goalId: 'text',
      recurrence: 'json', completedAt: 'text', history: 'json',
    },
  },
  commitments: {
    table: 'commitments',
    fields: {
      description: 'text', person: 'text', organization: 'text', madeBy: 'text', expectedDate: 'text',
      status: 'text', followUpDate: 'text', notes: 'text', entryIds: 'json', taskIds: 'json', history: 'json',
    },
  },
  goals: {
    table: 'goals',
    fields: {
      title: 'text', description: 'text', category: 'text', startDate: 'text', targetDate: 'text',
      status: 'text', progress: 'number', milestones: 'json', entryIds: 'json', updates: 'json',
    },
  },
  reminders: {
    table: 'reminders',
    fields: {
      title: 'text', note: 'text', remindAt: 'text', recurrence: 'json', category: 'text',
      linkedId: 'text', enabled: 'bool', lastFiredAt: 'text',
    },
  },
  knowledge_items: {
    table: 'knowledge_items',
    fields: {
      type: 'text', title: 'text', content: 'text', tags: 'json', category: 'text',
      sourceEntryId: 'text', status: 'text', privacy: 'json', metadata: 'json',
    },
  },
  knowledge_documents: {
    table: 'knowledge_documents',
    maxLength: 500000,
    fields: {
      title: 'text', filename: 'text', mimeType: 'text', size: 'number', category: 'text', tags: 'json',
      processingStatus: 'text', processingError: 'text', textLength: 'number', chunkCount: 'number',
      extractedText: 'text', storageKey: 'text', privacy: 'json',
    },
  },
  ai_conversations: { table: 'ai_conversations', fields: { title: 'text', archived: 'bool' } },
  ai_messages: {
    table: 'ai_messages',
    fields: { conversationId: 'text', role: 'text', content: 'text', sources: 'json', actions: 'json' },
  },
  reports: {
    table: 'reports',
    fields: {
      title: 'text', kind: 'text', periodStart: 'text', periodEnd: 'text', contentMarkdown: 'text',
      sources: 'json', generatedBy: 'text', privacy: 'json',
    },
  },
  templates: {
    table: 'templates',
    fields: { name: 'text', description: 'text', builtin: 'bool', content: 'json' },
  },
};

export const SYNCABLE_ENTITIES = Object.keys(SYNC_ENTITIES) as SyncableEntityName[];

export interface SyncPushOp {
  entity: SyncableEntityName;
  id: string;
  op: 'upsert' | 'delete';
  baseVersion: number;
  data?: Record<string, unknown>;
  clientUpdatedAt?: string;
  force?: boolean;
  resolution?: 'local' | 'server';
}

export interface SyncRecord {
  entity: SyncableEntityName;
  id: string;
  data: Record<string, unknown>;
  version: number;
  deletedAt: string | null;
  updatedAt: string;
  seq: number;
}

export interface SyncConflict {
  entity: SyncableEntityName;
  id: string;
  server: SyncRecord;
  client: Record<string, unknown> | null;
}

export interface SyncPushResult {
  applied: { entity: SyncableEntityName; id: string; version: number; seq: number }[];
  conflicts: SyncConflict[];
  errors: { entity: string; id: string; error: string }[];
  cursor: number;
}

export interface SyncPullResult {
  records: SyncRecord[];
  cursor: number;
  hasMore: boolean;
}

const privacySchema = z.object({
  aiAccessible: z.boolean().default(DEFAULT_PRIVACY.aiAccessible),
  kbEligible: z.boolean().default(DEFAULT_PRIVACY.kbEligible),
  shareable: z.boolean().default(DEFAULT_PRIVACY.shareable),
  restricted: z.boolean().default(DEFAULT_PRIVACY.restricted),
});

export const blockSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['text', 'heading', 'image', 'checklist', 'quote', 'document', 'link', 'voice', 'reference']),
  text: z.string().optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  items: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })).optional(),
  url: z.string().optional(),
  attachmentId: z.string().optional(),
  refId: z.string().optional(),
  caption: z.string().optional(),
  attribution: z.string().optional(),
});

const metaShape = {
  id: z.string().min(1).max(120),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().optional(),
};

const attachmentSchema = z.object({
  id: z.string(), name: z.string(), mime: z.string(), size: z.number(), storageKey: z.string().nullable().optional(),
});
const recurrenceSchema = z.object({
  freq: z.enum(['daily', 'weekdays', 'weekly', 'monthly', 'yearly']),
  interval: z.number().min(1).max(365),
  until: z.string().nullable().optional(),
});

export const entitySchemas: Record<SyncableEntityName, z.ZodTypeAny> = {
  diary_dates: z.object({
    ...metaShape, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), title: z.string().max(300).default(''),
    intention: z.string().max(2000).default(''), journalHtml: z.string().max(400000).default(''),
    journalText: z.string().max(400000).default(''), journalMode: z.enum(['rich', 'blocks']).default('rich'),
    blocks: z.array(blockSchema).default([]), highlights: z.string().max(20000).default(''),
    accomplishments: z.string().max(20000).default(''), outstanding: z.string().max(20000).default(''),
    lessons: z.string().max(20000).default(''), mood: z.number().min(1).max(5).nullable().default(null),
    rating: z.number().min(1).max(10).nullable().default(null), eveningReflection: z.string().max(40000).default(''),
    tags: z.array(z.string().max(60)).max(100).default([]), privacy: privacySchema.default(DEFAULT_PRIVACY),
  }),
  entries: z.object({
    ...metaShape, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    time: z.string().max(10).nullable().default(null), title: z.string().max(400).default(''),
    contentHtml: z.string().max(400000).default(''), contentText: z.string().max(400000).default(''),
    mode: z.enum(['rich', 'blocks']).default('rich'), blocks: z.array(blockSchema).default([]),
    categories: z.array(z.string().max(80)).max(50).default([]), tags: z.array(z.string().max(60)).max(100).default([]),
    people: z.array(z.string().max(120)).max(100).default([]), status: z.enum(['draft', 'published']).default('published'),
    archived: z.boolean().default(false), privacy: privacySchema.default(DEFAULT_PRIVACY),
    knowledgeStatus: z.enum(['none', 'pending', 'approved', 'rejected']).default('none'),
    attachments: z.array(attachmentSchema).max(100).default([]),
    linkedTaskIds: z.array(z.string()).max(200).default([]), linkedCommitmentIds: z.array(z.string()).max(200).default([]),
    linkedGoalIds: z.array(z.string()).max(200).default([]), wordCount: z.number().default(0),
  }),
  entry_versions: z.object({
    ...metaShape, entryId: z.string(), versionNumber: z.number(), title: z.string().max(400).default(''),
    contentHtml: z.string().max(400000).default(''), contentText: z.string().max(400000).default(''),
    mode: z.enum(['rich', 'blocks']).default('rich'), blocks: z.array(blockSchema).default([]),
    source: z.enum(['autosave', 'manual', 'conflict']).default('autosave'),
  }),
  tasks: z.object({
    ...metaShape, title: z.string().min(1).max(400), description: z.string().max(40000).default(''),
    dueDate: z.string().nullable().default(null), dueTime: z.string().max(10).nullable().default(null),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    status: z.enum(['not_started', 'in_progress', 'waiting', 'completed', 'cancelled']).default('not_started'),
    category: z.string().max(100).default(''), tags: z.array(z.string()).max(100).default([]),
    subtasks: z.array(z.object({ id: z.string(), title: z.string(), done: z.boolean() })).max(200).default([]),
    attachments: z.array(attachmentSchema).max(100).default([]), entryId: z.string().nullable().default(null),
    goalId: z.string().nullable().default(null), recurrence: recurrenceSchema.nullable().default(null),
    completedAt: z.string().nullable().default(null),
    history: z.array(z.object({ at: z.string(), action: z.string(), detail: z.string().optional() })).max(500).default([]),
  }),
  commitments: z.object({
    ...metaShape, description: z.string().min(1).max(4000).default(''), person: z.string().max(200).default(''),
    organization: z.string().max(200).default(''), madeBy: z.enum(['me', 'them']).default('them'),
    expectedDate: z.string().nullable().default(null),
    status: z.enum(['open', 'fulfilled', 'cancelled']).default('open'),
    followUpDate: z.string().nullable().default(null), notes: z.string().max(40000).default(''),
    entryIds: z.array(z.string()).max(200).default([]), taskIds: z.array(z.string()).max(200).default([]),
    history: z.array(z.object({ at: z.string(), action: z.string(), detail: z.string().optional() })).max(500).default([]),
  }),
  goals: z.object({
    ...metaShape, title: z.string().min(1).max(400), description: z.string().max(40000).default(''),
    category: z.string().max(100).default('personal'), startDate: z.string().nullable().default(null),
    targetDate: z.string().nullable().default(null),
    status: z.enum(['active', 'paused', 'completed', 'abandoned']).default('active'),
    progress: z.number().min(0).max(100).default(0),
    milestones: z.array(z.object({ id: z.string(), title: z.string(), done: z.boolean(), dueDate: z.string().nullable() })).max(200).default([]),
    entryIds: z.array(z.string()).max(200).default([]),
    updates: z.array(z.object({ at: z.string(), text: z.string(), progress: z.number() })).max(500).default([]),
  }),
  reminders: z.object({
    ...metaShape, title: z.string().min(1).max(400), note: z.string().max(4000).default(''),
    remindAt: z.string(), recurrence: recurrenceSchema.nullable().default(null),
    category: z.enum(['diary', 'planning', 'reflection', 'weekly_review', 'monthly_review', 'task', 'commitment', 'goal', 'custom']).default('custom'),
    linkedId: z.string().nullable().default(null), enabled: z.boolean().default(true), lastFiredAt: z.string().nullable().default(null),
  }),
  knowledge_items: z.object({
    ...metaShape,
    type: z.enum(['personal_profile', 'professional_profile', 'product', 'service', 'idea', 'reference', 'note']).default('note'),
    title: z.string().max(400).default(''), content: z.string().max(400000).default(''),
    tags: z.array(z.string()).max(100).default([]), category: z.string().max(100).default(''),
    sourceEntryId: z.string().nullable().default(null), status: z.enum(['approved', 'draft']).default('approved'),
    privacy: privacySchema.default(DEFAULT_PRIVACY), metadata: z.record(z.unknown()).default({}),
  }),
  knowledge_documents: z.object({
    ...metaShape, title: z.string().max(400).default(''), filename: z.string().max(500).default(''),
    mimeType: z.string().max(200).default(''), size: z.number().default(0), category: z.string().max(100).default(''),
    tags: z.array(z.string()).max(100).default([]),
    processingStatus: z.enum(['pending', 'processing', 'ready', 'failed']).default('pending'),
    processingError: z.string().nullable().default(null), textLength: z.number().default(0),
    chunkCount: z.number().default(0), extractedText: z.string().max(500000).default(''),
    storageKey: z.string().nullable().default(null), privacy: privacySchema.default(DEFAULT_PRIVACY),
  }),
  ai_conversations: z.object({ ...metaShape, title: z.string().max(300).default('New conversation'), archived: z.boolean().default(false) }),
  ai_messages: z.object({
    ...metaShape, conversationId: z.string(), role: z.enum(['user', 'assistant', 'system']),
    content: z.string().max(200000).default(''), sources: z.array(z.unknown()).default([]), actions: z.array(z.unknown()).default([]),
  }),
  reports: z.object({
    ...metaShape, title: z.string().max(400).default(''), kind: z.string().max(100).default('custom'),
    periodStart: z.string().nullable().default(null), periodEnd: z.string().nullable().default(null),
    contentMarkdown: z.string().max(500000).default(''), sources: z.array(z.unknown()).default([]),
    generatedBy: z.enum(['ai', 'deterministic', 'manual']).default('manual'), privacy: privacySchema.default(DEFAULT_PRIVACY),
  }),
  templates: z.object({
    ...metaShape, name: z.string().min(1).max(200), description: z.string().max(1000).default(''),
    builtin: z.boolean().default(false), content: z.record(z.unknown()).default({}),
  }),
};
