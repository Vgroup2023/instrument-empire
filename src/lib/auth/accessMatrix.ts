import { DEPARTMENTS, ROLES, canAccess, type DepartmentKey, type Principal, type RoleKey } from '@/lib/auth/permissions';

// "Who can do what", worked out from the very rules the sign-in gate uses, so this table can never disagree with what the
// app really allows. Each row is an area of the app and one representative page and endpoint; each cell is what a person
// with that role, working in that area's department, can do there.

export type Level = 'none' | 'view' | 'change';

export interface Area { name: string; department: DepartmentKey | null; page: string; api: string }

export const AREAS: Area[] = [
  { name: 'Finance & accounting (invoices, bills, the books)', department: 'finance', page: '/dashboard/invoices', api: '/api/invoices' },
  { name: 'Sales & CRM (leads, deals, estimates)', department: 'sales', page: '/dashboard/crm', api: '/api/crm' },
  { name: 'Operations & logistics (orders, shipments)', department: 'operations', page: '/dashboard/orders', api: '/api/orders' },
  { name: 'People & payroll', department: 'people', page: '/dashboard/payroll', api: '/api/payroll' },
  { name: 'Administration & legal (Counsel)', department: 'admin', page: '/dashboard/counsel', api: '/api/counsel' },
  { name: 'Team & access (people and roles)', department: null, page: '/dashboard/team', api: '/api/team' },
  { name: 'Settings, API keys and the audit trail', department: null, page: '/dashboard/settings', api: '/api/api-keys' },
];

export function levelFor(role: RoleKey, area: Area): Level {
  // For an area that belongs to a department, the person works in that department; for the others, in any one.
  const departments: DepartmentKey[] = area.department ? [area.department] : [DEPARTMENTS[0]!.key];
  const p: Principal = { role, departments: role === 'owner' || role === 'admin' ? [] : departments };
  if (canAccess(p, area.api, 'POST') && canAccess(p, area.page, 'GET')) return 'change';
  if (canAccess(p, area.page, 'GET')) return 'view';
  return 'none';
}

export interface MatrixRow { area: Area; levels: Record<RoleKey, Level> }
export function accessMatrix(): MatrixRow[] {
  return AREAS.map((area) => ({ area, levels: Object.fromEntries(ROLES.map((r) => [r.key, levelFor(r.key, area)])) as Record<RoleKey, Level> }));
}
