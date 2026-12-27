/**
 * Vasco's tools — what it can look up while answering.
 *
 * Each tool is a small, read-only lookup with a description written for the
 * model. Which tools a conversation gets is decided per surface in
 * `vasco-surfaces.ts`; nothing here decides who may see what.
 *
 * Two rules every tool follows:
 *
 *   1. The person a tool reads about is fixed by the server when the tool is
 *      built, never by an argument, wherever the surface serves one person.
 *      The portal's record tool cannot be asked for somebody else's record
 *      because it has no parameter to ask with.
 *   2. Tools only read. Vasco tells people where in the platform to make a
 *      change; it does not make changes.
 */

import { MAX_TOOL_OUTPUT_CHARS, type VascoTool } from './vasco-engine.ts';
import { retrieveContext } from './vasco-rag-service.ts';
import { meetingsBetween } from '../../../shared/calendar/recurrence.ts';
import type { CalendarEvent } from './calendar-types.ts';
import {
  CLIENT_RECORD_SECTIONS,
  CLIENT_RECORD_SECTION_HELP,
  isClientRecordSection,
  loadClientRecord,
  type ClientRecordSection,
} from './vasco-client-record.ts';
import {
  getBookOpportunities,
  getClientOpportunities,
  loadBookDirectory,
  queryBook,
} from './book-insights-service.ts';
import { OPPORTUNITY_IDS, OPPORTUNITY_RULES } from './book-opportunities-core.ts';
import {
  BOOK_DIMENSIONS,
  BOOK_DIMENSION_LABELS,
  BOOK_MEASURE_LABELS,
  type BookDimension,
  type BookFilters,
  type BookScope,
} from './book-insights-core.ts';
import { listAllTasks } from './repositories/tasks-repository.ts';
import { PLATFORM_MODULES, platformModuleUrl } from '../../../shared/platform-guide.ts';

// ============================================================================
// SCHEMA HELPERS
// ============================================================================
//
// Strict function calling wants every property listed as required and no
// extras. An optional argument is therefore a required one that may be null.

type Schema = Record<string, unknown>;

