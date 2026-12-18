export interface AICapabilityFlags {
  diaryAssist: boolean;
  personalAssistant: boolean;
  historicalAnalysis: boolean;
  knowledgeRetrieval: boolean;
  research: boolean;
  recommendations: boolean;
  reportGeneration: boolean;
  dailyBriefing: boolean;
}
export const DEFAULT_AI_CAPABILITIES: AICapabilityFlags = {
  diaryAssist: true,
  personalAssistant: true,
  historicalAnalysis: true,
  knowledgeRetrieval: true,
  research: true,
  recommendations: true,
  reportGeneration: true,
  dailyBriefing: true,
};
export interface QuietHours {
  enabled: boolean;
  start: string; // HH:MM
  end: string; // HH:MM
}
export interface NotificationPrefs {
  inApp: boolean;
  browser: boolean;
  quietHours: QuietHours;
  categories: Record<string, boolean>;
}
export interface AIPrefs {
  enabled: boolean;
  recordAccess: boolean;
  capabilities: AICapabilityFlags;
  monthlyTokenLimit: number;
  primaryProviderId: string | null;
  fallbackProviderId: string | null;
}
export interface DiaryPrefs {
  defaultMode: 'rich' | 'blocks';
  defaultTemplateId: string | null;
  fontScale: number;
  showWordCount: boolean;
  startOfWeek: 0 | 1;
  hideNavOnScroll: boolean;
  calendarDefaultView: 'day' | 'week' | 'month' | 'year';
}
export interface UserPreferences {
  theme: 'midnight' | 'obsidian' | 'executive' | 'leather' | 'paper';
  autoLockMinutes: number;
  diary: DiaryPrefs;
  notifications: NotificationPrefs;
  ai: AIPrefs;
}
export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'midnight',
  autoLockMinutes: 10,
  diary: {
    defaultMode: 'rich',
    defaultTemplateId: null,
    fontScale: 1,
    showWordCount: true,
    startOfWeek: 1,
    hideNavOnScroll: false,
    calendarDefaultView: 'month',
  },
  notifications: {
    inApp: true,
    browser: false,
    quietHours: { enabled: false, start: '22:00', end: '07:00' },
    categories: {
      diary: true, planning: true, reflection: true, weekly_review: true, monthly_review: true,
      task: true, commitment: true, goal: true, custom: true,
    },
  },
  ai: {
    enabled: true,
    recordAccess: true,
    capabilities: DEFAULT_AI_CAPABILITIES,
    monthlyTokenLimit: 200000,
    primaryProviderId: null,
    fallbackProviderId: null,
  },
};

export function mergePreferences(input: unknown): UserPreferences {
  const base = structuredClone(DEFAULT_USER_PREFERENCES);
  if (!input || typeof input !== 'object') return base;
  const obj = input as Record<string, any>;
  const out: any = base;
  if (['midnight', 'obsidian', 'executive', 'leather', 'paper'].includes(obj.theme)) out.theme = obj.theme;
  if (typeof obj.autoLockMinutes === 'number') out.autoLockMinutes = Math.max(0, Math.min(240, obj.autoLockMinutes));
  if (obj.diary && typeof obj.diary === 'object') out.diary = { ...base.diary, ...obj.diary };
  if (obj.notifications && typeof obj.notifications === 'object') {
    out.notifications = {
      ...base.notifications, ...obj.notifications,
      quietHours: { ...base.notifications.quietHours, ...(obj.notifications.quietHours ?? {}) },
      categories: { ...base.notifications.categories, ...(obj.notifications.categories ?? {}) },
    };
  }
  if (obj.ai && typeof obj.ai === 'object') {
    out.ai = {
      ...base.ai, ...obj.ai,
      capabilities: { ...base.ai.capabilities, ...(obj.ai.capabilities ?? {}) },
    };
  }
  return out;
}
