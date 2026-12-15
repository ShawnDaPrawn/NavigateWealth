/**
 * Business cover on a client's risk planning page (owner, 2026-12-13).
 *
 * A risk policy can say what it is for. Cover that pays a business (key
 * person, buy and sell, contingent liability) is read apart from the client's
 * own cover: a slate band of its own, the purpose in the heading strip and
 * the summary, and its beneficiaries read "Proceeds paid to". A client with
 * no business cover has one group and no business band at all, and a policy
 * marked "Personal" says nothing about its purpose.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@/test/utils';
import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';
import { renderPolicyTables } from '../policyTables';

const structure: SchemaField[] = [
  { id: 'num', name: 'Policy Number', type: 'text' },
  { id: 'purpose', name: 'Purpose', type: 'dropdown', keyId: 'risk_policy_purpose' },
  { id: 'life', name: 'Life Cover', type: 'currency' },
  { id: 'premium', name: 'Premium', type: 'currency' },
  { id: 'benes', name: 'Beneficiaries', type: 'long_text' },
];

const personal: PolicyRecord = {
  id: 'p1',
  providerName: 'BrightRock',
  data: { num: '700056377', purpose: 'Personal', life: 4988289, premium: 2486 },
};
const unmarked: PolicyRecord = {
  id: 'p2',
  providerName: 'Hollard',
  data: { num: '7445565', life: 500000, premium: 312 },
};
const buyAndSell: PolicyRecord = {
  id: 'b1',
  providerName: 'Sanlam',
  data: { num: '51023341', purpose: 'Buy and sell', life: 3000000, premium: 1480 },
};
const keyPerson: PolicyRecord = {
  id: 'b2',
  providerName: 'Discovery',
  data: {
    num: '6100229741',
    purpose: 'Key person',
    life: 2000000,
    premium: 1890,
    benes: 'Francisco Holdings (Pty) Ltd',
  },
};

const money = (field: SchemaField, value: unknown) =>
  field.type === 'currency' ? `R${Number(value)}` : String(value ?? '');

function renderRisk(policies: PolicyRecord[]) {
  return render(
    <>
      {renderPolicyTables({
        categoryId: 'risk_planning',
        clientId: 'client-1',
        policies,
        tableStructure: structure,
        subCategorySchemas: {},
        linkedGoalsMap: {},
        handleEditPolicy: vi.fn(),
        handleReinstatePolicy: vi.fn(),
        setArchivingPolicy: vi.fn(),
        setDeletingPolicy: vi.fn(),
      })}
    </>,
  );
}

describe('risk planning — personal and business cover', () => {
  it('has no business band, and no purpose said, when the client has no business cover', () => {
    renderRisk([personal, unmarked]);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByText('Business cover')).toBeNull();
    expect(screen.queryByText('Purpose')).toBeNull();
    expect(screen.queryByText('Personal')).toBeNull();
    // The summary has no Purpose column either.
    const summary = screen.getByRole('table', { name: 'Policy summary' });
    expect(within(summary).queryByRole('columnheader', { name: 'Purpose' })).toBeNull();
  });

  it('puts business cover in a slate band of its own, under personal cover', () => {
    renderRisk([personal, buyAndSell, unmarked, keyPerson]);
    const regions = screen
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-label'));
    expect(regions).toEqual(['Personal cover', 'Business cover']);

    const personalBand = screen.getByRole('region', { name: 'Personal cover' });
    expect(within(personalBand).getByText('2 policies')).toBeTruthy();
    expect(within(personalBand).getByText("Pays the client's beneficiaries")).toBeTruthy();
    expect(
      within(personalBand).getByRole('article', { name: 'BrightRock 700056377' }),
    ).toBeTruthy();
    expect(within(personalBand).getByRole('article', { name: 'Hollard 7445565' })).toBeTruthy();

    const businessBand = screen.getByRole('region', { name: 'Business cover' });
    expect(businessBand.querySelector('header')?.className).toContain('bg-nw-biz');
    expect(within(businessBand).getByText('Pays a business, a partner or a creditor')).toBeTruthy();
    expect(within(businessBand).getAllByRole('article')).toHaveLength(2);
  });

  it('totals each band apart, never business cover with personal cover', () => {
    renderRisk([personal, buyAndSell, unmarked, keyPerson]);
    const total = (band: string) => {
      const summary = screen.getByRole('table', { name: `${band} summary` });
      const rows = within(summary).getAllByRole('row');
      return Array.from(rows[rows.length - 1].querySelectorAll('td')).map(
        (cell) => cell.textContent,
      );
    };
    expect(total('Personal cover')).toEqual(['Total', 'R5,488,289', 'R2,798']);
    expect(total('Business cover')).toEqual(['Total', '', 'R5,000,000', 'R3,370']);
  });

  // Codex review on the pull request: a policy captured under the default
  // field id (`rp_purpose`) while the firm's structure gives the field another
  // id is shown with its purpose, so it must be banded by it too.
  it('bands a policy by the same purpose it shows, whatever field id it was captured under', () => {
    const capturedOnDefault: PolicyRecord = {
      id: 'b3',
      providerName: 'Liberty',
      data: { num: '88112', rp_purpose: 'Contingent liability', life: 750000, premium: 410 },
    };
    renderRisk([personal, capturedOnDefault]);
    const businessBand = screen.getByRole('region', { name: 'Business cover' });
    const schedule = within(businessBand).getByRole('article', { name: 'Liberty 88112' });
    expect(within(schedule).getByText('Contingent liability')).toBeTruthy();
    const personalBand = screen.getByRole('region', { name: 'Personal cover' });
    expect(within(personalBand).queryByRole('article', { name: 'Liberty 88112' })).toBeNull();
  });

  it('says the purpose of business cover in the summary', () => {
    renderRisk([buyAndSell, keyPerson]);
    const summary = screen.getByRole('table', { name: 'Business cover summary' });
    const headers = within(summary)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    expect(headers).toEqual(['Policy', 'Purpose', 'Life Cover', 'Premium']);
    const purposes = within(summary)
      .getAllByRole('row')
      .slice(1, 3)
      .map((row) => row.querySelectorAll('td')[1].textContent);
    expect(purposes).toEqual(['Buy and sell', 'Key person']);
  });
});

describe('PolicyTable — the schedule of business cover', () => {
  function renderOne(policy: PolicyRecord) {
    return render(
      <PolicyTable
        title=""
        policies={[policy]}
        structure={structure}
        clientId="client-1"
        onEdit={vi.fn()}
        onArchive={vi.fn()}
        onReinstate={vi.fn()}
        onDelete={vi.fn()}
        formatFieldValue={money}
        amountsHeading="Benefits"
      />,
    );
  }

  it('says the purpose in the heading strip, once, and who the proceeds go to', () => {
    renderOne(keyPerson);
    const schedule = screen.getByRole('article', { name: 'Discovery 6100229741' });
    const strip = schedule.querySelector('header') as HTMLElement;
    expect(within(strip).getByText('Purpose')).toBeTruthy();
    expect(within(strip).getByText('Key person')).toBeTruthy();
    expect(within(schedule).getAllByText('Key person')).toHaveLength(1);
    expect(within(schedule).getByRole('heading', { name: 'Proceeds paid to' })).toBeTruthy();
    expect(within(schedule).getByText('Francisco Holdings (Pty) Ltd')).toBeTruthy();
  });

  it('says no one is captured to receive the proceeds of business cover, not "beneficiaries"', () => {
    const onEdit = vi.fn();
    const noPayee: PolicyRecord = {
      ...buyAndSell,
      data: { ...buyAndSell.data, benes: '' },
    };
    render(
      <PolicyTable
        title=""
        policies={[noPayee]}
        structure={structure}
        clientId="client-1"
        onEdit={onEdit}
        onArchive={vi.fn()}
        onReinstate={vi.fn()}
        onDelete={vi.fn()}
        formatFieldValue={money}
        amountsHeading="Benefits"
      />,
    );
    const schedule = screen.getByRole('article', { name: 'Sanlam 51023341' });
    expect(within(schedule).getByRole('heading', { name: 'Proceeds paid to' })).toBeTruthy();
    expect(within(schedule).getByText('No one captured to receive the proceeds')).toBeTruthy();
    expect(within(schedule).queryByText('No beneficiaries captured')).toBeNull();
    within(schedule).getByRole('button', { name: 'Add who is paid' }).click();
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
  });

  it('says nothing about the purpose of personal cover', () => {
    renderOne(personal);
    const schedule = screen.getByRole('article', { name: 'BrightRock 700056377' });
    expect(within(schedule).queryByText('Purpose')).toBeNull();
    expect(within(schedule).queryByText('Personal')).toBeNull();
    expect(within(schedule).getByRole('heading', { name: 'Beneficiaries' })).toBeTruthy();
  });
});
