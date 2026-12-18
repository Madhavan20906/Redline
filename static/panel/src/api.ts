import type { Role } from '../../../src/engine/model';
import type { PanelData, Verdict } from '../../../src/panel/view';

export interface Api {
  load(): Promise<PanelData>;
  sign(role: Role): Promise<PanelData>;
  verdict(decisionId: string, verdict: Verdict): Promise<PanelData>;
  approve(): Promise<PanelData>;
  sendReview(): Promise<PanelData>;
  loadSample(): Promise<PanelData>;
  dismissOnboarding(): Promise<PanelData>;
  openIssue(key: string): void;
  openUrl(url: string): void;
}

/** Resolver keys are defined in src/panel/resolver.ts. */
async function forgeApi(): Promise<Api> {
  const { invoke, router } = await import('@forge/bridge');
  // Resolvers return { error } instead of throwing, so the panel can show the real reason.
  const call = async (key: string, payload: Record<string, unknown> = {}) => {
    const res = (await invoke(key, payload)) as PanelData | { error: string };
    if (res && typeof res === 'object' && 'error' in res) throw new Error(res.error);
    return res as PanelData;
  };
  return {
    load: () => call('load'),
    sign: (role) => call('sign', { role }),
    verdict: (decisionId, verdict) => call('verdict', { decisionId, verdict }),
    approve: () => call('approve'),
    sendReview: () => call('sendReview'),
    loadSample: () => call('loadSample'),
    dismissOnboarding: () => call('dismissOnboarding'),
    openIssue: (key) => void router.navigate(`/browse/${encodeURIComponent(key)}`),
    openUrl: (url) => void router.open(url),
  };
}

export async function getApi(): Promise<Api> {
  if (import.meta.env.DEV) return (await import('./dev/mock')).mockApi();
  return forgeApi();
}
