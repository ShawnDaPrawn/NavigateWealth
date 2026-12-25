/**
 * Characterization net for the `WillDraftingFlow` split.
 * =====================================================
 *
 * 1,605 lines, no tests, and the output is a draft last will and testament.
 * That combination sets the bar: before any of the six wizard steps becomes
 * its own component, the behaviour that decides what ends up in the document
 * has to be written down where a regression would fail loudly.
 *
 * WHAT IS PINNED, AND WHY THESE THINGS
 * ------------------------------------
 * **The step gates.** Each step decides whether Next is enabled, and those
 * rules are the only thing standing between a half-filled form and a submitted
 * draft: a will with no executor named, or with beneficiaries who have no
 * names. Extracting a step into its own component means passing its state and
 * its validity across a new boundary, and a gate wired to the wrong value still
 * renders a perfectly normal-looking button.
 *
 * **The submitted payload.** What the endpoint receives IS the will. Its shape
 * — the executor/alternate split, the guardianship block, the residual
 * instructions — is the deliverable, so it is asserted field by field rather
 * than through a snapshot that would absorb a change silently.
 *
 * **Where it is submitted.** The handler posts to `quote-request/submit` with
 * the public anon key, and carries a comment explaining that this public
 * lead-generation flow must NOT write into an authenticated client's estate
 * records. That is a deliberate boundary, so the destination is pinned too.
 *
 * Written and made green BEFORE the split.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'sonner';
import { render, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { WillDraftingFlow } from '../WillDraftingFlow';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('../../../../utils/supabase/info', () => ({
  projectId: 'test-project',
  publicAnonKey: 'test-anon-key',
}));

const onComplete = vi.fn();
const onBack = vi.fn();

/**
 * The prop is `name`, not `firstName` — the component reads
 * `clientDetails.name` into `personalInfo.firstName`. Worth stating: passing a
 * `clientDetails` without these four keys throws inside the first `useMemo`
 * rather than rendering an empty form.
 */
const CLIENT = { name: '', surname: '', email: '', cellphone: '' };

function setup(clientDetails: Partial<typeof CLIENT> = {}) {
  return render(
    <WillDraftingFlow
      clientDetails={{ ...CLIENT, ...clientDetails } as never}
      onComplete={onComplete}
      onBack={onBack}
    />,
  );
}

/** The Next / Save button in the navigation footer. */
function primaryButton(): HTMLButtonElement {
  const buttons = Array.from(document.querySelectorAll('button'));
  const next = buttons.find((b) => /^Next$/.test((b.textContent ?? '').trim()));
  const save = buttons.find((b) => /Save Will Draft|Saving Draft/.test(b.textContent ?? ''));
  const found = next ?? save;
  expect(found, 'no Next or Save button in the footer').toBeTruthy();
  return found as HTMLButtonElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ success: true }),
  } as Response);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('step 1 will not advance without an identity', () => {
  it('disables Next on an empty form', () => {
    setup();

    expect(primaryButton().disabled).toBe(true);
  });

  it.each<[string, { first: string; surname?: string }]>([
    ['first name only', { first: 'Zora' }],
    ['first name and surname, no email', { first: 'Zora', surname: 'Mkhize' }],
  ])('stays disabled with %s', (_label, { first, surname }) => {
    const { container } = setup();
    const inputs = Array.from(container.querySelectorAll('input'));
    fireEvent.change(inputs[0], { target: { value: first } });
    if (surname) fireEvent.change(inputs[1], { target: { value: surname } });

    expect(primaryButton().disabled).toBe(true);
  });

  it('enables Next once first name, surname and email are all present', () => {
    const { container } = setup();
    const inputs = Array.from(container.querySelectorAll('input'));
    fireEvent.change(inputs[0], { target: { value: 'Zora' } });
    fireEvent.change(inputs[1], { target: { value: 'Mkhize' } });
    fireEvent.change(inputs[2], { target: { value: '9001010000000' } });
    // Find the email field by type rather than position.
    const email = inputs.find((i) => i.type === 'email');
    fireEvent.change(email!, { target: { value: 'zora@example.co.za' } });

    expect(primaryButton().disabled).toBe(false);
  });

  it('treats whitespace as absent, not as a value', () => {
    // `.trim()` in the gate — a will named "   " is not a signed will.
    //
    // The email is given a REAL address here on purpose. A jsdom
    // `input[type=email]` silently refuses a whitespace-only value, so setting
    // all three fields to spaces leaves the email empty and the gate closes for
    // that reason instead — the test would then pass with every `.trim()`
    // removed, which is the vacuous shape this whole exercise exists to avoid.
    // With a valid email present, the name fields are the only thing holding
    // the gate shut, and they hold it shut only because of `.trim()`.
    const { container } = setup();
    const inputs = Array.from(container.querySelectorAll('input'));
    fireEvent.change(
      inputs.find((i) => i.type === 'email')!,
      {
        target: { value: 'zora@example.co.za' },
      },
    );
    fireEvent.change(inputs[0], { target: { value: '   ' } });
    fireEvent.change(inputs[1], { target: { value: '   ' } });

    expect(primaryButton().disabled).toBe(true);
  });

  it('prefills from clientDetails when the caller supplies them', () => {
    const { container } = setup({
      name: 'Zora',
      surname: 'Mkhize',
      email: 'zora@example.co.za',
    });

    const inputs = Array.from(container.querySelectorAll('input'));
    expect(inputs[0].value).toBe('Zora');
    expect(primaryButton().disabled).toBe(false);
  });
});

