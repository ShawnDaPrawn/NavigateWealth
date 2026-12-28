/**
 * Will Chat Service — Session Management, Agent Invocation & Persistence
 *
 * Manages will chat sessions in KV, invokes the OpenAI agent, and handles
 * persistence of conversation exchanges.
 *
 * Architecture:
 *   Frontend  --(send)-----------> Server (this file) --> OpenAI Responses API
 *   Server    --(persist)--------> KV Store
 *
 * The provider is asked not to keep the conversation, which names the client, so
 * it has no earlier turn to go on from: the whole transcript goes out each time.
 *
 * @module will-chat/service
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { callResponses } from './ai-model-config.ts';
import { field } from './book-insights-core.ts';
import {
  answerLabel,
  PROVINCE_OPTIONS,
  sameAnswer,
} from '../../../shared/client-profile/profileAnswers.ts';
import type { WillChatSession, WillChatSessionStatus, WillOutputPack } from './will-chat-types.ts';
import { nextVersion, versionSuffix } from './fna-versioning.ts';

const log = createModuleLogger('will-chat-service');

/** Room for a whole will with its register and checklist in one answer. */
const MAX_REPLY_TOKENS = 16_000;

// ── KV Key Helpers ─────────────────────────────────────────────────

function sessionKey(clientId: string, sessionId: string): string {
  return `will_chat:${clientId}:${sessionId}`;
}

function sessionPrefix(clientId: string): string {
  return `will_chat:${clientId}:`;
}

// ── Session CRUD ───────────────────────────────────────────────────

export async function createSession(
  clientId: string,
  clientName: string,
  adviserId: string,
): Promise<WillChatSession> {
  // `Date.now()` alone is millisecond-resolution, so two sessions opened in the
  // same millisecond produced the SAME id and the second silently overwrote the
  // first — losing a whole will interview transcript. The random suffix stays
  // all-digits on purpose: will-chat-routes derives the client id back out of
  // the session id with /-wc-\d+$/, so a non-numeric suffix would break every
  // route that takes a session id.
  const randomSuffix = String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10, '0');
  const sessionId = `${clientId}-wc-${Date.now()}${randomSuffix}`;
  const now = new Date().toISOString();

  // Load client profile for context injection
  const [profile, clientKeys] = await Promise.all([
    kv.get(`user_profile:${clientId}:personal_info`),
    kv.get(`user_profile:${clientId}:client_keys`),
  ]);

  // Build the profile context — this is sent as the initial user message
  // to pre-load the agent with client data.
  const profileSummary = buildProfileSummary(profile, clientKeys, clientName);

  const session: WillChatSession = {
    id: sessionId,
    clientId,
    adviserId,
    clientName,
    messages: [
      {
        role: 'system',
        content: profileSummary,
        timestamp: now,
      },
    ],
    status: 'active',
    willText: null,
    outputPack: null,
    createdAt: now,
    updatedAt: now,
  };

  await kv.set(sessionKey(clientId, sessionId), session);
  log.info('Will chat session created', { sessionId, clientId });

  return session;
}

/**
 * Get the profile context string for a session.
 * This is sent as part of the initial message to the agent,
 * pre-loading client data.
 */
export async function getProfileContext(
  clientId: string,
  sessionId: string,
): Promise<string | null> {
  const session = await getSession(clientId, sessionId);
  if (!session) return null;

  const systemMsg = session.messages.find((m) => m.role === 'system');
  return systemMsg?.content || null;
}

export async function getSession(
  clientId: string,
  sessionId: string,
): Promise<WillChatSession | null> {
  return kv.get(sessionKey(clientId, sessionId));
}

