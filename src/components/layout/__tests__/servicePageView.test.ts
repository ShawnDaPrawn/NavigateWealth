import { describe, expect, it } from 'vitest';
import {
  areaFigures,
  policyRowView,
  sectionMeta,
  sentenceCase,
  type AreaSection,
  type SchemaField,
} from '../servicePageView';

const nb = (s: string) => s.replace(/\u00a0/g, ' ');

const RISK: SchemaField[] = [
  { id: 'rp_1', name: 'Policy Number', type: 'text' },
  { id: 'rp_purpose', name: 'Purpose', type: 'dropdown' },
  { id: 'rp_2', name: 'Life Cover', type: 'currency' },
  { id: 'rp_3', name: 'Severe Illness', type: 'currency' },
  { id: 'rp_5', name: 'Income Protection', type: 'currency' },
  { id: 'rp_6', name: 'Premium', type: 'currency' },
];

const section = (policies: AreaSection['policies'], schema = RISK): AreaSection => ({
  id: 'risk_planning',
  title: 'Your policies',
  policies,
  schema,
});

describe('policyRowView', () => {
  it('names the provider, says what the policy is, and gives its cover then its premium', () => {
    const row = policyRowView(
      {
        id: 'p1',
        providerName: 'Discovery Life',
        data: {
          rp_1: '5100482217',
          rp_purpose: 'Personal',
          rp_2: 3000000,
          rp_3: 1000000,
          rp_6: 1480,
        },
      },
      RISK,
      0,
    );
    expect(row.name).toBe('Discovery Life');
    expect(row.detail).toBe('Personal · Policy 5100482217');
    expect(row.figures.map((f) => `${f.label}: ${nb(f.value)}`)).toEqual([
      'Life cover: R 3 000 000',
      'Premium: R 1 480',
    ]);
  });

  it('skips an amount the policy does not hold rather than showing R 0', () => {
    const row = policyRowView(
      {
        id: 'p5',
        providerName: 'Liberty',
        data: { rp_1: 'LIB-88213', rp_2: 0, rp_5: '42000', rp_6: 690 },
      },
      RISK,
      1,
    );
    expect(row.figures.map((f) => f.label)).toEqual(['Income protection', 'Premium']);
    expect(row.detail).toBe('Policy LIB-88213');
  });

  it('says so when the provider is not recorded', () => {
    expect(policyRowView({ data: {} }, RISK, 3)).toMatchObject({
      key: '3',
      name: 'Provider not recorded',
      detail: '',
      figures: [],
    });
  });
});

describe('areaFigures', () => {
  it('adds each amount up across the policies, cover first and premium last', () => {
    const figures = areaFigures([
      section([
        { id: 'p1', data: { rp_2: 3000000, rp_6: 1480 } },
        { id: 'p5', data: { rp_5: 42000, rp_6: 690 } },
      ]),
    ]);
    expect(figures.map((f) => [f.label, nb(f.value), f.meta])).toEqual([
      ['Life cover', 'R 3 000 000', 'Across 1 policy'],
      ['Income protection', 'R 42 000', 'Across 1 policy'],
      ['Premium', 'R 2 170', 'Across 2 policies'],
    ]);
  });

  it('keeps the premium when there are more amounts than room', () => {
    const figures = areaFigures([
      section([
        { id: 'p1', data: { rp_2: 1, rp_3: 2, rp_5: 3, rp_6: 4 } },
        { id: 'p2', data: {} },
      ]),
    ]);
    expect(figures).toHaveLength(4);
    const two = areaFigures(
      [section([{ id: 'p1', data: { rp_2: 1, rp_3: 2, rp_5: 3, rp_6: 4 } }])],
      2,
    );
    expect(two.map((f) => f.label)).toEqual(['Life cover', 'Premium']);
  });

  it('is empty when nothing is held', () => {
    expect(areaFigures([section([])])).toEqual([]);
  });
});

describe('sectionMeta and sentenceCase', () => {
  it('counts the policies, or says none are held', () => {
    expect(sectionMeta(section([{ id: 'a' }, { id: 'b' }]))).toBe('2 policies');
    expect(sectionMeta(section([]))).toBe('None held through us');
  });

  it('turns schema names into the portal’s sentence case', () => {
    expect(sentenceCase('Projected Maturity Value')).toBe('Projected maturity value');
    expect(sentenceCase('Amount Due/Refundable')).toBe('Amount due/refundable');
    expect(sentenceCase('SARS Return')).toBe('SARS return');
  });
});
