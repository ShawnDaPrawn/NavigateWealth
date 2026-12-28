import { test, expect } from './fixture';
import { interceptPost } from './post';

test('a tax planning quote validates, retains a failed request and retries against the same lead', async ({
  page,
}) => {
  const contact = {
    firstName: 'Cedar',
    lastName: 'Example',
    email: 'cedar@example.invalid',
    phone: '082 000 0000',
    service: 'tax-planning',
    productName: 'Tax Planning',
  };
  const requests: unknown[] = [];
  await interceptPost(page, '/quote-request/submit', (body) => {
    requests.push(body);
    if (requests.length === 2)
      return { status: 503, json: { error: 'Quote unavailable. Please retry.' } };
    // Two numbers, as the server gives them: the Submissions Manager knows only the second.
    return {
      status: 200,
      json: { success: true, submissionId: 'request-1', submissionEntryId: 'lead-1' },
    };
  });

  await page.goto('/get-quote');
  await page.getByRole('link', { name: 'Get a Tax Planning quote' }).click();
  const form = page.getByRole('form', { name: 'Your details' });
  const proceed = form.getByRole('button', { name: 'Continue to Quote Details' });
  await form.getByLabel('First name').fill('  Cedar  ');
  await form.getByLabel('Surname').fill(contact.lastName);
  await form.getByLabel('Email address').fill('bad-email');
  await form.getByLabel('Contact number').fill(contact.phone);
  await proceed.click();
  await expect(form.getByRole('alert')).toContainText('One field needs your attention');
  expect(requests).toEqual([]);
  await form.getByLabel('Email address').fill(contact.email);
  await proceed.click();
  await expect(page).toHaveURL(/\/get-quote\/tax-planning$/);
  expect(requests).toEqual([{ ...contact, stage: 'initial', website: '' }]);

  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(next).toBeDisabled();
  // Kept while the questions are open, so that going back finds "Your details" filled in.
  const keptContact = () => page.evaluate(() => sessionStorage.getItem('nw_quote_gateway'));
  await expect.poll(keptContact).toContain(contact.email);
  await page.getByRole('button', { name: /Individual Income Tax Return/ }).click();
  await next.click();
  const choose = (question: string, name: string) =>
    page
      .getByRole('radiogroup', { name: question })
      .getByRole('radio', { name, exact: true })
      .click();
  await choose('Taxpayer type', 'Individual');
  await choose('registered with SARS', 'Yes');
  await choose('new submission', 'New submission');
  await choose('Tax year(s) involved', 'Current tax year only');
  await next.click();
  await choose('Estimated annual turnover', 'Under R500,000');
  await choose('foreign income', 'Yes');
  await choose('under SARS audit', 'No');
  await choose('penalties', 'Not sure');
  await next.click();

  const submit = page.getByRole('button', { name: 'Submit Quote Request' });
  await expect(page.getByRole('heading', { name: 'Review & submit' })).toBeVisible();
  await submit.click();
  await expect(page.getByText('Quote unavailable. Please retry.')).toBeVisible();
  const draft = () => page.evaluate(() => sessionStorage.getItem('nw_tax_planning_quote_draft'));
  expect(await draft()).toContain('itr12');
  expect(requests).toHaveLength(2);
  const fullQuote = {
    ...contact,
    stage: 'full',
    parentSubmissionId: 'lead-1',
    productDetails: {
      vertical: 'TaxPlanning',
      selected_type_ids: ['itr12'],
      taxpayer_context: {
        taxpayer_type_id: 'individual',
        sars_registered_id: 'yes',
        submission_status_id: 'new',
        tax_years_id: 'current',
      },
      financial_scope: {
        turnover_band_id: 'under_500k',
        has_foreign_income: 'Yes',
        under_sars_audit: 'No',
        has_penalties_id: 'not_sure',
      },
    },
  };
  expect(requests[1]).toMatchObject(fullQuote);
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Quote request received' })).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[2]).toMatchObject(fullQuote);
  expect(await draft()).toBeNull();
  await expect.poll(keptContact).toBeNull();
});
