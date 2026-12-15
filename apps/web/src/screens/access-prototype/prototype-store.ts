// PROTOTYPE, throwaway (branch prototype/vhod-firmi-i-dostap, never merged). The in-memory world of the sector
// „Вход, фирми и достъп“: users, workspaces, companies, members and invitations. Nothing is saved; a reload keeps
// only the address. Every variant reads and changes the same world, so a company added in A shows in B and C.
import { useSyncExternalStore } from 'react';

export interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  // Every user has an own workspace (ADR-0002), even one who came with an invitation.
  readonly ownUserId: string;
}

export interface Company {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly eik: string;
  readonly city: string;
}

// „all“: every company of the workspace, also the future ones, and managing the workspace. Otherwise the chosen ones.
export type Scope = 'all' | readonly string[];

export interface Member {
  readonly workspaceId: string;
  readonly userId: string;
  readonly scope: Scope;
}

export interface Invitation {
  readonly id: string;
  readonly workspaceId: string;
  readonly email: string;
  readonly scope: Scope;
  readonly byUserId: string;
  readonly validUntil: string;
}

export interface World {
  readonly users: readonly User[];
  readonly workspaces: readonly Workspace[];
  readonly companies: readonly Company[];
  readonly members: readonly Member[];
  readonly invitations: readonly Invitation[];
}

export const PERSONAS = [
  { id: 'yoan', label: 'Йоан: собственик на две фирми, кани счетоводител', start: 'home' },
  { id: 'maria', label: 'Мария: счетоводител, своя кантора + поканена от Йоан', start: 'home' },
  { id: 'petar', label: 'Петър: клиент, вижда само своята фирма при Мария', start: 'home' },
  { id: 'georgi', label: 'Георги: нов, отваря покана за една фирма', start: 'invite' },
  { id: 'new', label: 'Нов потребител: регистрация и първа фирма', start: 'register' },
] as const;

export type PersonaId = (typeof PERSONAS)[number]['id'];

function initialWorld(): World {
  return {
    users: [
      { id: 'yoan', name: 'Йоан Димитров', email: 'yoan@futurex.bg' },
      { id: 'maria', name: 'Мария Петрова', email: 'maria@petrova-acc.bg' },
      { id: 'elena', name: 'Елена Колева', email: 'elena@petrova-acc.bg' },
      { id: 'petar', name: 'Петър Иванов', email: 'petar@petrovstroy.bg' },
      { id: 'georgi', name: 'Георги Стоянов', email: 'georgi@alenmak.bg' },
      { id: 'new', name: 'Ива Николова', email: 'iva@gmail.com' },
    ],
    workspaces: [
      { id: 'w-yoan', name: 'Йоан Димитров', ownUserId: 'yoan' },
      { id: 'w-maria', name: 'Счетоводна кантора Петрова', ownUserId: 'maria' },
      { id: 'w-petar', name: 'Петър Иванов', ownUserId: 'petar' },
    ],
    companies: [
      { id: 'c-futurex', workspaceId: 'w-yoan', name: 'Фючър Екс ЕООД', eik: '206123456', city: 'София' },
      { id: 'c-dimi', workspaceId: 'w-yoan', name: 'Дими Консулт ООД', eik: '205987654', city: 'Пловдив' },
      { id: 'c-roza', workspaceId: 'w-maria', name: 'Бяла Роза ЕООД', eik: '131234567', city: 'Казанлък' },
      { id: 'c-kargo', workspaceId: 'w-maria', name: 'Транс Карго ООД', eik: '102345678', city: 'Бургас' },
      { id: 'c-pekarna', workspaceId: 'w-maria', name: 'Пекарна Славейков ЕТ', eik: '040567891', city: 'София' },
      { id: 'c-stroy', workspaceId: 'w-maria', name: 'Петров Строй ЕООД', eik: '203456789', city: 'Варна' },
      { id: 'c-alenmak', workspaceId: 'w-maria', name: 'Ален Мак АД', eik: '121987654', city: 'София' },
      { id: 'c-medika', workspaceId: 'w-maria', name: 'Медика Плюс ООД', eik: '204111222', city: 'Русе' },
    ],
    members: [
      { workspaceId: 'w-yoan', userId: 'yoan', scope: 'all' },
      { workspaceId: 'w-yoan', userId: 'maria', scope: 'all' },
      { workspaceId: 'w-maria', userId: 'maria', scope: 'all' },
      { workspaceId: 'w-maria', userId: 'elena', scope: 'all' },
      { workspaceId: 'w-maria', userId: 'petar', scope: ['c-stroy'] },
      { workspaceId: 'w-petar', userId: 'petar', scope: 'all' },
    ],
    invitations: [
      {
        id: 'inv-georgi',
        workspaceId: 'w-maria',
        email: 'georgi@alenmak.bg',
        scope: ['c-alenmak'],
        byUserId: 'maria',
        validUntil: '23.12.2026',
      },
    ],
  };
}

