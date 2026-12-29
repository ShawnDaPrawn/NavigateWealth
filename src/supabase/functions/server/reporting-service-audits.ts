/**
 * Compliance and client-lifecycle audit exports, plus the custom-report and export stubs.
 * One slice of the reporting service — the ReportingService facade in
 * reporting-service.ts binds these as its methods.
 */
/**
 * Reporting Service
 * Fresh file moved to root to fix bundling issues
 */

import { createModuleLogger } from './stderr-logger.ts';
import type {
  CustomReportConfig,
  CustomReportResult,
  ExportConfig,
  ExportReportResult,
  ComplianceAuditRow,
  ClientLifecycleAuditRow,
} from './reporting-types.ts';

import {
  complianceProfiles,
  lifecycleRecords,
  readAuditSecurity,
} from './repositories/reporting-audits-repository.ts';

import { exportDay } from './reporting-days.ts';
import { accountStatusLabel } from '../../../shared/client-application/words.ts';

const log = createModuleLogger('reporting-service');

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

/**
 * Export POPIA/FAIS compliance audit data as flat rows for spreadsheet download:
 * what each client has agreed to (`clientConsents`), and whether their account
 * is open.
 */
export async function getComplianceAuditExport(): Promise<ComplianceAuditRow[]> {
  log.info('Generating POPIA/FAIS Compliance Audit spreadsheet export');

  // A failed status read cannot be treated as a book of active clients.
  // Finish the small flags map first and flatten each profile as it arrives.
  const flags = await readAuditSecurity();
  const rows: ComplianceAuditRow[] = [];
  for await (const { userId, client, consents } of complianceProfiles()) {
    const security = flags.get(userId);

    // Derive account status (two-layer guard per §12.3)
    const accountStatus =
      security?.deleted || client.accountStatus === 'closed'
        ? 'Closed'
        : security?.suspended || client.accountStatus === 'suspended'
          ? 'Suspended'
          : 'Active';

    const consentChecks = [
      { name: 'POPIA Consent', value: consents.popia },
      { name: 'FAIS Acknowledgement', value: consents.fais },
      { name: 'Electronic Communications', value: consents.electronic },
      { name: 'Marketing Consent', value: consents.marketing },
    ];
    const missing = consentChecks.filter((check) => !check.value).map((check) => check.name);

    rows.push({
      'User ID': userId,
      'Client Name': client.name,
      Email: client.email,
      'Account Status': accountStatus,
      'POPIA Consent': yesNo(consents.popia),
      'FAIS Acknowledged': yesNo(consents.fais),
      'Electronic Comms Consent': yesNo(consents.electronic),
      'Marketing Consent': yesNo(consents.marketing),
      'Compliance Score': `${consentChecks.length - missing.length}/${consentChecks.length}`,
      'Non-Compliant Items': missing.join('; ') || 'None',
      'Profile Created': exportDay(client.createdAt),
    });
  }
  return rows;
}

interface Finding {
  issue: string;
  severity: 'Critical' | 'High' | 'Medium' | 'None';
  details: string;
  action: string;
}

/**
 * What is wrong between what the profile says and what the sign-in account is.
 * The account is what counts at the door; lists and mailings read both
 * (§12.3). A client who never had a sign-in record has nothing set on it, and
 * that is the usual state: no record says neither closed nor suspended.
 */
function compareStatus(profile: string, account: 'Active' | 'Suspended' | 'Closed'): Finding {
  const says = accountStatusLabel(profile) || 'Not recorded';
  if (account !== 'Active' && says !== account) {
    return {
      issue: 'Status Mismatch',
      severity: account === 'Closed' ? 'Critical' : 'High',
      details: `The account is ${account.toLowerCase()}, but the profile says "${says}".`,
      action: 'Nothing to do: the weekly clean-up on Sunday night corrects the profile.',
    };
  }
  if (account === 'Active' && (says === 'Closed' || says === 'Suspended')) {
    return {
      issue: 'Status Mismatch',
      severity: says === 'Closed' ? 'High' : 'Medium',
      details: `The profile says "${says}", but the account is open: the client can sign in.`,
      action:
        'If this client should have no access, press "Suspend access" on the Security tab of their file.',
    };
  }
  return {
    issue: 'Consistent',
    severity: 'None',
    details: 'The profile and the sign-in account agree.',
    action: 'Nothing to do.',
  };
}

const ORPHANED: Finding = {
  issue: 'Orphaned Security',
  severity: 'Medium',
  details: 'There is a sign-in record, but no client and no colleague with this ID.',
  action:
    'Usually what is left of a deleted account. Have the ID checked by whoever looks after the system.',
};

/**
 * Export client lifecycle audit data as flat rows for spreadsheet download:
 * every client whose profile and sign-in account disagree about being closed
 * or suspended, above all those where they agree.
 */
export async function getClientLifecycleAuditExport(): Promise<ClientLifecycleAuditRow[]> {
  log.info('Generating Client Lifecycle Audit spreadsheet export');

  const rows: ClientLifecycleAuditRow[] = [];
  for await (const { userId, client, security } of lifecycleRecords()) {
    // The account is what the flags say (the authoritative source).
    const account = security?.deleted ? 'Closed' : security?.suspended ? 'Suspended' : 'Active';
    const found = client ? compareStatus(client.accountStatus, account) : ORPHANED;

    rows.push({
      'User ID': userId,
      'Client Name': client?.name ?? 'Unknown',
      Email: client?.email ?? '',
      'Profile Account Status': client
        ? accountStatusLabel(client.accountStatus) || 'Not recorded'
        : 'N/A',
      'Security Deleted': yesNo(security?.deleted === true),
      'Security Suspended': yesNo(security?.suspended === true),
      'Derived Status': account,
      'Issue Type': found.issue,
      Severity: found.severity,
      Details: found.details,
      'Recommended Action': found.action,
      'Profile Created': exportDay(client?.createdAt ?? ''),
    });
  }

  // Sort: Critical first, then High, Medium, None
  const severityOrder: Record<string, number> = { Critical: 0, High: 1, Medium: 2, None: 3 };
  rows.sort((a, b) => (severityOrder[a['Severity']] ?? 4) - (severityOrder[b['Severity']] ?? 4));

  return rows;
}

// ========================================================================
// CUSTOM REPORTS (placeholder)
// ========================================================================

/**
 * Generate custom report
 */
export async function generateCustomReport(
  config: CustomReportConfig,
): Promise<CustomReportResult> {
  log.info('Generating custom report', { config });

  // TODO: Implement custom report generator

  return {
    type: config.type,
    data: [],
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Export report
 */
export async function exportReport(config: ExportConfig): Promise<ExportReportResult> {
  log.info('Exporting report', { format: config.format });

  // TODO: Implement export to CSV, PDF, Excel

  return {
    format: config.format,
    url: null,
    message: 'Export functionality coming soon',
  };
}
