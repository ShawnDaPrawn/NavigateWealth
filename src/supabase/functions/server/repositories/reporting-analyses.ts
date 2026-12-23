import { exportRows } from './reporting-export-pages.ts';
import type { KvReportFna } from '../reporting-types.ts';

// Same namespaces as needs-analysis-repository. Include each saved analysis,
// irrespective of status, but never the redundant latest copy or the ID list.
const sources = [
  ['risk_planning_fna:', 'risk'],
  ['retirement_fna:', 'retirement'],
  ['medical-fna:client', 'medical'],
  ['investment-ina:client:', 'investment'],
  ['tax-planning-fna:client:', 'tax'],
  ['estate-planning-fna:client:', 'estate'],
  ['fna:', ''],
] as const;

const columns = [
  'id',
  'sessionId',
  'fnaId',
  'type',
  'fnaType',
  'status',
  'clientId',
  'client_id',
  'clientName',
  'client_name',
  'adviserName',
  'adviser_name',
  'adviserId',
  'createdAt',
  'created_at',
  'updatedAt',
  'updated_at',
  'publishedAt',
  'published_at',
];

export async function* analysisRows(): AsyncGenerator<KvReportFna & { reportId: string }> {
  for (const [prefix, domain] of sources) {
    for await (const record of exportRows(prefix, columns)) {
      if (/:(latest|list)$/.test(record.key)) continue;
      if (domain && !record.status && !record.clientId && !record.client_id) continue;
      const suffix = record.key.slice(prefix.length);
      const reportId = String(
        record.id || record.fnaId || record.sessionId || suffix.split(':').at(-1),
      );
      yield {
        ...record,
        reportId,
        type: domain || String(record.type || record.fnaType || 'unknown'),
      };
    }
  }
}
