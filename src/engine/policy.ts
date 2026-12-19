// Safety policies: which roles sign at each ASIL, and whether one person may hold several roles.
// Versioned and inspectable. These are example defaults for a decision aid, not ISO 26262 requirements.
import { DEFAULT_MATRIX } from './signoffs';
import { ApprovalMatrix, Role } from './model';

export interface SafetyPolicy {
  id: string;
  version: number;
  name: string;
  matrix: ApprovalMatrix;
  separateRoles: boolean;      // true: each required role needs a different person
  independent: Role[];         // roles the change's reporter and assignee may not sign
  mapMaxAgeDays: number;       // a trace map reviewed longer ago than this is a finding
  mapMaxCommitsBehind: number; // ...or more commits behind the base revision than this
  note: string;
}

export const DEFAULT_POLICY: SafetyPolicy = {
  id: 'redline-default', version: 2, name: 'Redline default (example)', matrix: DEFAULT_MATRIX, separateRoles: true,
  independent: ['safety-engineer', 'safety-manager'],
  mapMaxAgeDays: 180, mapMaxCommitsBehind: 200,
  note: 'Example defaults, not an ISO 26262 requirement: owner signs everything, a safety engineer from ASIL A, a safety manager from ASIL C. Each role needs a different person; the change author and assignee may not sign as safety engineer or safety manager.',
};

/** Set only by "Load the sample safety project", so one person can walk through the demo; shown on every report. */
export const SAMPLE_POLICY: SafetyPolicy = {
  ...DEFAULT_POLICY, id: 'redline-sample', name: 'Sample project (demo)', separateRoles: false, independent: [],
  note: 'Sample project only: one person may sign several roles so a single reviewer can try the full flow. Real projects use the default policy.',
};

/** Who may sign each role: Jira groups (by name) and, for the sample project only, named accounts. Versioned. */
export interface RoleMap {
  version: number;
  roles: Record<Role, { groups: string[]; users: string[] }>;
  by: string;                  // display name of whoever saved it
  at: string;
  note?: string;
}

/** True when this account may hold the role under the mapping. */
export function mayHold(map: RoleMap, role: Role, accountId: string, groups: string[]): boolean {
  const r = map.roles[role];
  return !!r && (r.users.includes(accountId) || r.groups.some((g) => groups.includes(g)));
}
