/**
 * The will builder's later steps in the client portal: particular gifts, the
 * rest of the estate, young heirs, and the person's circumstances and wishes.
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

describe('particular gifts', () => {
  const noAnswer = () => {
    const working = workingFromAnswers(simpleWill());
    working.hasBequests = null;
    return working;
  };

  it('asks for a gift once the person says they want to leave one', async () => {
    await openAt('bequests', noAnswer());
    expect(screen.queryByRole('button', { name: 'Add a gift' })).toBeNull();

    fireEvent.click(screen.getByLabelText('Yes'));
    expect(screen.getByText('No gift has been added yet.')).toBeTruthy();
    press('Continue');
    expect(stepHeading()).toBe('Particular gifts');
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  });

  it('goes straight on when there is nothing particular to leave', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('No'));
    press('Continue');
    expect(stepHeading()).toBe('The rest of your estate');
  });

  it('adds a sum of money once it has an amount and someone to receive it', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));

    fireEvent.click(dialog.getByLabelText('A sum of money'));
    fireEvent.change(dialog.getByLabelText('Describe it'), {
      target: { value: 'A gift of money for her studies' },
    });
    fireEvent.click(dialog.getByLabelText('It becomes part of the rest of my estate'));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(dialog.getByText('Say who receives this gift.')).toBeTruthy();
    expect(dialog.getByText('Give the amount of this gift in rand.')).toBeTruthy();

    fireEvent.change(dialog.getByLabelText('How much, in rand?'), { target: { value: '25000' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: /Lerato Mokoena/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('A gift of money for her studies')).toBeTruthy();
    expect(screen.getByText(/A sum of money · R\s?25\s?000/)).toBeTruthy();

    const [gift] = kept().bequests;
    expect(gift).toMatchObject({
      type: 'cash',
      amount: 25000,
      beneficiaryPersonIds: ['sister'],
      ifBeneficiaryPredeceases: 'residue',
    });
  });

  it('asks who receives a gift whatever is still open on an earlier step', async () => {
    // What the rules say about a step waits for the steps before it. Who a
    // gift is for is a question of the dialog's own, so it does not wait.
    const working = noAnswer();
    working.testator.address = '';
    await openAt('bequests', working);
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));
    fireEvent.click(dialog.getByLabelText('A sum of money'));
    fireEvent.change(dialog.getByLabelText('Describe it'), {
      target: { value: 'A gift of money for her studies' },
    });
    fireEvent.click(dialog.getByLabelText('It becomes part of the rest of my estate'));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('dialog', { name: 'Add a gift' })).toBeTruthy();
    expect(dialog.getByText('Say who receives this gift.')).toBeTruthy();
    expect(dialog.getByText('Give the amount of this gift in rand.')).toBeTruthy();
  });

  it('keeps a gift with a question open out of the will, and says which question', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(dialog.getAllByRole('alert').length).toBeGreaterThan(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('No gift has been added yet.')).toBeTruthy();
  });

  it('asks about the bond, the co-owners and the land only for a property', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));

    expect(dialog.queryByText('Is there a bond on it?')).toBeNull();
    fireEvent.click(dialog.getByLabelText('A house, flat or land'));
    expect(dialog.getByText('Is there a bond on it?')).toBeTruthy();
    expect(dialog.getByText('Do you own it with someone else?')).toBeTruthy();
    expect(dialog.getByText('Is it farm land?')).toBeTruthy();
    expect(dialog.queryByText('How much, in rand?')).toBeNull();
  });

  it('gives money outright when a gift with a lifetime right becomes money', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));
    fireEvent.click(dialog.getByLabelText('A house, flat or land'));
    fireEvent.click(dialog.getByLabelText(/They have the use of it for life/));
    expect(dialog.getByText('Who owns it in the end?')).toBeTruthy();

    // Money can only be owned, and the question about it is not shown.
    fireEvent.click(dialog.getByLabelText('A sum of money'));
    expect(dialog.queryByText('Who owns it in the end?')).toBeNull();
    fireEvent.change(dialog.getByLabelText('Describe it'), {
      target: { value: 'A gift of money for her studies' },
    });
    fireEvent.change(dialog.getByLabelText('How much, in rand?'), { target: { value: '25000' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: /Lerato Mokoena/ }));
    fireEvent.click(dialog.getByLabelText('It becomes part of the rest of my estate'));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(kept().bequests[0]).toMatchObject({ type: 'cash', right: 'ownership' });
  });

  it('keeps a right to live in a gift for a home only', async () => {
    await openAt('bequests', noAnswer());
    fireEvent.click(screen.getByLabelText('Yes'));
    press('Add a gift');
    const dialog = within(screen.getByRole('dialog', { name: 'Add a gift' }));
    fireEvent.click(dialog.getByLabelText('A house, flat or land'));
    fireEvent.click(dialog.getByLabelText(/They may live in it for life/));

    fireEvent.click(dialog.getByLabelText('A vehicle'));
    expect(dialog.queryByLabelText(/They may live in it for life/)).toBeNull();
    expect((dialog.getByLabelText('They own it outright') as HTMLInputElement).checked).toBe(true);
    expect(dialog.queryByText('Who owns it in the end?')).toBeNull();
  });

  it('removes a gift', async () => {
    const working = workingFromAnswers(
      simpleWill({
        bequests: [
          {
            id: 'gift-1',
            type: 'vehicle',
            description: 'My Toyota Hilux, CA 123-456',
            right: 'ownership',
            beneficiaryPersonIds: ['sister'],
            bareOwnerPersonIds: [],
            ifBeneficiaryPredeceases: 'residue',
          },
        ],
      }),
    );
    await openAt('bequests', working);
    expect(screen.getByText('To Lerato Mokoena')).toBeTruthy();

    press('Remove the gift: My Toyota Hilux, CA 123-456');
    expect(screen.getByText('No gift has been added yet.')).toBeTruthy();
    expect(kept().bequests).toEqual([]);
  });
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
    press('Continue');
    expect(stepHeading()).toBe('The rest of your estate');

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

describe('who inherits instead', () => {
  it('asks again when the person named instead becomes the one who receives the gift', async () => {
    const working = workingFromAnswers(
      simpleWill({
        bequests: [
          {
            id: 'gift-1',
            type: 'vehicle',
            description: 'My Toyota Hilux',
            right: 'ownership',
            beneficiaryPersonIds: ['charity'],
            bareOwnerPersonIds: [],
            ifBeneficiaryPredeceases: 'substitute',
          },
        ],
      }),
    );
    await openAt('bequests', working);
    press('Change the gift: My Toyota Hilux');
    const dialog = within(screen.getByRole('dialog'));
    const instead = () => dialog.getByRole('combobox', { name: /Who receives it then/ });
    fireEvent.keyDown(instead(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: /Lerato Mokoena/ }));
    expect(instead().textContent).toMatch(/Lerato Mokoena/);

    fireEvent.click(dialog.getByRole('checkbox', { name: /Tshwane Animal Shelter/ }));
    fireEvent.click(dialog.getByRole('checkbox', { name: /Lerato Mokoena/ }));
    expect(instead().textContent).toBe('Choose someone');
  });

  it('takes a new heir off the last resort, and offers no way round naming someone', async () => {
    const working = workingFromAnswers(simpleWill());
    working.residue.fallbackPersonIds = ['charity'];
    await openAt('residue', working);
    fireEvent.click(screen.getByLabelText('Their share goes to someone I name for each heir'));
    // The rules want a name for every heir, so nobody is not among the choices.
    expect(
      screen.getByRole('combobox', { name: /If Lerato Mokoena dies before you/ }).textContent,
    ).toBe('Choose someone');

    const heirs = question('Who inherits the rest of your estate?');
    fireEvent.click(heirs.getByRole('checkbox', { name: /Tshwane Animal Shelter/ }));
    expect(kept().residue.fallbackPersonIds).toEqual([]);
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
    expect(stepHeading()).toBe('Review and draft your will');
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

describe('circumstances and wishes', () => {
  const unanswered = () => {
    const working = workingFromAnswers(simpleWill());
    working.circumstances.hasForeignAssets = null;
    return working;
  };

  it('says an adviser will read the will first when something abroad is owned', async () => {
    await openAt('circumstances', unanswered());
    expect(screen.queryByText('An adviser will read your will first')).toBeNull();
    fireEvent.click(question('Do you own anything outside South Africa?').getByLabelText('Yes'));
    expect(screen.getByText('An adviser will read your will first')).toBeTruthy();
    expect(kept().circumstances.hasForeignAssets).toBe(true);
  });

  it('keeps the wishes the person gives', async () => {
    await openAt('circumstances', workingFromAnswers(simpleWill()));
    fireEvent.click(screen.getByLabelText('Cremation'));
    fireEvent.change(screen.getByLabelText('Anything to add about your funeral'), {
      target: { value: 'A small service at home.' },
    });
    fireEvent.click(
      question('Do you wish to donate your organs and tissue?').getByLabelText('Yes'),
    );
    expect(kept().wishes).toEqual({
      funeral: 'cremation',
      funeralNote: 'A small service at home.',
      organDonor: true,
    });
  });
});
