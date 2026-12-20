// Everything Redline remembers, in Forge KVS. Issue and account keys only; no copies of Jira content.
import { kvs, WhereConditions } from '@forge/kvs';
import { Signature } from './engine/signoffs';
import { Verdict } from './panel/view';
import type { Snapshot } from './engine/assessment';
import type { RoleMap, SafetyPolicy } from './engine/policy';
import type { Role } from './engine/model';
import type { PatchFingerprint } from './engine/binding';

/** Append-only record of every sign-off, verdict and approval on a work item. */
export interface AuditEntry { id: string; action: 'sign' | 'verdict' | 'approve'; actor: string; name: string; role?: Role; detail?: string; assessment: string; at: string; prev?: string; hash?: string }   // prev/hash: SHA-256 chain (engine/provenance)
/** One coding-agent request the firewall answered (check_patch / check_change), with the evidence it used. */
export interface FirewallEntry { at: string; tool: string; decision: 'ALLOW' | 'BLOCK' | 'REQUIRE_HUMAN_REVIEW' | 'NOT_JUDGED'; verdict: string; files: string[]; requirements: string[]; asil?: string; changeKey?: string; patch?: string; by: string; reasons: string[]; via?: 'runner' }   // via runner: run by an admin from Redline settings, not an agent
export interface ExportEntry { digest: string; at: string; by: string; assessment: string }

export interface ReviewState {
  signatures: Signature[];
  verdicts: Record<string, { verdict: Verdict; by: string; at: string }>;
  review?: { at: string; reportUrl?: string; pageId?: string; version: number };
  approval?: { by: string; at: string; accountId?: string; assessment?: string; patch?: string; snapshot?: Snapshot };   // snapshot: what was approved, for "what changed since"
  proposal?: PatchFingerprint & { by: string; at: string };   // the diff a coding agent proposed; fixed once set
  baseline?: Snapshot;          // the assessment people started signing against
}
export interface SampleState { version?: number; loadedBy?: string; changeKey: string; keys: Record<string, string>; projectKey: string; spaceId?: string; at: string }

const EMPTY: ReviewState = { signatures: [], verdicts: {} };

export const store = {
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
  async policy(projectKey: string): Promise<SafetyPolicy | undefined> { return (await kvs.get(`policy:${projectKey}`)) as SafetyPolicy | undefined; },
  async savePolicy(projectKey: string, p: SafetyPolicy) { await kvs.set(`policy:${projectKey}`, p); },
  async roles(projectKey: string): Promise<RoleMap | undefined> { return (await kvs.get(`roles:${projectKey}`)) as RoleMap | undefined; },
  async saveRoles(projectKey: string, m: RoleMap) { await kvs.set(`roles:${projectKey}`, m); },
  async audit(issueKey: string): Promise<AuditEntry[]> { return ((await kvs.get(`audit:${issueKey}`)) as AuditEntry[] | undefined) ?? []; },
  async appendAudit(issueKey: string, e: AuditEntry) { await kvs.set(`audit:${issueKey}`, [...(await store.audit(issueKey)), e]); },
  /** Teamwork Graph connections the connector has synced (keys twg:<connectionId>). */
  async connections(): Promise<number> { return (await kvs.query().where('key', WhereConditions.beginsWith('twg:')).limit(20).getMany()).results.length; },
  async firewall(projectKey: string): Promise<FirewallEntry[]> { return ((await kvs.get(`firewall:${projectKey}`)) as FirewallEntry[] | undefined) ?? []; },
  async appendFirewall(projectKey: string, e: FirewallEntry) { await kvs.set(`firewall:${projectKey}`, [...(await store.firewall(projectKey)), e].slice(-200)); },
  async exports(issueKey: string): Promise<ExportEntry[]> { return ((await kvs.get(`export:${issueKey}`)) as ExportEntry[] | undefined) ?? []; },
  async appendExport(issueKey: string, e: ExportEntry) { await kvs.set(`export:${issueKey}`, [...(await store.exports(issueKey)), e].slice(-100)); },
};
