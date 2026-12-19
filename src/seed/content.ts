// What the loader writes for each sample item: labels, ADF description, decision page body.
// Shared with the tests so the fake Jira holds exactly what a real site would.
import { esc } from '../report/confluence';
import { parseRecord } from '../engine/conflicts';
import type { Decision } from '../engine/model';
import { SAMPLE_NOTE, SampleDecision, SampleItem } from './sample';

const LABEL: Record<SampleItem['kind'], string> = {
  hazard: 'safety-hazard', goal: 'safety-goal', fsr: 'safety-fsr', tsr: 'safety-tsr',
  swreq: 'safety-swreq', hwreq: 'safety-hwreq', test: 'safety-test', change: 'safety-change',
};

export function sampleLabels(it: SampleItem): string[] {
  return [LABEL[it.kind], ...(it.asil ? [`asil-${it.asil.toLowerCase()}`] : []), 'redline-sample'];
}

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

export function sampleDescription(it: SampleItem) {
  const content = [p(SAMPLE_NOTE)];
  if (it.files?.length) content.push(p(`Files: ${it.files.join(', ')}`));
  it.details?.split('\n').forEach((line) => content.push(p(line)));
  return { type: 'doc', version: 1, content };
}

/** Decision page body. Mentions the real issue keys so the graph sees the relationship. */
export function decisionStorage(d: SampleDecision, keyOf: (ref: string) => string): string {
  const keys = d.links.map(keyOf);
  return [
    `<p><em>${esc(SAMPLE_NOTE)}</em></p>`,
    `<p><strong>Decision:</strong> ${esc(d.decision)}</p>`,
    `<p><strong>Date:</strong> ${esc(d.date)}</p>`,
    `<p>${esc(d.body)}</p>`,
    ...(d.record ? [recordTable(d, keys)] : []),
    keys.length ? `<p><strong>Applies to:</strong> ${keys.map(esc).join(', ')}</p>` : '<p>Not linked to any safety requirement.</p>',
  ].join('\n');
}

/** The structured record Redline compares against: one row per field. */
function recordTable(d: SampleDecision, keys: string[]): string {
  const r = d.record!;
  const rows: [string, string | undefined][] = [['Decision id', d.ref], ['Scope', keys.join(', ')], ['Parameter', r.parameter], ['Limit', r.limit],
    ['Status', r.status], ['Supersedes', r.supersedes], ['Approver', r.approver], ['Date', d.date], ['Rationale', d.body]];
  return `<table><tbody>${rows.filter(([, v]) => v).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v!)}</td></tr>`).join('')}</tbody></table>`;
}

/** A sample decision as the engine sees it after reading its page: the same parser as production. */
export function sampleDecision(d: SampleDecision, keyOf: (ref: string) => string = (r) => r): Decision {
  const rec = parseRecord(decisionStorage(d, keyOf));
  return { id: d.ref, title: d.title, date: d.date, excerpt: d.decision, linkedKeys: d.links.map(keyOf),
    ...(rec && 'error' in rec ? { recordError: rec.error } : rec ? { record: rec } : {}) };
}
