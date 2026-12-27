/**
 * esign /envelopes/:id/fields routes — signature-field CRUD (Phase 5).
 * ====================================================================
 *
 * Extracted verbatim from esign-routes.ts: replace-all (PUT) / list (GET) /
 * patch-one / delete-one of an envelope's signature fields during form
 * preparation. Mounted via `esignRoutes.route('/', fieldsRoutes)`. Depends on
 * shared esign services + esign-route-helpers (getRequestMetadata); no local
 * route helpers. Behaviour-preserving; guarded by the route contract suite
 * (the fields-group contracts landed ahead of this cut).
 */
import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { getAuthContext, requireAdmin } from './auth-mw.ts';
import { requireOwnedEnvelope, firmScopeResponse } from './esign-route-helpers.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { UpdateFieldsSchema } from './esign-validation.ts';
import { getRequestMetadata, FieldRecord } from './esign-route-helpers.ts';
import { logAuditEvent } from './esign-services.ts';
import { authErrorResponse } from './esign-auth-error-response.ts';
import { mgetBatched } from './kv-batch.ts';
import { putTogether } from './repositories/kv-repository.ts';

const log = createModuleLogger('esign-fields-routes');

const fieldsRoutes = new Hono();

/**
 * Fields change only while the envelope is a draft. Once it is sent they hold
 * what people are filling in, and a studio still open in another tab saves its
 * own copy over them.
 */
const ALREADY_SENT = 'This document has already been sent, so its fields can no longer be changed.';

