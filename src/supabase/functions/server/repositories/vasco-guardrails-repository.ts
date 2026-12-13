import * as kv from '../kv_store.tsx';

export type UsageKey = `vasco:guardrails:usage:${string}`;
type BudgetKey = `vasco:guardrails:budget:${string}`;
type GuardrailRecord = { updatedAt: string } & ({ count: number } | { estimatedTokens: number });

// These full keys are also the contract for callers injecting an in-memory
// store. Changing a prefix here would reset active quotas on deployment.
export function guardrailKeys(date: string, visitorHash: string, ipHash: string, burst: string) {
  const usage = `vasco:guardrails:usage:${date}` as const;
  return {
    visitorKey: `${usage}:visitor:${visitorHash}`,
    ipKey: `${usage}:ip:${ipHash}`,
    burstKey: `${usage}:burst:${burst}:${visitorHash}:${ipHash}`,
    budgetKey: `vasco:guardrails:budget:${date}`,
  } as const;
}

export interface VascoGuardrailStore {
  get: (key: UsageKey | BudgetKey) => Promise<unknown>;
  set: (key: UsageKey | BudgetKey, value: GuardrailRecord) => Promise<void>;
}

export const guardrailStore: VascoGuardrailStore = {
  get: (key) => kv.get(key),
  set: (key, value) => kv.set(key, value),
};
