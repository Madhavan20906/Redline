import { Asil, Kind } from '../engine/model';

// INVENTED SAMPLE DATA for a battery-management system. Not from any real product.
// Refs (H-1, SG-1, …) are placeholders; the loader maps them to real Jira keys, so nothing depends on them.

export interface SampleItem {
  ref: string;
  kind: Kind;
  summary: string;
  asil?: Asil;
  files?: string[];
  details?: string;
  links: string[];          // refs of items this one links to
}

export interface SampleDecision {
  ref: string;
  title: string;
  date: string;
  decision: string;         // the line the panel quotes
  body: string;
  links: string[];
  record?: { status: 'accepted' | 'superseded' | 'proposed'; parameter?: string; limit?: string; supersedes?: string; approver: string };
}

export const SAMPLE_NOTE = 'Invented sample data for the Redline demo — not from a real product.';

export const SAMPLE_ITEMS: SampleItem[] = [
  { ref: 'H-1', kind: 'hazard', summary: 'Cell overcharge leads to thermal runaway', links: [] },
  { ref: 'H-2', kind: 'hazard', summary: 'Deep discharge damages cells and causes loss of propulsion', links: [] },
  { ref: 'SG-1', kind: 'goal', summary: 'Prevent cell overcharge', asil: 'C', links: ['H-1'] },
  { ref: 'SG-2', kind: 'goal', summary: 'Prevent deep discharge', asil: 'B', links: ['H-2'] },
  { ref: 'FSR-1', kind: 'fsr', summary: 'Stop charging before any cell exceeds its voltage limit', links: ['SG-1'] },
  { ref: 'FSR-2', kind: 'fsr', summary: 'Keep a valid state-of-charge estimate at all times', links: ['SG-2'] },
  { ref: 'TSR-1', kind: 'tsr', summary: 'Cut off charging at 4.20 V ±10 mV within 100 ms', links: ['FSR-1'] },
  { ref: 'TSR-2', kind: 'tsr', summary: 'SOC estimate every 10 ms with Kalman fallback', links: ['FSR-2'] },
  { ref: 'SW-1', kind: 'swreq', summary: 'Charge cutoff logic', files: ['src/charge/cutoff.c'], links: ['TSR-1'] },
  { ref: 'SW-2', kind: 'swreq', summary: 'SOC supervisor', files: ['src/soc/supervisor.c'], links: ['TSR-2'] },
  { ref: 'SW-3', kind: 'swreq', summary: 'Cell balancing threshold', files: ['src/balance/threshold.c'],
    details: 'Deliberate gap in the sample: not traced to any safety goal.', links: [] },
  { ref: 'T-1', kind: 'test', summary: 'HIL: cutoff triggers at 4.20 V ±10 mV', details: 'Last result: passed', links: ['SW-1'] },
  { ref: 'T-2', kind: 'test', summary: 'HIL: cutoff completes within 100 ms', details: 'Last result: passed', links: ['SW-1'] },
  { ref: 'T-3', kind: 'test', summary: 'SIL: SOC falls back to Kalman on NN fault', details: 'Last result: passed', links: ['SW-2'] },
  { ref: 'CR-1', kind: 'change', summary: 'Raise charge cutoff to 4.25 V', details: 'Gain about 1.5% usable capacity.\nChanges: charge_cutoff_voltage = 4.25 V', links: ['TSR-1'] },
  { ref: 'CR-2', kind: 'change', summary: 'Lower balancing threshold', details: 'Start balancing at 15 mV instead of 25 mV.\nChanges: balancing_start_threshold = 15 mV', links: ['SW-3'] },
];

export const SAMPLE_DECISIONS: SampleDecision[] = [
  {
    ref: 'D-0', title: 'D-0 Initial charge cutoff', date: '2025-09-02',
    decision: 'Cutoff at 4.15 V until the cell maker confirms the 4.25 V limit.',
    body: 'Replaced by D-1 once the datasheet arrived.',
    links: ['TSR-1'],
    record: { status: 'superseded', parameter: 'charge_cutoff_voltage', limit: '≤ 4.15 V', approver: 'Tomás Ruiz (sample)' },
  },
  {
    ref: 'D-1', title: 'D-1 Charge cutoff voltage', date: '2026-03-12',
    decision: 'Cutoff stays at 4.20 V, keeping a 50 mV margin to the cell maker\'s 4.25 V limit.',
    body: 'Raising it would remove the margin that covers sensor tolerance and ageing. Revisit only with new cell data.',
    links: ['TSR-1'],
    record: { status: 'accepted', parameter: 'charge_cutoff_voltage', limit: '≤ 4.20 V', supersedes: 'D-0', approver: 'Tomás Ruiz (sample)' },
  },
  {
    ref: 'D-2', title: 'D-2 Neural SOC estimator', date: '2026-05-04',
    decision: 'The neural-network SOC estimator always runs with the Kalman filter as a fallback.',
    body: 'The NN alone is not qualified for ASIL B. The Kalman fallback must stay in every release.',
    links: ['TSR-2'],
    record: { status: 'accepted', approver: 'Tomás Ruiz (sample)' },
  },
  {
    ref: 'D-3', title: 'D-3 Dashboard colours', date: '2026-06-20',
    decision: 'Battery dashboard uses the brand palette.', body: 'Not safety-related.', links: [],
  },
];