function objectSchema(properties: Record<string, Schema>): Schema {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const nullableEnum = (values: readonly string[], description: string): Schema => ({
  type: ['string', 'null'],
  enum: [...values, null],
  description,
});

function stringArg(args: Record<string, unknown>, name: string): string {
  const value = args[name];
  return typeof value === 'string' ? value.trim() : '';
}

// ============================================================================
// KNOWLEDGE
// ============================================================================

/**
 * Search the firm's own material: published articles plus the knowledge
 * library entries this surface is allowed to read (see `agentScope`).
 */
export function knowledgeTool(agentId: string): VascoTool {
  return {
    name: 'search_knowledge',
    description:
      "Search Navigate Wealth's own material: its published articles and the knowledge library the team maintains (house views, product notes, planning guides, tax tables and linked official sources). Use it for any factual, technical or house-position question, and prefer what it returns over general knowledge. Search again with different words if the first result misses.",
    parameters: objectSchema({
      query: { type: 'string', description: 'What to look for, in plain words.' },
    }),
    status: 'Checking the Navigate Wealth library',
    label: 'Knowledge library and published articles',
    run: async (args) => {
      const query = stringArg(args, 'query');
      if (!query) return { passages: [], note: 'No search words were given.' };
      const passages = await retrieveContext(query, { agentId });
      if (passages.length === 0) {
        return {
          passages: [],
          note: 'Nothing in the library matches. Say so if the answer depends on it.',
        };
      }
      return {
        passages: passages.map((passage) => ({
          source: passage.articleTitle,
          kind: passage.sourceType === 'article' ? 'published article' : 'knowledge library',
          ...(passage.sourceType === 'article'
            ? { link: `/resources/article/${passage.articleSlug}` }
            : passage.sourceUrl
              ? { link: passage.sourceUrl }
              : {}),
          text: passage.text,
        })),
      };
    },
  };
}

/** Team only. The manual is read live so a withdrawn skill leaves search immediately. */
export function operatingManualTool(): VascoTool {
  return {
    name: 'search_operating_manual',
    description:
      'Find approved practice procedures in To-Do › Skills. Start here for how staff perform a task. Search by short title, provider or activity keywords. Never include client information, passwords or codes.',
    parameters: objectSchema({
      query: { type: 'string', description: 'Up to 120 characters, e.g. Allan Gray switch.' },
    }),
    status: 'Checking the operating manual',
    label: 'Operating manual',
    run: async (args) => {
      const query = stringArg(args, 'query');
      if (!query || query.length > 120) {
        return { procedures: [], note: 'Use 1 to 120 characters of search keywords.' };
      }
      const { searchManual } = await import('./repositories/operating-manual.ts');
      const rows = await searchManual(query, 'vasco');
      if (!rows.length) {
        return { procedures: [], note: 'No approved procedure matched. Try different keywords.' };
      }
      const procedures = rows.map((row) => ({
        title: row.title,
        version: row.version,
        category: row.category,
        whenToUse: row.whenToUse,
        requirements: row.requirements,
        steps: row.steps,
        stopWhen: row.stopWhen,
        completion: row.completion,
      }));
      // The engine cuts long outputs. Keep steps together with all their safeguards.
      if (JSON.stringify({ procedures }).length > MAX_TOOL_OUTPUT_CHARS) {
        const exact = procedures.filter((p) => p.title.toLowerCase() === query.toLowerCase());
        if (
          exact.length === 1 &&
          JSON.stringify({ procedures: exact }).length <= MAX_TOOL_OUTPUT_CHARS
        )
          return { procedures: exact };
        return {
          procedures: [],
          matches: procedures.map(({ title, version }) => ({ title, version })),
          note: 'Search for a single title. If still too long, direct staff to To-Do › Skills.',
        };
      }
      return { procedures };
    },
  };
}

// ============================================================================
// ONE CLIENT'S RECORD
// ============================================================================

const SECTION_GUIDE = CLIENT_RECORD_SECTIONS.map(
  (section) => `${section} (${CLIENT_RECORD_SECTION_HELP[section]})`,
).join('; ');

const sectionsSchema: Schema = {
  type: 'array',
  items: { type: 'string', enum: [...CLIENT_RECORD_SECTIONS] },
  description: `Which parts to read. Ask only for what the question needs. Sections: ${SECTION_GUIDE}.`,
};

function readSections(args: Record<string, unknown>): ClientRecordSection[] {
  const raw = Array.isArray(args.sections) ? args.sections : [];
  const sections = raw.filter(isClientRecordSection);
  return sections.length > 0 ? sections : ['profile', 'policies'];
}

/**
 * The record of the one client this conversation is about. `clientId` comes
 * from the session (the portal) or from an access check the route has already
 * made (the client-profile tab), never from the model. Both read the client's
 * view: a chat staff open from the profile is kept in the client's own history.
 */
export function ownRecordTool(clientId: string, subject: 'you' | 'client'): VascoTool {
  return {
    name: 'get_my_record',
    description:
      subject === 'you'
        ? "Read parts of the signed-in client's own record on the Navigate Wealth platform. This is the only source of their real figures: never state a policy, cover amount, value or premium without reading it here first."
        : "Read parts of this client's record on the Navigate Wealth platform. This is the only source of their real figures: never state a policy, cover amount, value or premium without reading it here first.",
    parameters: objectSchema({ sections: sectionsSchema }),
    status: subject === 'you' ? 'Reading your record' : "Reading the client's record",
    label: "This client's own record",
    run: (args) => loadClientRecord(clientId, readSections(args)),
  };
}

/** Find people on the book by name or email. Team surface only. */
export function findClientsTool(): VascoTool {
  return {
    name: 'find_clients',
    description:
      'Find clients and applicants by name or email. Returns each match with the clientId that get_client_record needs. Use it whenever someone is mentioned by name.',
    parameters: objectSchema({
      query: { type: 'string', description: 'A name, part of a name, or an email address.' },
    }),
    status: 'Finding the client',
    label: 'Client search',
    run: async (args) => {
      const query = stringArg(args, 'query').toLowerCase();
      if (query.length < 2)
        return { matches: [], note: 'Give at least two characters to search for.' };
      const words = query.split(/\s+/).filter(Boolean);
      const directory = await loadBookDirectory();
      const matches = directory
        .filter((person) => {
          const haystack = `${person.name} ${person.email}`.toLowerCase();
          return words.every((word) => haystack.includes(word));
        })
        .slice(0, 10)
        .map((person) => ({
          clientId: person.id,
          name: person.name || '(no name on file)',
          email: person.email,
          relationship: person.relationship,
        }));
      return matches.length > 0
        ? { matches }
        : {
            matches: [],
            note: 'Nobody on the book matches. Check the spelling with the person asking.',
          };
    },
  };
}

/** Read any client's record. Team surface only: the route admits platform admins. */
export function clientRecordTool(): VascoTool {
  return {
    name: 'get_client_record',
    description:
      "Read parts of one client's record. Needs the clientId from find_clients (or the one given in the brief when a client is pinned). This is the only source of a client's real figures.",
    parameters: objectSchema({
      clientId: { type: 'string', description: 'The clientId returned by find_clients.' },
      sections: sectionsSchema,
    }),
    status: "Reading the client's record",
    label: 'Any client record',
    run: async (args) => {
      const clientId = stringArg(args, 'clientId');
      if (!clientId) return { error: 'A clientId is required. Use find_clients first.' };
      const known = (await loadBookDirectory()).some((person) => person.id === clientId);
      if (!known)
        return { error: 'No client has that clientId. Use find_clients to get the right one.' };
      return loadClientRecord(clientId, readSections(args), 'staff');
    },
  };
}

// ============================================================================
// THE BOOK
// ============================================================================

const SCOPES = ['all', 'clients', 'applicants'] as const;

function readFilters(args: Record<string, unknown>): BookFilters {
  const raw = Array.isArray(args.filters) ? args.filters : [];
  const filters: BookFilters = {};
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { dimension, value } = entry as { dimension?: unknown; value?: unknown };
    if (typeof dimension !== 'string' || typeof value !== 'string' || !value.trim()) continue;
    if (!(BOOK_DIMENSIONS as readonly string[]).includes(dimension)) continue;
    filters[dimension as BookDimension] = value.trim();
  }
  return filters;
}

