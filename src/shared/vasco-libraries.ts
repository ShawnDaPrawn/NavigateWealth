/**
 * Vasco's three surfaces and the three knowledge libraries that feed them.
 *
 * Shared by the server (which decides what a surface may read) and the admin
 * panel (which lets a person choose where a piece of material goes), so the
 * two cannot describe the arrangement differently.
 *
 *   General    everyone: the website, the client portal and the team.
 *   Advanced   signed-in clients and the team. Planning detail that is too
 *              specific, or too easily misread, for an anonymous visitor.
 *   Team only  staff. Handbooks, house rules and internal process.
 *
 * A library is not a new field. It is a reading of the `agentScope` every
 * knowledge entry already has, so material uploaded before this file existed
 * falls into a library without being touched.
 */

export const VASCO_SURFACE_IDS = {
  public: 'vasco-public',
  portal: 'vasco-authenticated',
  team: 'advice-engine',
} as const;

export type VascoLibrary = 'general' | 'advanced' | 'team';

export const VASCO_LIBRARIES: ReadonlyArray<{
  id: VascoLibrary;
  name: string;
  audience: string;
  description: string;
}> = [
  {
    id: 'general',
    name: 'General',
    audience: 'Website, client portal and team',
    description:
      'What anyone may be told: who Navigate Wealth is, how the services work, and plain explanations of financial planning topics.',
  },
  {
    id: 'advanced',
    name: 'Advanced',
    audience: 'Client portal and team',
    description:
      'Deeper planning material for signed-in clients: strategies, worked examples, product detail and house views.',
  },
  {
    id: 'team',
    name: 'Team only',
    audience: 'Team',
    description:
      'Internal material: handbooks, process notes and adviser reference that no client should be quoted.',
  },
];

/** The `agentScope` an entry is saved with to put it in a library. */
export function scopeOfLibrary(library: VascoLibrary): 'all' | string[] {
  if (library === 'general') return 'all';
  if (library === 'advanced') return [VASCO_SURFACE_IDS.portal, VASCO_SURFACE_IDS.team];
  return [VASCO_SURFACE_IDS.team];
}

/**
 * The library an entry's scope puts it in: the widest audience that can read
 * it. Anything the website can see is General; otherwise anything a client
 * can see is Advanced; what is left is Team only.
 */
export function libraryOfScope(scope: 'all' | readonly string[] | undefined | null): VascoLibrary {
  if (!scope || scope === 'all') return 'general';
  if (scope.includes(VASCO_SURFACE_IDS.public)) return 'general';
  if (scope.includes(VASCO_SURFACE_IDS.portal)) return 'advanced';
  return 'team';
}

/**
 * Where the house instructions for the portal and the team start, before
 * anyone edits them in AI Management. House instructions are tone and house
 * rules only: what Vasco is, what it may read and the lines it does not cross
 * are fixed in the engine's own brief and are not editable.
 *
 * The website has no entry here: its house instructions were written by the
 * practice and are kept as they are.
 */
export const VASCO_HOUSE_SEED: { portal: string; team: string } = {
  portal: `Tone: warm, clear and encouraging, like a knowledgeable friend. Plain language first, the technical term second.

Keep answers focused: lead with the answer, then the reasoning, then one sensible next step.

When an answer touches a decision about a product, close with one short line reminding the client that this is information to help them prepare and that their Navigate Wealth adviser will confirm what is right for them.
`,
  team: `Tone: a sharp colleague. Brief, specific and practical.

Lead with the answer or the number. Add the reasoning only where it changes what the person would do.

When you spot something worth acting on while answering (an overdue task, a client with a clear gap, a lead nobody has called), mention it in one line at the end.
`,
};
