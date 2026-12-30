import { describe, expect, it } from 'vitest';
import { TO_WRITE_IN } from '@/shared/forms/blockDetails';
import { prefillData } from '../../components/library/formLibrary';
import { letterFor } from '../letterFor';

const thandi = prefillData({
  id: 'c1',
  firstName: 'Thandi',
  lastName: 'Mokoena',
  email: 'thandi@example.com',
  profile: { title: 'Ms', residentialAddressLine1: '1 Main Road', residentialCity: 'Pretoria' },
});
const blank = prefillData(null);

describe('letterFor', () => {
  it('addresses a letter that names nobody to the chosen client', () => {
    const toThandi = [{ name: 'Ms Thandi Mokoena', address: '1 Main Road\nPretoria' }];
    expect(letterFor({}, thandi).recipients).toEqual(toThandi);
    // The builder starts a letter with one recipient's card, empty.
    const started = { recipients: [{ name: '', title: ' ', company: '', address: '' }] };
    expect(letterFor(started, thandi).recipients).toEqual(toThandi);
    expect(letterFor(started, blank).recipients).toEqual([]);
  });

  it('keeps the recipients a letter names, in the old single fields too', () => {
    const bank = { name: 'The manager', company: 'Made-Up Bank' };
    expect(letterFor({ recipients: [{ name: '' }, bank] }, thandi).recipients).toEqual([bank]);
    expect(letterFor({ recipientName: 'Pat' }, thandi).recipients).toEqual([
      expect.objectContaining({ name: 'Pat' }),
    ]);
  });

  it('fills in the details that its lines name, and leaves the rest of its settings alone', () => {
    const meta = {
      subject: 'Review for {{profile_last_name}}',
      reference: '{{client.idNumber}}',
      recipients: [{ name: 'Care of {{profile_first_name}}', address: '{{client.address}}' }],
      closing: 'Yours sincerely',
      fontSize: 11,
    };
    expect(letterFor(meta, thandi)).toEqual({
      subject: 'Review for Mokoena',
      reference: TO_WRITE_IN,
      recipients: [{ name: 'Care of Thandi', address: '1 Main Road, Pretoria' }],
      closing: 'Yours sincerely',
      fontSize: 11,
    });
    expect(letterFor(meta, blank).subject).toBe(`Review for ${TO_WRITE_IN}`);
  });
});
