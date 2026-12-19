// Everything Redline remembers, in Forge KVS. Issue and account keys only; no copies of Jira content.
import { kvs } from '@forge/kvs';
import { Signature } from './engine/signoffs';
import { Verdict } from './panel/view';
import type { Snapshot } from './engine/assessment';
import type { SafetyPolicy } from './engine/policy';

export interface ReviewState {
  signatures: Signature[];
  verdicts: Record<string, { verdict: Verdict; by: string; at: string }>;
  review?: { at: string; reportUrl?: string; pageId?: string; version: number };
  approval?: { by: string; at: string; accountId?: string; assessment?: string };
  baseline?: Snapshot;          // the assessment people started signing against
}
export interface SampleState { changeKey: string; keys: Record<string, string>; projectKey: string; spaceId?: string; at: string }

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
};
