/** The Screening tab of a person's record: what the last run compared, and what it did not. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScreeningSection } from '../subject/RecordSections';
import { report } from './b2Fixtures';

const show = (screened: ReturnType<typeof report>) =>
  render(
    <ScreeningSection
      screened={screened}
      alerts={[]}
      staff={false}
      onOpenReport={vi.fn()}
      onOpenLists={vi.fn()}
    />,
  );

const row = (name: string) => screen.getByText(name).closest('.ds-todo-row')!;

describe('the latest screening on a record', () => {
  it('says a list without entries was not checked, instead of "No match"', () => {
    const base = report();
    show({
      ...base,
      screening: {
        ...base.screening!,
        lists: [
          ...base.screening!.lists,
          {
            listId: 'l3',
            name: 'Firm watchlist',
            type: 'internal',
            versionDate: '',
            entries: 0,
            hits: 0,
          },
        ],
      },
    });
    expect(row('Firm watchlist').textContent).toContain('Not checked: no entries');
    expect(row('Firm watchlist').textContent).not.toContain('version of');
    expect(row('UN Security Council consolidated list').textContent).toMatch(
      /version of 18 Nov 2026 · 1[^\d]?012 entries.*No match/,
    );
    expect(
      screen.getByText(
        /RR-2026-0042: screened on .* by Tebogo Sithole against 2 lists; 1 list had no entries, so nothing was compared with it\./,
      ),
    ).toBeDefined();
  });

  it('shows how the matches of each list were decided', () => {
    show(report());
    expect(row('Domestic prominent influential persons').textContent).toContain(
      'Possible match ruled out',
    );
  });
});
