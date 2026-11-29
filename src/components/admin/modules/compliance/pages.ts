/**
 * Where you are inside Compliance, kept in the address bar so reload, Back and
 * a pasted link land on the same screen.
 *
 *   ?tab=            overview (default) | rmcp | registers | legal | forms
 *   ?oview=          today (default) | obligations | reviews
 *   ?rview=          reports (default) | people | config | lists | automation
 *   ?csec=           the open section of the RMCP configuration
 *   ?report=<id>     one risk report: the wizard while it is a draft, then the record
 *   ?subject=<kind>:<id>   one person's compliance record
 *   ?list=<id>       one screening list
 *   ?register=<id>   one register
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { SUBJECT_KINDS, type SubjectKind } from '../../../../shared/compliance';

export type Tab = 'overview' | 'rmcp' | 'registers' | 'legal' | 'forms';
export const TAB_IDS: readonly Tab[] = ['overview', 'rmcp', 'registers', 'legal', 'forms'];

export type OverviewView = 'today' | 'obligations' | 'reviews';
export const OVERVIEW_VIEWS: readonly OverviewView[] = ['today', 'obligations', 'reviews'];

export type RmcpView = 'reports' | 'people' | 'config' | 'lists' | 'automation';
export const RMCP_VIEWS: readonly RmcpView[] = [
  'reports',
  'people',
  'config',
  'lists',
  'automation',
];

/** Parameters that open a page of their own; cleared whenever another opens. */
const PAGE_PARAMS = ['report', 'subject', 'list', 'register'] as const;
/** Everything Compliance owns in the address, cleared when the tab changes. */
const VIEW_PARAMS = ['oview', 'rview', 'csec'] as const;

export interface SubjectRef {
  kind: SubjectKind;
  id: string;
}

function parseSubject(raw: string | null): SubjectRef | null {
  if (!raw) return null;
  const at = raw.indexOf(':');
  const kind = raw.slice(0, at) as SubjectKind;
  const id = raw.slice(at + 1);
  return at > 0 && id && SUBJECT_KINDS.includes(kind) ? { kind, id } : null;
}

/** A link to a screen inside Compliance, for anchors and other modules. */
export function complianceHref(target: {
  tab?: Tab;
  rview?: RmcpView;
  oview?: OverviewView;
  report?: string;
  subject?: SubjectRef;
  list?: string;
  register?: string;
}): string {
  const p = new URLSearchParams({ module: 'compliance' });
  if (target.tab && target.tab !== 'overview') p.set('tab', target.tab);
  if (target.rview && target.rview !== 'reports') p.set('rview', target.rview);
  if (target.oview && target.oview !== 'today') p.set('oview', target.oview);
  if (target.report) p.set('report', target.report);
  if (target.subject) p.set('subject', `${target.subject.kind}:${target.subject.id}`);
  if (target.list) p.set('list', target.list);
  if (target.register) p.set('register', target.register);
  return '/admin?' + p.toString();
}

export function useCompliancePages() {
  const [params, setParams] = useSearchParams();

  const go = useCallback(
    (
      next: Partial<Record<(typeof PAGE_PARAMS)[number] | (typeof VIEW_PARAMS)[number], string>>,
      tab?: Tab,
    ) =>
      setParams((current) => {
        const p = new URLSearchParams(current);
        for (const k of PAGE_PARAMS) p.delete(k);
        if (tab) {
          for (const k of VIEW_PARAMS) p.delete(k);
          if (tab === 'overview') p.delete('tab');
          else p.set('tab', tab);
        }
        for (const [k, v] of Object.entries(next)) {
          if (v) p.set(k, v);
          else p.delete(k);
        }
        return p;
      }),
    [setParams],
  );

  return {
    reportId: params.get('report'),
    subject: parseSubject(params.get('subject')),
    listId: params.get('list'),
    registerId: params.get('register'),
    /** Open a risk report: the wizard while it is a draft, the record after. */
    openReport: (id: string) => go({ report: id }, 'rmcp'),
    openSubject: (ref: SubjectRef) =>
      go({ subject: `${ref.kind}:${ref.id}`, rview: 'people' }, 'rmcp'),
    openList: (id: string) => go({ list: id, rview: 'lists' }, 'rmcp'),
    openRegister: (id: string) => go({ register: id }, 'registers'),
    openRmcp: (view: RmcpView, section?: string) =>
      go({ rview: view === 'reports' ? '' : view, csec: section ?? '' }, 'rmcp'),
    openOverview: (view: OverviewView = 'today') =>
      go({ oview: view === 'today' ? '' : view }, 'overview'),
    openTab: (tab: Tab) => go({}, tab),
    /** Close whichever page is open and return to the list behind it. */
    close: () =>
      setParams((current) => {
        const p = new URLSearchParams(current);
        // A link can name a record without its tab. Closing it returns to the
        // list that record belongs to, not to the Overview.
        if (!p.get('tab')) {
          if (p.has('register')) p.set('tab', 'registers');
          else if (p.has('report') || p.has('subject') || p.has('list')) p.set('tab', 'rmcp');
          if (p.has('subject') && !p.get('rview')) p.set('rview', 'people');
          if (p.has('list') && !p.get('rview')) p.set('rview', 'lists');
        }
        for (const k of PAGE_PARAMS) p.delete(k);
        return p;
      }),
  };
}

export type CompliancePages = ReturnType<typeof useCompliancePages>;
