/**
 * The Navigate Wealth platform map: what an outside AI agent reads to find its
 * way around the admin panel. It is the built-in skill of the Navigate Wealth
 * service in the password manager, returned with every Navigate Wealth login
 * and by the MCP tool `get_platform_guide`.
 *
 * Keep one entry per admin module a person could ask an agent to work in, in
 * the order the sidebar shows them. The `id` is the `?module=` value, so the
 * address works as a deep link. `platformGuide.test.ts` keeps the ids and names in
 * step with the sidebar.
 */
import { NAVIGATE_WEALTH_ADMIN_URL } from './password-manager.ts';

export interface PlatformModule {
  id: string;
  name: string;
  purpose: string;
}

export const PLATFORM_MODULES: PlatformModule[] = [
  {
    id: 'dashboard',
    name: 'Dashboard',
    purpose: 'The day at a glance: what needs attention across the practice.',
  },
  {
    id: 'tasks',
    name: 'To-Do',
    purpose:
      'Create, assign and follow up tasks. A task can follow a procedure from the operating manual: open the task and choose a skill.',
  },
  {
    id: 'applications',
    name: 'Applications',
    purpose: 'New client sign-up applications waiting to be reviewed and approved.',
  },
  {
    id: 'submissions',
    name: 'Submissions',
    purpose: 'Requests and forms clients have sent in, such as quotes and contact requests.',
  },
  { id: 'calendar', name: 'Calendar', purpose: 'Meetings, consultations and reminders.' },
  { id: 'notes', name: 'Notes', purpose: 'Personal and shared notes.' },
  {
    id: 'clients',
    name: 'Client Management',
    purpose:
      'Every client’s profile: personal details, policies and products, documents, communication history and planning.',
  },
  {
    id: 'communication',
    name: 'Communication',
    purpose: 'Email clients one at a time or in bulk, and see what was sent.',
  },
  { id: 'esign', name: 'E-Signature', purpose: 'Send documents for signature and track them.' },
  {
    id: 'advice-engine',
    name: 'Advice Engine',
    purpose: 'Ask Vasco about a client, and write Records of Advice for clients to sign.',
  },
  {
    id: 'product-management',
    name: 'Product Management',
    purpose: 'The product providers and products the firm works with.',
  },
  {
    id: 'resources',
    name: 'Resources',
    purpose:
      'Tools staff use: document tools, calculators, the data keys that fill documents, and the corporate identity (logos, colours, email signatures). Forms and legal documents are in Compliance.',
  },
  {
    id: 'publications',
    name: 'Publications',
    purpose: 'Articles for the website: write, review and publish.',
  },
  { id: 'newsletter', name: 'Newsletters', purpose: 'Monthly newsletter issues and subscribers.' },
  {
    id: 'marketing',
    name: 'Social & Marketing',
    purpose: 'Social media posts and marketing campaigns.',
  },
  {
    id: 'personnel',
    name: 'Personnel',
    purpose: 'Staff profiles, roles and what each person may access.',
  },
  {
    id: 'compliance',
    name: 'Compliance',
    purpose:
      'How the practice shows it follows FICA, FAIS and POPIA. Five tabs: Overview (what needs attention today, recurring obligations to each regulator, adviser file reviews); RMCP (risk reports and risk ratings for clients, staff, companies and trusts, the people they cover, the programme’s configuration, the screening lists people are checked against, and automatic reviews; companies and trusts are added here, under People, with the people who own or control them: they are Compliance records only, not clients in Client Management, and nothing is checked against CIPC or the Master’s Office); Registers (every register the practice keeps, such as complaints, conflicts of interest, gifts and breaches, each downloadable as Excel); Legal (the firm’s legal documents, with drafts, published versions and history); Forms (every form and letter the practice uses, built here or uploaded as a provider’s PDF: open one at ?module=compliance&tab=forms&form=<id> to fill it with a client’s details or answers typed there and download it, link an uploaded PDF’s boxes to the client record at &link=<id>, tick several forms, built or uploaded, to fill them for one client and download them as one PDF or keep them as a pack (Save as a pack; a pack opens at &pack=<id> under its name, and Edit pack renames it or changes its forms), edit one in the builder at &build=<id>, which only builds, and upload a PDF with Upload a form; Letterhead opens the firm’s letterhead, blank, at &letterhead=everyday or &letterhead=legal, to download as a PDF or a Word file, and Compose letter there writes a letter on it). A person’s risk rating and reports open at ?module=compliance&tab=rmcp&rview=people&subject=individual:<client id> (or staff:<personnel id>, company:<entity id>, trust:<entity id>).',
  },
  { id: 'reporting', name: 'Reporting', purpose: 'Practice reports and figures.' },
  { id: 'issues', name: 'Issue Manager', purpose: 'Problems reported in the platform.' },
  {
    id: 'ai-management',
    name: 'AI Management',
    purpose: 'Vasco, the website assistant: what it knows and how it answers.',
  },
];

export const platformModuleUrl = (id: string) => NAVIGATE_WEALTH_ADMIN_URL + '?module=' + id;

/** The platform map as an agent reads it. */
export function renderPlatformGuide(): string {
  return [
    '# Navigate Wealth platform map',
    '',
    'Navigate Wealth is the firm’s own platform. Sign in at ' +
      NAVIGATE_WEALTH_ADMIN_URL +
      ' with a Navigate Wealth login from this password manager. Everything staff do lives in the admin panel, one module per area of work. Open a module directly with its address below.',
    '',
    ...PLATFORM_MODULES.map(
      (m) => '- **' + m.name + '** — ' + m.purpose + ' ' + platformModuleUrl(m.id),
    ),
    '',
    'Work the way a careful staff member would: read before you change, change one record at a time, and stop and ask the person you are working for when something does not match what you expected.',
  ].join('\n');
}
