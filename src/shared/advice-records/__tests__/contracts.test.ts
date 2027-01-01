import { describe, expect, it } from 'vitest';
import { ADVICE_GROUPS } from '../contract';
import { ADVICE_CONTRACTS } from '../contracts';
import { adviceDocument } from '../document';
import { contractById, sampleRecord, untouched } from './sampleRecord';

const ids = ADVICE_CONTRACTS.map(({ id }) => id);
const words = (contract: object) => JSON.stringify(contract);

describe('the advice contracts', () => {
  it('has a contract for every group, each under its own id and title', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ADVICE_CONTRACTS.map(({ title }) => title)).size).toBe(ids.length);
    expect([...new Set(ADVICE_CONTRACTS.map(({ group }) => group))]).toEqual([...ADVICE_GROUPS]);
  });

  it.each(ADVICE_CONTRACTS)(
    '$title asks, explains, prices, discloses and names its rules',
    (contract) => {
      const asked = contract.questions.map(({ id }) => id);
      expect(asked.length).toBeGreaterThanOrEqual(5);
      expect(new Set(asked).size).toBe(asked.length);
      for (const { label, ask } of contract.questions) {
        expect(label.trim()).toBe(label);
        expect(label.length).toBeLessThanOrEqual(60);
        expect(ask).toMatch(/[?.]$/);
      }
      for (const part of ['covers', 'costs', 'disclosures', 'documents', 'rules'] as const) {
        expect(contract[part].length, part).toBeGreaterThan(0);
        expect(new Set(contract[part]).size, part).toBe(contract[part].length);
      }
      for (const row of [...contract.compares, ...contract.costs]) {
        expect(row.length).toBeLessThanOrEqual(80);
      }
    },
  );

  // The owner's rule: nothing in a contract may be required or stop a record.
  it('requires nothing', () => {
    for (const contract of ADVICE_CONTRACTS) {
      expect(Object.keys(contract).sort()).toEqual(Object.keys(ADVICE_CONTRACTS[0]).sort());
      for (const question of contract.questions) {
        expect(Object.keys(question).sort()).toEqual(['ask', 'id', 'label']);
      }
      expect(words(contract)).not.toMatch(/"(required|mandatory|blocking|minimum)"/i);
    }
  });

  // General Code of Conduct, s8(1)(d) and s9(1)(d).
  it('sets the old product beside the new one wherever something is replaced', () => {
    const replaces = [
      ...['risk-replacement', 'investment-replacement', 'section-14-transfer'],
      ...['living-annuity-transfer', 'medical-scheme-change', 'group-benefits-change'],
      ...['risk-change', 'fund-switch'],
    ];
    for (const id of replaces) {
      expect(contractById(id).compares.length, id).toBeGreaterThanOrEqual(5);
    }
  });

  it('makes a document from any of them with nothing filled in', () => {
    for (const id of ids) {
      const document = adviceDocument(
        sampleRecord({ content: untouched([id]) }),
        new Date('2027-01-04T08:00:00Z'),
      );
      const printed = words(document);
      for (const disclosure of contractById(id).disclosures) {
        expect(printed, id).toContain(words([disclosure]).slice(2, -2));
      }
      for (const { label } of contractById(id).questions) expect(printed, id).toContain(label);
    }
  });
});