fieldsRoutes.put('/envelopes/:envelopeId/fields', requireAdmin, async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const user = ctx.user;
    const envelopeId = c.req.param('envelopeId')!;

    const body = await c.req.json();
    const parsed = UpdateFieldsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
    }
    const { fields } = parsed.data;

    // Ownership before mutation (S6), as PATCH already does. This replaced
    // every field on any envelope whose id the caller supplied.
    const envelope = await requireOwnedEnvelope(user, envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }
    if (envelope.status !== 'draft') return c.json({ error: ALREADY_SENT }, 409);

    const fieldsListKey = EsignKeys.envelopeFields(envelopeId);
    const listed = await kv.get(fieldsListKey);

    const saved = new Map<string, FieldRecord>();
    for (const field of fields) {
      const fieldId =
        (field.id as string | undefined) ||
        `field-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      const fieldData = {
        id: fieldId,
        envelope_id: envelopeId,
        type: field.type,
        page: field.page,
        x: field.x,
        y: field.y,
        width: field.width,
        height: field.height,
        required: field.required !== undefined ? field.required : true,
        signer_id: field.signer_id as string | undefined,
        value: field.value || null,
        metadata: field.metadata || {},
        // Which PDF of a multi-document envelope the field sits on. Dropped
        // here before, so on reload every field fell onto the first document
        // and was sent there too.
        ...(typeof field.document_id === 'string' && field.document_id
          ? { document_id: field.document_id }
          : {}),
        created_at: field.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      saved.set(fieldId, fieldData);
    }

    // The ids come from the browser: one of another envelope's fields is not ours to write.
    const known = await mgetBatched<FieldRecord>([...saved.keys()].map(EsignKeys.field));
    if (known.some((field) => field?.envelope_id && field.envelope_id !== envelopeId)) {
      return c.json({ error: 'A field belongs to another document' }, 409);
    }

    // All in one write, and only then what the list no longer names. The old
    // fields used to be deleted first, so a save that was cut off half way
    // left the draft without them.
    await putTogether([
      ...[...saved].map(([id, field]) => [EsignKeys.field(id), field] as const),
      [fieldsListKey, [...saved.keys()]],
    ]);
    for (const id of Array.isArray(listed) ? listed : []) {
      if (typeof id === 'string' && !saved.has(id)) await kv.del(EsignKeys.field(id));
    }
    const fieldsToReturn = [...saved.values()];

    // Log audit event
    const { ip, userAgent } = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: user.id,
      action: 'fields_updated',
      ip,
      userAgent,
      email: user.email,
      metadata: { fieldCount: saved.size },
    });

    return c.json({
      success: true,
      fields: fieldsToReturn,
      count: fieldsToReturn.length,
    });
  } catch (error: unknown) {
    log.error('❌ Update fields error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to update fields');
  }
});

/**
 * GET /envelopes/:envelopeId/fields
 * Get all fields for an envelope
 */
fieldsRoutes.get('/envelopes/:envelopeId/fields', requireAdmin, async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    // Ownership, not just authentication (S6). Field definitions describe where
    // signatures and initials land on a client's document.
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // Return the hydrated fields from the envelope details
    const fields = Array.isArray(envelope.fields) ? envelope.fields : [];
    return c.json({
      fields,
      count: fields.length,
    });
  } catch (error: unknown) {
    log.error('❌ Get fields error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to fetch fields');
  }
});

/**
 * PATCH /envelopes/:envelopeId/fields/:fieldId
 * Update a single field (for real-time position updates)
 */
fieldsRoutes.patch('/envelopes/:envelopeId/fields/:fieldId', requireAdmin, async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;
    const fieldId = c.req.param('fieldId')!;

    const body = await c.req.json();
    const updates = body;

    // Ownership before mutation (S6).
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }
    if (envelope.status !== 'draft') return c.json({ error: ALREADY_SENT }, 409);

    // Retrieve current fields list (IDs or Objects)
    const kvKey = EsignKeys.envelopeFields(envelopeId);
    const fieldsList = (await kv.get(kvKey)) || [];

    // Check if we are dealing with a list of IDs or Objects
    const isIdList =
      Array.isArray(fieldsList) && fieldsList.length > 0 && typeof fieldsList[0] === 'string';

    if (isIdList) {
      // New format: List of IDs
      // Check if ID is in list
      if (!fieldsList.includes(fieldId)) {
        return c.json({ error: 'Field not found' }, 404);
      }

      // Get the individual field object
      const fieldKey = EsignKeys.field(fieldId);
      const field = await kv.get(fieldKey);

      if (!field) {
        return c.json({ error: 'Field data not found' }, 404);
      }

      // Update the field object
      const updatedField = {
        ...field,
        ...updates,
        updated_at: new Date().toISOString(),
      };

      // Save updated object
      await kv.set(fieldKey, updatedField);

      return c.json({
        success: true,
        field: updatedField,
      });
    } else {
      // Legacy format: List of Objects
      const fieldIndex = fieldsList.findIndex((f: FieldRecord) => f.id === fieldId);

      if (fieldIndex === -1) {
        return c.json({ error: 'Field not found' }, 404);
      }

      // Update the field
      fieldsList[fieldIndex] = {
        ...fieldsList[fieldIndex],
        ...updates,
        updated_at: new Date().toISOString(),
      };

      // Save back to KV store
      await kv.set(kvKey, fieldsList);

      return c.json({
        success: true,
        field: fieldsList[fieldIndex],
      });
    }
  } catch (error: unknown) {
    log.error('❌ Update field error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to update field');
  }
});

/**
 * DELETE /envelopes/:envelopeId/fields/:fieldId
 * Delete a single field
 */
fieldsRoutes.delete('/envelopes/:envelopeId/fields/:fieldId', requireAdmin, async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const user = ctx.user;
    const envelopeId = c.req.param('envelopeId')!;
    const fieldId = c.req.param('fieldId')!;

    // Ownership before mutation (S6).
    const envelope = await requireOwnedEnvelope(user, envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }
    if (envelope.status !== 'draft') return c.json({ error: ALREADY_SENT }, 409);

    // Retrieve current fields list
    const kvKey = EsignKeys.envelopeFields(envelopeId);
    const fieldsList = (await kv.get(kvKey)) || [];

    // Check format
    const isIdList =
      Array.isArray(fieldsList) && fieldsList.some((item: unknown) => typeof item === 'string');

    if (isIdList) {
      // Filter out the deleted ID
      const updatedIds = fieldsList.filter(
        (id: unknown) => id !== fieldId && typeof id === 'string',
      );

      if (fieldsList.length === updatedIds.length) {
        return c.json({ error: 'Field not found' }, 404);
      }

      // Update list
      await kv.set(kvKey, updatedIds);

      // Delete individual object
      await kv.del(EsignKeys.field(fieldId));
    } else {
      // Legacy: Filter objects
      const updatedFields = fieldsList.filter((f: FieldRecord) => f.id !== fieldId);

      if (fieldsList.length === updatedFields.length) {
        return c.json({ error: 'Field not found' }, 404);
      }

      // Save back to KV store
      await kv.set(kvKey, updatedFields);
    }

    // Log audit event
    const { ip, userAgent } = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: user.id,
      action: 'field_deleted',
      ip,
      userAgent,
      email: user.email,
      metadata: { fieldId },
    });

    return c.json({
      success: true,
      deletedFieldId: fieldId,
    });
  } catch (error: unknown) {
    log.error('❌ Delete field error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to delete field');
  }
});

export default fieldsRoutes;
