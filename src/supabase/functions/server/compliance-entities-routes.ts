/**
 * Compliance API: companies and trusts, and the people behind them.
 *
 * Mounted at /compliance/entities, before /compliance. Every route needs an
 * admin session and a capability on the Compliance module.
 *
 * Audit lines name the entity by id and say what kind of change was made.
 * They never carry a person's name, identity number or date of birth.
 */

import { Hono } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import {
  COMPANY_ROLES,
  ENTITY_KINDS,
  TRUST_ROLES,
  beneficialOwners,
} from '../../../shared/compliance/entities.ts';
import { requireAdmin } from './auth-mw.ts';
import {
  createEntity,
  endEntity,
  getEntity,
  listEntities,
  removeEntity,
  removeRelatedPerson,
  saveRelatedPerson,
  updateEntity,
} from './compliance-entities-service.ts';
import { actor, audit, can } from './compliance-http.ts';
import { asyncHandler } from './error.middleware.ts';
import { body, validateBody } from './validate.ts';

const app = new Hono();
app.use('*', requireAdmin);
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

const text = (max: number) => z.string().trim().max(max);
const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

const detailFields = {
  name: text(200).min(1, 'Enter the name'),
  tradingName: text(200).default(''),
  registrationNumber: text(60).default(''),
  entityType: text(80).min(1, 'Choose the type'),
  country: text(80).default(''),
  registeredAddress: text(400).default(''),
  operatingAddress: text(400).default(''),
  business: text(1000).default(''),
  taxNumber: text(40).default(''),
  listed: z.boolean().default(false),
  exchange: text(120).default(''),
  regulated: z.boolean().default(false),
  regulator: text(120).default(''),
  beneficiariesDetermined: text(1000).default(''),
  contactName: text(160).default(''),
  // Its form is checked with the other details, which say in words what is wrong.
  contactEmail: text(200).default(''),
  contactPhone: text(40).default(''),
  adviserId: text(80).default(''),
};
const createSchema = z.object({
  kind: z.enum(ENTITY_KINDS as unknown as [string, ...string[]]),
  ...detailFields,
});
const updateSchema = z.object(detailFields);

const roles = [...new Set([...COMPANY_ROLES, ...TRUST_ROLES])] as [string, ...string[]];
const personSchema = z.object({
  roles: z.array(z.enum(roles)).min(1, 'Choose at least one role').max(roles.length),
  personType: z.enum(['natural', 'company', 'trust']).default('natural'),
  fullName: text(200).min(1, 'Enter the full name'),
  idNumber: text(40).default(''),
  dateOfBirth: date.default(''),
  nationality: text(80).default(''),
  address: text(400).default(''),
  percentage: z.number().min(0).max(100).nullable().default(null),
  holding: z.enum(['', 'direct', 'indirect']).default(''),
  behind: text(1000).default(''),
  linkedKind: z.enum(['', 'individual', 'staff']).default(''),
  linkedId: text(80).default(''),
  pep: z.boolean().default(false),
  pepCategory: text(200).default(''),
  verified: z.boolean().default(false),
  documentSeen: text(200).default(''),
  verifiedOn: date.default(''),
  verifiedBy: text(120).optional(),
  notVerifiedReason: text(1000).default(''),
});
const endSchema = z.object({ reason: text(1000).min(1, 'Give the reason') });

const entityRef = (id: string) => ({ type: 'compliance_entity', id });

app.get(
  '/',
  can('view'),
  asyncHandler(async (c) => c.json({ entities: await listEntities() })),
);

app.post(
  '/',
  can('create'),
  validateBody(createSchema),
  asyncHandler(async (c) => {
    const entity = await createEntity(body(c, createSchema) as never, await actor(c));
    audit(c, 'entity_added', `A ${entity.kind} was added to Compliance`, entityRef(entity.id));
    return c.json({ entity }, 201);
  }),
);

app.get(
  '/:id',
  can('view'),
  asyncHandler(async (c) => {
    const entity = await getEntity(c.req.param('id')!);
    return c.json({ entity, ownership: beneficialOwners(entity) });
  }),
);

app.put(
  '/:id',
  can('edit'),
  validateBody(updateSchema),
  asyncHandler(async (c) => {
    const entity = await updateEntity(c.req.param('id')!, body(c, updateSchema), await actor(c));
    audit(
      c,
      'entity_updated',
      `The details of a ${entity.kind} were changed`,
      entityRef(entity.id),
    );
    return c.json({ entity });
  }),
);

app.delete(
  '/:id',
  can('edit'),
  asyncHandler(async (c) => {
    const entity = await removeEntity(c.req.param('id')!);
    audit(
      c,
      'entity_removed',
      `A ${entity.kind} with no risk report was removed from Compliance`,
      entityRef(entity.id),
      'warning',
    );
    return c.json({ ok: true });
  }),
);

app.post(
  '/:id/end',
  can('edit'),
  validateBody(endSchema),
  asyncHandler(async (c) => {
    const entity = await endEntity(c.req.param('id')!, body(c, endSchema).reason, await actor(c));
    audit(
      c,
      'relationship_ended',
      `The relationship with a ${entity.kind} was declined or ended under FICA s21E`,
      entityRef(entity.id),
      'warning',
    );
    return c.json({ entity });
  }),
);

// ── The people behind it ─────────────────────────────────────────────────────

app.post(
  '/:id/persons',
  can('edit'),
  validateBody(personSchema),
  asyncHandler(async (c) => {
    const { entity, person } = await saveRelatedPerson(
      c.req.param('id')!,
      body(c, personSchema) as never,
      await actor(c),
    );
    audit(
      c,
      'entity_person_added',
      `A related person was added to a ${entity.kind}`,
      entityRef(entity.id),
    );
    return c.json({ entity, person }, 201);
  }),
);

app.put(
  '/:id/persons/:personId',
  can('edit'),
  validateBody(personSchema),
  asyncHandler(async (c) => {
    const { entity, person } = await saveRelatedPerson(
      c.req.param('id')!,
      { ...(body(c, personSchema) as object), id: c.req.param('personId')! } as never,
      await actor(c),
    );
    audit(
      c,
      'entity_person_updated',
      `A related person of a ${entity.kind} was changed`,
      entityRef(entity.id),
    );
    return c.json({ entity, person });
  }),
);

app.delete(
  '/:id/persons/:personId',
  can('edit'),
  asyncHandler(async (c) => {
    const entity = await removeRelatedPerson(
      c.req.param('id')!,
      c.req.param('personId')!,
      await actor(c),
    );
    audit(
      c,
      'entity_person_removed',
      `A related person was removed from a ${entity.kind}`,
      entityRef(entity.id),
      'warning',
    );
    return c.json({ entity });
  }),
);

export default app;
