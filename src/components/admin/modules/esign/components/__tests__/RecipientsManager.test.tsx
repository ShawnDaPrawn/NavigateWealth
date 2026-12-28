import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RecipientsManager } from '../RecipientsManager';
import type { SignerFormData } from '../../types';

const directory = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/clientDirectory', () => ({ fetchClientDirectory: directory }));
const context = {
  id: 'client1',
  firstName: 'Taylor',
  lastName: 'West',
  email: 'taylor@example.test',
};
const other = {
  id: 'client2',
  email: 'sam@example.test',
  name: 'Taylor Westley',
  application_status: 'pending',
};
const first = {
  ...context,
  profile: { personalInformation: { ...context, idNumber: 'test-ref' } },
};
const changed = vi.fn();
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (label: string) => fireEvent.click(button(label));
const input = (label: RegExp) => screen.getByPlaceholderText<HTMLInputElement>(label);
const write = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const check = (name: RegExp) => screen.getByRole<HTMLButtonElement>('checkbox', { name });
const submit = () => click('Add Recipient');
function Editor({ initial = [] }: { initial?: SignerFormData[] }) {
  const [signers, setSigners] = useState(initial);
  return (
    <RecipientsManager
      signers={signers}
      onChange={(next) => {
        setSigners(next);
        changed(next);
      }}
    />
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  directory.mockResolvedValue({ users: [first, other] });
});
afterEach(cleanup);

async function selectFirst() {
  render(<Editor />);
  click('Add your first recipient');
  fireEvent.focus(input(/Search by name/));
  fireEvent.click(await screen.findByText(context.email));
  expect(input(/e.g. 1234/).value).toBe('test-ref');
}

it.each(['a new search', 'direct selection', 'manual entry'])(
  'clears the prior client’s access code and SMS choice on %s',
  async (mode) => {
    await selectFirst();
    write(input(/082/), '080 000 0000');
    fireEvent.click(check(/consents to SMS/));
    expect(check(/consents to SMS/).getAttribute('aria-checked')).toBe('true');
    if (mode === 'manual entry') {
      click('Enter Manually');
      write(input(/John Smith/), other.name);
      write(input(/john@example/), other.email);
    } else {
      const search = input(/Search by name/);
      if (mode === 'a new search') write(search, 'CLIENT2');
      else {
        // A client can be selected by name from more than one matching record.
        fireEvent.focus(search);
      }
      fireEvent.click(screen.getByText(other.email));
    }
    expect(input(/e.g. 1234/).value).toBe('');
    expect(input(/082/).value).toBe('');
    expect(check(/consents to SMS/).disabled).toBe(true);
    submit();
    expect(changed).toHaveBeenCalledWith([
      expect.objectContaining({
        name: other.name,
        email: other.email,
        accessCode: undefined,
        phone: undefined,
        smsOptIn: false,
        otpRequired: true,
      }),
    ]);
  },
);

it('says that the code is the client’s own number, and else that staff must pass it on', async () => {
  await selectFirst();
  expect(screen.getByText(/The client’s own ID or passport number/)).toBeTruthy();
  write(input(/e.g. 1234/), 'spring');
  expect(screen.queryByText(/The client’s own ID or passport number/)).toBeNull();
  expect(screen.getByText(/Give it to them yourself/)).toBeTruthy();
});

