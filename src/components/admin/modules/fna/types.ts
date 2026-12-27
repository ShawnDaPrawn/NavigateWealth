/**
 * Types of the shared needs-analysis module
 * (every analysis: risk, medical, retirement, investment, estate and tax)
 */

import type React from 'react';

export type FNAStatus = 'draft' | 'published' | 'archived';

// ==================== FNA REGISTRY CONTRACT ====================

/**
 * The shape of one entry in the FNA registry.
 *
 * The shared FNA components consume this — FNACard renders `Wizard` and
 * `ResultsView`, useFNAManagement calls the API functions — so the contract
 * belongs to this module and the registry that populates it (the FNA_CONFIGS
 * table in profile-sections) conforms to it. Keeping the type here also keeps
 * this module from importing anything outside itself.
 */
export interface FNAConfig {
  type: 'risk' | 'medical' | 'retirement' | 'investment' | 'estate' | 'tax';
  name: string;
  /** Every FNA wizard takes the same props — see FNAWizardProps. */
  Wizard: React.ComponentType<FNAWizardProps>;
  // ResultsView is rendered with dynamically-spread props, so each module's
  // specific prop type is intentionally erased here.
  ResultsView: React.ComponentType<any>;
  // API functions — each goes through the module's own API, which owns its
  // routes. Nothing builds an FNA URL by hand (a hand-written URL map sent the
  // Investment and Estate lists and "View" to routes that do not exist).
  /** Every FNA of this type for the client, any status — the FNA list. */
  listForClient: (clientId: string) => Promise<Record<string, unknown>[]>;
  /**
   * One FNA by id — what "View" opens. `clientId` is the client whose list it
   * came from: some ids (FNAs created from a client intake) do not encode it.
   */
  getById: (fnaId: string, clientId: string) => Promise<Record<string, unknown> | null>;
  getLatestPublished: (clientId: string) => Promise<Record<string, unknown> | null>;
  /**
   * Delete, publish and unpublish one FNA. Like `getById`, each takes the
   * client the FNA belongs to, because an FNA created from a client intake
   * has an id that does not name its client.
   */
  deleteFNA: (fnaId: string, clientId: string) => Promise<void>;
  publishFNA: (fnaId: string, clientId: string) => Promise<Record<string, unknown>>;
  unpublishFNA: (fnaId: string, clientId: string) => Promise<Record<string, unknown>>;
  // Results props mapping
  resultsPropsKey?: string;
  /**
   * What advisers call this type where "FNA" would be wrong. Investments are
   * "Goals": a goals analysis per client, not a full FNA. Absent → the FNA
   * wording ("Risk Planning FNAs", "Run new FNA").
   */
  labels?: {
    /** The list and its button, e.g. "Goals". */
    list: string;
    /** One run, e.g. "goals analysis". */
    item: string;
    /** Several runs, e.g. "goals analyses". */
    items: string;
  };
}

/**
 * The props of every FNA / INA wizard. One contract, so the registry, the
 * intake hand-off and anything else that opens a wizard treat all six alike.
 */
export interface FNAWizardProps {
  open: boolean;
  onClose: () => void;
  clientId: string;
  clientName?: string;
  /** Called with the published FNA's id once Step 4 succeeds. */
  onFNAComplete?: (fnaId: string) => void;
  /**
   * Accepted client intake. With `startAtStep` ≥ 2 the wizard opens on Step 2
   * with the calculation already run; see resolveInitialFNAStep.
   */
  intakePrefill?: Record<string, unknown>;
  startAtStep?: number;
}
