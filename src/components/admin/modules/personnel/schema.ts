import { z } from 'zod';
import { checkSaIdNumber } from '../../../../shared/compliance';
import { INVALID_SA_ID_MESSAGE, isPastIsoDate } from './identity';

export const inviteUserSchema = z.object({
  firstName: z.string().min(2, 'First name must be at least 2 characters'),
  lastName: z.string().min(2, 'Last name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  role: z.enum(['admin', 'adviser', 'paraplanner', 'compliance']),
  moduleAccess: z.array(z.string()).optional(),
});

export type InviteUserFormValues = z.infer<typeof inviteUserSchema>;

export const updateProfileSchema = z.object({
  phone: z.string().optional(),
  jobTitle: z.string().optional(),
  role: z.enum(['admin', 'adviser', 'paraplanner', 'compliance']).optional(),
  managerId: z.string().optional().nullable(),
  // Identity, for staff screening. A person has a South African ID or a
  // passport; every field may be left empty.
  idNumber: z
    .string()
    .trim()
    .refine((v) => v === '' || checkSaIdNumber(v).valid, INVALID_SA_ID_MESSAGE)
    .optional(),
  passportNumber: z
    .string()
    .trim()
    .max(30, 'A passport number is at most 30 characters.')
    .regex(/^[A-Za-z0-9 -]*$/, 'Use letters, digits, spaces and hyphens only.')
    .optional(),
  dateOfBirth: z
    .string()
    .trim()
    .refine((v) => v === '' || isPastIsoDate(v), 'Enter a real date that is not in the future.')
    .optional(),
  nationality: z.string().trim().max(80, 'Nationality is at most 80 characters.').optional(),
});

export const commissionSchema = z.object({
  commissionSplit: z.number().min(0).max(100),
  commissionEntity: z.enum(['personal', 'company']),
});
