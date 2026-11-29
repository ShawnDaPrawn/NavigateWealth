/**
 * RMCP configuration: the live version, the draft being edited, and every
 * version that was ever live.
 *
 * A report is always scored under a version, and FICA s42(2B) wants the
 * programme approved by the highest authority, so editing never touches the
 * live row. Changes go to a draft; approval swaps the draft in and archives
 * what it replaced.
 */

import {
  nextMinorVersion,
  validateRmcpConfig,
  type RmcpConfig,
} from '../../../shared/compliance/rmcp.ts';
import { defaultRmcpConfig } from '../../../shared/compliance/rmcpDefaults.ts';
import { APIError } from './error.middleware.ts';
import {
  complianceMeta,
  rmcpConfigs,
  type ComplianceMeta,
} from './repositories/compliance-repository.ts';
import { DEFAULT_FILE_CHECKS } from '../../../shared/compliance/registers.ts';

export interface Actor {
  id: string;
  name: string;
}

const now = () => new Date().toISOString();

export async function getMeta(): Promise<ComplianceMeta> {
  const stored = await complianceMeta.get('meta');
  return {
    reportSequence: stored?.reportSequence ?? {},
    fileChecks: stored?.fileChecks?.length ? stored.fileChecks : [...DEFAULT_FILE_CHECKS],
    obligationsSeeded: stored?.obligationsSeeded ?? false,
    listsSeeded: stored?.listsSeeded ?? false,
  };
}

export async function saveMeta(patch: Partial<ComplianceMeta>): Promise<ComplianceMeta> {
  const next = { ...(await getMeta()), ...patch };
  await complianceMeta.put('meta', next);
  return next;
}

export interface ConfigState {
  /** Null until the firm approves its first version. */
  live: RmcpConfig | null;
  draft: RmcpConfig | null;
}

/**
 * The current configuration. A firm that has never opened Compliance gets the
 * starting configuration as a draft: nothing is live until someone approves it.
 */
export async function getConfigState(): Promise<ConfigState> {
  const [live, draft] = await rmcpConfigs.getMany(['live', 'draft']);
  if (!live && !draft) {
    const seeded = { ...defaultRmcpConfig(), updatedAt: now() };
    await rmcpConfigs.put('draft', seeded);
    return { live: null, draft: seeded };
  }
  return { live, draft };
}

export async function requireLiveConfig(): Promise<RmcpConfig> {
  const { live } = await getConfigState();
  if (!live) {
    throw new APIError(
      'The RMCP has not been approved yet. Approve it under RMCP → Configuration first.',
      409,
      'RMCP_NOT_APPROVED',
    );
  }
  return live;
}

/** Save the working copy. It is not validated here: a half-edited draft must be saveable. */
export async function saveDraft(config: RmcpConfig): Promise<RmcpConfig> {
  const { live } = await getConfigState();
  const draft: RmcpConfig = {
    ...config,
    status: 'draft',
    version: live ? nextMinorVersion(live.version) : config.version || '1.0',
    approvedAt: '',
    approvedBy: '',
    updatedAt: now(),
  };
  await rmcpConfigs.put('draft', draft);
  return draft;
}

export async function discardDraft(): Promise<void> {
  const { live } = await getConfigState();
  if (!live) {
    throw new APIError('There is no approved version to go back to.', 409, 'NO_LIVE_VERSION');
  }
  await rmcpConfigs.remove('draft');
}

/** Make the draft the live version. Refuses a configuration that does not add up. */
export async function approveDraft(summary: string, actor: Actor): Promise<RmcpConfig> {
  const { live, draft } = await getConfigState();
  if (!draft) throw new APIError('There is no draft to approve.', 409, 'NO_DRAFT');
  const problems = validateRmcpConfig(draft);
  if (problems.length) {
    throw new APIError(`This version cannot be approved yet: ${problems[0]}`, 422, 'RMCP_INVALID');
  }
  const at = now();
  const approved: RmcpConfig = {
    ...draft,
    status: 'live',
    approvedAt: at,
    approvedBy: actor.name,
    changeSummary: summary,
    updatedAt: at,
  };
  if (live) await rmcpConfigs.put(`v:${live.version}`, { ...live, status: 'replaced' });
  await rmcpConfigs.put(`v:${approved.version}`, approved);
  await rmcpConfigs.put('live', approved);
  await rmcpConfigs.remove('draft');
  return approved;
}

export interface VersionSummary {
  version: string;
  status: RmcpConfig['status'];
  approvedAt: string;
  approvedBy: string;
  changeSummary: string;
}

export async function listVersions(): Promise<VersionSummary[]> {
  const rows = await rmcpConfigs.listWithKeys('RMCP version history', 'v:');
  return rows
    .map(({ value }) => ({
      version: value.version,
      status: value.status,
      approvedAt: value.approvedAt,
      approvedBy: value.approvedBy,
      changeSummary: value.changeSummary,
    }))
    .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
}

export async function getVersion(version: string): Promise<RmcpConfig | null> {
  return rmcpConfigs.get(`v:${version}`);
}
