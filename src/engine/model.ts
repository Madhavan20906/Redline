// Redline engine types. The engine is deterministic: no LLM decides impact.

export type Kind =
  | 'hazard' | 'goal' | 'fsr' | 'tsr' | 'swreq' | 'hwreq' | 'test' | 'change';

export type Asil = 'QM' | 'A' | 'B' | 'C' | 'D';

export const LEVEL: Record<Kind, number> = {
  hazard: 0, goal: 1, fsr: 2, tsr: 3, swreq: 4, hwreq: 4, test: 5, change: -1,
};

export const LABEL_TO_KIND: Record<string, Kind> = {
  'safety-hazard': 'hazard',
  'safety-goal': 'goal',
  'safety-fsr': 'fsr',
  'safety-tsr': 'tsr',
  'safety-swreq': 'swreq',
  'safety-hwreq': 'hwreq',
  'safety-test': 'test',
  'safety-change': 'change',
};

export const ASIL_ORDER: Asil[] = ['QM', 'A', 'B', 'C', 'D'];

export interface SafetyNode {
  key: string;
  kind: Kind;
  summary: string;
  asil?: Asil;            // only meaningful on goals; others inherit
  files?: string[];       // swreq/hwreq: paths from the "Files:" list
  owner?: string;         // assignee display name
  ownerId?: string;       // assignee accountId, for mentions
  lastResult?: string;    // tests: last result
  proposals?: Proposal[]; // changes: "Changes: parameter = value unit" lines
  schema?: 'property' | 'labels';  // where kind/ASIL came from (typed property first)
  findings?: string[];    // schema problems: each becomes an UNRESOLVED gap
  decomposedFrom?: Asil;  // ASIL decomposition: this item is ASIL asil(decomposedFrom)...
  partner?: string;       // ...together with this item
  url?: string;
  rev?: string;           // hash of the item's description: rewording a signed requirement voids the sign-offs
}

import type { DecisionRecord, Priority, Proposal } from './conflicts';

export interface Decision {
  id: string;
  title: string;
  url?: string;
  excerpt?: string;       // the quoted line shown in the panel
  date?: string;          // ISO date the decision was made
  linkedKeys: string[];   // issue keys this decision is linked to / mentions
  record?: DecisionRecord;  // structured record table on the page
  recordError?: string;     // a record table that could not be trusted
  rev?: string;             // hash of the page text
  priority?: Priority;      // set by the engine: high = an accepted limit is exceeded
  reason?: string;          // why it has that priority
}

/** One interface, two implementations (Teamwork Graph API, Jira/Confluence). */
export interface GraphSource {
  node(key: string): Promise<SafetyNode | null>;
  neighbours(key: string): Promise<SafetyNode[]>;
  /** Software/hardware requirements whose Files: list contains this path. */
  requirementsForFile(path: string): Promise<SafetyNode[]>;
  decisionsFor(keys: string[]): Promise<Decision[]>;
  /** Items a retrieved link points to that could not be read. Each becomes an UNRESOLVED gap. */
  unreadable?: ReadonlySet<string>;
}

export type Role = 'owner' | 'safety-engineer' | 'safety-manager';

export type ApprovalMatrix = Record<Asil | 'unknown', Role[]>;

export interface Gap {
  type: 'no-goal' | 'unverified' | 'not-in-safety-case' | 'unresolved' | 'structure';
  key?: string;
  file?: string;
  message: string;
}

export interface ImpactResult {
  input: { changeKey?: string; filePath?: string };
  relevance: 'safety-relevant' | 'unknown' | 'not-in-safety-case';
  highestAsil?: Asil;
  change?: SafetyNode;      // the work item analysed, when there is one
  start: SafetyNode[];
  goals: SafetyNode[];
  hazards: SafetyNode[];
  affected: SafetyNode[];   // every visited requirement (levels 2-4), up and down
  reverify: SafetyNode[];   // tests below the start set
  decisions: Decision[];   // to review, highest priority first
  history?: Decision[];    // superseded decisions: shown, never conflicts
  evidence?: Record<string, import('./evidence').TestEvidence>;  // tests: external result state (policy sources)
  links?: [string, string][];  // retrieved links between result items, [upper, lower]: drawn by the panel's graph
  signoffs: Role[];
  owners: string[];
  gaps: Gap[];
  truncated: boolean;       // 500-node cap hit
  visitedCount: number;
  computedAt: string;
}
