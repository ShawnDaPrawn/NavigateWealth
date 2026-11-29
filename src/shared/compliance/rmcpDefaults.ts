/**
 * The starting RMCP configuration.
 *
 * A firm that has never opened Compliance gets this as an unapproved draft. It
 * follows the risk factors in FIC Guidance Note 7A (client, geography, products,
 * delivery channel, source of funds, behaviour) with industry-practice weights,
 * bands and review intervals. None of the numbers are prescribed by the Act:
 * the key individual reviews them, changes what does not fit the practice, and
 * approves the result before any report can be finalised under it.
 *
 * Imported by the SPA and by the Deno edge function: no aliases, no runtime
 * imports.
 */
import { COMPANY_FRAMEWORK, TRUST_FRAMEWORK } from './rmcpDefaultEntities.ts';
import { INDIVIDUAL_FRAMEWORK, STAFF_FRAMEWORK } from './rmcpDefaultPeople.ts';
import {
  RMCP_SCHEMA_VERSION,
  type BusinessRiskRow,
  type RmcpConfig,
  type RmcpFramework,
  type SubjectKind,
} from './rmcp.ts';

const FRAMEWORKS: Record<SubjectKind, RmcpFramework> = {
  individual: INDIVIDUAL_FRAMEWORK,
  staff: STAFF_FRAMEWORK,
  company: COMPANY_FRAMEWORK,
  trust: TRUST_FRAMEWORK,
};

const BUSINESS_RISK: BusinessRiskRow[] = [
  {
    id: 'b1',
    area: 'Clients',
    observation: '',
    inherent: 'low',
    controls:
      'Risk report before onboarding; screening against the uploaded lists at every report; everyone re-screened by the compliance officer after each list update',
    residual: 'low',
  },
  {
    id: 'b2',
    area: 'Products and services',
    observation: '',
    inherent: 'medium',
    controls:
      'Higher score for offshore and lump sums; source of funds confirmed with a document from a Medium rating up',
    residual: 'low',
  },
  {
    id: 'b3',
    area: 'How we deal with clients',
    observation: '',
    inherent: 'medium',
    controls: 'Photo on the identity document compared with the client; ID shown on camera',
    residual: 'low',
  },
  {
    id: 'b4',
    area: 'Geography',
    observation: '',
    inherent: 'low',
    controls:
      'Country risk questions; the compliance officer checks the FATF lists after each FATF plenary',
    residual: 'low',
  },
  {
    id: 'b5',
    area: 'Staff',
    observation: '',
    inherent: 'medium',
    controls: 'Screening before appointment and every 12 months',
    residual: 'low',
  },
  {
    id: 'b6',
    area: 'Suppliers and new technology',
    observation: '',
    inherent: 'medium',
    controls: 'Operator agreements; ID numbers never sent to AI; human decision on every result',
    residual: 'low',
  },
  {
    id: 'b7',
    area: 'Proliferation financing',
    observation: '',
    inherent: 'low',
    controls: 'Sanctions screening covers UN proliferation designations',
    residual: 'low',
  },
];

/** A fresh copy every time, so callers can edit it freely. */
export function defaultRmcpConfig(): RmcpConfig {
  return {
    schemaVersion: RMCP_SCHEMA_VERSION,
    version: '1.0',
    status: 'draft',
    approvedAt: '',
    approvedBy: '',
    changeSummary: 'Starting configuration. Review it and approve it before finalising reports.',
    updatedAt: '',
    frameworks: structuredClone(FRAMEWORKS),
    businessRisk: structuredClone(BUSINESS_RISK),
    settings: {
      complianceOfficer: '',
      deputy: '',
      approver: '',
      retentionYears: 5,
      trainingMonths: 12,
      staffScreeningMonths: 12,
      matchThreshold: 85,
      useDateOfBirth: true,
      listStaleDays: 90,
      advisersMayRaise: true,
    },
    automation: {
      draftLeadDays: 30,
      rescreenOnListChange: true,
      copyLastAnswers: true,
      createAdviserTask: true,
      escalateOverdueDays: 14,
      triggers: { identity: true, address: true, declarations: true, adviserFlag: true },
      blockApprovalWithoutReport: false,
    },
  };
}
