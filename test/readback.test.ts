// Teamwork Graph read-back: evidence objects the connector ingested come back into reviews, Rovo and MCP.
import { matchGraphEvidence } from '../src/connector/readback';
import { toObject } from '../src/connector/evidence';
import * as svc from '../src/service';
import * as rovo from '../src/agent/actions';
import { setup } from './fixtures';

const REG = 'https://raw.githubusercontent.com/o/r/main/evidence/register.json';
const rec = (id: string, files: string[]) => ({ id, title: `${id} title`, kind: 'verification-record', result: 'passed', date: '2026-12-01', files, summary: 's' });

test('matchGraphEvidence: keeps objects associated with the review items, using the stored associations', () => {
  const objs = [
    { connectionId: 'c1', object: toObject(REG, rec('EV-1', ['a.c']) as never, ['SW-1', 'T-1'], 1) },
    { connectionId: 'c1', object: toObject(REG, rec('EV-2', ['b.c']) as never, ['SW-9'], 1) },
    { connectionId: 'c1', object: toObject(REG, rec('EV-3', ['c.c']) as never, [], 1) },
  ];
  const m = matchGraphEvidence(objs as never, ['sw-1', 'T-1', 'TSR-1']);
  expect(m).toEqual([{ id: 'EV-1', title: 'EV-1 title', url: expect.any(String), covers: ['SW-1', 'T-1'], labels: ['verification-record', 'passed'], updatedAt: '2026-12-01', connectionId: 'c1' }]);
});

test('matchGraphEvidence: the flat shape getObjectByExternalId actually returns (seen on the live site)', () => {
  const live = { id: 'EV-HIL-0412', displayName: 'EV-HIL-0412: HIL run 0412', url: 'u', lastUpdated: '2026-11-30T00:00:00Z', labels: ['redline-evidence', 'verification-record', 'passed'],
    associations: [{ values: ['BS-11', 'BS-14', 'BS-15'], associationType: 'issueIdOrKeys' }] };
  expect(matchGraphEvidence([{ connectionId: 'c', object: live }], ['BS-9', 'BS-11', 'BS-14'])).toEqual([
    { id: 'EV-HIL-0412', title: 'HIL run 0412', url: 'u', covers: ['BS-11', 'BS-14'], labels: ['verification-record', 'passed'], updatedAt: '2026-11-30T00:00:00Z', connectionId: 'c' }]);
});

test('panel, readiness and trace carry the graph evidence; a graph failure is reported, not hidden', async () => {
  const { d } = setup();
  let asked: string[] = [];
  d.graphEvidence = async (keys) => { asked = keys; return { connections: 1, checked: 4, records: [{ id: 'EV-HIL-0412', title: 'HIL run 0412', covers: ['SW-1', 'T-1'], labels: ['passed'], connectionId: 'c1' }] }; };
  const p = await svc.buildPanel(d, 'CR-1');
  expect(asked).toEqual(expect.arrayContaining(['TSR-1', 'SW-1', 'T-1', 'SG-1']));
  expect(p.graphEvidence?.records[0].id).toBe('EV-HIL-0412');
  const ready = await rovo.releaseReadiness(d, { issueKey: 'CR-1' });
  expect(ready).toContain('Evidence in the Teamwork Graph (read back during this review): EV-HIL-0412 "HIL run 0412" covers SW-1, T-1');
  expect(ready).toContain('"graphEvidence":[{"id":"EV-HIL-0412","covers":["SW-1","T-1"]}]');
  expect(await rovo.traceabilityChain(d, { issueKey: 'CR-1' })).toContain('EV-HIL-0412');
  d.graphEvidence = async () => { throw new Error('403'); };
  const q = await svc.buildPanel(d, 'CR-1');
  expect(q.graphEvidence).toMatchObject({ records: [], error: 'Teamwork Graph read failed: 403' });
  expect(q.assessment!.id).toBe(p.assessment!.id);      // informational: it never moves the gate or the assessment
});
