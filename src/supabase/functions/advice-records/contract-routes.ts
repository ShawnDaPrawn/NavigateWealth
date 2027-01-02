/**
 * The advice contracts: what a new record can be about, and the super admin's
 * own wording of them.
 *
 * @module advice-records/contract-routes
 */
import type { Context, Hono } from 'npm:hono';
import { ADVICE_CONTRACTS } from '../../../shared/advice-records/contracts/index.ts';
import { AdminAuditService } from '../server/admin-audit-service.ts';
import {
  contractEntries,
  freeId,
  offeredContracts,
  tidyContract,
  type ContractStore,
  type StoredContract,
} from './contract-store.ts';
import { RecordChangedError } from './record-store.ts';
import { bodyOf, invalid, roleOf, userOf } from './requests.ts';
import { ContractSchema } from './schemas.ts';

const CONTRACTS = '/advice-records/contracts';
const KEEPS_CONTRACTS = new Set(['super_admin', 'super-admin']);

const contractChanged = (c: Context) =>
  c.json(
    {
      error: 'Somebody else changed this contract. Open it again to see the newest version.',
      code: 'CONTRACT_CHANGED',
    },
    409,
  );

const notKept = (c: Context, { issues }: { issues: Array<{ code?: string }> }) =>
  invalid(
    c,
    issues.every(({ code }) => code === 'too_big')
      ? 'A text in this contract is too long, or a list has too many lines. Shorten it and try again.'
      : 'Give the contract a name',
  );

export function contractRoutes(app: Hono, store: ContractStore): void {
  const entries = async () => contractEntries(await store.newest());

  app.get(`${CONTRACTS}`, async (c) => c.json({ contracts: await offeredContracts(store) }));

  // The contracts are the practice's own standard, so a super admin keeps them.
  app.use(`${CONTRACTS}/*`, async (c, next) => {
    if (!KEEPS_CONTRACTS.has(roleOf(c))) {
      return c.json({ error: 'Only a super admin can do this', code: 'FORBIDDEN_CONTRACTS' }, 403);
    }
    await next();
  });

  app.get(`${CONTRACTS}/all`, async (c) => c.json({ contracts: await entries() }));

  const keep = async (c: Context, stored: StoredContract, action: string, summary: string) => {
    try {
      await store.add(stored, userOf(c));
    } catch (error) {
      if (error instanceof RecordChangedError) return contractChanged(c);
      throw error;
    }
    void AdminAuditService.record({
      ...{ actorId: userOf(c), actorRole: roleOf(c), category: 'compliance', action, summary },
      entityType: 'advice_contract',
      entityId: stored.id,
      metadata: { version: stored.version },
    });
    return c.json({ id: stored.id, contracts: await entries() });
  };

  app.post(`${CONTRACTS}/new`, async (c) => {
    const sent = ContractSchema.safeParse(await bodyOf(c));
    if (!sent.success) return notKept(c, sent.error);
    const { contract, hidden } = sent.data;
    // One that was removed keeps its versions, so its id is not free either.
    const taken = [...ADVICE_CONTRACTS, ...(await store.newest())].map(({ id }) => id);
    const id = freeId(contract.title, new Set([...taken, 'all', 'new']));
    const content = { contract: tidyContract(id, contract), hidden };
    const summary = 'Added an advice contract';
    return keep(c, { id, version: 1, content }, 'advice_contract_added', summary);
  });

  app.put(`${CONTRACTS}/:contract`, async (c) => {
    const sent = ContractSchema.safeParse(await bodyOf(c));
    if (!sent.success) return notKept(c, sent.error);
    const current = (await entries()).find(
      ({ contract }) => contract.id === c.req.param('contract'),
    );
    if (!current) return c.json({ error: 'No such contract', code: 'NOT_FOUND' }, 404);
    if (current.version !== sent.data.version) return contractChanged(c);
    const { id } = current.contract;
    const content = { contract: tidyContract(id, sent.data.contract), hidden: sent.data.hidden };
    const summary = 'Changed an advice contract';
    return keep(
      c,
      { id, version: current.version + 1, content },
      'advice_contract_changed',
      summary,
    );
  });

  // Back to the library's wording; one the practice added itself goes.
  app.delete(`${CONTRACTS}/:contract`, async (c) => {
    const current = (await entries()).find(
      ({ contract }) => contract.id === c.req.param('contract'),
    );
    if (!current) return c.json({ error: 'No such contract', code: 'NOT_FOUND' }, 404);
    // Named like a save does, so that nobody undoes a change they have not seen.
    if (c.req.query('version') !== String(current.version)) return contractChanged(c);
    if (current.from === 'library')
      return c.json({ id: current.contract.id, contracts: await entries() });
    const [action, summary] =
      current.from === 'own'
        ? ['advice_contract_removed', 'Removed an advice contract']
        : ['advice_contract_reset', 'Put an advice contract back to the library’s wording'];
    const stored = { id: current.contract.id, version: current.version + 1, content: null };
    return keep(c, stored, action, summary);
  });
}
