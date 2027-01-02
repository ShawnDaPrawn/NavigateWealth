/**
 * The advice contracts as the practice has them: the library in
 * `src/shared/advice-records/contracts/`, with what a super admin changed,
 * hid or added in the table `public.advice_contracts` on top of it.
 *
 * Every version stays in the table. The newest one counts, and a newest one
 * without content means: back to the library. A record keeps the contract it
 * was started with, so none of this changes a record that exists.
 *
 * @module advice-records/contract-store
 */
import type { AdviceContract, ContractEntry } from '../../../shared/advice-records/contract.ts';
import { ADVICE_CONTRACTS } from '../../../shared/advice-records/contracts/index.ts';
import { TEXT_LENGTH } from '../../../shared/advice-records/record.ts';
import type { SupabaseClient } from '../server/supabase-sdk.ts';
import { RecordChangedError } from './record-store.ts';

export interface StoredContract {
  id: string;
  version: number;
  /** Null: back to the library. */
  content: { contract: AdviceContract; hidden: boolean } | null;
}

export interface ContractStore {
  /** The newest version of each contract that was ever changed. */
  newest(): Promise<StoredContract[]>;
  /** Throws `RecordChangedError` when this version is there already. */
  add(stored: StoredContract, by: string): Promise<void>;
}

const PAGE = 1000;

export function createSupabaseContractStore(client: () => SupabaseClient): ContractStore {
  const table = () => client().from('advice_contracts');
  return {
    async newest() {
      const newest = new Map<string, StoredContract>();
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await table()
          .select('id, version, content')
          .order('version', { ascending: false })
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`advice contracts read failed: ${error.message}`);
        const rows = (data ?? []) as StoredContract[];
        for (const row of rows) if (!newest.has(row.id)) newest.set(row.id, row);
        if (rows.length < PAGE) return [...newest.values()];
      }
    },

    async add({ id, version, content }, by) {
      const { error } = await table().insert({ id, version, content, saved_by: by });
      if (error?.code === '23505') throw new RecordChangedError();
      if (error) throw new Error(`advice contracts write failed: ${error.message}`);
    },
  };
}

/** Every contract with where it comes from: the library first, then the practice's own. */
export function contractEntries(stored: readonly StoredContract[]): ContractEntry[] {
  const changed = new Map(stored.map((row) => [row.id, row]));
  const library = ADVICE_CONTRACTS.map((contract): ContractEntry => {
    const { version = 0, content = null } = changed.get(contract.id) ?? {};
    changed.delete(contract.id);
    return content
      ? { ...content, version, from: 'changed' }
      : { contract, version, hidden: false, from: 'library' };
  });
  const own = [...changed.values()].flatMap(({ version, content }): ContractEntry[] =>
    content ? [{ ...content, version, from: 'own' }] : [],
  );
  return [...library, ...own.sort((a, b) => a.contract.title.localeCompare(b.contract.title))];
}

/** What a new record can be about. */
export const offeredContracts = async (store: ContractStore): Promise<AdviceContract[]> =>
  contractEntries(await store.newest())
    .filter(({ hidden }) => !hidden)
    .map(({ contract }) => contract);

/** "Estate plan review" → "estate-plan-review", or "-2" behind it when that is taken. */
export function freeId(words: string, taken: ReadonlySet<string>): string {
  const slug =
    words
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50)
      .replace(/-$/, '') || 'item';
  let id = slug;
  for (let n = 2; taken.has(id); n += 1) id = `${slug}-${n}`;
  return id;
}

/** What the form sends, without its empty lines and with an id on every question. */
export function tidyContract(
  id: string,
  sent: Omit<AdviceContract, 'id' | 'questions'> & {
    questions: Array<{ id?: string; label: string; ask: string }>;
  },
): AdviceContract {
  const lines = (list: string[]) => list.map((line) => line.trim()).filter(Boolean);
  const taken = new Set(sent.questions.flatMap((one) => (one.id ? [one.id] : [])));
  const used = new Set<string>();
  const questions = sent.questions.flatMap((one) => {
    const label = one.label.trim() || one.ask.trim().slice(0, TEXT_LENGTH.name);
    const ask = one.ask.trim() || label;
    if (!ask) return [];
    const own = one.id && !used.has(one.id) ? one.id : freeId(label, taken);
    taken.add(own);
    used.add(own);
    return [{ id: own, label, ask }];
  });
  return {
    ...{ id, group: sent.group, title: sent.title.trim(), about: sent.about.trim(), questions },
    covers: lines(sent.covers),
    compares: lines(sent.compares),
    costs: lines(sent.costs),
    disclosures: lines(sent.disclosures),
    documents: lines(sent.documents),
    rules: lines(sent.rules),
  };
}
