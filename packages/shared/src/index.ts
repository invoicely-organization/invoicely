// Types and contracts shared by apps/web and apps/api: enums whose values are also CHECKs in the database, so the
// statuses are text with a CHECK built from the arrays here.

// Who acted, in the audit log.
export const AUDIT_ACTOR_KINDS = ['user', 'system', 'ai'] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

// What happened, in the audit log: a row changed, or an event without a row change (a login, ...).
export const AUDIT_ACTIONS = ['insert', 'update', 'delete', 'event'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// Documents, sequences, rates, currencies and units.
export * from './enums.ts';

// The API contract: the route registry, the bricks of the routes and the error codes.
export * from './api/index.ts';