/** Totals for the book, or any slice of it, optionally broken down. */
export function bookStatsTool(): VascoTool {
  const measures = Object.values(BOOK_MEASURE_LABELS).join(', ');
  const dimensions = BOOK_DIMENSIONS.map(
    (dimension) => `${dimension} (${BOOK_DIMENSION_LABELS[dimension]})`,
  ).join(', ');
  return {
    name: 'get_book_stats',
    description: `Figures for the whole practice or a slice of it — the same calculation as Reporting › Book insights. Returns head count, policy count and these totals: ${measures}. Break the answer down with groupBy, and narrow it with filters. Dimensions: ${dimensions}. To learn the values a dimension takes, group by it first, then filter with one of the labels returned.`,
    parameters: objectSchema({
      scope: nullableEnum(
        SCOPES,
        'Who to count: "clients" (approved), "applicants" (not yet approved) or "all". Null means all.',
      ),
      groupBy: nullableEnum(
        BOOK_DIMENSIONS,
        'Break the totals down by this dimension, or null for totals only.',
      ),
      filters: {
        type: 'array',
        description: 'Keep only people matching every filter. Empty for no filter.',
        items: objectSchema({
          dimension: { type: 'string', enum: [...BOOK_DIMENSIONS] },
          value: {
            type: 'string',
            description: 'A label exactly as a breakdown returns it, e.g. "35–44".',
          },
        }),
      },
    }),
    status: 'Working out the book figures',
    label: 'Book insights (assets, cover and demographics)',
    run: (args) => {
      const scope = (SCOPES as readonly string[]).includes(String(args.scope))
        ? (args.scope as BookScope)
        : 'all';
      const groupBy = (BOOK_DIMENSIONS as readonly string[]).includes(String(args.groupBy))
        ? (args.groupBy as BookDimension)
        : null;
      return queryBook({ scope, groupBy, filters: readFilters(args) });
    },
  };
}

/** How many people a list carries: a summary of every screen, or one in depth. */
const OPPORTUNITY_SUMMARY_PEOPLE = 5;
const OPPORTUNITY_DETAIL_PEOPLE = 40;

/**
 * Where the next piece of work is: the clients whose record gives an adviser
 * a reason to call. The screens are the same ones Reporting › Opportunities
 * shows.
 */
