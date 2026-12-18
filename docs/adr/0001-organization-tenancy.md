# ADR 0001 — Organization-ready tenancy without compromising personal ownership

- **Status:** Accepted
- **Date:** 2026-12-18
- **Owners:** Digital Executive Diary engineering

## Context

The product is a multi-user diary. Every personal record already has a permanent
`user_id` owner, and every server query, sync operation, share check and AI context
builder is scoped to the authenticated user. Organizations, memberships, invitations,
subscriptions and usage limits are planned, but must not weaken the privacy boundary of
the personal diary.

Adding `organization_id` to personal records would create an implicit ownership path and
make it too easy for an organization to inherit access to a diary. It would also force
premature decisions about organization-owned diary entries, sync cursors and sharing.

## Decision

1. **`user_id` remains the permanent owner of every personal record.** Diary pages,
   entries, versions, tasks, commitments, goals, reminders, knowledge items, documents,
   AI conversations, reports and templates are always personal.
2. **Organizations are a separate tenancy boundary.** Organization membership never
   grants access to another member's personal records. Access continues to require
   ownership or an explicit, revocable sharing grant.
3. **Personal entity tables do not receive an `organization_id` column.** Future
   organization-owned resources must be modeled explicitly (for example a separate
   organization resource table or an explicit organization-scoped grant), not by
   overloading personal ownership.
4. **Organization lifecycle tables are additive.** Migration `003_organizations` adds
   organizations, memberships, invitations, plans, subscriptions and usage counters
   without modifying existing personal tables or data.
5. **Subscriptions and usage counters may target either a user or an organization, but
   never both.** The database enforces exactly one owner for each row.
6. **Authorization seams stay separate.** `checkAccess` remains the personal/sharing
   boundary. Organization access is resolved by `checkOrganizationAccess` and never
   feeds into personal record access implicitly.
7. **Organization invitations are hashed and expiring.** Only a token hash is stored.
   Invitations must be accepted explicitly before membership becomes active.
8. **Migrations are append-only.** Existing installations upgrade in place; no data
   backfill is required for this migration.

## Consequences

### Positive

- The personal diary privacy model remains unchanged and auditable.
- Organization and billing features can be added later without a database redesign.
- Sync, AI authorization and sharing continue to operate on one ownership rule.
- Subscription and usage accounting can be introduced for either a person or a
  workspace without duplicating tables.

### Trade-offs

- Organization-owned content needs its own explicit model when that feature is built.
- Personal records cannot be moved into an organization by simply setting a column;
  a deliberate transfer workflow will be required.
- Organization membership checks are additional authorization seams that must be
  tested independently from personal access checks.

## Guardrails

- Any future code that accepts an `organizationId` must resolve membership server-side.
- Never use organization membership as a fallback in `checkAccess`, sync queries or AI
  context selection.
- Any future organization resource must document its owner, sharing rules and deletion
  behavior before implementation.
