/**
 * AI connections to the Agent Hub: one per person per AI tool, scoped to
 * services, with an access level and an autonomy policy. They sign in
 * through the same OAuth authorization server as broker reporting (see
 * broker-ops-auth.ts), or with a bearer token for clients without OAuth.
 */
import { Buffer } from 'node:buffer';
import type {
  ConnectionInput,
  ConnectionPatch,
  IssuedConnection,
  VaultConnection,
} from '../../../shared/password-manager.ts';
import { constantTimeEqual } from './crypto-utils.ts';
import { sha256Hex } from './sha256.ts';
import {
  compareAndSet,
  connections,
  isAiPaused,
  touchAgent,
  type StoredConnection,
} from './repositories/vault-store.ts';

/**
 * The Agent Hub's address: one for every agent, on a function of its own
 * (`src/supabase/functions/agent-hub`). This is the one to give out.
 */
export const hubResourceUrl = 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/agent-hub/mcp';
/**
 * The main function's address, for connectors added before 2026-12-22. It
 * passes each call on to the hub (`agent-hub-forward.ts`).
 */
export const vaultResourceUrl =
  'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/mcp/password-vault';
/**
 * The website's address (vercel.json rewrite), for the first connectors. Do not
 * give it out: Vercel's edge firewall has AI-bot rules that can drop an
 * assistant's calls. On 2026-11-25 Claude signed in through it four times and
 * its first authenticated call never arrived.
 */
export const vaultWebsiteResourceUrl = 'https://www.navigatewealth.co/mcp/password-vault';
/** The addresses an agent's token may be issued for; the first is the one to give out. */
export const vaultResourceUrls = [hubResourceUrl, vaultResourceUrl, vaultWebsiteResourceUrl];
export const VAULT_TOKEN_PREFIX = 'nwvc_';
/** One access token lasts this long. An agent renews it by itself until its connection ends. */
const ACCESS_TOKEN_SECONDS = 30 * 86400;
/**
 * A replaced token works a little longer: a tool may have calls on their way
 * with it, and some tools renew before every call, several at a time.
 */
const REPLACED_TOKEN_MS = 10 * 60000;
const REPLACED_TOKENS = 5;
const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

/** What the token endpoint answers (RFC 6749 §5.1). */
export interface TokenAnswer {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token?: string;
}

/** A new access token for a connection, and what is stored of it. */
export async function newAccessToken(
  prefix: string,
  { id, expiresAt }: { id: string; expiresAt: string },
) {
  const token = prefix + id + '.' + random();
  const now = Date.now();
  const seconds = Math.min(ACCESS_TOKEN_SECONDS, Math.floor((Date.parse(expiresAt) - now) / 1000));
  const answer: TokenAnswer = { access_token: token, token_type: 'Bearer', expires_in: seconds };
  return {
    answer,
    stored: { tokenHash: await sha256Hex(token), tokenExpires: now + seconds * 1000 },
  };
}

export function publicConnection(row: StoredConnection): VaultConnection {
  const {
    revision: _r,
    secretHash: _s,
    tokenHash: _t,
    tokenExpires,
    refreshHash,
    replacedTokens: _o,
    ...rest
  } = row;
  return {
    ...rest,
    signInEnds: tokenExpires ? new Date(tokenExpires).toISOString() : null,
    renewsSignIn: Boolean(refreshHash),
  };
}

export async function issueConnection(input: ConnectionInput): Promise<IssuedConnection> {
  const id = crypto.randomUUID();
  const secret = random();
  const token = VAULT_TOKEN_PREFIX + id + '.' + random();
  const now = Date.now();
  const expiresAt = new Date(now + input.expiresInDays * 86400000).toISOString();
  const { expiresInDays: _days, ...fields } = input;
  const row: StoredConnection = {
    ...fields,
    id,
    status: 'active',
    createdAt: new Date(now).toISOString(),
    expiresAt,
    lastUsed: null,
    revision: crypto.randomUUID(),
    secretHash: await sha256Hex(secret),
    // OAuth clients get their token at exchange; until then nothing matches.
    tokenHash: input.redirectUri ? await sha256Hex(random()) : await sha256Hex(token),
    tokenExpires: input.redirectUri ? 0 : Date.parse(expiresAt),
  };
  await connections.put(id, row);
  return {
    connection: publicConnection(row),
    clientSecret: input.redirectUri ? secret : undefined,
    token: input.redirectUri ? undefined : token,
  };
}