let world: World = initialWorld();
const listeners = new Set<() => void>();

function set(next: World): void {
  world = next;
  for (const l of listeners) l();
}

export function useWorld(): World {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => world,
  );
}

let seq = 0;
function newId(prefix: string): string {
  seq += 1;
  return `${prefix}-${String(seq)}`;
}

// The new user has no workspace until the registration ends: then the own one is made, empty.
function ensureOwnWorkspace(w: World, userId: string): World {
  if (w.workspaces.some((x) => x.ownUserId === userId)) return w;
  const user = w.users.find((u) => u.id === userId);
  const id = `w-${userId}`;
  return {
    ...w,
    workspaces: [...w.workspaces, { id, name: user?.name ?? userId, ownUserId: userId }],
    members: [...w.members, { workspaceId: id, userId, scope: 'all' }],
  };
}

export const actions = {
  reset(): void {
    set(initialWorld());
  },
  register(userId: string): void {
    set(ensureOwnWorkspace(world, userId));
  },
  addCompany(workspaceId: string, name: string, eik: string, city: string): string {
    const id = newId('c');
    set({ ...world, companies: [...world.companies, { id, workspaceId, name, eik, city }] });
    return id;
  },
  invite(workspaceId: string, email: string, scope: Scope, byUserId: string): string {
    const id = newId('inv');
    set({
      ...world,
      invitations: [...world.invitations, { id, workspaceId, email, scope, byUserId, validUntil: '23.12.2026' }],
    });
    return id;
  },
  cancelInvitation(id: string): void {
    set({ ...world, invitations: world.invitations.filter((i) => i.id !== id) });
  },
  acceptInvitation(id: string, userId: string): string | undefined {
    const inv = world.invitations.find((i) => i.id === id);
    if (inv === undefined) return undefined;
    let next = ensureOwnWorkspace(world, userId);
    next = {
      ...next,
      invitations: next.invitations.filter((i) => i.id !== id),
      members: [
        ...next.members.filter((m) => !(m.workspaceId === inv.workspaceId && m.userId === userId)),
        { workspaceId: inv.workspaceId, userId, scope: inv.scope },
      ],
    };
    set(next);
    return inv.workspaceId;
  },
  setScope(workspaceId: string, userId: string, scope: Scope): void {
    set({
      ...world,
      members: world.members.map((m) => (m.workspaceId === workspaceId && m.userId === userId ? { ...m, scope } : m)),
    });
  },
  removeMember(workspaceId: string, userId: string): void {
    set({ ...world, members: world.members.filter((m) => !(m.workspaceId === workspaceId && m.userId === userId)) });
  },
  renameWorkspace(workspaceId: string, name: string): void {
    set({ ...world, workspaces: world.workspaces.map((x) => (x.id === workspaceId ? { ...x, name } : x)) });
  },
};

// --- Reading the world -------------------------------------------------------------------------------------------

export function userById(w: World, id: string): User | undefined {
  return w.users.find((u) => u.id === id);
}

export function workspaceById(w: World, id: string | undefined): Workspace | undefined {
  return w.workspaces.find((x) => x.id === id);
}

