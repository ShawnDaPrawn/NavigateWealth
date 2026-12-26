/**
 * Every tool on the Agent Hub: what it is for, and the switch that turns it on
 * for an agent. The MCP server offers an agent only what is on here
 * (`password-vault-mcp-tools.ts` holds each tool's arguments), and Agent Hub →
 * Tools shows the same list.
 */
import type { PasswordAccess, VaultConnection } from './password-manager.ts';

/** What a person sets for one agent under Agents → Change. */
export type AgentAccess = Pick<
  VaultConnection,
  'tasks' | 'makesTasks' | 'clients' | 'submissions' | 'passwords' | 'writesSkills'
>;
export type HubSwitch =
  'tasks' | 'makes' | 'clients' | 'submissions' | 'sorts' | 'suggests' | 'passwords';

export const hubSwitches: Record<
  HubSwitch,
  { label: string; isOn: (agent: AgentAccess) => boolean }
> = {
  // Agents connected before the switch existed have no value and keep their tasks.
  tasks: { label: 'Tasks', isOn: (agent) => agent.tasks !== 'off' },
  makes: { label: 'Making tasks', isOn: (agent) => agent.makesTasks === true },
  // It reads the client of a card it is working on, so it needs its tasks too.
  clients: {
    label: 'Clients',
    isOn: (agent) => agent.clients === 'task' && agent.tasks !== 'off',
  },
  submissions: {
    label: 'Reading',
    isOn: ({ submissions }) => submissions === 'read' || submissions === 'tasks',
  },
  sorts: { label: 'Making tasks', isOn: (agent) => agent.submissions === 'tasks' },
  suggests: { label: 'Suggesting', isOn: (agent) => agent.writesSkills === true },
  passwords: { label: 'Passwords and codes', isOn: (agent) => agent.passwords !== 'never' },
};

export const hubAreas = {
  tasks: 'Tasks',
  skills: 'Skills',
  submissions: 'Submissions',
  clients: 'Clients',
  logins: 'Logins',
  platform: 'Platform',
} as const;
export type HubArea = keyof typeof hubAreas;

export interface HubTool {
  name: string;
  area: HubArea;
  /** `asks`: it hands over a password or code, which a person may have to approve. */
  does: 'reads' | 'writes' | 'asks';
  about: string;
  /** No switch: every connected agent has it. */
  switch?: HubSwitch;
  /** An older name that still answers; the tool to use now. */
  older?: string;
}

