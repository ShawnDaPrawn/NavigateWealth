/**
 * Renewal alerts: which policy anniversaries already have a To-Do task, so a
 * second scan never makes a second one. Keyed `${policyId}:${anniversary}`
 * (YYYY-MM-DD) under `renewal-alert:`. Written by `POST /tasks/renewal-alerts/scan`.
 */
import { createKvRepository } from './kv-repository.ts';

export interface RenewalAlertMarker {
  taskId: string;
  createdAt: string;
  createdBy: string;
}

export const renewalAlerts = createKvRepository<RenewalAlertMarker>('renewal-alert:');

export const renewalAlertId = (policyId: string, anniversary: string) =>
  `${policyId}:${anniversary}`;
