/**
 * Tax Agent Service — Session Management, Agent Invocation & Persistence
 *
 * Manages tax agent sessions in KV, invokes the Navigate Wealth Tax Agent
 * via the OpenAI Responses API, and handles persistence of conversation
 * exchanges.
 *
 * Architecture:
 *   Frontend  --(send)-----------> Server (this file) --> OpenAI Responses API
 *   Server    --(persist)--------> KV Store
 *
 * The provider is asked not to keep the conversation, which names the client, so
 * it has no earlier turn to go on from: the whole transcript goes out each time.
 * OPENAI_API_KEY never leaves the server.
 *
 * KV key convention: tax_agent:{clientId}:{sessionId}
 *
 * @module tax-agent/service
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { callResponses } from './ai-model-config.ts';
import type {
  TaxAgentSession,
  TaxAgentSessionStatus,
  TaxAgentOutputPack,
} from './tax-agent-types.ts';

const log = createModuleLogger('tax-agent-service');

// ── KV Key Helpers ─────────────────────────────────────────────────

function sessionKey(clientId: string, sessionId: string): string {
  return `tax_agent:${clientId}:${sessionId}`;
}

function sessionPrefix(clientId: string): string {
  return `tax_agent:${clientId}:`;
}

// ── Profile Context Builder ────────────────────────────────────────

function buildProfileSummary(profile: Record<string, unknown> | null, clientName: string): string {
  if (!profile) {
    return `CLIENT: ${clientName}\nNo profile information available. Please gather all necessary details during the interview.`;
  }

  const lines: string[] = [`CLIENT PROFILE: ${clientName}`];

  if (profile.firstName || profile.lastName) {
    lines.push(`Name: ${profile.firstName || ''} ${profile.lastName || ''}`.trim());
  }
  if (profile.email) lines.push(`Email: ${profile.email}`);
  if (profile.idNumber) lines.push(`ID Number: ${profile.idNumber}`);
  if (profile.dateOfBirth) lines.push(`Date of Birth: ${profile.dateOfBirth}`);
  if (profile.taxNumber) lines.push(`SARS Tax Number: ${profile.taxNumber}`);

  // Employment / income context
  if (profile.employmentStatus) lines.push(`Employment Status: ${profile.employmentStatus}`);
  if (profile.employer) lines.push(`Employer: ${profile.employer}`);

  return lines.join('\n');
}

// ── Session CRUD ───────────────────────────────────────────────────

export async function createSession(
  clientId: string,
  clientName: string,
  adviserId: string,
): Promise<TaxAgentSession> {
  // Same defect and same fix as will-chat-service: a millisecond-resolution id
  // collided for two sessions opened in the same millisecond and the second
  // overwrote the first. The suffix stays all-digits because tax-agent-routes
  // derives the client id back out with /-ta-\d+$/.
  const randomSuffix = String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10, '0');
  const sessionId = `${clientId}-ta-${Date.now()}${randomSuffix}`;
  const now = new Date().toISOString();

  // Load client profile for context injection
  const profile = (await kv.get(`user_profile:${clientId}:personal_info`)) as Record<
    string,
    unknown
  > | null;
  const profileSummary = buildProfileSummary(profile, clientName);

  const session: TaxAgentSession = {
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
    outputPack: null,
    createdAt: now,
    updatedAt: now,
  };

  await kv.set(sessionKey(clientId, sessionId), session);
  log.info('Tax agent session created', { sessionId, clientId });

  return session;
}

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
): Promise<TaxAgentSession | null> {
  return kv.get(sessionKey(clientId, sessionId));
}

export async function getClientSessions(clientId: string): Promise<TaxAgentSession[]> {
  const sessions = await kv.getByPrefix(sessionPrefix(clientId));
  return (sessions || []).sort(
    (a: TaxAgentSession, b: TaxAgentSession) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export async function deleteSession(clientId: string, sessionId: string): Promise<void> {
  await kv.del(sessionKey(clientId, sessionId));
  log.info('Tax agent session deleted', { sessionId });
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
  status: TaxAgentSessionStatus;
  interviewComplete: boolean;
  outputPack: TaxAgentOutputPack | null;
}> {
  const session = await getSession(clientId, sessionId);
  if (!session) {
    throw new Error(`Tax agent session not found: ${sessionId}`);
  }

  // The first of the stored messages is the client's profile.
  const { text: assistantReply, model } = await callResponses({
    messages: [
      ...session.messages.map(({ role, content }) => ({ role, content })),
      { role: 'user', content: userMessage },
    ],
    maxOutputTokens: 8000,
  });

  // Persist the exchange
  const now = new Date().toISOString();
  session.messages.push(
    { role: 'user', content: userMessage, timestamp: now },
    { role: 'assistant', content: assistantReply, timestamp: now },
  );

  // Detect interview completion
  const { interviewComplete, outputPack } = detectInterviewCompletion(assistantReply);

  if (interviewComplete && outputPack) {
    session.status = 'completed';
    session.outputPack = outputPack;
    log.info('Tax agent interview completion detected', { sessionId });
  }

  session.updatedAt = now;
  await kv.set(sessionKey(clientId, sessionId), session);

  log.info('Tax agent message sent and persisted', {
    sessionId,
    model,
    messageCount: session.messages.filter((m) => m.role !== 'system').length,
    interviewComplete,
  });

  return {
    assistantReply,
    status: session.status,
    interviewComplete,
    outputPack: session.outputPack,
  };
}

// ── Save Session Output ────────────────────────────────────────────

/**
 * Save the completed interview output pack explicitly (for manual saves
 * before the agent signals automatic completion).
 */
