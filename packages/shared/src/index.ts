// Types and contracts shared by apps/web and apps/api: enums whose values are also CHECKs in the database
// (ADR-003 §1: "Статусите са текст с CHECK от масивите в packages/shared").

// The role of a member of a workspace (Речник, "Кантора и достъп").
export const WORKSPACE_MEMBER_ROLES = ['workspace_owner', 'accountant'] as const;
export type WorkspaceMemberRole = (typeof WORKSPACE_MEMBER_ROLES)[number];

// The role of a user in one company (Речник, "Достъп до фирма"; ADR-004 "Роли"): `accountant` is the full access,
// `company_owner` only reads his own company.
export const COMPANY_ACCESS_ROLES = ['accountant', 'company_owner'] as const;
export type CompanyAccessRole = (typeof COMPANY_ACCESS_ROLES)[number];

// The kind of an invitation (ADR-004 "Покани"): to the team (`accountant`, in v1 always with all companies and the
// rights of the one who invites) or as the owner of exactly one company (`company_owner`).
export const INVITATION_ROLES = ['accountant', 'company_owner'] as const;
export type InvitationRole = (typeof INVITATION_ROLES)[number];

// Who acted, in the audit log (ADR-003 §19).
export const AUDIT_ACTOR_KINDS = ['user', 'system', 'ai'] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

// What happened, in the audit log (ADR-003 §19): a row changed, or an event without a row change (a login, ...).
export const AUDIT_ACTIONS = ['insert', 'update', 'delete', 'event'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// Whom a legal deadline rule (deadline_rules.applies_to) concerns: a VAT-registered company, an employer, or every
// company (ADR-003 §4; the reminders of ЗКПО and ЗСч).
export const DEADLINE_APPLIES_TO = ['vat_registered', 'employer', 'all_companies'] as const;
export type DeadlineAppliesTo = (typeof DEADLINE_APPLIES_TO)[number];

// Documents, sequences, rates, currencies and units (INV-115).
export * from './enums.ts';

// The API contract: the route registry, the bricks of the routes and the error codes (INV-106).
export * from './api/index.ts';