export function opportunitiesTool(): VascoTool {
  const screens = OPPORTUNITY_RULES.map((rule) => `${rule.id} (${rule.title})`).join('; ');
  return {
    name: 'find_opportunities',
    description: `The conversations worth having across the book: clients, by name, whose record gives an adviser a reason to call, and applicants still waiting. Use it for "who should I call", "where is the growth", "who is under-insured", "who is close to retirement", and before a client review. Screens: ${screens}. With no arguments it returns every screen with its head count, any rand size and the first few people. Pass opportunity for the full list behind one screen, adviser to keep one adviser's people, or clientId for what to raise with one client. These are screens over captured data, not needs analyses.`,
    parameters: objectSchema({
      opportunity: nullableEnum(
        OPPORTUNITY_IDS,
        'One screen to list in full, or null for a summary of all of them.',
      ),
      adviser: {
        type: ['string', 'null'],
        description:
          'Keep only this adviser\'s people: the adviser\'s full name as the book lists it. For "my clients", pass the name of the person asking. If that flags nobody, no clients are assigned to them: say so and offer the whole book. Null for everyone.',
      },
      clientId: {
        type: ['string', 'null'],
        description:
          'A clientId from find_clients, to get what this one client’s record gives an adviser to raise. Null otherwise.',
      },
    }),
    status: 'Looking for conversations worth having',
    label: 'Opportunities (who is worth a call, and why)',
    run: async (args) => {
      const clientId = stringArg(args, 'clientId');
      if (clientId) {
        const client = await getClientOpportunities(clientId);
        return client
          ? {
              ...client,
              note:
                client.raise.length === 0
                  ? 'None of the screens flag this client. Read their record for anything a screen would miss.'
                  : 'Screens over captured data: reasons to ask, not conclusions.',
            }
          : { error: 'That client is not on the book. Find them by name first.' };
      }

      const wanted = (OPPORTUNITY_IDS as readonly string[]).includes(String(args.opportunity))
        ? String(args.opportunity)
        : null;
      const answer = await getBookOpportunities({ adviser: stringArg(args, 'adviser') || null });
      const shown = wanted
        ? answer.opportunities.filter((opportunity) => opportunity.id === wanted)
        : answer.opportunities.filter((opportunity) => opportunity.people > 0);
      const perList = wanted ? OPPORTUNITY_DETAIL_PEOPLE : OPPORTUNITY_SUMMARY_PEOPLE;

      return {
        adviser: answer.adviser,
        opportunities: shown.map((opportunity) => ({
          ...opportunity,
          clients: opportunity.clients.slice(0, perList),
          notListed: Math.max(opportunity.people - perList, 0),
        })),
        nothingFlagged: shown.every((opportunity) => opportunity.people === 0),
        whereToSeeThemAll: 'Reporting › Opportunities',
        note: answer.note,
      };
    },
  };
}

// ============================================================================
// TASKS
// ============================================================================

/** Who is asking. Team tools answer "my tasks" and "my calendar" from this. */
export interface VascoStaffMember {
  id: string;
  name: string;
  role: string;
}

const TASK_STATUSES = [
  'open',
  'new',
  'in_progress',
  'waiting_client',
  'waiting_provider',
  'blocked',
  'awaiting_approval',
  'completed',
] as const;
const TASK_DUE = ['follow_up_due', 'overdue', 'today', 'next_7_days', 'any'] as const;

interface TaskRow {
  id?: string;
  title?: unknown;
  description?: unknown;
  status?: string;
  priority?: unknown;
  due_date?: string | null;
  assignee_id?: unknown;
  collaborator_ids?: unknown;
  reviewer_id?: unknown;
  follow_up_date?: string | null;
  assigneeId?: unknown;
  assignee_initials?: unknown;
  assigneeInitials?: unknown;
  is_template?: unknown;
  isTemplate?: unknown;
  category?: unknown;
  completed_at?: unknown;
}

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function dayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  // Due dates are calendar days; read them in South African time (UTC+2).
  return Number.isFinite(time)
    ? new Date(time + 2 * 60 * 60 * 1000).toISOString().slice(0, 10)
    : null;
}