export function membership(w: World, workspaceId: string, userId: string): Member | undefined {
  return w.members.find((m) => m.workspaceId === workspaceId && m.userId === userId);
}

// A member with „all“ manages the workspace: invites, removes, creates companies (ADR-0002, no roles in v1).
export function canManage(w: World, workspaceId: string, userId: string): boolean {
  return membership(w, workspaceId, userId)?.scope === 'all';
}

export function workspacesOf(w: World, userId: string): Workspace[] {
  return w.workspaces.filter((x) => membership(w, x.id, userId) !== undefined);
}

export function companiesOf(w: World, workspaceId: string): Company[] {
  return w.companies.filter((c) => c.workspaceId === workspaceId).sort((a, b) => a.name.localeCompare(b.name, 'bg'));
}

export function hasAccess(member: Member | undefined, companyId: string): boolean {
  if (member === undefined) return false;
  return member.scope === 'all' || member.scope.includes(companyId);
}

// The companies of one workspace that this user can open.
export function visibleCompanies(w: World, workspaceId: string, userId: string): Company[] {
  const m = membership(w, workspaceId, userId);
  return companiesOf(w, workspaceId).filter((c) => hasAccess(m, c.id));
}

export function allVisibleCompanies(w: World, userId: string): Company[] {
  return workspacesOf(w, userId).flatMap((x) => visibleCompanies(w, x.id, userId));
}

export function membersOf(w: World, workspaceId: string): Member[] {
  return w.members.filter((m) => m.workspaceId === workspaceId);
}

export function peopleWithAccess(w: World, companyId: string): { user: User; member: Member }[] {
  const company = w.companies.find((c) => c.id === companyId);
  if (company === undefined) return [];
  return membersOf(w, company.workspaceId)
    .filter((m) => hasAccess(m, companyId))
    .flatMap((m) => {
      const user = userById(w, m.userId);
      return user === undefined ? [] : [{ user, member: m }];
    });
}

export function invitationsOf(w: World, workspaceId: string): Invitation[] {
  return w.invitations.filter((i) => i.workspaceId === workspaceId);
}

export function scopeText(w: World, scope: Scope): string {
  if (scope === 'all') return 'Всички фирми';
  const names = scope.flatMap((id) => w.companies.find((c) => c.id === id)?.name ?? []);
  if (names.length === 0) return 'Без фирми';
  return names.join(', ');
}

// The first workspace to open after the login: the own one when it has companies, else the first that has some.
export function startWorkspace(w: World, userId: string): string | undefined {
  const list = workspacesOf(w, userId);
  const own = list.find((x) => x.ownUserId === userId);
  if (own !== undefined && companiesOf(w, own.id).length > 0) return own.id;
  return list.find((x) => visibleCompanies(w, x.id, userId).length > 0)?.id ?? own?.id;
}

// The access records (ADR-0002: one per user and company), derived from the members, for the state panel.
export function accessRecords(w: World): { user: string; company: string; workspace: string }[] {
  return w.members.flatMap((m) =>
    companiesOf(w, m.workspaceId)
      .filter((c) => hasAccess(m, c.id))
      .map((c) => ({
        user: userById(w, m.userId)?.name ?? m.userId,
        company: c.name,
        workspace: workspaceById(w, m.workspaceId)?.name ?? m.workspaceId,
      })),
  );
}

// A fake VIES / Търговски регистър: a few known ЕИК; any other 9 digits is „not found, enter by hand“.
const REGISTRY: Record<string, { name: string; city: string }> = {
  '200111222': { name: 'Зелена Долина ООД', city: 'Пазарджик' },
  '175555666': { name: 'Морски Бриз ЕООД', city: 'Варна' },
  '831234567': { name: 'Техно Сервиз АД', city: 'София' },
};

export function lookupEik(eik: string): { name: string; city: string } | 'not-found' | 'invalid' {
  if (!/^\d{9}(\d{4})?$/.test(eik)) return 'invalid';
  return REGISTRY[eik] ?? 'not-found';
}

export const EIK_HINT = 'Пробвай 200111222, 175555666 или 831234567 (намира се) или друг 9-цифрен ЕИК (на ръка).';
