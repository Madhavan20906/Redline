import type { Role } from '../../../src/engine/model';
import type { PanelData, Verdict } from '../../../src/panel/view';
import type { PanelSimulation } from '../../../src/engine/simulate';

export interface Api {
  load(): Promise<PanelData>;
  sign(role: Role): Promise<PanelData>;
  verdict(decisionId: string, verdict: Verdict): Promise<PanelData>;
  acceptTest(testKey: string): Promise<PanelData>;
  approve(): Promise<PanelData>;
  sendReview(): Promise<PanelData>;
  loadSample(): Promise<PanelData>;
  dismissOnboarding(): Promise<PanelData>;
  simulate(edits: string): Promise<PanelSimulation>;
  openIssue(key: string): void;
  openUrl(url: string): void;
}

/** Resolver keys are defined in src/panel/resolver.ts. */
async function forgeApi(): Promise<Api> {
  const { invoke, router } = await import('@forge/bridge');
  // Resolvers return { error } instead of throwing, so the panel can show the real reason.
  let seen: string | undefined;   // the assessment this panel is showing: writes are refused if the server's differs
  const call = async (key: string, payload: Record<string, unknown> = {}) => {
    const res = (await invoke(key, payload)) as PanelData | { error: string };
    if (res && typeof res === 'object' && 'error' in res) throw new Error(res.error);
    seen = (res as PanelData).assessment?.id;
    return res as PanelData;
  };
  // One id per click: a retried request is applied once.
  const write = (key: string, payload: Record<string, unknown> = {}) => call(key, { ...payload, assessment: seen, requestId: crypto.randomUUID() });
  return {
    load: () => call('load'),
    sign: (role) => write('sign', { role }),
    verdict: (decisionId, verdict) => write('verdict', { decisionId, verdict }),
    acceptTest: (testKey) => write('acceptTest', { testKey }),
    approve: () => write('approve'),
    sendReview: () => call('sendReview'),
    loadSample: () => call('loadSample'),
    dismissOnboarding: () => call('dismissOnboarding'),
    simulate: async (edits) => {
      const res = (await invoke('simulate', { edits })) as PanelSimulation | { error: string };
      if (res && typeof res === 'object' && 'error' in res) throw new Error(res.error);
      return res as PanelSimulation;
    },
    openIssue: (key) => void router.navigate(`/browse/${encodeURIComponent(key)}`),
    openUrl: (url) => void router.open(url),
  };
}

export async function getApi(): Promise<Api> {
  if (import.meta.env.DEV) return (await import('./dev/mock')).mockApi();
  return forgeApi();
}
