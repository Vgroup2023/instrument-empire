// What a person may do, as capabilities. Pure rules (no database, no cookies), so routes, pages, the menu and the tests all
// give the same answer. A route asks can(person, 'invoice:write', { organizationId, teamId }); it never looks at a role name.
//
// Two layers: the organization role gives a baseline everywhere in that organization, and the team role adds to it inside
// one team. Anything not granted is refused. Every check also requires the person to be an active member of the very
// organization the data belongs to, so a person in Organization A is refused for Organization B whatever their role.

export const ORG_ROLES = ['org_owner', 'it_admin', 'billing_admin', 'employee'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const TEAM_ROLES = ['team_lead', 'editor', 'viewer'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/** The old department names, used as the module a team works in. */
export const MODULES = ['finance', 'sales', 'operations', 'people', 'admin'] as const;
export type ModuleKey = (typeof MODULES)[number];

const ACTIONS = ['read', 'write', 'delete', 'approve'] as const;
type Action = (typeof ACTIONS)[number];

/** Every capability is "<resource>:<action>". The resource list is the closed set the app protects. */
export const RESOURCES = {
  finance: ['invoice', 'estimate', 'customer', 'vendor', 'bill', 'payment', 'journal', 'expense', 'transfer', 'account', 'banking', 'bookkeeping', 'tax', 'report'],
  sales: ['crm', 'rfq', 'quote'],
  operations: ['order', 'shipment', 'agent', 'desk', 'product'],
  people: ['time', 'schedule', 'payroll'],
  admin: ['setting', 'counsel'],
} as const satisfies Record<ModuleKey, readonly string[]>;

export type Resource = (typeof RESOURCES)[ModuleKey][number];
export type Permission = `${Resource}:${Action}` | OrgPermission;

/** Capabilities that belong to the organization itself, not to a team's work. */
const ORG_PERMISSIONS = [
  'member:read', 'member:invite', 'member:role_change', 'member:suspend', 'member:remove',
  'team:manage', 'org:settings', 'org:sso', 'audit:read', 'billing:manage', 'billing:read', 'integration:manage',
] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

// A resource belongs to the module listed above and, where the old access rules shared it, to others as well (customers,
// products, invoices, estimates and quotes are used by more than one department). Holding any of its modules in a team is enough.
const SHARED_WITH: Partial<Record<string, readonly ModuleKey[]>> = {
  invoice: ['sales'], estimate: ['sales'], customer: ['sales', 'operations'], product: ['finance', 'sales'], rfq: ['operations'], quote: ['operations'],
};
const modulesOf = new Map<string, ModuleKey[]>();
for (const m of MODULES) for (const r of RESOURCES[m]) modulesOf.set(r, [m, ...(SHARED_WITH[r] ?? [])]);
export const moduleForResource = (resource: string): ModuleKey | undefined => modulesOf.get(resource)?.[0];

/** What a signed-in person is, inside one organization. Built from the membership tables, never from the cookie. */
export interface Membership {
  userId: string;
  organizationId: string;
  orgRole: OrgRole;
  status: 'active' | 'suspended' | 'removed';
  /** Their role in each team, keyed by team id, with the module each team works in (null for a team with no module). */
  teams: { teamId: string; role: TeamRole; module: ModuleKey | null }[];
}

/** Where the thing being touched lives. Omit teamId for something that belongs to the organization as a whole. */
export interface Scope {
  organizationId: string;
  teamId?: string | null;
  /** The person who created or is assigned the thing, for "my own" rules. */
  ownerId?: string | null;
}

const orgBaseline: Record<OrgRole, ReadonlySet<string>> = {
  org_owner: new Set<string>(['*']),
  it_admin: new Set<string>([
    'member:read', 'member:invite', 'member:role_change', 'member:suspend', 'member:remove',
    'team:manage', 'org:settings', 'org:sso', 'audit:read', 'integration:manage',
    'setting:read', 'setting:write',
  ]),
  billing_admin: new Set<string>(['billing:manage', 'billing:read', 'member:read', 'audit:read', ...RESOURCES.finance.flatMap((r) => [`${r}:read`])]),
  employee: new Set<string>(),
};

/** What a team lead may do for the people in the teams they lead (the old "department manager"). */
const LEAD_MEMBER_PERMISSIONS = new Set<string>(['member:read', 'member:invite', 'member:role_change', 'member:suspend', 'member:remove']);

const teamGrants: Record<TeamRole, readonly Action[]> = {
  viewer: ['read'],
  // Editors can delete today (members have always been able to), so the move to team roles keeps that. Tightening it is a later, deliberate step.
  editor: ['read', 'write', 'delete'],
  team_lead: ['read', 'write', 'delete', 'approve'],
};

/**
 * May this person do this here? Refuses anyone who is not an active member of the organization, anything outside their
 * organization, and anything the role does not grant. Never throws.
 */
export function can(m: Membership | null | undefined, permission: Permission, scope: Scope): boolean {
  if (!m || m.status !== 'active') return false;
  if (m.organizationId !== scope.organizationId) return false;
  const base = orgBaseline[m.orgRole];
  if (base.has('*') || base.has(permission)) return true;

  if (LEAD_MEMBER_PERMISSIONS.has(permission)) return m.teams.some((t) => t.role === 'team_lead' && (scope.teamId == null || t.teamId === scope.teamId));
  const [resource, action] = permission.split(':') as [string, Action];
  const mods = modulesOf.get(resource);
  if (!mods) return false; // organization-level capabilities are only ever granted by the baseline above
  // Work in a team: the team must be one the person belongs to, and its role must grant the action.
  const mine = m.teams.filter((t) => t.module !== null && mods.includes(t.module) && (scope.teamId == null || t.teamId === scope.teamId));
  if (scope.teamId != null && !m.teams.some((t) => t.teamId === scope.teamId)) return false;
  return mine.some((t) => teamGrants[t.role].includes(action));
}

/** The last owner of an organization cannot be demoted, suspended or removed, or nobody could ever manage it. */
export function wouldLeaveNoOwner(members: { userId: string; orgRole: OrgRole; status: Membership['status'] }[], change: { userId: string; to?: OrgRole; status?: Membership['status'] }): boolean {
  const after = members.map((x) => (x.userId === change.userId ? { ...x, orgRole: change.to ?? x.orgRole, status: change.status ?? x.status } : x));
  return !after.some((x) => x.orgRole === 'org_owner' && x.status === 'active');
}

/** An organization-wide thing (no team) is readable by any active member who holds the module's read capability in some team. */
export function visibleModules(m: Membership | null | undefined): ModuleKey[] {
  if (!m || m.status !== 'active') return [];
  if (m.orgRole === 'org_owner') return [...MODULES];
  const set = new Set<ModuleKey>();
  for (const t of m.teams) if (t.module) set.add(t.module);
  if (m.orgRole === 'billing_admin') set.add('finance');
  if (m.orgRole === 'it_admin') set.add('admin');
  return MODULES.filter((k) => set.has(k));
}