describe('the back control changes meaning on step 1', () => {
  it('calls onBack rather than moving a step', () => {
    setup();

    const cancel = Array.from(document.querySelectorAll('button')).find((b) =>
      /^Cancel$/.test((b.textContent ?? '').trim()),
    );
    expect(cancel, 'step 1 should offer Cancel, not Back').toBeTruthy();
    fireEvent.click(cancel!);

    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('step 2 will not advance without a named executor', () => {
  function toStep2() {
    const view = setup({ name: 'Zora', surname: 'Mkhize', email: 'zora@example.co.za' });
    fireEvent.click(primaryButton());
    return view;
  }

  it('disables Next until the executor has a name', () => {
    const { container } = toStep2();

    expect(primaryButton().disabled).toBe(true);

    const nameField = container.querySelector('input');
    fireEvent.change(nameField!, { target: { value: 'Thandi Nkosi' } });

    expect(primaryButton().disabled).toBe(false);
  });

  it('offers Back rather than Cancel once past step 1', () => {
    toStep2();

    const back = Array.from(document.querySelectorAll('button')).find((b) =>
      /^Back$/.test((b.textContent ?? '').trim()),
    );
    expect(back).toBeTruthy();
    fireEvent.click(back!);

    expect(onBack).not.toHaveBeenCalled();
  });
});

describe('the submitted draft is the deliverable', () => {
  /** Walk the wizard to the final step with the minimum each gate demands. */
  function completeToFinalStep(container: HTMLElement) {
    const inputs = () => Array.from(container.querySelectorAll('input'));

    // Step 1 — identity
    const first = inputs();
    fireEvent.change(first[0], { target: { value: 'Zora' } });
    fireEvent.change(first[1], { target: { value: 'Mkhize' } });
    fireEvent.change(
      first.find((i) => i.type === 'email')!,
      {
        target: { value: 'zora@example.co.za' },
      },
    );
    fireEvent.click(primaryButton());

    // Step 2 — executor
    fireEvent.change(inputs()[0], { target: { value: 'Thandi Nkosi' } });
    fireEvent.click(primaryButton());

    // Step 3 — one named beneficiary
    fireEvent.change(inputs()[0], { target: { value: 'Sipho Mkhize' } });
    fireEvent.click(primaryButton());

    // Step 4 — the minor-children question must be answered either way
    const noButton = Array.from(container.querySelectorAll('button')).find((b) =>
      /^No\b/.test((b.textContent ?? '').trim()),
    );
    expect(noButton, 'step 4 should offer a No answer for minor children').toBeTruthy();
    fireEvent.click(noButton!);
    fireEvent.click(primaryButton());

    // Step 5 — optional
    fireEvent.click(primaryButton());
  }

  it('posts the will to the public quote-request endpoint, not to estate records', async () => {
    // The handler carries a comment saying this public lead-generation flow
    // must not write into an authenticated client's estate records. Pinning the
    // destination keeps that decision from being refactored away quietly.
    const { container } = setup();
    completeToFinalStep(container);

    fireEvent.click(primaryButton());

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0];

    expect(String(url)).toContain('/quote-request/submit');
    expect(String(url)).not.toContain('/fna');
    expect((init as RequestInit).method).toBe('POST');
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: 'Bearer test-anon-key',
    });
  });

  it('carries the identity at the top level and the will underneath productDetails', async () => {
    const { container } = setup();
    completeToFinalStep(container);

    fireEvent.click(primaryButton());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    const body = JSON.parse(
      (vi.mocked(globalThis.fetch).mock.calls[0][1] as RequestInit).body as string,
    );

    expect(body).toMatchObject({
      firstName: 'Zora',
      lastName: 'Mkhize',
      email: 'zora@example.co.za',
      productName: 'Last Will & Testament',
      service: 'estate-planning',
      stage: 'full',
    });
    expect(body.productDetails.willDraft).toBeTruthy();
  });

  it('shapes the will draft the way the document needs it', async () => {
    const { container } = setup();
    completeToFinalStep(container);

    fireEvent.click(primaryButton());
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    const { willDraft } = JSON.parse(
      (vi.mocked(globalThis.fetch).mock.calls[0][1] as RequestInit).body as string,
    ).productDetails;

    expect(willDraft.personalInfo).toMatchObject({ firstName: 'Zora', surname: 'Mkhize' });
    expect(willDraft.executor.primary.fullName).toBe('Thandi Nkosi');
    // No alternate was named, so it is null rather than an empty object.
    expect(willDraft.executor.alternate).toBeNull();
    expect(willDraft.beneficiaries[0].fullName).toBe('Sipho Mkhize');
    expect(willDraft.guardianship).toMatchObject({ hasMinorChildren: false });
    expect(willDraft).toHaveProperty('specialBequests');
    expect(willDraft).toHaveProperty('residualInstructions');
    expect(willDraft).toHaveProperty('funeralWishes');
    expect(willDraft.generatedAt).toEqual(expect.any(String));
  });
});

describe('editing a will draft', () => {
  const originalScroll = HTMLElement.prototype.scrollIntoView;
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    setup({ name: 'Jamie', surname: 'Example', email: 'jamie@example.test' });
  });
  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = originalScroll;
  });

  const click = (name: string, index = 0) =>
    fireEvent.click(screen.getAllByRole('button', { name })[index]);
  const fill = (placeholder: string | RegExp, value: string, index = 0) =>
    fireEvent.change(screen.getAllByPlaceholderText(placeholder)[index], { target: { value } });
  const remove = (label: string) => {
    const header = screen.getByText(label).parentElement!;
    fireEvent.click(within(header).getByRole('button'));
  };
  const select = (name: string, index = 0) => {
    fireEvent.keyDown(screen.getAllByRole('combobox')[index], { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('option', { name }), { key: 'Enter' });
  };
  const draft = (index = 0) =>
    JSON.parse(vi.mocked(globalThis.fetch).mock.calls[index][1]!.body as string).productDetails
      .willDraft;

  function startDistribution() {
    click('Next');
    fill("Executor's full legal name", 'Erin Example');
    click('Next');
    fill("Beneficiary's full name", 'Alex Example');
  }

  it('keeps personal and executor details distinct from their spouse and alternate', async () => {
    select('Single');
    expect(screen.queryByPlaceholderText(/Spouse/)).toBeNull();
    select('Civil Union');
    fill("Spouse's full legal name", 'Sam Example');
    fill(/850101/, '0000000000000');
    fireEvent.change(document.querySelector('input[type="date"]')!, {
      target: { value: '1990-05-07' },
    });
    fill('Full residential address', '1 Example Street');
    fill('+27 82 000 0000', '000001');
    click('Next');
    fill("Alternate executor's name", 'Pat Example');
    fill('+27 82 000 0000', '000002', 1);
    expect(primaryButton().disabled).toBe(true);
    fill("Executor's full legal name", 'Kim Example');
    fill('SA ID number', '1111111111111');
    fill('executor@email.co.za', 'kim@example.test');
    fill('+27 82 000 0000', '000003');
    select('Attorney');
    click('Next');
    fill("Beneficiary's full name", 'Sam Example');
    click('Next');
    click('No');
    click('Next');
    click('Next');
    expect(screen.getByText('Civil Union - Spouse: Sam Example')).toBeTruthy();
    expect(screen.getByText('Alternate: Pat Example')).toBeTruthy();
    click('Save Will Draft');
    await screen.findByText('Will Draft Saved');
    expect(draft().personalInfo).toMatchObject({
      firstName: 'Jamie',
      surname: 'Example',
      cellphone: '000001',
      idNumber: '0000000000000',
      maritalStatus: 'Civil Union',
      spouseName: 'Sam Example',
      address: '1 Example Street',
      dateOfBirth: '1990-05-07',
    });
    expect(draft().executor).toMatchObject({
      primary: {
        fullName: 'Kim Example',
        relationship: 'Attorney',
        email: 'kim@example.test',
        cellphone: '000003',
        idNumber: '1111111111111',
      },
      alternate: { fullName: 'Pat Example', cellphone: '000002' },
    });
    expect(onComplete).not.toHaveBeenCalled();
    click('Return to Estate Planning');
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('counts only primary shares and excludes deleted rows from review and submission', async () => {
    startDistribution();
    const firstShare = screen.getByDisplayValue('100');
    fireEvent.change(firstShare, { target: { value: '' } });
    expect(screen.getByText('0% of 100%')).toBeTruthy();
    fireEvent.change(firstShare, { target: { value: '60' } });
    select('Daughter');
    fill('SA ID number (optional)', '1111111111111');
    click('Add');
    expect(primaryButton().disabled).toBe(true);
    fill("Beneficiary's full name", 'Chris Example', 1);
    const secondShare = screen.getByDisplayValue('0');
    fireEvent.change(secondShare, { target: { value: '50' } });
    expect(screen.getByText('110% of 100%')).toBeTruthy();
    fireEvent.change(secondShare, { target: { value: '40' } });
    click('Add');
    remove('Beneficiary 3');
    click('Add', 1);
    fill("Alternate's full name", 'Robin Example');
    fill('Optional', '2222222222222');
    select('Sibling', 2);
    click('Add', 1);
    remove('Alternate 2');
    expect(screen.getByText('100% of 100%')).toBeTruthy();
    click('Next');
    click('Yes');
    fill("Guardian's full name", 'Removed Guardian');
    click('No');
    click('Next');
    click('Next');
    expect(screen.queryByText('Removed Guardian')).toBeNull();
    expect(screen.getByText('Robin Example')).toBeTruthy();
    expect(screen.getByText('40%')).toBeTruthy();
    click('Save Will Draft');
    await screen.findByText('Will Draft Saved');
    expect(draft().beneficiaries).toMatchObject([
      {
        fullName: 'Alex Example',
        sharePercentage: 60,
        relationship: 'Daughter',
        idNumber: '1111111111111',
      },
      { fullName: 'Chris Example', sharePercentage: 40 },
      {
        fullName: 'Robin Example',
        isAlternate: true,
        relationship: 'Sibling',
        idNumber: '2222222222222',
      },
    ]);
    expect(draft().guardianship).toEqual({ hasMinorChildren: false, guardians: [] });
  });

  it('preserves nominated guardians and conditional gifts through edits and a failed save', async () => {
    startDistribution();
    click('Next');
    expect(primaryButton().disabled).toBe(true);
    click('Yes');
    click('Yes');
    expect(screen.getAllByPlaceholderText("Guardian's full name")).toHaveLength(1);
    click('Add Guardian');
    fill("Guardian's full name", 'Lee Example', 1);
    remove('Guardian 1');
    select('Friend');
    fill('+27 82 000 0000', '000004');
    click('Add');
    fill("Alternate guardian's name", 'Jo Example');
    fill('+27 82 000 0000', '000005', 1);
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    click('Next');
    click('Add Bequest');
    fill(/diamond ring/, 'Book collection');
    click('Add Bequest');
    fill(/diamond ring/, 'Pocket watch', 1);
    remove('Bequest 1');
    fill('Who receives this bequest', 'Alex Example');
    fill(/Only upon/, 'When aged 25');
    fill(/residual estate/, 'Divide equally');
    fill(/cremated/, 'Private service');
    click('Next');
    expect(screen.getByText('Jo Example')).toBeTruthy();
    expect(screen.getByText('Pocket watch')).toBeTruthy();
    expect(screen.queryByText('Book collection')).toBeNull();
    click('Go to previous step');
    expect(screen.getByDisplayValue('When aged 25')).toBeTruthy();
    fill(/cremated/, 'Family service');
    click('Next');
    expect(screen.getByText('Family service')).toBeTruthy();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: false, error: 'Try later' }));
    click('Save Will Draft');
    expect(primaryButton().disabled).toBe(true);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to save will draft', {
        description: 'Try later',
      }),
    );
    expect(screen.queryByText('Will Draft Saved')).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
    click('Save Will Draft');
    await screen.findByText('Will Draft Saved');
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const request of [draft(), draft(1)]) {
      expect(request.guardianship).toMatchObject({
        hasMinorChildren: true,
        guardians: [
          {
            fullName: 'Lee Example',
            relationship: 'Friend',
            cellphone: '000004',
            isAlternate: false,
          },
          { fullName: 'Jo Example', cellphone: '000005', isAlternate: true },
        ],
      });
      expect(request.specialBequests).toMatchObject([
        {
          description: 'Pocket watch',
          beneficiaryName: 'Alex Example',
          conditions: 'When aged 25',
        },
      ]);
      expect(request.residualInstructions).toBe('Divide equally');
      expect(request.funeralWishes).toBe('Family service');
    }
  });
});
