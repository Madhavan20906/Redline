// What the loader writes for each sample item: labels, ADF description, decision page body.
// Shared with the tests so the fake Jira holds exactly what a real site would.
import { esc } from '../report/confluence';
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
  if (it.details) content.push(p(it.details));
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
    keys.length ? `<p><strong>Applies to:</strong> ${keys.map(esc).join(', ')}</p>` : '<p>Not linked to any safety requirement.</p>',
  ].join('\n');
}
