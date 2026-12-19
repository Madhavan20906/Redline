// Safety policies: which roles sign at each ASIL, and whether one person may hold several roles.
// Versioned and inspectable. These are example defaults for a decision aid, not ISO 26262 requirements.
import { DEFAULT_MATRIX } from './signoffs';
import { ApprovalMatrix } from './model';

export interface SafetyPolicy {
  id: string;
  version: number;
  name: string;
  matrix: ApprovalMatrix;
  separateRoles: boolean;      // true: each required role needs a different person
  note: string;
}

export const DEFAULT_POLICY: SafetyPolicy = {
  id: 'redline-default', version: 1, name: 'Redline default (example)', matrix: DEFAULT_MATRIX, separateRoles: true,
  note: 'Example defaults: owner signs everything, a safety engineer from ASIL A, a safety manager from ASIL C. Each role needs a different person.',
};

/** Set only by "Load the sample safety project", so one person can walk through the demo; shown on every report. */
export const SAMPLE_POLICY: SafetyPolicy = {
  ...DEFAULT_POLICY, id: 'redline-sample', name: 'Sample project (demo)', separateRoles: false,
  note: 'Sample project only: one person may sign several roles so a single reviewer can try the full flow. Real projects use the default policy.',
};
