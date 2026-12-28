/**
 * The public forms' own email and phone rules, held to the server's: an address
 * the page lets through and the server refuses comes back as "Validation
 * failed", with nothing beside the field to say which answer is wrong.
 */
import { describe, expect, it } from 'vitest';
import { ContactFormSubmitSchema } from '../contact-form-validation.ts';
import { ConsultationRequestSchema } from '../consultation-validation.ts';
import { validateDetails } from '../../../../site/sections/bookingRules';
import { emailError, phoneError } from '../../../../site/sections/formRules';

const ADDRESSES = [
  'thandi@example.com',
  "o'neil.sipho+news@mail.example.co.za",
  // What a phone's keyboard leaves behind: a full stop, a comma, two dots.
  'thandi@example.com.',
  'thandi@example.com,',
  'thandi@example..com',
  'thandi..m@example.com',
  'thandi@example.c',
  'thandi@example',
  'thandi example.com',
];

describe('the public forms and the server agree', () => {
  it.each(ADDRESSES)('on the email address %s', (email) => {
    const accepted = ContactFormSubmitSchema.shape.email.safeParse(email).success;
    expect(emailError(email) === undefined).toBe(accepted);
    const booking = { name: 'Thandi', email, phone: '082 000 0000', notes: '' };
    expect(validateDetails(booking).email === undefined).toBe(accepted);
  });

  it.each(['082 000 0000', '(+27) 12-667-2505', '012.667.2505', '0820000000 x2'])(
    'on the number %s',
    (phone) => {
      const accepted = ContactFormSubmitSchema.shape.phone.safeParse(phone).success;
      expect(ConsultationRequestSchema.shape.phone.safeParse(phone).success).toBe(accepted);
      expect(phoneError(phone) === undefined).toBe(accepted);
    },
  );
});
