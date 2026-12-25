/**
 * SingleClientForm — unit + render tests (Phase 4 coverage push).
 *
 * Focus is the compliance-critical pure helpers the form exports:
 *   - validateSaIdNumber: SA ID structure + Luhn checksum, with DOB + gender
 *     extraction and century inference. Getting this wrong means accepting an
 *     invalid client identity (a KYC failure) or rejecting a valid one.
 *   - computeAge: age from an ISO DOB, including the "birthday not yet reached
 *     this year" decrement.
 * Form tests cover confirmed consent, identity checks and mailbox ownership.
 *
 * SA ID fixtures below are real, Luhn-valid numbers computed for these tests:
 *   9001010000080 — DOB 1990-01-01, female
 *   9001015000085 — DOB 1990-01-01, male (gender digit >= 5)
 *   1005150000089 — DOB 2010-05-15, female (2000s century branch)
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { APIError } from '@/utils/api/client';
import { toast } from 'sonner';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api/client')>();
  return { ...actual, api: { post } };
});
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
  }
  Element.prototype.scrollIntoView = vi.fn();
});

import { validateSaIdNumber, computeAge, SingleClientForm } from '../SingleClientForm';

describe('validateSaIdNumber (structure + Luhn checksum)', () => {
  it('accepts a valid female SA ID and extracts DOB + gender', () => {
    const r = validateSaIdNumber('9001010000080');
    expect(r.valid).toBe(true);
    expect(r.dob).toBe('1990-01-01');
    expect(r.gender).toBe('Female');
  });

  it('reads Male from a gender digit >= 5', () => {
    const r = validateSaIdNumber('9001015000085');
    expect(r.valid).toBe(true);
    expect(r.gender).toBe('Male');
  });

  it('infers the 2000s century when YY <= the current 2-digit year', () => {
    const r = validateSaIdNumber('1005150000089');
    expect(r.valid).toBe(true);
    expect(r.dob).toBe('2010-05-15');
  });

  it('tolerates internal whitespace', () => {
    expect(validateSaIdNumber('900101 0000 080').valid).toBe(true);
  });

  it('rejects a wrong length', () => {
    const r = validateSaIdNumber('12345');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/13 digits/i);
  });

  it('rejects non-numeric characters', () => {
    const r = validateSaIdNumber('90010100000X0');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/only digits/i);
  });

  it('rejects an impossible month', () => {
    const r = validateSaIdNumber('9013010000080');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/month/i);
  });

  it('rejects an impossible day', () => {
    const r = validateSaIdNumber('9001320000080');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/day/i);
  });

  it('rejects a date that does not exist (e.g. 30 February)', () => {
    const r = validateSaIdNumber('9002300000080');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/date of birth/i);
  });

  it('rejects a bad Luhn checksum (otherwise-valid number)', () => {
    const r = validateSaIdNumber('9001010000081');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/checksum/i);
  });
});

describe('computeAge', () => {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-02T12:00:00Z'));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it('computes age when the birthday has already passed this year', () => {
    expect(computeAge('1990-03-15')).toBe(36);
  });

  it('decrements when the birthday is still ahead this year', () => {
    expect(computeAge('1990-09-15')).toBe(35);
  });

  it('returns null for an unparseable date', () => {
    expect(computeAge('not-a-date')).toBeNull();
  });
});

describe('SingleClientForm (render)', () => {
  it('renders the client intake form fields', () => {
    render(<SingleClientForm onSuccess={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByText(/first name/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/last name/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/id \/ passport number/i).length).toBeGreaterThan(0);
  });
});

const addPath = '/admin/onboarding/add';
const releasePath = '/admin/onboarding/link-shared-mailbox';
const mailbox = 'family@example.test';
const application = { success: true, applicationNumber: 'APP-41' };
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name = 'Create client') => fireEvent.click(button(name));
const group = (name: string) => screen.getByText(name, { selector: 'label' }).parentElement!;
const input = (name: string) => group(name).querySelector('input')!;
function enter(name: string, value: string) {
  const field = input(name);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}
async function select(name: string, option: string) {
  fireEvent.keyDown(within(group(name)).getByRole('combobox'), { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
}
function show() {
  const callbacks = { onSuccess: vi.fn(), onClose: vi.fn() };
  render(<SingleClientForm {...callbacks} />);
  return callbacks;
}
function requiredFields() {
  enter('First name', 'Lee');
  enter('Last name', "O'Neil");
  enter('Email address', mailbox);
  enter('Cellphone number', '+27 82 123 4567');
}
const consent = () => fireEvent.click(screen.getByRole('checkbox', { name: /obtained consent/ }));

beforeEach(() => {
  vi.clearAllMocks();
  post.mockReset().mockResolvedValue(application);
});

describe('creating a client', () => {
  it('focuses the first invalid field and waits for explicit consent before creating an account', async () => {
    const { onSuccess, onClose } = show();
    click();
    expect(screen.getByText('Fix 5 fields to add the client.')).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(input('First name')));
    requiredFields();
    expect(screen.getByText('60% complete')).toBeTruthy();
    expect(screen.getByText('Name provided')).toBeTruthy();
    expect(screen.getByText('Contact provided')).toBeTruthy();
    click();
    expect(toast.error).toHaveBeenCalledWith(
      'Please confirm you have obtained consent from this client',
    );
    expect(screen.getByText('Fix 1 field to add the client.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    consent();
    click();
    expect(button('Creating').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(
      addPath,
      expect.objectContaining({
        firstName: 'Lee',
        lastName: "O'Neil",
        emailAddress: mailbox,
        cellphoneNumber: '+27 82 123 4567',
        adminConsentConfirmed: true,
      }),
    );
    expect(post.mock.calls[0][1]).not.toHaveProperty('emailIsShared');
    expect(toast.success).toHaveBeenCalledWith('Client added successfully. Application: APP-41');
  });

  it('fills a blank birth date and gender from a valid ID and sends the selected profile details', async () => {
    const { onSuccess } = show();
    requiredFields();
    consent();
    await select('Title', 'Dr');
    await select('ID type', 'SA ID Number');
    enter('ID / passport number', '9001010000081');
    expect(screen.getByText(/checksum is invalid/)).toBeTruthy();
    expect(input('Date of birth').value).toBe('');
    enter('ID / passport number', '9001010000080');
    expect(input('Date of birth').value).toBe('1990-01-01');
    expect(screen.getByText('Female')).toBeTruthy();
    expect(screen.getByText(/auto-populated from the SA ID/)).toBeTruthy();
    await select('Marital status', 'Married');
    click();
    expect(screen.getByText(/Marital regime is required/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await select('Marital regime', 'In Community of Property');
    await select('Province', 'Western Cape');
    await select('Employment status', 'Self-Employed');
    const fields = [
      ['Middle name', 'middleName', 'Jean'],
      ['Nationality', 'nationality', 'South African'],
      ['Tax number', 'taxNumber', '0123456789'],
      ['Alternative email', 'alternativeEmail', 'other@example.test'],
      ['WhatsApp number', 'whatsappNumber', '0821234567'],
      ['Address line 1', 'residentialAddressLine1', '8 Example Street'],
      ['Address line 2', 'residentialAddressLine2', 'Flat 2'],
      ['City', 'residentialCity', 'Cape Town'],
      ['Postal code', 'residentialPostalCode', '8001'],
      ['Job title', 'jobTitle', 'Designer'],
      ['Employer name', 'employerName', 'Example Studio'],
      ['Financial goals', 'financialGoals', 'Retirement planning'],
    ] as const;
    for (const [label, , value] of fields) enter(label, value);
    expect(screen.getByText('100% complete')).toBeTruthy();
    click();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(post.mock.calls[0][1]).toMatchObject({
      ...Object.fromEntries(fields.map(([, key, value]) => [key, value])),
      title: 'Dr',
      idType: 'sa_id',
      idNumber: '9001010000080',
      gender: 'Female',
      dateOfBirth: '1990-01-01',
      maritalStatus: 'Married',
      maritalRegime: 'In Community of Property',
      residentialProvince: 'Western Cape',
      employmentStatus: 'self-employed',
    });
  });

  it('keeps manually entered identity details and revalidates the number when switching document types', async () => {
    show();
    requiredFields();
    consent();
    enter('Date of birth', '1991-01-01');
    await select('Gender', 'Male');
    await select('ID type', 'SA ID Number');
    enter('ID / passport number', '9001010000080');
    expect(screen.getByText(/does not match the Date of Birth/)).toBeTruthy();
    expect(input('Date of birth').value).toBe('1991-01-01');
    enter('Date of birth', '1990-01-01');
    click();
    expect(screen.getByText(/indicates Female, but Gender is set to Male/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await select('ID type', 'Passport');
    await waitFor(() => expect(screen.queryByText(/indicates Female/)).toBeNull());
    enter('ID / passport number', 'P123456');
    enter('Country', 'United Kingdom');
    enter('Postal code', 'NW1 6XE');
    await select('Marital status', 'Life Partner');
    click();
    expect(screen.getByText(/Marital regime is required/)).toBeTruthy();
    await select('Marital status', 'Single');
    expect(screen.queryByText('Marital regime')).toBeNull();
    click();
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(post.mock.calls[0][1]).toMatchObject({
      idType: 'passport',
      gender: 'Male',
      residentialPostalCode: 'NW1 6XE',
    });
  });
});

describe('shared mailbox decisions', () => {
  const holder = { id: 'owner-1', name: 'Jo', isClient: true };
  const duplicate = (conflictingClient?: typeof holder) =>
    new APIError('Email already used', 409, undefined, {
      errorCode: 'EMAIL_EXISTS',
      conflictingClient,
    });

  async function conflict(owner?: typeof holder) {
    const callbacks = show();
    post.mockRejectedValueOnce(duplicate(owner));
    requiredFields();
    consent();
    click();
    await screen.findByText(mailbox + ' is already a sign-in address');
    expect(toast.error).not.toHaveBeenCalled();
    expect(callbacks.onClose).not.toHaveBeenCalled();
    return callbacks;
  }

  it('links the new client to the confirmed mailbox owner and explains the sign-in alias', async () => {
    const { onSuccess } = await conflict(holder);
    const alias = 'family+lee@example.test';
    post.mockResolvedValueOnce({ ...application, signInEmail: alias, contactEmail: mailbox });
    enter('Relationship to the mailbox owner', '  Daughter  ');
    click('Jo owns it');
    expect(button('Working').disabled).toBe(true);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(post).toHaveBeenLastCalledWith(addPath, {
      ...post.mock.calls[0][1],
      emailIsShared: true,
      sharedEmailOwnerUserId: holder.id,
      relationshipToEmailOwner: 'Daughter',
    });
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining('sign in as ' + alias + '; mail goes to ' + mailbox),
    );
  });

  it('waits for the current holder to move before retrying an ordinary create', async () => {
    const { onSuccess } = await conflict(holder);
    post.mockRejectedValueOnce(new Error('Could not move account'));
    enter('Relationship to the mailbox owner', ' Child ');
    click('Lee owns it');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not move account'));
    expect(post).toHaveBeenLastCalledWith(releasePath, {
      userId: holder.id,
      relationship: 'Child',
    });
    expect(post).toHaveBeenCalledTimes(2);
    expect(onSuccess).not.toHaveBeenCalled();
    click('Lee owns it');
    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(post.mock.calls.map(([path]) => path)).toEqual([
      addPath,
      releasePath,
      releasePath,
      addPath,
    ]);
    expect(post.mock.calls[3][1]).toEqual(post.mock.calls[0][1]);
    expect(screen.queryByText(/already a sign-in address/)).toBeNull();
  });

  it('protects staff sign-ins and lets the adviser correct the address instead', async () => {
    await conflict({ ...holder, isClient: false });
    expect(screen.getByText(/held by a staff account/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lee owns it' })).toBeNull();
    click('Use a different email');
    enter('Email address', 'lee@example.test');
    click();
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(post).toHaveBeenLastCalledWith(
      addPath,
      expect.objectContaining({ emailAddress: 'lee@example.test' }),
    );
    expect(post.mock.calls[1][1]).not.toHaveProperty('emailIsShared');
  });

  it('does not move an unknown owner or treat a repeated conflict as success', async () => {
    const { onClose } = await conflict();
    expect(screen.getByText(/Another client already signs in/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lee owns it' })).toBeNull();
    post.mockRejectedValueOnce(duplicate());
    click('The existing client owns it');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Email already used'));
    expect(post.mock.calls[1][1].sharedEmailOwnerUserId).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the form open on an ordinary server refusal and supports cancellation', async () => {
    const { onClose, onSuccess } = show();
    requiredFields();
    consent();
    post.mockResolvedValueOnce({ success: false, error: 'Application limit reached' });
    click();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Application limit reached'));
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    click('Cancel');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
