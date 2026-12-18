import type { DB } from '../db/index.js';
import type { ShareableResourceType, SharePermission } from '@ded/shared';
import { SHARE_PERMISSION_RANK, normalizePrivacy } from '@ded/shared';

export const RESOURCE_TABLES: Record<ShareableResourceType, { table: string; entity: string }> = {
  entry: { table: 'diary_entries', entity: 'entries' },
  report: { table: 'reports', entity: 'reports' },
  knowledge_item: { table: 'knowledge_items', entity: 'knowledge_items' },
  document: { table: 'knowledge_documents', entity: 'knowledge_documents' },
};

export function getResourceRow(db: DB, type: ShareableResourceType, id: string): Record<string, any> | undefined {
  const def = RESOURCE_TABLES[type];
  if (!def) return undefined;
  return db.prepare(`SELECT * FROM ${def.table} WHERE id = ? AND deleted_at IS NULL`).get(id) as Record<string, any> | undefined;
}

export function isShareableAvailable(row: Record<string, any>): boolean {
  let privacy: any = {};
  try { privacy = JSON.parse(row.privacy ?? '{}'); } catch { privacy = {}; }
  return normalizePrivacy(privacy).shareable;
}

export interface AccessResult {
  ownerId: string;
  role: 'owner' | SharePermission;
  row: Record<string, any>;
}

export function checkAccess(db: DB, userId: string, type: ShareableResourceType, id: string, required: SharePermission = 'view'): AccessResult | null {
  const row = getResourceRow(db, type, id);
  if (!row) return null;
  if (row.user_id === userId) return { ownerId: row.user_id, role: 'owner', row };
  if (!isShareableAvailable(row)) return null;
  const perm = db.prepare(`SELECT * FROM sharing_permissions WHERE resource_type = ? AND resource_id = ? AND grantee_id = ? AND revoked_at IS NULL`)
    .get(type, id, userId) as any;
  if (!perm) return null;
  if (SHARE_PERMISSION_RANK[perm.permission as SharePermission] < SHARE_PERMISSION_RANK[required]) return null;
  return { ownerId: row.user_id, role: perm.permission as SharePermission, row };
}
