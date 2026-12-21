import { ApprovalMatrix, Asil, Role } from './model';

// Default matrix from the brief; configurable per site via storage.
export const DEFAULT_MATRIX: ApprovalMatrix = {
  QM: ['owner'],
  A: ['owner', 'safety-engineer'],
  B: ['owner', 'safety-engineer'],
  C: ['owner', 'safety-engineer', 'safety-manager'],
  D: ['owner', 'safety-engineer', 'safety-manager'],
  // No path to a goal: the level could be anything up to D, so it needs every sign-off D needs. Cutting a link
  // must never make a change easier to approve.
  unknown: ['owner', 'safety-engineer', 'safety-manager'],
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  'safety-engineer': 'Safety engineer',
  'safety-manager': 'Safety manager',
};

export function requiredSignoffs(asil: Asil | undefined, matrix: ApprovalMatrix = DEFAULT_MATRIX): Role[] {
  return [...matrix[asil ?? 'unknown']];
}

/** accountId and assessment are recorded from engine v2 on; older signatures lack them and no longer count. */
export interface Signature { role: Role; by: string; at: string; accountId?: string; assessment?: string }

/** Approve stays disabled until every required role has a signature. Never auto-signs. */
export function approvalState(required: Role[], signatures: Signature[]) {
  const signed = new Set(signatures.map((s) => s.role));
  const missing = required.filter((r) => !signed.has(r));
  return { canApprove: missing.length === 0, missing };
}
