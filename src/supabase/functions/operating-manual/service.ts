import type { ManualInput, ManualOptions } from '../../../shared/operating-manual.ts';
import { connections, services } from '../server/repositories/vault-store.ts';
import { ensureNavigateWealth, serviceExists } from '../server/vault-skills.ts';
import type { VaultConnection } from '../../../shared/password-manager.ts';

const eligible = (agent: VaultConnection) =>
  agent.status === 'active' && Date.parse(agent.expiresAt) > Date.now();

export async function options(): Promise<ManualOptions> {
  await ensureNavigateWealth();
  const [providers, agents] = await Promise.all([
    services.list({ limit: 500 }),
    connections.list({ limit: 500 }),
  ]);
  if (providers.nextCursor || agents.nextCursor) throw new Error('Too many sharing options');
  return {
    services: providers.items.map(({ id, name }) => ({ id, name })),
    agents: agents.items
      .filter(eligible)
      .map(({ id, name, serviceIds }) => ({ id, name, serviceIds })),
  };
}

export async function validateSharing({ serviceId, agentIds }: ManualInput) {
  if (serviceId && !(await serviceExists(serviceId))) return false;
  const selected = await connections.getMany(agentIds);
  return (
    selected.length === agentIds.length &&
    selected.every(
      (a) =>
        a &&
        eligible(a) &&
        (!serviceId || a.serviceIds === null || a.serviceIds.includes(serviceId)),
    )
  );
}
