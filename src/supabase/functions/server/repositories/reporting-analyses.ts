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

function isAnalysis(record: Record<string, unknown> & { key: string }, domain: string) {
  if (/:(latest|list)$/.test(record.key)) return false;
  return !domain || !!(record.status || record.clientId || record.client_id);
}

/** Count the same saved analyses as the completion export without loading client details. */
export async function readDashboardAnalyses() {
  const counts = { total: 0, published: 0, draft: 0 };
  await Promise.all(
    sources.map(async ([prefix, domain]) => {
      for await (const record of exportRows(prefix, ['status', 'clientId', 'client_id'])) {
        if (!isAnalysis(record, domain)) continue;
        counts.total++;
        if (record.status === 'published') counts.published++;
        if (record.status === 'draft') counts.draft++;
      }
    }),
  );
  return counts;
}

export async function* analysisRows(): AsyncGenerator<KvReportFna & { reportId: string }> {
  for (const [prefix, domain] of sources) {
    for await (const record of exportRows(prefix, columns)) {
      if (!isAnalysis(record, domain)) continue;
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
