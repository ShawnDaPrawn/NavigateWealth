/**
 * The modules of a Record of Advice as the server gives them: the built-in
 * ones, and what was stored over them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { AdviceEngineRoAContractService } from '../advice-engine/advice-engine-roa-contract-service.ts';
import { DEFAULT_ROA_MODULE_CONTRACTS } from '../advice-engine/advice-engine-roa-default-contracts.ts';
import type { RoAModuleContract } from '../advice-engine/advice-engine-roa-contract-types.ts';

const service = new AdviceEngineRoAContractService();
const user = { id: 'staff-1' };
const ID = 'section_14_transfer_proposal';
const builtIn = DEFAULT_ROA_MODULE_CONTRACTS.find((contract) => contract.id === ID)!;

/** As the module was published before modules had an authoring mode. */
function storedBefore(changes: Partial<RoAModuleContract> = {}): RoAModuleContract {
  const contract = { ...structuredClone(builtIn), version: 4, ...changes };
  delete contract.authoringMode;
  delete contract.conversation;
  delete contract.compilerHints;
  kvStore.set(`roa:module-contract:${contract.id}`, contract);
  return contract;
}

beforeEach(() => kvStore.clear());

describe('a module published before modules had an authoring mode', () => {
  it('is written in conversation like its built-in version, and can be finished', async () => {
    // The app offered the conversation; the server refused its first message.
    storedBefore({ title: 'Section 14 move' });

    const listed = (await service.listContracts({ status: 'active' })).find((c) => c.id === ID)!;
    expect(listed).toMatchObject({ title: 'Section 14 move', version: 4 });
    expect(listed.authoringMode).toBe('conversation');
    expect(listed.conversation).toEqual(builtIn.conversation);
    expect(await service.getContract(ID)).toEqual(listed);
  });

  it('puts the replacement analysis into the document again', async () => {
    storedBefore();
    expect((await service.getContract(ID)).compilerHints).toEqual({
      includeReplacementAnalysis: true,
    });
  });

  it('keeps its mode for good once it is published again', async () => {
    storedBefore();
    const published = await service.publishContract(ID, user);
    expect(published).toMatchObject({ authoringMode: 'conversation', version: 5 });
    const stored = kvStore.get(`roa:module-contract:${ID}`) as RoAModuleContract;
    expect(stored.authoringMode).toBe('conversation');
    expect(stored.conversation?.narrativeSections.map((section) => section.id)).toEqual(
      builtIn.conversation?.narrativeSections.map((section) => section.id),
    );
  });

  it('is a form when nobody ever wrote a conversation for it', async () => {
    storedBefore({ id: 'made_up_module', title: 'Made-up module' });
    const listed = (await service.listContracts()).find((c) => c.id === 'made_up_module')!;
    expect(listed.authoringMode).toBe('form');
    expect(listed.conversation).toBeUndefined();
  });
});

it('leaves a module alone that says how it is written', async () => {
  const form = { ...structuredClone(builtIn), authoringMode: 'form' as const };
  delete form.conversation;
  kvStore.set(`roa:module-contract:${ID}`, form);
  expect(await service.getContract(ID)).toEqual(form);
});