/**
 * Save a change, unless another one was saved since `row` was read: a sign-in
 * must not put back a switch a super admin has just turned off. Connections
 * saved before `revision` existed are compared by their token.
 */
export async function updateConnection(row: StoredConnection, patch: Partial<StoredConnection>) {
  const next = { ...row, ...patch, revision: crypto.randomUUID() };
  const [field, seen] = row.revision ? ['revision', row.revision] : ['tokenHash', row.tokenHash];
  return (await compareAndSet(connections.key(row.id), next, field, seen)) ? next : null;
}

export async function patchConnection(id: string, patch: ConnectionPatch) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await connections.get(id);
    if (!row || row.status === 'revoked') return null;
    const updated = await updateConnection(row, patch);
    if (updated) return updated;
  }
  throw new Error('This connection is busy. Try again.');
}

/** Give an agent a new access token. A renewal must bring the refresh token it was given. */
async function giveToken(
  id: string,
  refreshToken: string,
  renewing: boolean,
): Promise<TokenAnswer | null> {
  const refreshHash = await sha256Hex(refreshToken);
  // More tries than a person's change gets: a tool may renew several calls at once.
  for (let attempt = 0; attempt < REPLACED_TOKENS + 1; attempt++) {
    const row = await connections.get(id);
    if (!row || row.status === 'revoked') return null;
    if (renewing && !(row.refreshHash && constantTimeEqual(row.refreshHash, refreshHash)))
      return null;
    const { answer, stored } = await newAccessToken(VAULT_TOKEN_PREFIX, row);
    const now = Date.now();
    const replaced = {
      hash: row.tokenHash,
      expires: Math.min(row.tokenExpires, now + REPLACED_TOKEN_MS),
    };
    const replacedTokens = [replaced, ...(row.replacedTokens ?? [])]
      .filter((token) => renewing && token.expires > now)
      .slice(0, REPLACED_TOKENS);
    if (await updateConnection(row, { ...stored, refreshHash, replacedTokens }))
      return { ...answer, refresh_token: refreshToken };
  }
  throw new Error('This connection is busy. Try again.');
}

/** A person approved this agent's sign-in. The tokens it had before stop working. */
export const signInAgent = (id: string) => giveToken(id, random(), false);

/**
 * The agent renews its access, for as long as its connection lasts. The refresh
 * token stays the same: it is no use without the client secret, which the token
 * endpoint has checked, and an agent that missed a changed one would be locked out.
 */
export const renewAgent = (id: string, refreshToken: string) => giveToken(id, refreshToken, true);

export type ConnectionAuth =
  { ok: true; row: StoredConnection } | { ok: false; reason: 'invalid' | 'paused' };

export async function authenticateVaultConnection(header: string): Promise<ConnectionAuth> {
  const m = /^Bearer (nwvc_([0-9a-f-]{36})\.[A-Za-z0-9_-]{43})$/i.exec(header);
  if (!m) return { ok: false, reason: 'invalid' };
  const row = await connections.get(m[2]);
  const sent = await sha256Hex(m[1]);
  const now = Date.now();
  if (
    !row ||
    row.status === 'revoked' ||
    Date.parse(row.expiresAt) <= now ||
    ![{ hash: row.tokenHash, expires: row.tokenExpires }, ...(row.replacedTokens ?? [])].some(
      (token) => token.expires > now && constantTimeEqual(token.hash, sent),
    )
  )
    return { ok: false, reason: 'invalid' };
  if (row.status === 'paused' || (await isAiPaused())) return { ok: false, reason: 'paused' };
  if (!row.lastUsed || Date.now() - Date.parse(row.lastUsed) > 60000)
    await touchAgent(row.id, false);
  return { ok: true, row };
}

/** A connection that may act now: not revoked, expired or paused, alone or with every agent. */
export async function workingConnection(id: string) {
  const row = await connections.get(id);
  const works =
    row?.status === 'active' && Date.parse(row.expiresAt) > Date.now() && !(await isAiPaused());
  return works ? row : null;
}

/** For the shared OAuth server: an active connection with a registered callback. */
export async function oauthConnection(id: string) {
  const row = await connections.get(id);
  return row && row.status !== 'revoked' && row.redirectUri ? row : null;
}