export async function getClientSessions(clientId: string): Promise<WillChatSession[]> {
  const sessions = await kv.getByPrefix(sessionPrefix(clientId));
  return (sessions || []).sort(
    (a: WillChatSession, b: WillChatSession) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export async function deleteSession(clientId: string, sessionId: string): Promise<void> {
  await kv.del(sessionKey(clientId, sessionId));
  log.info('Will chat session deleted', { sessionId });
}

// ── Send + Persist (Combined) ──────────────────────────────────────

/**
 * Send a user message to the agent, persist the exchange, and return
 * the assistant reply. This is the primary entry point for the frontend.
 */
export async function sendAndPersist(
  clientId: string,
  sessionId: string,
  userMessage: string,
): Promise<{
  assistantReply: string;
  status: WillChatSessionStatus;
  willReady: boolean;
  outputPack: WillOutputPack | null;
}> {
  const session = await getSession(clientId, sessionId);
  if (!session) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  // The first of the stored messages is the client's profile.
  const { text: assistantReply, model } = await callResponses({
    messages: [
      ...session.messages.map(({ role, content }) => ({ role, content })),
      { role: 'user', content: userMessage },
    ],
    maxOutputTokens: MAX_REPLY_TOKENS,
  });

  // Persist the exchange
  const now = new Date().toISOString();
  session.messages.push(
    { role: 'user', content: userMessage, timestamp: now },
    { role: 'assistant', content: assistantReply, timestamp: now },
  );

  // Check if the agent has delivered the final will
  const { willReady, outputPack } = detectWillCompletion(assistantReply);

  if (willReady && outputPack) {
    session.status = 'completed';
    session.willText = assistantReply;
    session.outputPack = outputPack;
    log.info('Will completion detected', { sessionId });
  }

  session.updatedAt = now;
  await kv.set(sessionKey(clientId, sessionId), session);

  log.info('Message sent and persisted', {
    sessionId,
    model,
    messageCount: session.messages.filter((m) => m.role !== 'system').length,
    willReady,
  });

  return {
    assistantReply,
    status: session.status,
    willReady,
    outputPack: session.outputPack,
  };
}

// ── Persist Exchange (Backward Compat — from old frontend-direct-call flow) ──

/**
 * Persist a user message + assistant reply. This is used by the
 * legacy /persist endpoint where the frontend called OpenAI directly.
 * The new preferred flow is sendAndPersist().
 */
export async function persistExchange(
  clientId: string,
  sessionId: string,
  userMessage: string,
  assistantReply: string,
): Promise<{
  status: WillChatSessionStatus;
  willReady: boolean;
  outputPack: WillOutputPack | null;
}> {
  const session = await getSession(clientId, sessionId);
  if (!session) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  const now = new Date().toISOString();

  session.messages.push(
    { role: 'user', content: userMessage, timestamp: now },
    { role: 'assistant', content: assistantReply, timestamp: now },
  );

  const { willReady, outputPack } = detectWillCompletion(assistantReply);

  if (willReady && outputPack) {
    session.status = 'completed';
    session.willText = assistantReply;
    session.outputPack = outputPack;
    log.info('Will completion detected during persist', { sessionId });
  }

  session.updatedAt = now;
  await kv.set(sessionKey(clientId, sessionId), session);

  return {
    status: session.status,
    willReady,
    outputPack: session.outputPack,
  };
}

// ── Save Final Will to KV (mirrors existing will storage) ──────────

/**
 * Persist the completed will as a formal `will:*` KV record,
 * compatible with the existing WillManagementView and PDF generator.
 */
export async function saveCompletedWill(
  clientId: string,
  sessionId: string,
  adviserId: string,
): Promise<{ willId: string }> {
  const session = await getSession(clientId, sessionId);
  if (!session || !session.outputPack) {
    throw new Error('Session not found or will not yet completed');
  }

  // Determine version from existing wills. Highest stored version, not how
  // many are stored — see fna-versioning.ts. This writes into the same
  // `will:${clientId}:last_will:` key space as the manual will routes, so both
  // have to agree on how the number is derived or an AI-generated will and a
  // hand-authored one can land on each other.
  const existingWills = await kv.getByPrefix(`will:${clientId}:last_will:`);
  const version = nextVersion(existingWills);

  // `-${versionSuffix()}` carries the uniqueness the version cannot; accepted
  // by `parseWillId` in estate-planning-fna-will-routes.ts, which is what reads
  // these ids back.
  const willId = `${clientId}-last_will-v${version}-${versionSuffix()}`;
  const timestamp = new Date().toISOString();

  const willRecord = {
    id: willId,
    clientId,
    clientName: session.clientName,
    type: 'last_will',
    version,
    status: 'draft',
    data: {
      aiGenerated: true,
      chatSessionId: sessionId,
      willText: session.outputPack.willDraft,
      issueRegister: session.outputPack.issueRegister,
      executionChecklist: session.outputPack.executionChecklist,
      confirmationSummary: session.outputPack.confirmationSummary,
      fullOutput: session.willText,
    },
    createdBy: adviserId,
    createdAt: timestamp,
    updatedAt: timestamp,
    finalizedAt: null,
    finalizedBy: null,
  };

  const key = `will:${clientId}:last_will:${willId}`;
  await kv.set(key, willRecord);

  log.info('Completed will saved from chat session', {
    willId,
    sessionId,
    clientId,
  });

  return { willId };
}

// ── Profile Context Builder ────────────────────────────────────────

/**
 * Build a profile summary string to inject into the conversation
 * as the initial user context message.
 *
 * This pre-loads the agent with client data so it can skip
 * questions for known fields and jump to confirmation.
 */
function buildProfileSummary(
  profile: Record<string, unknown> | null,
  clientKeys: Record<string, unknown> | null,
  clientName: string,
): string {
  const parts: string[] = [
    `[SYSTEM CONTEXT — CLIENT PROFILE DATA PRE-LOADED FOR WILL INTERVIEW]`,
    `The following client profile data has been loaded from the Navigate Wealth platform.`,
    `Use this to pre-populate the will and only ask for confirmation of critical fields.`,
    ``,
  ];

  if (profile) {
    const read = (...names: string[]) =>
      names.map((name) => field(profile, name)).find(Boolean) ?? '';
    const fullName = [
      read('firstName', 'first_name'),
      read('middleName'),
      read('lastName', 'surname', 'last_name'),
    ]
      .filter(Boolean)
      .join(' ');
    const email = read('email');
    const phone = read('phone', 'phoneNumber', 'cellphone');
    const idNumber = read('idNumber');
    const dob = read('dateOfBirth');
    const maritalStatus = read('maritalStatus');
    const address =
      [
        read('residentialAddressLine1'),
        read('residentialAddressLine2'),
        read('residentialSuburb'),
        read('residentialCity'),
        answerLabel(PROVINCE_OPTIONS, read('residentialProvince')),
        read('residentialPostalCode'),
      ]
        .filter(Boolean)
        .join(', ') || read('physicalAddress', 'address');
    const family = Array.isArray(profile.familyMembers) ? profile.familyMembers : [];
    const spouse = family.find((person) => sameAnswer(person?.relationship, 'spouse'));
    const spouseName = read('spouseName') || spouse?.fullName;

    parts.push(`**Client Profile:**`);
    parts.push(`- Full Name: ${fullName || clientName}`);
    if (idNumber) parts.push(`- SA ID / Passport: ${idNumber}`);
    if (dob) parts.push(`- Date of Birth: ${dob}`);
    if (email) parts.push(`- Email: ${email}`);
    if (phone) parts.push(`- Phone: ${phone}`);
    if (maritalStatus) parts.push(`- Marital Status: ${maritalStatus}`);
    if (spouseName) parts.push(`- Spouse Name: ${spouseName}`);
    if (address) parts.push(`- Address: ${address}`);
    parts.push('');
  } else {
    parts.push(`Client name: ${clientName}`);
    parts.push(`No detailed profile data available — collect all information during interview.`);
    parts.push('');
  }

  if (clientKeys && Object.keys(clientKeys).length > 0) {
    parts.push(`**Financial Data Keys (summary):**`);
    const keyCount = Object.keys(clientKeys).length;
    parts.push(`- ${keyCount} financial data points on file`);
    parts.push('');
  }

  parts.push(`Begin the will interview now. Start with Stage S1 (Identity & Revocation).`);

  return parts.join('\n');
}

// ── Will Completion Detection ──────────────────────────────────────

function detectWillCompletion(reply: string): {
  willReady: boolean;
  outputPack: WillOutputPack | null;
} {
  const hasWillDraft =
    reply.includes('LAST WILL AND TESTAMENT') ||
    reply.includes('Last Will and Testament') ||
    reply.includes('LAST WILL & TESTAMENT');

  const hasIssueRegister =
    reply.includes('ISSUE REGISTER') ||
    reply.includes('Issue Register') ||
    reply.includes('Issue & Risk Register');

  const hasChecklist =
    reply.includes('EXECUTION CHECKLIST') || reply.includes('Execution Checklist');

  if (hasWillDraft && (hasIssueRegister || hasChecklist)) {
    return { willReady: true, outputPack: parseOutputPack(reply) };
  }

  return { willReady: false, outputPack: null };
}

function parseOutputPack(fullText: string): WillOutputPack {
  const sections: WillOutputPack = {
    willDraft: '',
    issueRegister: '',
    executionChecklist: '',
    confirmationSummary: '',
  };

  const issueStart = fullText.search(
    /(?:#{1,3}\s*)?(?:ISSUE(?:\s*&\s*RISK)?\s*REGISTER|Issue(?:\s*&\s*Risk)?\s*Register)/i,
  );
  const checklistStart = fullText.search(
    /(?:#{1,3}\s*)?(?:EXECUTION\s*CHECKLIST|Execution\s*Checklist)/i,
  );
  const confirmStart = fullText.search(
    /(?:#{1,3}\s*)?(?:CLIENT\s*CONFIRMATION\s*SUMMARY|Confirmation\s*Summary|CONFIRMATION\s*SUMMARY)/i,
  );

  const positions = [
    { key: 'issueRegister' as const, pos: issueStart },
    { key: 'executionChecklist' as const, pos: checklistStart },
    { key: 'confirmationSummary' as const, pos: confirmStart },
  ]
    .filter((p) => p.pos >= 0)
    .sort((a, b) => a.pos - b.pos);

  if (positions.length === 0) {
    sections.willDraft = fullText.trim();
  } else {
    sections.willDraft = fullText.slice(0, positions[0].pos).trim();
    for (let i = 0; i < positions.length; i++) {
      const start = positions[i].pos;
      const end = i + 1 < positions.length ? positions[i + 1].pos : fullText.length;
      sections[positions[i].key] = fullText.slice(start, end).trim();
    }
  }

  return sections;
}
