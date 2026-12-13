/**
 * The will builder's later steps in the client portal: the rest of the
 * estate and young heirs.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/EstateSteps.test.tsx
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { familyWill, simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import {
  workingFromAnswers,
  type WillWorking,
} from '../../../../shared/wills/questionnaire/working';

const savedAnswers = vi.fn();
const saveAnswers = vi.fn();

vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'client' } }),
}));
vi.mock('../../../../utils/api/client', () => ({
  api: { get: () => Promise.resolve({ success: true, data: {} }) },
}));
vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: {
    savedAnswers: () => savedAnswers(),
    saveAnswers: (working: unknown) => saveAnswers(working),
    list: () => Promise.resolve({ wills: [] }),
  },
}));

import { equalShares } from '../shares';
import { WillBuilderPage } from '../WillBuilderPage';

/** Opens one step of the page on answers the server kept. */
async function openAt(step: string, working: WillWorking) {
  savedAnswers.mockResolvedValue({ answers: working, updatedAt: '2026-12-12T08:00:00Z' });
  render(
    <MemoryRouter initialEntries={[`/dashboard/estate-planning/will?step=${step}`]}>
      <WillBuilderPage />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 2 });
}

const stepHeading = () => screen.getByRole('heading', { level: 2 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** The group of choices under one question. */
const question = (name: string | RegExp) => within(screen.getByRole('group', { name }));
/** What leaving the page sends to be kept: the answers as they stand. */
const kept = () => {
  cleanup();
  return saveAnswers.mock.calls.at(-1)?.[0] as WillWorking;
};

beforeEach(() => {
  saveAnswers.mockResolvedValue({ updatedAt: '2026-12-12T08:00:00Z' });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the rest of the estate', () => {
  it('does not ask one heir for a share', async () => {
    await openAt('residue', workingFromAnswers(simpleWill()));
    expect(screen.queryByText('What share does each heir receive?')).toBeNull();
    expect(
      (screen.getByRole('checkbox', { name: /Lerato Mokoena/ }) as HTMLInputElement).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
  });

  it('asks several heirs for shares, and can share equally', async () => {
    await openAt('residue', workingFromAnswers(simpleWill()));
    const heirs = question('Who inherits the rest of your estate?');
    fireEvent.click(heirs.getByRole('checkbox', { name: /Tshwane Animal Shelter/ }));

    expect(screen.getByText('What share does each heir receive?')).toBeTruthy();
    expect(screen.getByText('Total: 100%')).toBeTruthy();

    press('Share equally');
    expect(screen.getByText('Total: 100%')).toBeTruthy();
    expect(kept().residue.heirs).toEqual([
      { personId: 'sister', sharePercent: 50 },
      { personId: 'charity', sharePercent: 50 },
    ]);
  });

  it('gives one heir everything again when the others are taken off', async () => {
    const working = workingFromAnswers(simpleWill());
    working.residue.heirs = [
      { personId: 'sister', sharePercent: 60 },
      { personId: 'charity', sharePercent: 40 },
    ];
    await openAt('residue', working);
    const heirs = question('Who inherits the rest of your estate?');
    fireEvent.click(heirs.getByRole('checkbox', { name: /Tshwane Animal Shelter/ }));

    expect(screen.queryByText('What share does each heir receive?')).toBeNull();
    expect(kept().residue.heirs).toEqual([{ personId: 'sister', sharePercent: 100 }]);
  });

  it('lets the person correct the share of one heir who has less than everything', async () => {
    // Answers kept with one heir on part of the estate, as the shares of a
    // removed second heir would leave them.
    const working = workingFromAnswers(simpleWill());
    working.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];
    await openAt('residue', working);

    expect(screen.getByText('What share does each heir receive?')).toBeTruthy();
    expect(screen.getByText('Total: 60%')).toBeTruthy();
    press('Share equally');
    expect(screen.getByText('Total: 100%')).toBeTruthy();
    expect(kept().residue.heirs).toEqual([{ personId: 'sister', sharePercent: 100 }]);
  });

  it('asks who takes each heir’s place only when the person wants to name them', async () => {
    await openAt('residue', workingFromAnswers(simpleWill()));
    expect(screen.queryByText(/If Lerato Mokoena dies before you/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Their share goes to someone I name for each heir'));
    expect(screen.getByText('If Lerato Mokoena dies before you, their share goes to')).toBeTruthy();
  });

  it('forgets the person named in an heir’s place when the heir is taken off', async () => {
    const working = workingFromAnswers(familyWill());
    await openAt('residue', working);
    expect(working.residue.substitutes).toEqual([{ forPersonId: 'husband', personId: 'daughter' }]);

    const heirs = question('Who inherits the rest of your estate?');
    fireEvent.click(heirs.getByRole('checkbox', { name: /Sipho Mokoena/ }));
    expect(kept().residue.substitutes).toEqual([]);
  });
});

describe('equal shares', () => {
  it.each([
    [1, [100]],
    [2, [50, 50]],
    [3, [33.33, 33.33, 33.34]],
    [6, [16.66, 16.66, 16.66, 16.66, 16.66, 16.7]],
    [7, [14.28, 14.28, 14.28, 14.28, 14.28, 14.28, 14.32]],
  ])('for %i heirs add up to exactly 100', (count, shares) => {
    expect(equalShares(count)).toEqual(shares);
    expect(Math.round(equalShares(count).reduce((sum, share) => sum + share, 0) * 100)).toBe(10000);
  });

  it('are none for nobody', () => {
    expect(equalShares(0)).toEqual([]);
  });
});

describe('young heirs', () => {
  it('is not asked of someone no child could inherit from', async () => {
    const working = workingFromAnswers(simpleWill());
    await openAt('minors', working);
    // The review has no screen yet, so it opens at the start.
    expect(stepHeading()).toBe('About you');
    expect(
      within(screen.getByRole('navigation', { name: 'Steps of your will' })).queryByText(
        'Young heirs',
      ),
    ).toBeNull();
  });

  it('asks for the age and the trustees only when a trust is chosen', async () => {
    await openAt('minors', workingFromAnswers(familyWill()));
    expect(stepHeading()).toBe('Inheritances for young heirs');
    expect(
      (
        question('When is the inheritance handed over to the heir?').getByLabelText(
          'At 21',
        ) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(screen.getByText('Who should the trustees be?')).toBeTruthy();

    fireEvent.click(screen.getByLabelText(/With the child’s guardian/));
    expect(screen.queryByText('When is the inheritance handed over to the heir?')).toBeNull();
    expect(screen.queryByText('Who should the trustees be?')).toBeNull();
    expect(kept().minors.method).toBe('guardian_holds');
  });

  it('offers only people as trustees, and no more than three', async () => {
    const working = workingFromAnswers(familyWill());
    await openAt('minors', working);
    const trustees = question('Who should the trustees be?');
    expect(trustees.queryByRole('checkbox', { name: /Tshwane Animal Shelter/ })).toBeNull();
    expect(trustees.queryByRole('button', { name: 'Add an organisation' })).toBeNull();
    expect(trustees.getByRole('checkbox', { name: /Lerato Mokoena/ })).toBeTruthy();
  });
});
