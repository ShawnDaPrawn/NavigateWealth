/**
 * Clients as the advice engine sees them.
 *
 * One slice of what used to be the single 1,287-line advice-engine `types.ts`;
 * that file remains the barrel every consumer imports from.
 */

// Client Types
// ============================================================================

/**
 * Client information
 *
 * WORKAROUND: The advice-engine backend returns snake_case fields
 * (user_id, first_name, last_name). This interface mirrors that shape
 * directly. It intentionally does NOT extend BaseClient because the
 * field names differ. The api.ts layer should normalise to BaseClient
 * if cross-module consumption is needed. See BaseClient in
 * /shared/types/client.ts for the canonical shape.
 */
export interface Client {
  /** Unique client ID */
  user_id: string;

  /** First name */
  first_name: string;

  /** Last name */
  last_name: string;

  /** Email address */
  email: string;

  /** Phone number (optional) */
  phone?: string;

  /** ID number or date of birth (optional) */
  id_number?: string;

  /** Date of birth (optional) */
  date_of_birth?: string;
}

/**
 * Personnel/Advisor information
 */
export interface Personnel {
  id: string;
  name: string;
  role: string;
  firstName?: string;
  lastName?: string;
  email?: string;
}

/**
 * Client search result with additional metadata
 */
export interface ClientSearchResult extends Client {
  /** Match score (0-1) */
  matchScore?: number;

  /** Highlighted fields */
  highlights?: {
    field: keyof Client;
    snippet: string;
  }[];
}
