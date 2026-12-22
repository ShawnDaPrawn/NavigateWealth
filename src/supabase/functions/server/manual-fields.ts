/**
 * The text of a procedure, as staff, Vasco and agents read it. The operating
 * manual's editor (`operating-manual/validation.ts`) and agents' suggestions
 * (`vault-procedure-suggestions.ts`) both check it here, so a suggestion can
 * always be published as it stands.
 */
import { z } from 'npm:zod@4.6.5';
import { field } from './task-run-validation.ts';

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
