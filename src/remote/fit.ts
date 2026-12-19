// Verifies the Forge Invocation Token (FIT) that Jira sends to the remote agent, before anything else runs.
// WebCrypto only, so it runs the same in a Cloudflare Worker and in Node tests. Atlassian signs FITs with RS256.

export interface FitClaims {
  iss: string;
  aud: string | string[];
  exp: number;
  nbf?: number;
  app?: { id?: string; tenantApiBaseUrl?: string; installationId?: string; environment?: { type?: string } };
  context?: { cloudId?: string; siteUrl?: string };
}
export interface Jwk { kty: string; kid?: string; alg?: string; n: string; e: string }
export type JwksSource = (refresh: boolean) => Promise<Jwk[]>;

export class FitError extends Error {}

const ISSUER = 'forge/invocation-token';

function bytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const decode = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)));

async function signedBy(keys: Jwk[], data: Uint8Array<ArrayBuffer>, sig: Uint8Array<ArrayBuffer>): Promise<boolean> {
  for (const k of keys) {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data)) return true;
  }
  return false;
}

/** Throws FitError unless the Authorization header holds a valid FIT for this app. */
export async function verifyFit(
  authorization: string | null,
  opts: { appId: string; jwks: JwksSource; now?: number; leewaySeconds?: number },
): Promise<FitClaims> {
  const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authorization ?? '');
  if (!m) throw new FitError('missing or malformed token');
  let header: { alg?: string; kid?: string };
  let claims: FitClaims;
  try { header = decode(m[1]); claims = decode(m[2]); } catch { throw new FitError('malformed token'); }
  if (header.alg !== 'RS256') throw new FitError('unexpected algorithm');

  const data = new TextEncoder().encode(`${m[1]}.${m[2]}`);
  const sig = bytes(m[3]);
  const pick = (ks: Jwk[]) => ks.filter((k) => k.kty === 'RSA' && (!header.kid || k.kid === header.kid));
  let keys = pick(await opts.jwks(false));
  if (!keys.length) keys = pick(await opts.jwks(true));   // keys rotate: refetch once
  if (!keys.length || !(await signedBy(keys, data, sig))) throw new FitError('bad signature');

  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const leeway = opts.leewaySeconds ?? 30;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER) throw new FitError('wrong issuer');
  if (!aud.includes(opts.appId)) throw new FitError('wrong audience');
  if (claims.app?.id !== opts.appId) throw new FitError('wrong app');
  if (typeof claims.exp !== 'number' || claims.exp + leeway < now) throw new FitError('expired');
  if (typeof claims.nbf === 'number' && claims.nbf - leeway > now) throw new FitError('not yet valid');
  return claims;
}

/** Jira and Confluence API bases for this site. The token's tenantApiBaseUrl names whichever product's install
 *  sent it (seen live: …/gateway/api/ex/confluence/<cloud> on a Jira assignment), so keep only its gateway root. */
export function apiBases(claims: FitClaims): { jira: string; confluence: string } {
  const cloudId = claims.context?.cloudId ?? '';
  const root = (claims.app?.tenantApiBaseUrl ?? 'https://api.atlassian.com/ex/jira/x').replace(/\/ex\/[^/]+\/[^/]+\/*$/, '');
  return { jira: `${root}/ex/jira/${cloudId}`, confluence: `${root}/ex/confluence/${cloudId}` };
}
