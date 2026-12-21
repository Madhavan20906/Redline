// Everything Redline remembers, in Forge KVS: who signed what, item keys, short hashes of what they said, and the
// text of any diff a coding agent proposed (people sign exactly that text, so it is kept). No other Jira content.
import { randomUUID } from 'node:crypto';
import { kvs, WhereConditions } from '@forge/kvs';
import { RedlineError } from './engine/walk';
import { Signature } from './engine/signoffs';
import { Verdict } from './panel/view';
import type { Snapshot } from './engine/assessment';
import type { RoleMap, SafetyPolicy } from './engine/policy';
import type { Role } from './engine/model';
import type { PatchFingerprint } from './engine/binding';

/** Append-only record of every sign-off, verdict and approval on a work item. */
export interface AuditEntry { id: string; action: 'sign' | 'verdict' | 'accept-rerun' | 'approve'; actor: string; name: string; role?: Role; detail?: string; assessment: string; at: string; prev?: string; hash?: string }   // prev/hash: SHA-256 chain (engine/provenance)
/** One coding-agent request the firewall answered (check_patch / check_change), with the evidence it used. */
export interface FirewallEntry { at: string; tool: string; decision: 'ALLOW' | 'BLOCK' | 'REQUIRE_HUMAN_REVIEW' | 'NOT_JUDGED'; verdict: string; files: string[]; requirements: string[]; asil?: string; changeKey?: string; patch?: string; by: string; reasons: string[]; via?: 'runner' }   // via runner: run by an admin from Redline settings, not an agent
export interface ExportEntry { digest: string; at: string; by: string; assessment: string }

export interface ReviewState {
  signatures: Signature[];
  verdicts: Record<string, { verdict: Verdict; by: string; at: string; of?: string }>;   // of: hash of the decision as it read then
  accepted?: Record<string, { by: string; at: string; of: string }>;   // test key → someone accepted its missing or stale result (of: which one)
  review?: { at: string; reportUrl?: string; pageId?: string; version: number };
  approval?: { by: string; at: string; accountId?: string; assessment?: string; patch?: string; snapshot?: Snapshot };   // snapshot: what was approved, for "what changed since"
  proposal?: PatchFingerprint & { by: string; at: string };   // the diff a coding agent proposed; fixed once set
  baseline?: Snapshot;          // the assessment people started signing against
}
export interface SampleState { version?: number; loadedBy?: string; changeKey: string; keys: Record<string, string>; projectKey: string; spaceId?: string; at: string }

const EMPTY: ReviewState = { signatures: [], verdicts: {} };
const LOCK_MS = 30_000;       // longer than any resolver may run (25 s): an expired lock belongs to a dead one
const WAIT_MS = 10_000;

export const store = {
  /** Runs fn while holding a site-wide lock on `name`, so two people clicking at once can't overwrite each other. */
  async locked<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const key = `lock:${name}`, id = randomUUID(), started = Date.now();
    for (let tries = 1; ; tries++) {
      try {
        await kvs.set(key, { id, until: Date.now() + LOCK_MS }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 1, unit: 'MINUTES' } });
        break;
      } catch (e) {
        const held = (await kvs.get(key)) as { until: number } | undefined;
        if (!held && tries > 5) throw e;                                   // storage is failing, nobody holds it
        // KVS may keep expired keys for hours. shortcut: two waiters could both clear a dead lock and both enter; move to an entity transaction if that is ever seen.
        if (held && held.until < Date.now()) await kvs.delete(key);
        if (Date.now() - started > WAIT_MS) throw new RedlineError('bad-input', 'Someone else is updating this right now. Nothing was recorded; try again in a moment.');
        await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
      }
    }
    try { return await fn(); } finally {
      const held = (await kvs.get(key).catch(() => undefined)) as { id: string } | undefined;
      if (held?.id === id) await kvs.delete(key).catch(() => {});
    }
  },
  async review(issueKey: string): Promise<ReviewState> {
    return { ...EMPTY, ...((await kvs.get(`review:${issueKey}`)) as ReviewState | undefined) };
  },
  async saveReview(issueKey: string, s: ReviewState) { await kvs.set(`review:${issueKey}`, s); },
  async onboarding(accountId: string): Promise<{ dismissed?: boolean; reviewSent?: boolean }> {
    return ((await kvs.get(`onboarding:${accountId}`)) as { dismissed?: boolean } | undefined) ?? {};
  },
  async saveOnboarding(accountId: string, v: { dismissed?: boolean; reviewSent?: boolean }) { await kvs.set(`onboarding:${accountId}`, v); },
  async sample(): Promise<SampleState | undefined> { return (await kvs.get('sample')) as SampleState | undefined; },
  async saveSample(s: SampleState) { await kvs.set('sample', s); },
  /** Work items a sample load has created so far, so a load that failed half-way carries on instead of starting again. */
  async sampleProgress(): Promise<{ projectKey: string; keys: Record<string, string> } | undefined> { return (await kvs.get('sample-progress')) as { projectKey: string; keys: Record<string, string> } | undefined; },
  async saveSampleProgress(p?: { projectKey: string; keys: Record<string, string> }) { await (p ? kvs.set('sample-progress', p) : kvs.delete('sample-progress')); },
  async policy(projectKey: string): Promise<SafetyPolicy | undefined> { return (await kvs.get(`policy:${projectKey}`)) as SafetyPolicy | undefined; },
  async savePolicy(projectKey: string, p: SafetyPolicy) { await kvs.set(`policy:${projectKey}`, p); },
  async roles(projectKey: string): Promise<RoleMap | undefined> { return (await kvs.get(`roles:${projectKey}`)) as RoleMap | undefined; },
  async saveRoles(projectKey: string, m: RoleMap) { await kvs.set(`roles:${projectKey}`, m); },
  async audit(issueKey: string): Promise<AuditEntry[]> { return ((await kvs.get(`audit:${issueKey}`)) as AuditEntry[] | undefined) ?? []; },
  /** A sign-off, verdict or approval and its audit entry are written together or not at all. Call inside locked(). */
  async record(issueKey: string, s: ReviewState, e: AuditEntry) {
    await kvs.transact().set(`review:${issueKey}`, s).set(`audit:${issueKey}`, [...(await store.audit(issueKey)), e]).execute();
  },
  /** Teamwork Graph connections the connector has synced (keys twg:<connectionId>). */
  async connections(): Promise<number> { return (await kvs.query().where('key', WhereConditions.beginsWith('twg:')).limit(20).getMany()).results.length; },
  async firewall(projectKey: string): Promise<FirewallEntry[]> { return ((await kvs.get(`firewall:${projectKey}`)) as FirewallEntry[] | undefined) ?? []; },
  async appendFirewall(projectKey: string, e: FirewallEntry) {
    await store.locked(`firewall:${projectKey}`, async () => {
      const log = [...(await store.firewall(projectKey)), { ...e, reasons: e.reasons.map((r) => r.slice(0, 300)) }].slice(-200);
      while (JSON.stringify(log).length > 200_000) log.shift();        // KVS holds 240 KB per value
      await kvs.set(`firewall:${projectKey}`, log);
    });
  },
  async exports(issueKey: string): Promise<ExportEntry[]> { return ((await kvs.get(`export:${issueKey}`)) as ExportEntry[] | undefined) ?? []; },
  async appendExport(issueKey: string, e: ExportEntry) { await store.locked(`export:${issueKey}`, async () => kvs.set(`export:${issueKey}`, [...(await store.exports(issueKey)), e].slice(-100))); },
};
