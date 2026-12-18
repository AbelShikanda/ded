import Dexie, { type Table } from 'dexie';
import type {
  AIConversation, AIMessage, Commitment, DiaryDate, DiaryEntry, DiaryTemplate, EntryVersion, Goal,
  KnowledgeDocument, KnowledgeItem, Reminder, Report, Task, SyncRecord, SyncableEntityName, ReminderCategory,
} from '@ded/shared';

export type StoredRecord<T> = T & { ownerId: string; serverVersion: number };

export type StoredDiaryDate = StoredRecord<DiaryDate>;
export type StoredEntry = StoredRecord<DiaryEntry>;
export type StoredEntryVersion = StoredRecord<EntryVersion>;
export type StoredTask = StoredRecord<Task>;
export type StoredCommitment = StoredRecord<Commitment>;
export type StoredGoal = StoredRecord<Goal>;
export type StoredReminder = StoredRecord<Reminder>;
export type StoredKnowledgeItem = StoredRecord<KnowledgeItem>;
export type StoredKnowledgeDocument = StoredRecord<KnowledgeDocument>;
export type StoredAIConversation = StoredRecord<AIConversation>;
export type StoredAIMessage = StoredRecord<AIMessage>;
export type StoredReport = StoredRecord<Report>;
export type StoredTemplate = StoredRecord<DiaryTemplate>;

export const ENTITY_TABLE: Record<SyncableEntityName, string> = {
  diary_dates: 'diary_dates', entries: 'entries', entry_versions: 'entry_versions', tasks: 'tasks',
  commitments: 'commitments', goals: 'goals', reminders: 'reminders', knowledge_items: 'knowledge_items',
  knowledge_documents: 'knowledge_documents', ai_conversations: 'ai_conversations', ai_messages: 'ai_messages',
  reports: 'reports', templates: 'templates',
};

export const ENTITY_ID_PREFIX: Record<SyncableEntityName, string> = {
  diary_dates: 'dd', entries: 'ent', entry_versions: 'ver', tasks: 'tsk', commitments: 'cmt', goals: 'goal',
  reminders: 'rem', knowledge_items: 'kbi', knowledge_documents: 'doc', ai_conversations: 'conv',
  ai_messages: 'msg', reports: 'rep', templates: 'tpl',
};

export interface AppNotification {
  id: string;
  ownerId: string;
  key: string;
  title: string;
  body: string;
  category: ReminderCategory;
  kind: 'reminder' | 'task' | 'commitment' | 'goal';
  linkedId: string | null;
  createdAt: string;
  scheduledFor: string;
  readAt: string | null;
  snoozedUntil: string | null;
  dismissedAt: string | null;
  /** False for browser-only notifications that are stored only to deduplicate repeated ticks. */
  inApp?: boolean;
}

export interface StoredFile {
  id: string;
  ownerId: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  uploaded: boolean;
  serverId?: string | null;
  createdAt: string;
}

export interface OutboxItem {
  id: string; // `${ownerId}:${entity}:${recordId}`
  ownerId: string;
  entity: SyncableEntityName;
  recordId: string;
  op: 'upsert' | 'delete';
  baseVersion: number;
  forced?: boolean;
  queuedAt: string;
  attempts: number;
  lastError?: string | null;
}

export interface ConflictItem {
  id: string; // `cfl_${entity}_${recordId}`
  ownerId: string;
  entity: SyncableEntityName;
  recordId: string;
  server: SyncRecord;
  local: Record<string, unknown> | null;
  detectedAt: string;
}

export interface SettingRow { key: string; ownerId: string; value: unknown; }
export interface SyncStateRow { key: string; value: unknown; }

export interface LocalUserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string; // salt:iterations:hash
  pinVerifier?: string | null; // salt:hash
  pinLength?: number | null;
  createdAt: string;
}

export class DEDDatabase extends Dexie {
  diary_dates!: Table<StoredDiaryDate, string>;
  entries!: Table<StoredEntry, string>;
  entry_versions!: Table<StoredEntryVersion, string>;
  tasks!: Table<StoredTask, string>;
  commitments!: Table<StoredCommitment, string>;
  goals!: Table<StoredGoal, string>;
  reminders!: Table<StoredReminder, string>;
  knowledge_items!: Table<StoredKnowledgeItem, string>;
  knowledge_documents!: Table<StoredKnowledgeDocument, string>;
  ai_conversations!: Table<StoredAIConversation, string>;
  ai_messages!: Table<StoredAIMessage, string>;
  reports!: Table<StoredReport, string>;
  templates!: Table<StoredTemplate, string>;
  notifications!: Table<AppNotification, string>;
  files!: Table<StoredFile, string>;
  outbox!: Table<OutboxItem, string>;
  conflicts!: Table<ConflictItem, string>;
  settings!: Table<SettingRow, string>;
  sync_state!: Table<SyncStateRow, string>;
  local_users!: Table<LocalUserRecord, string>;

  constructor() {
    super('digital-executive-diary');
    this.version(1).stores({
      diary_dates: 'id, ownerId, date, updatedAt, serverVersion',
      entries: 'id, ownerId, date, updatedAt, serverVersion',
      entry_versions: 'id, ownerId, entryId, updatedAt',
      tasks: 'id, ownerId, dueDate, status, updatedAt, serverVersion',
      commitments: 'id, ownerId, expectedDate, followUpDate, status, updatedAt, serverVersion',
      goals: 'id, ownerId, status, updatedAt, serverVersion',
      reminders: 'id, ownerId, remindAt, updatedAt, serverVersion',
      knowledge_items: 'id, ownerId, type, updatedAt, serverVersion',
      knowledge_documents: 'id, ownerId, updatedAt, serverVersion',
      ai_conversations: 'id, ownerId, updatedAt, serverVersion',
      ai_messages: 'id, ownerId, conversationId, createdAt, serverVersion',
      reports: 'id, ownerId, updatedAt, serverVersion',
      templates: 'id, ownerId, updatedAt, serverVersion',
      notifications: 'id, ownerId, key, createdAt, readAt',
      files: 'id, ownerId, createdAt',
      outbox: 'id, ownerId, entity, recordId, queuedAt',
      conflicts: 'id, ownerId, entity, recordId',
      settings: 'key, ownerId',
      sync_state: 'key',
      local_users: 'id, &email',
    });
  }
}

export const db = new DEDDatabase();

export function nowIso(): string { return new Date().toISOString(); }

export async function getSetting<T>(ownerId: string, name: string): Promise<T | undefined> {
  const row = await db.settings.get(`${ownerId}:${name}`);
  return row?.value as T | undefined;
}
export async function setSetting(ownerId: string, name: string, value: unknown): Promise<void> {
  await db.settings.put({ key: `${ownerId}:${name}`, ownerId, value });
}
export async function deleteSetting(ownerId: string, name: string): Promise<void> {
  await db.settings.delete(`${ownerId}:${name}`);
}
