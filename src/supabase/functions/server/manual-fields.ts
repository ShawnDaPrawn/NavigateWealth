/**
 * The text of a procedure, as staff, Vasco and agents read it. The operating
 * manual's editor (`operating-manual/validation.ts`) and agents' suggestions
 * (`vault-procedure-suggestions.ts`) both check it here, so a suggestion can
 * always be published as it stands.
 */
import { z } from 'npm:zod@4.6.7';

// Catches common pastes. Whoever writes a procedure must still leave client information out.
const sensitive =
  /\b(?:password|passcode|otp|pin|username|secret|api[ _-]?key)\s*[:=]\s*\S|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}|\b\d{10,16}\b|[^\s@]{1,64}@[^\s@.]+\.[^\s@]+|https?:\/\/[^/\s]+@/i;
const field = (size: number) =>
  z
    .string()
    .trim()
    .max(size)
    .refine((s) => !sensitive.test(s), 'Remove login details, codes and personal data.');

export const procedureFields = {
  title: field(140).min(1),
  category: field(80),
  whenToUse: field(600),
  requirements: field(1500),
  steps: z.array(field(500).min(1)).max(30),
  stopWhen: field(1000),
  completion: field(1000),
};

export const procedureText = z.object(procedureFields).strict();
