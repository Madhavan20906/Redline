// Forge side of the HTTP seam: the shared client over requestJira / requestConfluence.
import api, { assumeTrustedRoute } from '@forge/api';
import { atlassianClient, AtlassianClient } from './http';

export * from './http';

export type Fetchers = Pick<ReturnType<typeof api.asUser>, "requestJira" | "requestConfluence">;

/** Paths come only from atlassianClient, which encodes every value it puts in them. */
export function forgeClient(f: Fetchers = api.asUser()): AtlassianClient {
  return atlassianClient((product, path) => product === 'jira' ? f.requestJira(assumeTrustedRoute(path)) : f.requestConfluence(assumeTrustedRoute(path)));
}
