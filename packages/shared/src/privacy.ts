export interface PrivacyFlags {
  /** Authorized AI functions may use this record. Restricted records override this. */
  aiAccessible: boolean;
  /** The record may be proposed for the knowledgebase. Never automatic. */
  kbEligible: boolean;
  /** The record may be shared with selected people. */
  shareable: boolean;
  /** Additional authorization is required; excludes record from AI, KB proposals and sharing unless owner explicitly unlocks. */
  restricted: boolean;
}

export const DEFAULT_PRIVACY: PrivacyFlags = {
  aiAccessible: true,
  kbEligible: false,
  shareable: false,
  restricted: false,
};

export function normalizePrivacy(input: Partial<PrivacyFlags> | undefined | null): PrivacyFlags {
  return {
    aiAccessible: input?.aiAccessible ?? DEFAULT_PRIVACY.aiAccessible,
    kbEligible: input?.kbEligible ?? DEFAULT_PRIVACY.kbEligible,
    shareable: input?.shareable ?? DEFAULT_PRIVACY.shareable,
    restricted: input?.restricted ?? DEFAULT_PRIVACY.restricted,
  };
}

/** Server-side rule: may this record be used in AI context? */
export function isAiEligible(privacy: Partial<PrivacyFlags> | undefined | null, globalRecordAccess: boolean): boolean {
  const p = normalizePrivacy(privacy);
  return globalRecordAccess && p.aiAccessible && !p.restricted;
}

/** Server-side rule: may this record be proposed for the knowledgebase? */
export function isKbEligible(privacy: Partial<PrivacyFlags> | undefined | null): boolean {
  const p = normalizePrivacy(privacy);
  return p.kbEligible && !p.restricted;
}

export type SharePermission = 'view' | 'comment' | 'edit';
export const SHARE_PERMISSION_RANK: Record<SharePermission, number> = { view: 1, comment: 2, edit: 3 };
export type ShareableResourceType = 'entry' | 'report' | 'knowledge_item' | 'document';