/** Tasks on the team's to-do list, filtered. */
export function tasksTool(staff: VascoStaffMember, now: () => Date = () => new Date()): VascoTool {
  return {
    name: 'list_tasks',
    description:
      'Read the team to-do list (the To-Do module). Filter by whose tasks, status and due date. Returns up to 40 tasks, most urgent first, with the total that matched.',
    parameters: objectSchema({
      assignee: nullableEnum(
        ['me', 'anyone'],
        '"me" for tasks owned, reviewed or collaborated on by the person asking, "anyone" for the whole team. Null means me.',
      ),
      status: nullableEnum(
        TASK_STATUSES,
        '"open" includes waiting, blocked and approval requests. Null means open.',
      ),
      due: nullableEnum(
        TASK_DUE,
        'Use follow_up_due for follow-ups today or earlier, other filters for original deadlines. Null means any.',
      ),
    }),
    status: 'Reading the to-do list',
    label: 'To-do list',
    run: async (args) => {
      const assignee = args.assignee === 'anyone' ? 'anyone' : 'me';
      const status = (TASK_STATUSES as readonly string[]).includes(String(args.status))
        ? String(args.status)
        : 'open';
      const due = (TASK_DUE as readonly string[]).includes(String(args.due))
        ? String(args.due)
        : 'any';

      const today = dayOf(now().toISOString())!;
      const weekAhead = dayOf(new Date(now().getTime() + 7 * 24 * 60 * 60 * 1000).toISOString())!;

      const rows = (await listAllTasks('Vasco reads the to-do list')) as TaskRow[];
      const matched = rows.filter((task) => {
        if (task.is_template || task.isTemplate) return false;
        if (task.status === 'archived') return false;
        if (status === 'open' ? task.status === 'completed' : task.status !== status) return false;
        if (
          assignee === 'me' &&
          (task.assignee_id ?? task.assigneeId) !== staff.id &&
          task.reviewer_id !== staff.id &&
          !(Array.isArray(task.collaborator_ids) && task.collaborator_ids.includes(staff.id))
        )
          return false;
        if (due === 'follow_up_due')
          return (
            !!task.follow_up_date && task.follow_up_date <= today && task.status !== 'completed'
          );
        const day = dayOf(task.due_date);
        if (due === 'overdue') return !!day && day < today && task.status !== 'completed';
        if (due === 'today') return day === today;
        if (due === 'next_7_days') return !!day && day >= today && day <= weekAhead;
        return true;
      });

      matched.sort((a, b) => {
        if (
          due === 'follow_up_due' &&
          a.follow_up_date &&
          b.follow_up_date &&
          a.follow_up_date !== b.follow_up_date
        )
          return a.follow_up_date.localeCompare(b.follow_up_date);
        const dayA = dayOf(a.due_date) ?? '9999-12-31';
        const dayB = dayOf(b.due_date) ?? '9999-12-31';
        if (dayA !== dayB) return dayA.localeCompare(dayB);
        return (PRIORITY_RANK[String(a.priority)] ?? 4) - (PRIORITY_RANK[String(b.priority)] ?? 4);
      });

      return {
        today,
        whose: assignee === 'me' ? staff.name || 'the person asking' : 'the whole team',
        matched: matched.length,
        tasks: matched.slice(0, 40).map((task) => {
          const day = dayOf(task.due_date);
          return {
            title: typeof task.title === 'string' ? task.title : '(untitled)',
            status: task.status,
            priority: task.priority ?? undefined,
            due: day ?? undefined,
            followUp: task.follow_up_date ?? undefined,
            ...(task.reviewer_id === staff.id &&
              task.status === 'awaiting_approval' && { needsYourApproval: true }),
            ...(day && day < today && task.status !== 'completed' ? { overdue: true } : {}),
            assignee: task.assignee_initials ?? task.assigneeInitials ?? undefined,
            category: task.category ?? undefined,
          };
        }),
      };
    },
  };
}

// ============================================================================
// CALENDAR
// ============================================================================

export interface CalendarReader {
  /** A series comes back as its first meeting, which can be long before `start`. */
  getEvents: (
    userId: string,
    filters: { start: Date; end: Date },
  ) => Promise<
    Array<Record<string, unknown> & Pick<CalendarEvent, 'start_at' | 'end_at' | 'recurrence_rule'>>
  >;
  getReminders: (userId: string) => Promise<Array<Record<string, unknown>>>;
}

