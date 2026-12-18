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

/**
 * Personal/sharing access boundary. Organization membership is deliberately not
 * consulted here: an organization must never inherit access to a personal diary.
 */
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

export type OrganizationRole = 'owner' | 'admin' | 'member';
export const ORGANIZATION_ROLE_RANK: Record<OrganizationRole, number> = { owner: 3, admin: 2, member: 1 };

export interface OrganizationAccessResult {
  organizationId: string;
  userId: string;
  membershipId: string;
  role: OrganizationRole;
}

/**
 * Organization tenancy boundary. This is intentionally separate from
 * `checkAccess`: resolving an organization membership must never grant access
 * to personal records, sync cursors, AI context or shares.
 */
export function checkOrganizationAccess(
  db: DB,
  userId: string,
  organizationId: string,
  required: OrganizationRole = 'member',
): OrganizationAccessResult | null {
  const row = db.prepare(`
    SELECT m.id AS membership_id, m.user_id, m.organization_id, m.role,
           o.status AS organization_status, o.deleted_at AS organization_deleted_at
    FROM organization_members m
    JOIN organizations o ON o.id = m.organization_id
    WHERE m.organization_id = ? AND m.user_id = ? AND m.status = 'active'
  `).get(organizationId, userId) as any;
  if (!row || row.organization_status !== 'active' || row.organization_deleted_at) return null;
  const role = row.role as OrganizationRole;
  if ((ORGANIZATION_ROLE_RANK[role] ?? 0) < ORGANIZATION_ROLE_RANK[required]) return null;
  return {
    organizationId: row.organization_id,
    userId: row.user_id,
    membershipId: row.membership_id,
    role,
  };
}

/** True only when the row belongs to the user's personal ownership boundary. */
export function isPersonalRecordOwner(row: Record<string, any> | null | undefined, userId: string): boolean {
  return Boolean(row && row.user_id === userId);
}
