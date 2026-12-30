/**
 * MCP server for the Agent Hub, once the Password Manager (Streamable HTTP,
 * JSON responses), served by the `agent-hub` function. The addresses from before
 * it, kept for connectors added with them, pass their calls on to it
 * (`agent-hub-forward.ts`).
 *
 * Callers are AI agents connected under Agent Hub → Agents, with an `nwvc_`
 * token from OAuth (Claude custom connector, ChatGPT app) or a bearer token.
 * A To-Do card given to an agent is worked with my_tasks, get_task, tick_step,
 * add_note, ask_for_help and send_for_review (`vault-task-tools.ts`), and its
 * files with read_file and attach_file (`vault-task-files.ts`). An agent switched
 * on for it reads the card's client with get_task_client
 * (`vault-task-client.ts`), adds a new card with create_task
 * (`vault-task-create.ts`), or sorts what came in on the website with
 * list_submissions and make_task (`vault-submissions.ts`). For a job that needs a login:
 *
 *   1. search_skills for the procedure and the sign-in skills (one list, as in
 *      Agent Hub → Skills), then search_logins (or list_services) if the job
 *      needs a login;
 *   2. get_skill to read one in full;
 *   3. get_login for the username and password, and sign in itself.
 *
 * search_operating_manual and get_skills, the older way in, keep working.
 * An agent allowed to write skills suggests them with suggest_skill (or the
 * older save_skill) and suggest_procedure: a super admin publishes them before
 * anyone reads them.
 *
 * What a super admin switched off for an agent is left out of its tools/list
 * and refused if it is called anyway (`src/shared/agent-hub-tools.ts`).
 */
import { Hono, type Context, type Next } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { hubSwitches } from '../../../shared/agent-hub-tools.ts';
import type { Service, VaultSummary } from '../../../shared/password-manager.ts';
import { renderPlatformGuide } from '../../../shared/platform-guide.ts';
import { searchManual } from './repositories/operating-manual.ts';
import {
  allSummaries,
  entries,
  recordExposure,
  revealSecret,
  summary,
  type VaultEntry,
} from './repositories/password-vault.ts';
import { approvals, type StoredConnection } from './repositories/vault-store.ts';
import {
  authenticateVaultConnection,
  hubResourceUrl,
  VAULT_TOKEN_PREFIX,
} from './vault-connections.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { isHostedAssistantOrigin } from './broker-ops-origin.ts';
import { canSee, passwordMode, reachesService } from './vault-policy.ts';
import {
  getSkill,
  searchSkills,
  SkillLookupError,
  type SkillSearch,
} from './vault-skill-library.ts';
import { toolsFor } from './password-vault-mcp-tools.ts';
import { consume, publicApproval, requestApproval } from './vault-approvals.ts';
import { recordEvent } from './vault-events.ts';
import { allServices, allSkills, renderSkillsFor, skillsFor } from './vault-skills.ts';
import { suggestSkill, SuggestionError, type SuggestArgs } from './vault-suggestions.ts';
import { suggestProcedure, type ProcedureArgs } from './vault-procedure-suggestions.ts';
import {
  addNote,
  askForHelp,
  event,
  getTask,
  myTasks,
  sendForReview,
  TaskToolError,
  tickCardStep,
} from './vault-task-tools.ts';
import { getTaskClient } from './vault-task-client.ts';
import { createTask, type CreateTaskArgs } from './vault-task-create.ts';
import { listWaiting, makeSubmissionTask } from './vault-submissions.ts';
import { attachFile, readFile } from './vault-task-files.ts';
import { totp } from './vault-totp.ts';

const log = createModuleLogger('vault-mcp');
const app = new Hono<{ Variables: { conn: StoredConnection } }>();
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const rpc = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});
class ToolError extends Error {}

/** Where the `agent-hub` function mounts this server. */
export const HUB_MCP_PATH = '/agent-hub/mcp';

const METADATA_PATH = '/.well-known/oauth-protected-resource';