/** The asker's calendar events and reminders over the coming days. */
export function calendarTool(
  staff: VascoStaffMember,
  calendar: () => Promise<CalendarReader>,
  now: () => Date = () => new Date(),
): VascoTool {
  return {
    name: 'list_calendar',
    description:
      'Read the calendar of the person asking: their meetings and events, and their open reminders, from today for a number of days. Use it for questions about today, this week, what is coming up, or when a meeting is.',
    parameters: objectSchema({
      days: {
        type: ['integer', 'null'],
        description: 'How many days ahead to read, 1 to 60. Null means 7.',
      },
    }),
    status: 'Reading your calendar',
    label: 'Calendar and reminders',
    run: async (args) => {
      const requested = Number(args.days);
      const days =
        Number.isFinite(requested) && requested > 0 ? Math.min(60, Math.round(requested)) : 7;
      // From the start of today in South Africa (UTC+2), so a meeting this
      // morning still shows.
      const start = new Date(`${dayOf(now().toISOString())}T00:00:00+02:00`);
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);

      const reader = await calendar();
      const [events, reminders] = await Promise.all([
        reader.getEvents(staff.id, { start, end }),
        reader.getReminders(staff.id).catch(() => null),
      ]);

      const upcoming = events
        .filter((event) => event.status !== 'cancelled')
        .flatMap((event) => meetingsBetween(event, start, end))
        .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))
        .slice(0, 40)
        .map((event) => ({
          title: event.title,
          type: event.event_type ?? undefined,
          starts: event.start_at,
          ends: event.end_at ?? undefined,
          where: event.location ?? event.location_type ?? undefined,
          status: event.status ?? undefined,
          client: (event.client as { full_name?: string } | undefined)?.full_name,
        }));

      const open = reminders
        ?.filter((reminder) => reminder.status !== 'completed' && reminder.status !== 'dismissed')
        .filter((reminder) => {
          const due = new Date(String(reminder.due_at)).getTime();
          return !Number.isFinite(due) || due <= end.getTime();
        })
        .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))
        .slice(0, 25)
        .map((reminder) => ({
          title: reminder.title,
          due: reminder.due_at,
          priority: reminder.priority ?? undefined,
          ...(new Date(String(reminder.due_at)).getTime() < now().getTime()
            ? { overdue: true }
            : {}),
        }));

      return {
        from: start.toISOString(),
        to: end.toISOString(),
        note: 'Times are stored in UTC; South Africa is UTC+2. Give times in South African time.',
        events: upcoming,
        reminders: open ?? { error: 'Reminders could not be loaded just now.' },
      };
    },
  };
}

// ============================================================================
// THE PRACTICE AT A GLANCE
// ============================================================================

export interface PracticeOverviewSources {
  dashboard: () => Promise<unknown>;
  newLeads: () => Promise<Array<Record<string, unknown>>>;
}

/** Headline operating figures: clients, applications, tasks, website leads. */
export function practiceOverviewTool(sources: PracticeOverviewSources): VascoTool {
  return {
    name: 'get_practice_overview',
    description:
      'The practice at a glance, as the Dashboard shows it: client and application counts with recent movement, pending applications, needs analyses, task counts, recent activity, plus website visitors who asked Vasco for a call back and have not been contacted yet. Use it for "how are we doing", "what needs attention" and morning-briefing questions.',
    parameters: objectSchema({}),
    status: 'Reading the practice dashboard',
    label: 'Practice dashboard and website leads',
    run: async () => {
      const [dashboard, leads] = await Promise.all([
        sources.dashboard().catch(() => null),
        sources.newLeads().catch(() => null),
      ]);
      return {
        dashboard: dashboard ?? { error: 'The dashboard figures could not be loaded just now.' },
        websiteLeadsAwaitingContact: leads
          ? {
              count: leads.length,
              latest: leads.slice(0, 10).map((lead) => ({
                name: lead.name,
                topic: lead.topic ?? lead.reason ?? undefined,
                received: lead.createdAt,
              })),
            }
          : { error: 'Website leads could not be loaded just now.' },
      };
    },
  };
}

// ============================================================================
// THE PLATFORM ITSELF
// ============================================================================

/** Where things live in the admin panel, so Vasco can point at the right module. */
export function platformGuideTool(): VascoTool {
  return {
    name: 'get_platform_guide',
    description:
      'The map of the Navigate Wealth admin panel: every module, what it is for, and its address. Use it for "where do I…" and "how do I…" questions about the platform, and to tell someone where to make a change Vasco cannot make itself.',
    parameters: objectSchema({}),
    status: 'Checking the platform map',
    label: 'Platform map (every admin module)',
    run: () =>
      Promise.resolve({
        modules: PLATFORM_MODULES.map((module) => ({
          name: module.name,
          purpose: module.purpose,
          address: platformModuleUrl(module.id),
        })),
      }),
  };
}
