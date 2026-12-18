import { create } from 'zustand';
import { SYNCABLE_ENTITIES, type SyncableEntityName } from '@ded/shared';
import { db, type AppNotification, type StoredAIConversation, type StoredAIMessage, type StoredCommitment, type StoredDiaryDate, type StoredEntry, type StoredEntryVersion, type StoredGoal, type StoredKnowledgeDocument, type StoredKnowledgeItem, type StoredReminder, type StoredReport, type StoredTask, type StoredTemplate } from '../lib/db';
import { subscribeData, type ChangeEntity } from '../lib/events';
import { ensureBuiltinTemplates } from '../features/templates';
import { ensureGeneratedReminders } from '../lib/notifications';

export interface DataState {
  ownerId: string | null;
  loaded: boolean;
  loading: boolean;
  diary_dates: StoredDiaryDate[];
  entries: StoredEntry[];
  entry_versions: StoredEntryVersion[];
  tasks: StoredTask[];
  commitments: StoredCommitment[];
  goals: StoredGoal[];
  reminders: StoredReminder[];
  knowledge_items: StoredKnowledgeItem[];
  knowledge_documents: StoredKnowledgeDocument[];
  ai_conversations: StoredAIConversation[];
  ai_messages: StoredAIMessage[];
  reports: StoredReport[];
  templates: StoredTemplate[];
  notifications: AppNotification[];
  load: (ownerId: string) => Promise<void>;
  refresh: (ownerId: string, entities: ChangeEntity[]) => Promise<void>;
  reset: () => void;
}

const EMPTY = {
  diary_dates: [] as StoredDiaryDate[], entries: [] as StoredEntry[], entry_versions: [] as StoredEntryVersion[],
  tasks: [] as StoredTask[], commitments: [] as StoredCommitment[], goals: [] as StoredGoal[], reminders: [] as StoredReminder[],
  knowledge_items: [] as StoredKnowledgeItem[], knowledge_documents: [] as StoredKnowledgeDocument[],
  ai_conversations: [] as StoredAIConversation[], ai_messages: [] as StoredAIMessage[], reports: [] as StoredReport[],
  templates: [] as StoredTemplate[], notifications: [] as AppNotification[],
};

let pendingRefresh: { ownerId: string; entities: Set<ChangeEntity>; timer: ReturnType<typeof setTimeout> | null } | null = null;

async function loadEntity(ownerId: string, entity: SyncableEntityName): Promise<any[]> {
  const rows = await db.table(entity).where('ownerId').equals(ownerId).toArray();
  return rows.filter((r: any) => !r.deletedAt);
}
async function loadNotifications(ownerId: string): Promise<AppNotification[]> {
  const rows = await db.notifications.where('ownerId').equals(ownerId).toArray();
  return rows.filter((n) => !n.dismissedAt);
}

export const useDataStore = create<DataState>((set, get) => ({
  ownerId: null, loaded: false, loading: false, ...EMPTY,

  load: async (ownerId) => {
    if (get().loading) return;
    if (get().ownerId && get().ownerId !== ownerId) set({ ownerId, loaded: false, ...EMPTY });
    set({ loading: true, ownerId });
    try {
      await ensureBuiltinTemplates(ownerId);
      await ensureGeneratedReminders(ownerId).catch(() => {});
      const loadedArrays = (await Promise.all([
        ...SYNCABLE_ENTITIES.map((e) => loadEntity(ownerId, e)),
        loadNotifications(ownerId),
      ])) as any[];
      const [
        diary_dates, entries, entry_versions, tasks, commitments, goals, reminders,
        knowledge_items, knowledge_documents, ai_conversations, ai_messages, reports, templates, notifications,
      ] = loadedArrays;
      set({
        ownerId, loaded: true, loading: false,
        diary_dates, entries, entry_versions, tasks, commitments, goals, reminders,
        knowledge_items, knowledge_documents, ai_conversations, ai_messages, reports, templates, notifications,
      });
    } catch (err) {
      console.error('Failed to load local data', err);
      set({ loading: false });
    }
  },

  refresh: async (ownerId, entities) => {
    if (get().ownerId !== ownerId) return;
    const all = entities.includes('*');
    const patch: Partial<DataState> = {};
    for (const entity of SYNCABLE_ENTITIES) {
      if (all || entities.includes(entity)) (patch as any)[entity] = await loadEntity(ownerId, entity);
    }
    if (all || entities.includes('notifications')) patch.notifications = await loadNotifications(ownerId);
    set(patch as any);
  },

  reset: () => {
    if (pendingRefresh?.timer) clearTimeout(pendingRefresh.timer);
    pendingRefresh = null;
    set({ ownerId: null, loaded: false, loading: false, ...EMPTY });
  },
}));

subscribeData((evt) => {
  const st = useDataStore.getState();
  if (st.ownerId !== evt.ownerId || !st.loaded) return;
  if (!pendingRefresh || pendingRefresh.ownerId !== evt.ownerId) {
    pendingRefresh = { ownerId: evt.ownerId, entities: new Set(evt.entities), timer: null };
  } else {
    for (const e of evt.entities) pendingRefresh.entities.add(e);
  }
  const pr = pendingRefresh;
  if (pr.timer) return;
  pr.timer = setTimeout(() => {
    const entities = [...pr.entities];
    pendingRefresh = null;
    void useDataStore.getState().refresh(pr.ownerId, entities).catch((err) => console.error('data refresh failed', err));
  }, 40);
});