it('requires fresh SMS consent when a nonempty mobile number is replaced', async () => {
  await selectFirst();
  const phone = input(/082/),
    sms = check(/consents to SMS/);
  expect(sms.disabled).toBe(true);
  write(phone, '080 000 0000');
  fireEvent.click(sms);
  write(phone, '080 000 0001');
  expect(sms.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(sms);
  submit();
  expect(changed).toHaveBeenCalledWith([
    expect.objectContaining({
      clientId: context.id,
      accessCode: 'test-ref',
      phone: '080 000 0001',
      smsOptIn: true,
    }),
  ]);
});

it('keeps a CC free of signing codes and restores verification when it becomes a witness', async () => {
  render(<Editor />);
  click('Add your first recipient');
  fireEvent.click(screen.getByText('Receives a copy'));
  fireEvent.focus(input(/Search by name/));
  fireEvent.click(await screen.findByText(context.email));
  expect(input(/e.g. 1234/).disabled).toBe(true);
  expect(input(/e.g. 1234/).value).toBe('');
  expect(check(/Require OTP/).disabled).toBe(true);
  expect(screen.queryByText('Signer consents to SMS')).toBeNull();
  fireEvent.click(screen.getByText('Witness'));
  expect(check(/Require OTP/).getAttribute('aria-checked')).toBe('true');
  submit();
  expect(changed).toHaveBeenCalledWith([
    expect.objectContaining({ kind: 'witness', otpRequired: true }),
  ]);
});

const existing = {
  name: 'Taylor West',
  email: context.email,
  otpRequired: true,
  order: 1,
  clientId: context.id,
  isSystemClient: true,
};
const manual = { name: 'Robin', email: 'robin@example.test', order: 2, otpRequired: false };
it.each(['submitted', 'not_started', 'approved'])(
  'offers a client whose application is %s',
  async (application_status) => {
    // Nearly every client of a practice that imported its book is 'submitted'.
    directory.mockResolvedValue({ users: [{ ...other, application_status }] });
    render(<Editor />);
    click('Add your first recipient');
    fireEvent.focus(input(/Search by name/));
    fireEvent.click(await screen.findByText(other.email));
    submit();
    expect(changed).toHaveBeenCalledWith([
      expect.objectContaining({ clientId: other.id, isSystemClient: true }),
    ]);
  },
);

it('excludes closed, declined, missing and already selected addresses from the directory', async () => {
  directory.mockResolvedValue({
    clients: [
      first,
      other,
      { id: 'noemail', name: 'Missing Address' },
      { id: 'duplicate', email: context.email },
      { id: 'x1', email: 'x1@example.test', deleted: true },
      { id: 'x2', email: 'x2@example.test', suspended: true },
      { id: 'x3', email: 'x3@example.test', account_status: 'closed' },
      { id: 'x4', email: 'x4@example.test', application_status: 'declined' },
      {
        id: 'new',
        email: 'new@example.test',
        user_metadata: { firstName: 'Alex', surname: 'Reed', nationalId: 'local' },
      },
    ],
  });
  render(<Editor initial={[existing]} />);
  click('Add Recipient');
  const search = input(/Search by name/);
  fireEvent.focus(search);
  await screen.findByText(other.email);
  expect(screen.queryByText('Missing Address')).toBeNull();
  expect(screen.queryByText(/^x\d@example.test$/)).toBeNull();
  expect(screen.getAllByText(context.email)).toHaveLength(1);
  write(search, 'absent');
  expect(screen.getByText('No matching clients found')).toBeTruthy();
  write(search, 'new@');
  expect(screen.getByText('Alex Reed')).toBeTruthy();
  fireEvent.mouseDown(document.body);
  expect(screen.queryByText('Alex Reed')).toBeNull();
  submit();
  expect(screen.getByText(/Please select a client/)).toBeTruthy();
  click('Cancel');
  expect(changed).not.toHaveBeenCalled();
});

it('rejects invalid and duplicate addresses before adding a copy recipient without signing requirements', async () => {
  render(<Editor initial={[existing]} />);
  click('Add Recipient');
  click('Enter Manually');
  submit();
  expect(screen.getByText('Name is required')).toBeTruthy();
  expect(screen.getByText('Email is required')).toBeTruthy();
  write(input(/John Smith/), '  Robin  ');
  const email = input(/john@example/);
  for (const [value, message] of [
    ['bad', 'Invalid email address'],
    [context.email.toUpperCase(), 'This recipient has already been added'],
  ]) {
    write(email, value);
    submit();
    expect(screen.getByText(message)).toBeTruthy();
    expect(changed).not.toHaveBeenCalled();
  }
  write(email, manual.email);
  write(input(/e.g. 1234/), 'pass');
  write(input(/082/), '080 000 0000');
  fireEvent.click(check(/consents to SMS/));
  fireEvent.click(screen.getByText('Receives a copy'));
  submit();
  expect(changed).toHaveBeenCalledWith([
    existing,
    expect.objectContaining({
      ...manual,
      kind: 'cc',
      smsOptIn: false,
      phone: undefined,
      accessCode: undefined,
    }),
  ]);
  expect(screen.getByText('Receives copy')).toBeTruthy();
});

it('discards contact details when replacing a manual address or switching back to the directory', async () => {
  render(<Editor />);
  click('Add your first recipient');
  click('Enter Manually');
  write(input(/john@example/), manual.email);
  for (const replace of [
    () => write(input(/john@example/), other.email),
    () => click('Select from System'),
  ]) {
    write(input(/e.g. 1234/), 'private');
    write(input(/082/), '080 000 0000');
    fireEvent.click(check(/consents to SMS/));
    replace();
    expect(input(/e.g. 1234/).value).toBe('');
    expect(input(/082/).value).toBe('');
    expect(check(/consents to SMS/).disabled).toBe(true);
  }
  fireEvent.focus(input(/Search by name/));
  fireEvent.click(await screen.findByText(context.email));
  expect(input(/e.g. 1234/).value).toBe('test-ref');
});

it('retains system identity and keeps order contiguous across keyboard, drag and removal', () => {
  render(<Editor initial={[existing, manual]} />);
  expect(screen.getByText(/previous signer completes/)).toBeTruthy();
  click('Edit Taylor West');
  for (const value of [existing.name, existing.email])
    expect(screen.getByDisplayValue<HTMLInputElement>(value).disabled).toBe(true);
  click('Save Changes');
  expect(button('Move Taylor West up').disabled).toBe(true);
  click('Move Robin up');
  expect(changed).toHaveBeenLastCalledWith([
    { ...manual, order: 1 },
    { ...existing, order: 2 },
  ]);
  const row = (name: string) => screen.getByText(name).closest('[draggable]')!;
  fireEvent.dragStart(row('Robin'), { dataTransfer: {} });
  fireEvent.dragOver(row('Taylor West'));
  expect(changed).toHaveBeenLastCalledWith([existing, manual]);
  click('Move Taylor West down');
  click('Remove Taylor West');
  expect(changed).toHaveBeenLastCalledWith([{ ...manual, order: 1 }]);
  click('Edit Robin');
  write(screen.getByDisplayValue(manual.name), 'R');
  write(screen.getByDisplayValue(manual.email), 'r@example.test');
  write(input(/Security code/), 'code');
  fireEvent.click(check(/Require OTP/));
  click('Save Changes');
  expect(changed).toHaveBeenLastCalledWith([
    expect.objectContaining({
      name: 'R',
      email: 'r@example.test',
      accessCode: 'code',
      otpRequired: true,
    }),
  ]);
});

it('prefills a new client draft only once and explains parallel routing', () => {
  const view = render(
    <RecipientsManager signers={[]} onChange={changed} clientContext={context} />,
  );
  expect(changed).toHaveBeenCalledWith([{ ...existing, role: 'Client' }]);
  view.rerender(
    <RecipientsManager
      signers={[existing, manual]}
      onChange={changed}
      disabled
      signingMode="parallel"
      clientContext={context}
    />,
  );
  expect(changed).toHaveBeenCalledOnce();
  expect(screen.getByText(/can sign in any order/)).toBeTruthy();
  expect(button('Add Recipient').disabled).toBe(true);
  expect(screen.queryByRole('button', { name: /Edit|Remove|Move/ })).toBeNull();
});
