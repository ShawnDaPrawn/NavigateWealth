import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { RecipientsManager } from '../RecipientsManager';
import { RecipientsStepView } from '../RecipientsStepView';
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
const list = (): SignerFormData[] => changed.mock.lastCall?.[0];
const search = () => {
  fireEvent.focus(input(/Search by name/));
  return input(/Search by name/);
};
function Editor({
  initial = [],
  placesOnly,
}: {
  initial?: SignerFormData[];
  placesOnly?: boolean;
}) {
  const [signers, setSigners] = useState(initial);
  return (
    <RecipientsManager
      signers={signers}
      placesOnly={placesOnly}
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

const existing = {
  name: 'Taylor West',
  email: context.email,
  otpRequired: true,
  order: 1,
  clientId: context.id,
  isSystemClient: true,
};
const manual = { name: 'Robin', email: 'robin@example.test', order: 2, otpRequired: false };
/** A place that a template left open. */
const place: SignerFormData = {
  recipientKey: 'r_1',
  name: '',
  email: '',
  role: 'First Life Assured',
  kind: 'signer',
  order: 1,
  otpRequired: false,
};

async function selectFirst() {
  render(<Editor />);
  click('Add your first recipient');
  search();
  fireEvent.click(await screen.findByText(context.email));
  expect(input(/e.g. 1234/).value).toBe('test-ref');
}

describe('what belongs to one person', () => {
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
        // A client can be selected by name from more than one matching record.
        const box = search();
        if (mode === 'a new search') write(box, other.email);
        fireEvent.click(screen.getByText(other.email));
      }
      expect(input(/e.g. 1234/).value).toBe('');
      expect(input(/082/).value).toBe('');
      expect(check(/consents to SMS/).disabled).toBe(true);
      submit();
      expect(list()).toEqual([
        expect.objectContaining({
          name: other.name,
          email: other.email,
          clientId: mode === 'manual entry' ? undefined : other.id,
          isSystemClient: mode !== 'manual entry',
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
    expect(list()).toEqual([
      expect.objectContaining({
        clientId: context.id,
        accessCode: 'test-ref',
        phone: '080 000 0001',
        smsOptIn: true,
      }),
    ]);
  });

  it('is dropped with a new address, and replaced when a client is chosen instead', async () => {
    render(<Editor />);
    click('Add your first recipient');
    click('Enter Manually');
    write(input(/John Smith/), manual.name);
    write(input(/john@example/), manual.email);
    const fill = () => {
      write(input(/e.g. 1234/), 'private');
      write(input(/082/), '080 000 0000');
      fireEvent.click(check(/consents to SMS/));
    };
    fill();
    write(input(/john@example/), other.email);
    expect(input(/e.g. 1234/).value).toBe('');
    expect(input(/082/).value).toBe('');
    expect(check(/consents to SMS/).disabled).toBe(true);
    fill();
    click('Select from System');
    // Nobody else was chosen yet: whoever was typed is still on the document.
    expect(screen.getByText(manual.name)).toBeTruthy();
    search();
    fireEvent.click(await screen.findByText(context.email));
    expect(input(/e.g. 1234/).value).toBe('test-ref');
    expect(input(/082/).value).toBe('');
    expect(list()).toEqual([
      expect.objectContaining({ name: 'Taylor West', clientId: context.id, smsOptIn: false }),
    ]);
  });
});

describe('what a recipient does', () => {
  it('asks somebody who only gets a copy for no role, code or number', async () => {
    render(<Editor />);
    click('Add your first recipient');
    fireEvent.click(screen.getByText('Receives a copy'));
    search();
    fireEvent.click(await screen.findByText(context.email));
    expect(screen.queryByText('Signing Role')).toBeNull();
    expect(screen.queryByPlaceholderText(/e.g. 1234|082/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    submit();
    expect(list()).toEqual([
      expect.objectContaining({
        kind: 'cc',
        role: 'Receives a copy',
        otpRequired: false,
        accessCode: undefined,
        smsOptIn: false,
      }),
    ]);
    expect(screen.getByText('Receives copy')).toBeTruthy();
    expect(screen.queryByText('Signer')).toBeNull();
    expect(screen.queryByText('Secured')).toBeNull();
  });

  it('calls a witness a witness, and secures whoever signs after all', () => {
    render(<Editor initial={[{ ...manual, kind: 'cc', role: 'Signer' }]} />);
    click('Edit Robin');
    fireEvent.click(screen.getByText('Witness'));
    expect(check(/Require OTP/).getAttribute('aria-checked')).toBe('true');
    click('Save Changes');
    expect(list()).toEqual([
      expect.objectContaining({ kind: 'witness', role: 'Witness', otpRequired: true }),
    ]);
    expect(screen.getAllByText('Witness')).toHaveLength(1);
  });

  it('keeps a role that somebody chose, also one that is not on the list', () => {
    render(
      <Editor
        initial={[
          { ...existing, role: 'Client' },
          { ...manual, role: 'Premium Payer' },
        ]}
      />,
    );
    click('Edit Taylor West');
    expect(screen.getByRole('combobox', { name: 'Signing Role' }).textContent).toBe('Client');
    click('Save Changes');
    click('Edit Robin');
    fireEvent.click(screen.getByText('Witness'));
    click('Save Changes');
    expect(list().map(({ role }) => role)).toEqual(['Client', 'Premium Payer']);
    expect(screen.getByText('Premium Payer')).toBeTruthy();
  });
});

describe('the clients offered', () => {
  it.each(['submitted', 'not_started', 'approved'])(
    'include one whose application is %s',
    async (application_status) => {
      // Nearly every client of a practice that imported its book is 'submitted'.
      directory.mockResolvedValue({ users: [{ ...other, application_status }] });
      render(<Editor />);
      click('Add your first recipient');
      search();
      fireEvent.click(await screen.findByText(other.email));
      submit();
      expect(list()).toEqual([
        expect.objectContaining({ clientId: other.id, isSystemClient: true }),
      ]);
    },
  );

  it('are everybody with an open account and an address who is not on the document', async () => {
    directory.mockResolvedValue({
      clients: [
        first,
        other,
        { id: 'noemail', name: 'Missing Address' },
        { id: 'spouse', name: 'Ada West', email: context.email },
        { id: 'x1', email: 'x1@example.test', deleted: true },
        { id: 'x2', email: 'x2@example.test', suspended: true },
        { id: 'x3', email: 'x3@example.test', account_status: 'closed' },
        { id: 'x4', email: 'x4@example.test', application_status: 'declined' },
        {
          id: 'new',
          email: 'new@example.test',
          user_metadata: { firstName: 'Alex', surname: 'Reed' },
        },
      ],
    });
    render(<Editor initial={[existing]} />);
    click('Add Recipient');
    const box = search();
    await screen.findByText(other.email);
    expect(screen.queryByText('Missing Address')).toBeNull();
    expect(screen.queryByText(/^x\d@example.test$/)).toBeNull();
    expect(screen.getAllByText('Taylor West')).toHaveLength(1);
    // Two people can share an address.
    expect(screen.getByText('Ada West')).toBeTruthy();
    write(box, 'absent');
    expect(screen.getByText('No matching clients found')).toBeTruthy();
    write(box, 'new@');
    expect(screen.getByText('Alex Reed')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Alex Reed')).toBeNull();
    submit();
    expect(screen.getByText(/Please select a client/)).toBeTruthy();
    click('Cancel');
    expect(changed).not.toHaveBeenCalled();
  });

  it('come with the name and ID number that were corrected last', async () => {
    directory.mockResolvedValue({
      users: [
        {
          id: 'c9',
          email: 'zoe@example.test',
          name: 'Zoe Old',
          user_metadata: { firstName: 'Zoe', surname: 'Old' },
          profile: {
            lastName: 'New',
            idNumber: 'corrected',
            personalInformation: { firstName: 'Zoë', lastName: 'Old', idNumber: 'mistyped' },
          },
        },
      ],
    });
    render(<Editor />);
    click('Add your first recipient');
    search();
    fireEvent.click(await screen.findByText('Zoë New'));
    submit();
    expect(list()).toEqual([expect.objectContaining({ name: 'Zoë New', accessCode: 'corrected' })]);
  });

  it('can be asked for again when they could not be loaded', async () => {
    directory.mockRejectedValueOnce(new Error('offline'));
    render(<Editor />);
    click('Add your first recipient');
    search();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(context.email)).toBeTruthy();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(directory).toHaveBeenCalledTimes(2);
  });
});

describe('adding and changing', () => {
  it('stays open until the details can be used', () => {
    render(<Editor initial={[existing]} />);
    click('Add Recipient');
    click('Enter Manually');
    submit();
    expect(screen.getByText('Name is required')).toBeTruthy();
    expect(screen.getByText('Email is required')).toBeTruthy();
    const email = input(/john@example/);
    write(email, 'bad');
    expect(screen.getByText('Invalid email address')).toBeTruthy();
    write(input(/John Smith/), 'TAYLOR west ');
    write(email, context.email.toUpperCase());
    submit();
    expect(screen.getByText('This recipient has already been added')).toBeTruthy();
    // The same address for somebody else: a couple with one mailbox.
    write(input(/John Smith/), '  Robin  ');
    submit();
    expect(screen.queryByText('This recipient has already been added')).toBeNull();
    expect(list()).toEqual([
      existing,
      expect.objectContaining({ name: 'Robin', email: context.email.toUpperCase(), order: 2 }),
    ]);
  });

  it('loses nobody who is half typed, and keeps the keyboard in the field', () => {
    render(<Editor initial={[existing]} />);
    click('Add Recipient');
    click('Enter Manually');
    const name = input(/John Smith/);
    name.focus();
    write(name, 'R');
    // The wizard can move on, or the draft be saved, from here.
    expect(list()).toEqual([existing, expect.objectContaining({ name: 'R', email: '' })]);
    expect(document.activeElement).toBe(name);
    write(name, '');
    expect(list()).toEqual([existing]);
    expect(document.activeElement).toBe(name);
    write(name, 'Robin');
    click('Cancel');
    expect(list()).toEqual([existing]);
  });

  it('puts back what was there when a change is cancelled', async () => {
    render(<Editor initial={[existing, manual]} />);
    click('Edit Robin');
    write(input(/John Smith/), 'Someone Else');
    write(input(/john@example/), 'else@example.test');
    expect(list()[1]).toMatchObject({ name: 'Someone Else' });
    click('Close');
    expect(list()).toEqual([existing, manual]);
    click('Edit Robin');
    click('Select from System');
    search();
    fireEvent.click(await screen.findByText(other.email));
    expect(list()[1]).toMatchObject({ clientId: other.id });
    click('Cancel');
    expect(list()).toEqual([existing, manual]);
  });

  it('fills a template’s open place with a client, who keeps its role and its fields', async () => {
    render(<Editor initial={[place]} />);
    expect(screen.getByRole('heading', { name: 'First Life Assured 1' })).toBeTruthy();
    expect(screen.getByText('Add a name and a valid email address')).toBeTruthy();
    click('Edit First Life Assured 1');
    click('Save Changes');
    expect(screen.getByText(/Please select a client/)).toBeTruthy();
    search();
    fireEvent.click(await screen.findByText(context.email));
    click('Save Changes');
    expect(list()).toEqual([
      expect.objectContaining({
        recipientKey: 'r_1',
        role: 'First Life Assured',
        name: 'Taylor West',
        clientId: context.id,
      }),
    ]);
    expect(screen.queryByText('Add a name and a valid email address')).toBeNull();
  });

  it('asks a template only what each recipient does', () => {
    render(<Editor placesOnly />);
    click('Add your first recipient');
    expect(directory).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/filled in each time the template is used/)).toBeTruthy();
    submit();
    click('Add Recipient');
    fireEvent.click(screen.getByText('Witness'));
    submit();
    expect(list()).toEqual([
      expect.objectContaining({ name: '', role: 'Signer', kind: 'signer', order: 1 }),
      expect.objectContaining({ name: '', role: 'Witness', kind: 'witness', order: 2 }),
    ]);
    expect(screen.queryByText('Add a name and a valid email address')).toBeNull();
    click('Edit Witness 2');
    fireEvent.click(check(/Require OTP/));
    click('Save Changes');
    click('Add Recipient');
    click('Cancel');
    expect(list()).toEqual([
      expect.objectContaining({ role: 'Signer', otpRequired: true }),
      expect.objectContaining({ role: 'Witness', otpRequired: false }),
    ]);
  });
});

it.each([true, false])('the wizard asks who a recipient is, but for a template (%s)', (is) => {
  render(
    <RecipientsStepView
      signers={[]}
      onSignersChange={changed}
      isTemplateBuilder={is}
      autoPopulateSuggestedFields
      onAutoPopulateChange={vi.fn()}
    />,
  );
  click('Add your first recipient');
  expect(screen.queryByText('Select from System') === null).toBe(is);
});

it('retains system identity and keeps order contiguous across keyboard, drag and removal', () => {
  render(<Editor initial={[existing, manual]} />);
  expect(screen.getByText(/previous signer completes/)).toBeTruthy();
  click('Edit Taylor West');
  // A client's details come from their record: they are shown, not typed.
  for (const value of [existing.name, existing.email]) expect(screen.getByText(value)).toBeTruthy();
  expect(screen.queryByPlaceholderText(/John Smith|john@example/)).toBeNull();
  click('Save Changes');
  expect(list()).toEqual([existing, manual]);
  expect(button('Move Taylor West up').disabled).toBe(true);
  click('Move Robin up');
  expect(list()).toEqual([
    { ...manual, order: 1 },
    { ...existing, order: 2 },
  ]);
  const row = (name: string) => screen.getByText(name).closest<HTMLElement>('[draggable]')!;
  fireEvent.dragStart(row('Robin'), { dataTransfer: {} });
  fireEvent.dragOver(row('Taylor West'));
  expect(list()).toEqual([existing, manual]);
  click('Move Taylor West down');
  fireEvent.click(within(row('Taylor West')).getByRole('button', { name: /Remove/ }));
  expect(list()).toEqual([{ ...manual, order: 1 }]);
  click('Edit Robin');
  write(input(/John Smith/), 'R');
  write(input(/john@example/), 'r@example.test');
  write(input(/e.g. 1234/), 'code');
  click('Save Changes');
  expect(list()).toEqual([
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
