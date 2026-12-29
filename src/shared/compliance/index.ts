/**
 * Compliance domain — shared barrel.
 *
 * Today this holds the client compliance record kept on the profile. It is the
 * seam the self-built compliance engine will plug into: see
 * `clientCompliance.ts` for what moves and how.
 */
export * from './calendar';
export * from './clientCompliance';
export * from './rmcp';
export * from './rmcpDefaults';
export * from './entities';
export * from './screening';
export * from './reportDecisions';
export * from './riskReport';
export * from './adverseMedia';
export * from './listsInWords';
export * from './registers';
export * from './stored';
