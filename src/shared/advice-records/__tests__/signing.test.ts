import { describe, expect, it } from 'vitest';
import { signersOf, signingFields, signingOrder, type SignaturePlace } from '../signing';
import { person, sampleContent } from './sampleRecord';

const box = { page: 9, x: 10, y: 50, width: 50, height: 10 };
const places: SignaturePlace[] = [
  { ...box, role: 'client', kind: 'choice', options: ['Yes.', 'No.'] },
  { ...box, role: 'client', kind: 'signature' },
  { ...box, role: 'client', kind: 'date' },
  { ...box, role: 'second-client', kind: 'signature' },
  { ...box, role: 'adviser', kind: 'signature' },
];
const couple = signersOf(sampleContent());
const alone = signersOf({ ...sampleContent(), people: [person()] });

describe('who signs', () => {
  it('is every client and then the adviser, each at the address on file', () => {
    expect(couple.map(({ role }) => role)).toEqual(['client', 'second-client', 'adviser']);
    const reached = person({ identity: [{ label: 'Email', value: 'cedar@example.com' }] });
    expect(signersOf({ ...sampleContent(), people: [reached] })[0]).toMatchObject({
      ...{ email: 'cedar@example.com', clientId: reached.clientId },
    });
    expect(signersOf({ ...sampleContent(), people: [person({ identity: [] })] })[0].email).toBe('');
  });
});

describe('the fields sent with the document', () => {
  it('are for the right person, placed in per cent and sized in points', () => {
    const fields = signingFields(places, couple);
    expect(fields.map(({ type, signerIndex }) => [type, signerIndex])).toEqual([
      ['radio', 0],
      ['signature', 0],
      ['auto_date', 0],
      ['signature', 1],
      ['signature', 2],
    ]);
    expect(fields[1]).toMatchObject({ page: 9, x: 10, y: 50, required: true });
    expect(fields[1].width).toBeCloseTo(297.64);
    expect(fields[1].height).toBeCloseTo(84.19);
    expect(fields[0].metadata).toEqual({ label: 'Your decision', options: ['Yes.', 'No.'] });
  });

  it('leave out a place for somebody who does not sign', () => {
    expect(signingFields(places, alone).map(({ signerIndex }) => signerIndex)).toEqual([
      0, 0, 0, 1,
    ]);
  });
});

it('asks everybody at once, unless one client chooses for both', () => {
  const settled = places.slice(1);
  expect(signingOrder(settled, couple)).toBe('parallel');
  expect(signingOrder(places, alone)).toBe('parallel');
  expect(signingOrder(places, couple)).toBe('sequential');
});