export const hubTools: HubTool[] = [
  {
    name: 'my_tasks',
    area: 'tasks',
    does: 'reads',
    about: 'The cards given to this agent',
    switch: 'tasks',
  },
  {
    name: 'get_task',
    area: 'tasks',
    does: 'reads',
    about: 'The whole card: instructions, skill, checklist, notes and files',
    switch: 'tasks',
  },
  {
    name: 'read_file',
    area: 'tasks',
    does: 'reads',
    about: 'The text of a file on the card. ID, tax and bank numbers are taken out.',
    switch: 'tasks',
  },
  {
    name: 'tick_step',
    area: 'tasks',
    does: 'writes',
    about: 'Ticks a checklist step',
    switch: 'tasks',
  },
  {
    name: 'add_note',
    area: 'tasks',
    does: 'writes',
    about: 'Adds a note to the card',
    switch: 'tasks',
  },
  {
    name: 'attach_file',
    area: 'tasks',
    does: 'writes',
    about: 'Adds a file to the card',
    switch: 'tasks',
  },
  {
    name: 'ask_for_help',
    area: 'tasks',
    does: 'writes',
    about: 'Marks the card “needs help” and stops',
    switch: 'tasks',
  },
  {
    name: 'send_for_review',
    area: 'tasks',
    does: 'writes',
    about: 'Moves the card to Review for a person to check',
    switch: 'tasks',
  },
  {
    name: 'create_task',
    area: 'tasks',
    does: 'writes',
    about: 'Adds a new card, for example from an email. The same email never makes two.',
    switch: 'makes',
  },
  {
    name: 'list_submissions',
    area: 'submissions',
    does: 'reads',
    about:
      'What people sent on the website that has no task yet. Email addresses, phone numbers and ID, tax and bank numbers are taken out.',
    switch: 'submissions',
  },
  {
    name: 'make_task',
    area: 'submissions',
    does: 'writes',
    about: 'Makes the task for a submission, the same one “Make a task” makes. Never two.',
    switch: 'sorts',
  },
  {
    name: 'get_task_client',
    area: 'clients',
    does: 'reads',
    about:
      'The client linked to a card it is working on: contact details, policies and the names of their documents. ID, tax and bank numbers are taken out.',
    switch: 'clients',
  },
  {
    name: 'search_skills',
    area: 'skills',
    does: 'reads',
    about: 'Finds the skill for a job or a login',
  },
  { name: 'get_skill', area: 'skills', does: 'reads', about: 'The published steps' },
  {
    name: 'suggest_skill',
    area: 'skills',
    does: 'writes',
    about: 'Suggests a sign-in skill, for a super admin to publish',
    switch: 'suggests',
  },
  {
    name: 'suggest_procedure',
    area: 'skills',
    does: 'writes',
    about: 'Suggests a procedure, for a super admin to publish',
    switch: 'suggests',
  },
  {
    name: 'search_operating_manual',
    area: 'skills',
    does: 'reads',
    about: 'Finds procedures only',
    older: 'search_skills',
  },
  {
    name: 'get_skills',
    area: 'skills',
    does: 'reads',
    about: 'The sign-in skills for one login',
    older: 'get_skill',
  },
  {
    name: 'save_skill',
    area: 'skills',
    does: 'writes',
    about: 'Suggests a sign-in skill',
    switch: 'suggests',
    older: 'suggest_skill',
  },
  {
    name: 'list_services',
    area: 'logins',
    does: 'reads',
    about: 'The systems this agent may work in',
  },
  {
    name: 'search_logins',
    area: 'logins',
    does: 'reads',
    about: 'Finds a login, never its password',
  },
  {
    name: 'get_login',
    area: 'logins',
    does: 'asks',
    about: 'The username and password, if allowed or once you approve',
    switch: 'passwords',
  },
  {
    name: 'get_one_time_code',
    area: 'logins',
    does: 'asks',
    about: 'The current sign-in code, the same way',
    switch: 'passwords',
  },
  {
    name: 'get_approval_status',
    area: 'logins',
    does: 'reads',
    about: 'Whether you have approved yet',
  },
  {
    name: 'get_platform_guide',
    area: 'platform',
    does: 'reads',
    about: 'What each part of the admin panel is for, and its address',
  },
];

export const hasTool = (agent: AgentAccess, tool: HubTool) =>
  !tool.switch || hubSwitches[tool.switch].isOn(agent);

const PASSWORDS: Record<PasswordAccess, string> = {
  never: 'Passwords: never',
  ask: 'Passwords: ask me',
  allowed: 'Passwords: allowed',
};

/** What an agent can do, in a few words, for the agent list and Activity. */
export const accessLabels = (agent: AgentAccess) => [
  hubSwitches.tasks.isOn(agent) ? 'Tasks' : 'No tasks',
  ...(hubSwitches.makes.isOn(agent) ? ['Makes tasks'] : []),
  hubSwitches.clients.isOn(agent) ? 'Client on its task' : 'No clients',
  ...(hubSwitches.submissions.isOn(agent)
    ? ['Submissions: ' + (hubSwitches.sorts.isOn(agent) ? 'read and make tasks' : 'read')]
    : []),
  hubSwitches.suggests.isOn(agent) ? 'Skills: read and suggest' : 'Skills: read',
  PASSWORDS[agent.passwords],
];