export async function saveSessionOutput(
  clientId: string,
  sessionId: string,
  adviserId: string,
): Promise<{ sessionId: string }> {
  const session = await getSession(clientId, sessionId);
  if (!session) {
    throw new Error(`Session not found: ${sessionId}`);
  }

  session.status = 'completed';
  session.updatedAt = new Date().toISOString();
  await kv.set(sessionKey(clientId, sessionId), session);

  log.info('Tax agent session saved as completed', { sessionId, adviserId });
  return { sessionId };
}

// ── Completion Detection ───────────────────────────────────────────

/**
 * Detect whether the agent has signalled the end of the interview
 * and attempt to parse structured output sections.
 *
 * The agent is instructed to include sentinel markers when complete:
 *   [TAX_INTERVIEW_COMPLETE]
 *   [SUBMISSION_TYPE]: <type>
 *   [INFORMATION_SUMMARY]: <summary>
 *   [DOCUMENT_CHECKLIST]: <checklist>
 *   [NEXT_STEPS]: <steps>
 *   [CONFIRMATION_SUMMARY]: <summary>
 */
function detectInterviewCompletion(reply: string): {
  interviewComplete: boolean;
  outputPack: TaxAgentOutputPack | null;
} {
  const completionMarker = '[TAX_INTERVIEW_COMPLETE]';
  if (!reply.includes(completionMarker)) {
    return { interviewComplete: false, outputPack: null };
  }

  // Parse structured sections
  const extract = (tag: string): string => {
    const regex = new RegExp(`\\[${tag}\\][:\\s]*([\\s\\S]*?)(?=\\[[A-Z_]+\\]|$)`, 'i');
    const match = reply.match(regex);
    return match ? match[1].trim() : '';
  };

  const outputPack: TaxAgentOutputPack = {
    submissionType: extract('SUBMISSION_TYPE') || 'Tax Submission',
    informationSummary: extract('INFORMATION_SUMMARY') || reply,
    documentChecklist: extract('DOCUMENT_CHECKLIST') || '',
    nextSteps: extract('NEXT_STEPS') || '',
    confirmationSummary: extract('CONFIRMATION_SUMMARY') || reply,
  };

  return { interviewComplete: true, outputPack };
}