// Protected-resource metadata (RFC 9728), before the auth middleware so
// discovery needs no token. The older addresses answer their own
// (`agent-hub-forward.ts`).
app.get(METADATA_PATH, (c) =>
  c.json({
    resource: hubResourceUrl,
    authorization_servers: ['https://www.navigatewealth.co'],
    scopes_supported: ['vault'],
    bearer_methods_supported: ['header'],
  }),
);

async function requireVaultConnection(c: Context, next: Next) {
  c.header('Cache-Control', 'no-store');
  const header = c.req.header('Authorization') ?? '';
  const auth = await authenticateVaultConnection(header);
  // Never the token itself: only whether one came and its scheme and kind.
  // A refusal is a warning, so it shows in the logs: an agent whose sign-in has
  // ended keeps calling, and until 27 December 2026 nothing said so.
  log[auth.ok ? 'info' : 'warn']('Vault MCP request', {
    method: c.req.method,
    // Allowlisted: a bare token sent without a scheme must never reach the log.
    scheme: /^Bearer /i.test(header)
      ? 'Bearer'
      : /^Basic /i.test(header)
        ? 'Basic'
        : header
          ? 'other'
          : 'none',
    issuedHere: header.startsWith('Bearer ' + VAULT_TOKEN_PREFIX),
    outcome: auth.ok ? 'ok' : auth.reason,
    protocolVersion: c.req.header('MCP-Protocol-Version') ?? null,
    accept: c.req.header('Accept') ?? null,
    origin: c.req.header('Origin') ?? null,
  });
  const origin = c.req.header('Origin');
  if (
    origin &&
    !(Deno.env.get('NW_ALLOWED_ORIGINS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .includes(origin) &&
    !isHostedAssistantOrigin(origin)
  )
    return c.json({ error: 'Origin not allowed' }, 403);
  const unauthorized = (message: string, status: 401 | 403 = 401) => {
    // The `resource` there must match the address the client used, or it stops.
    c.header('WWW-Authenticate', `Bearer resource_metadata="${hubResourceUrl}${METADATA_PATH}"`);
    return c.json({ error: message }, status);
  };
  if (!auth.ok)
    return auth.reason === 'paused'
      ? unauthorized('This agent is paused by a super admin.', 403)
      : unauthorized('Invalid or expired token');
  c.set('conn', auth.row);
  await next();
}
app.use('*', requireVaultConnection);

// ── Tools ────────────────────────────────────────────────────────────────────
async function visible(conn: StoredConnection, id: string) {
  const entry = await entries.get(id);
  const item = entry && (await summary(entry));
  if (!entry || !item || !canSee(conn, item)) throw new ToolError('Unknown login.');
  return { entry, item };
}

const NO_CODE = 'This login has no one-time code saved.';
const PASSWORD_WORDS = { go: 'allowed', ask: 'needs_approval', deny: 'not_allowed' } as const;

async function servicesById() {
  return new Map((await allServices()).map((s) => [s.id, s] as const));
}

async function secretFlow(
  conn: StoredConnection,
  kind: 'reveal' | 'otp',
  args: { login_id: string; reason: string; approval_id?: string },
) {
  const { entry, item } = await visible(conn, args.login_id);
  const actor = {
    actorKind: 'connection' as const,
    actorId: conn.id,
    actorName: conn.name,
    credentialId: item.id,
    credentialName: item.name,
  };
  const what = kind === 'otp' ? 'one-time code' : 'password';
  const mode = passwordMode(conn, item);
  if (mode === 'deny') {
    await recordEvent({
      ...actor,
      action: 'Refused',
      detail: 'Asked for the ' + what + ' without permission',
      outcome: 'denied',
    });
    throw new ToolError('You may not receive the ' + what + ' for this login.');
  }
  // Before a person is asked: they would approve something that does not exist.
  if (kind === 'otp' && !item.hasOtp) throw new ToolError(NO_CODE);
  if (
    mode === 'ask' &&
    !(
      args.approval_id &&
      (await consume(args.approval_id, {
        connectionId: conn.id,
        credentialId: item.id,
        action: kind,
      }))
    )
  ) {
    const a = await requestApproval(
      conn,
      { action: kind, credentialId: item.id, credentialName: item.name, reason: args.reason },
      15,
    );
    await recordEvent({
      ...actor,
      action: 'Asked for the ' + what,
      detail: '“' + args.reason + '” · waiting for approval',
      outcome: 'pending',
    });
    return {
      status: 'waiting_for_approval',
      approval_id: a.id,
      expires_at: a.expiresAt,
      message:
        'A person must approve this in Navigate Wealth. Tell the person you are working for, check get_approval_status, then call again with approval_id.',
    };
  }
  const secret = await revealSecret(entry);
  if (kind === 'otp') {
    if (!secret.otpSecret) throw new ToolError(NO_CODE);
    await recordEvent({
      ...actor,
      action: 'Received one-time code',
      detail: '“' + args.reason + '”',
      outcome: 'ok',
    });
    return totp(secret.otpSecret);
  }
  let row: VaultEntry | null = entry;
  for (let i = 0; i < 3 && row; i++) {
    if (
      await recordExposure(row, {
        connectionId: conn.id,
        connectionName: conn.name,
        at: new Date().toISOString(),
      })
    )
      break;
    row = await entries.get(item.id);
  }
  await recordEvent({
    ...actor,
    action: 'Received password',
    detail: '“' + args.reason + '”',
    outcome: 'ok',
  });
  return {
    website: item.url,
    username: item.username,
    password: secret.password,
    ...(secret.otpSecret ? { one_time_code: await totp(secret.otpSecret) } : {}),
  };
}

/**
 * A skill for one login, written by an agent a person allowed to (writesSkills).
 * Same title updates that login's skill; anything else adds one. The author is
 * recorded as the agent, and Activity shows it, because a skill steers every
 * agent that reads it.
 */
async function call(conn: StoredConnection, name: string, args: Record<string, unknown>) {
  switch (name) {
    case 'search_skills':
      return searchSkills(conn, args as SkillSearch);
    case 'get_skill':
      return getSkill(conn, String(args.id));
    case 'list_services': {
      const [svc, logins, skills] = await Promise.all([allServices(), allSummaries(), allSkills()]);
      return svc
        .filter((s) => reachesService(conn, s.id))
        .map((s) => ({
          id: s.id,
          name: s.name,
          website: s.website,
          about: s.description,
          logins: logins.filter((l) => l.summary.serviceId === s.id && canSee(conn, l.summary))
            .length,
          shared_skills: skills
            .filter((k) => k.serviceId === s.id && k.credentialId === null)
            .map((k) => ({ name: k.name, when_to_use: k.whenToUse })),
        }));
    }
    case 'search_logins': {
      const q = String(args.query ?? '').toLowerCase();
      const [byId, all, skills] = await Promise.all([servicesById(), allSummaries(), allSkills()]);
      const serviceName = (s: VaultSummary) => byId.get(s.serviceId)?.name ?? '';
      const rows = all
        .map((r) => r.summary)
        .filter(
          (s) =>
            canSee(conn, s) &&
            (!args.service_id || s.serviceId === args.service_id) &&
            (!q || [s.name, s.url, s.username, serviceName(s)].join(' ').toLowerCase().includes(q)),
        );
      return {
        results: rows.slice(0, 50).map((s) => {
          const { shared, own } = skillsFor(s, skills);
          return {
            id: s.id,
            name: s.name,
            service: serviceName(s),
            service_id: s.serviceId,
            website: s.url,
            username: s.username,
            has_one_time_code: s.hasOtp,
            password: PASSWORD_WORDS[passwordMode(conn, s)],
            skills: [...shared, ...own].map((k) => ({
              name: k.name,
              when_to_use: k.whenToUse,
              for: k.credentialId ? 'this login' : 'every ' + serviceName(s) + ' login',
            })),
          };
        }),
        more: rows.length > 50,
      };
    }
    case 'search_operating_manual': {
      const serviceId = args.service_id as string | undefined;
      if (serviceId && !reachesService(conn, serviceId)) return [];
      const results = await searchManual(
        String(args.query),
        { agentId: conn.id, serviceIds: conn.serviceIds },
        serviceId,
      );
      await recordEvent({
        actorKind: 'connection',
        actorId: conn.id,
        actorName: conn.name,
        credentialId: null,
        credentialName: null,
        action: 'Searched operating manual',
        detail: results.map((entry) => entry.id + ' v' + entry.version).join(', '),
        outcome: 'ok',
      });
      return results;
    }
    case 'my_tasks':
      return myTasks(conn);
    case 'get_task':
      return getTask(conn, String(args.task_id));
    case 'get_task_client':
      return getTaskClient(conn, args as Parameters<typeof getTaskClient>[1]);
    case 'add_note':
      return addNote(conn, args as Parameters<typeof addNote>[1]);
    case 'tick_step':
      return tickCardStep(conn, args as Parameters<typeof tickCardStep>[1]);
    case 'read_file':
      return readFile(conn, args as Parameters<typeof readFile>[1]);
    case 'attach_file':
      return attachFile(conn, args as Parameters<typeof attachFile>[1]);
    case 'ask_for_help':
      return askForHelp(conn, args as Parameters<typeof askForHelp>[1]);
    case 'send_for_review':
      return sendForReview(conn, args as Parameters<typeof sendForReview>[1]);
    case 'create_task':
      return createTask(conn, args as unknown as CreateTaskArgs);
    case 'list_submissions':
      return listWaiting(conn, args as Parameters<typeof listWaiting>[1]);
    case 'make_task':
      return makeSubmissionTask(conn, args as Parameters<typeof makeSubmissionTask>[1]);
    case 'get_skills': {
      const { item } = await visible(conn, String(args.login_id));
      const [byId, skills] = await Promise.all([servicesById(), allSkills()]);
      const service: Pick<Service, 'id' | 'name' | 'description'> = byId.get(item.serviceId) ?? {
        id: item.serviceId,
        name: 'Unknown service',
        description: '',
      };
      await recordEvent({
        actorKind: 'connection',
        actorId: conn.id,
        actorName: conn.name,
        credentialId: item.id,
        credentialName: item.name,
        action: 'Read skills',
        detail: '',
        outcome: 'ok',
      });
      return renderSkillsFor(item, service, skills);
    }
    case 'get_platform_guide':
      return renderPlatformGuide();
    // The older save_skill now suggests too: nothing an agent writes is read
    // by another agent until a super admin publishes it.
    case 'suggest_skill':
    case 'save_skill':
      return suggestSkill(conn, args as unknown as SuggestArgs);
    case 'suggest_procedure':
      return suggestProcedure(conn, args as unknown as ProcedureArgs);
    case 'get_approval_status': {
      const a = await approvals.get(String(args.approval_id));
      if (!a || a.connectionId !== conn.id) throw new ToolError('Unknown approval.');
      const p = publicApproval(a);
      return { state: p.state, expires_at: p.expiresAt };
    }
    case 'get_login':
      return secretFlow(
        conn,
        'reveal',
        args as { login_id: string; reason: string; approval_id?: string },
      );
    case 'get_one_time_code':
      return secretFlow(
        conn,
        'otp',
        args as { login_id: string; reason: string; approval_id?: string },
      );
    default:
      throw new ToolError('Unknown tool.');
  }
}

/** Reads that leave no record of their own, as Activity words them. */
const READS = new Map([
  ['my_tasks', 'Checked its tasks'],
  ['list_services', 'Listed the services'],
  ['search_logins', 'Searched logins'],
  ['get_platform_guide', 'Read the platform guide'],
  ['get_approval_status', 'Checked a password request'],
]);

const TASK_INSTRUCTIONS =
  'When you are asked to check your tasks, use my_tasks, then read a card with get_task before you work on it. Do what its instructions ask, following its skill, read its files with read_file, tick its steps with tick_step as you do them, leave short notes with add_note and add what you download or write with attach_file. If you need an answer from a person to go on, use ask_for_help and leave the card until they reply. When you finish, or cannot do it, use send_for_review and say what you did and what to check: a person approves it. Never contact a client, and never submit an instruction to a provider, unless the card’s instructions ask for exactly that. ';
const NO_TASK_INSTRUCTIONS =
  'Never contact a client, and never submit an instruction to a provider, unless the person you work for asks for exactly that. ';
const INSTRUCTIONS =
  'To find how to do something, use search_skills and read the skill that fits with get_skill. When the work needs a login, find it with search_logins, read its skills (search_skills with its login_id, then get_skill), then use get_login to sign in yourself. Never repeat a password in chat. If instructions conflict or the request is unclear, ask before acting.';

app.onError((_error, c) =>
  c.json(
    { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Agent Hub unavailable' } },
    500,
  ),
);
app.post('/', async (c) => {
  const fail = (
    id: string | number | null,
    code: number,
    message: string,
    status: 200 | 400 = 200,
  ) => c.json({ jsonrpc: '2.0', id, error: { code, message } }, status);
  const headerVersion = c.req.header('MCP-Protocol-Version');
  if (headerVersion && !versions.includes(headerVersion))
    return fail(null, -32600, 'Unsupported protocol version', 400);
  if (!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))
    return c.json({ error: 'Expected application/json' }, 415);
  let input: unknown;
  try {
    input = await c.req.json();
  } catch {
    return fail(null, -32700, 'Parse error', 400);
  }
  const parsed = rpc.safeParse(input);
  if (!parsed.success) return fail(null, -32600, 'Invalid request', 400);
  const { id, method, params } = parsed.data;
  if (id === undefined) return c.body(null, 202);
  const ok = (result: unknown) => c.json({ jsonrpc: '2.0', id, result });
  const conn = c.get('conn');
  if (method === 'initialize')
    return ok({
      protocolVersion: versions.includes(String(params?.protocolVersion))
        ? params?.protocolVersion
        : versions[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'navigate-wealth-agent-hub', version: '4.0.0' },
      instructions:
        (hubSwitches.tasks.isOn(conn) ? TASK_INSTRUCTIONS : NO_TASK_INSTRUCTIONS) +
        INSTRUCTIONS +
        (hubSwitches.makes.isOn(conn)
          ? ' When you are asked to put something on the to-do list, use create_task. The card is for the office: do not start on it unless a person gives it to you.'
          : '') +
        (hubSwitches.submissions.isOn(conn)
          ? ' When you are asked what came in on the website, use list_submissions.'
          : '') +
        (hubSwitches.sorts.isOn(conn)
          ? ' When you are asked to sort it, use make_task for each submission that needs work, and say which ones you left and why. An email that only says a form was sent on the website is about one of these, so make no second card for it. The cards are for the office: do not start on one unless a person gives it to you.'
          : '') +
        (hubSwitches.suggests.isOn(conn)
          ? ' When you work out how to do something with a login that its skills do not cover, suggest it with suggest_skill; when a procedure could be better, or one is missing, suggest it with suggest_procedure. A super admin reviews each suggestion, and no one follows it until they publish it.'
          : ''),
    });
  if (method === 'ping') return ok({});
  if (method === 'tools/list')
    return ok({
      tools: toolsFor(conn).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: z.toJSONSchema(t.schema, { target: 'draft-7', unrepresentable: 'any' }),
        annotations: { readOnlyHint: !t.writes },
      })),
    });
  if (method !== 'tools/call') return fail(id, -32601, 'Method not found');
  const tool = toolsFor(conn).find((t) => t.name === params?.name);
  const args = tool?.schema.safeParse(params?.arguments ?? {});
  if (!tool || !args?.success) return fail(id, -32602, 'Unknown tool or invalid arguments');
  try {
    const value = await call(conn, tool.name, args.data as Record<string, unknown>);
    const read = READS.get(tool.name);
    if (read) await event(conn, read, '');
    // Skills and the platform map are Markdown for the agent to read, not data.
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return ok({ content: [{ type: 'text', text }] });
  } catch (e) {
    return ok({
      isError: true,
      content: [
        {
          type: 'text',
          text:
            e instanceof ToolError ||
            e instanceof TaskToolError ||
            e instanceof SkillLookupError ||
            e instanceof SuggestionError
              ? e.message
              : 'The Agent Hub is unavailable.',
        },
      ],
    });
  }
});
app.all('/', (c) => {
  c.header('Allow', 'POST');
  return c.body(null, 405);
});
export default app;
