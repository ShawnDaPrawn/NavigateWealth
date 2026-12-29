import { Hono } from 'npm:hono';
import { createClient } from './supabase-sdk.ts';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { authenticateUser, fnaErrorResponse } from './fna-auth.ts';
import { FnaIntakeError } from './fna-intake-errors.ts';
import { assertStaffClientAccess } from './client-access.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { nextVersion, versionSuffix } from './fna-versioning.ts';
import { withStaffNames } from './needs-analysis-staff-names.ts';
import { readClientFile } from './repositories/client-file-repository.ts';

const app = new Hono();
const log = createModuleLogger('estate-planning-fna-will-routes');

const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const LEGAL_DOCS_BUCKET = 'make-91ed8379-legal-docs';

let legalBucketInitialized = false;
async function ensureLegalDocsBucket() {
  if (legalBucketInitialized) return;
  try {
    const supabase = getSupabase();
    const { data: buckets } = await supabase.storage.listBuckets();
    const bucketExists = buckets?.some((bucket) => bucket.name === LEGAL_DOCS_BUCKET);

    if (!bucketExists) {
      log.info(`Creating storage bucket: ${LEGAL_DOCS_BUCKET}`);
      const { error } = await supabase.storage.createBucket(LEGAL_DOCS_BUCKET, {
        public: false,
        fileSizeLimit: 52428800, // 50MB
        allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
      });

      if (error) {
        if (error.message?.includes('already exists')) {
          log.info('Legal docs bucket already exists');
        } else {
          log.error('Error creating legal docs bucket:', error);
        }
      } else {
        log.info('Legal docs bucket created successfully');
      }
    }
    legalBucketInitialized = true;
  } catch (error) {
    const errorMessage = getErrMsg(error);
    if (errorMessage.includes('already exists')) {
      legalBucketInitialized = true;
    } else {
      log.warn('Error initializing legal docs bucket (non-critical):', { error });
    }
  }
}

interface VersionedSession {
  version: number;
  status?: string;
  createdAt?: string;
  publishedAt?: string;
  [key: string]: unknown;
}

/**
 * Split a will id back into the client and will type it was minted from.
 *
 * The trailing `(?:-[0-9a-f]{8})?` accepts the unique segment added by the
 * version-collision fix while still resolving ids stored under the older
 * `${clientId}-${type}-v${n}` shape. Every caller builds its KV key as
 * `will:${clientId}:${type}:${willId}` from what this returns, so a caller can
 * only ever reach the namespace it was just authorized for — a crafted id
 * resolves to its own author, not to someone else's will.
 */
function parseWillId(willId: string): { clientId: string; type: string } {
  const lastWillMatch = willId.match(/^(.+)-(last_will)-v\d+(?:-[0-9a-f]{8})?$/);
  const livingWillMatch = willId.match(/^(.+)-(living_will)-v\d+(?:-[0-9a-f]{8})?$/);
  const match = lastWillMatch || livingWillMatch;
  if (!match) {
    // A malformed id is the caller's mistake, not the server's. Typed so
    // fnaErrorResponse renders 400 rather than the 500 a bare Error got,
    // and without echoing the supplied id back in the response body.
    throw new FnaIntakeError('Invalid willId format', 400);
  }
  return { clientId: match[1], type: match[2] };
}

app.get('/wills/client/:clientId/profile-prefill', async (c) => {
  try {
    log.info('📥 GET /estate-planning-fna/wills/client/:clientId/profile-prefill');
    const user = await authenticateUser(c.req.header('Authorization'));

    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-profile-prefill');

    const [profile, clientKeys] = await Promise.all([
      readClientFile(clientId),
      kv.get(`user_profile:${clientId}:client_keys`),
    ]);

    if (!profile && !clientKeys) {
      log.warn('⚠️ No client data found for will pre-fill', { clientId });
      return c.json({ success: true, profile: null, clientKeys: null });
    }

    log.info('✅ Client data retrieved for will pre-fill', {
      clientId,
      hasProfile: !!profile,
      hasClientKeys: !!clientKeys,
      profileKeys: profile ? Object.keys(profile) : [],
      clientKeyIds: clientKeys ? Object.keys(clientKeys) : [],
    });

    return c.json({ success: true, profile, clientKeys });
  } catch (error: unknown) {
    log.error('❌ Error fetching client profile for will pre-fill:', error);
    return fnaErrorResponse(c, error);
  }
});

app.post('/wills/create', async (c) => {
  try {
    log.info('📥 POST /estate-planning-fna/wills/create');
    const user = await authenticateUser(c.req.header('Authorization'));

    const body = await c.req.json();
    const { clientId, type, data } = body;

    if (!clientId || !type || !data) {
      return c.json(
        {
          success: false,
          error: 'Missing required fields: clientId, type, data',
        },
        400,
      );
    }

    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-create');

    if (!['last_will', 'living_will'].includes(type)) {
      return c.json(
        {
          success: false,
          error: 'Invalid will type. Must be "last_will" or "living_will"',
        },
        400,
      );
    }

    const existingWills = await kv.getByPrefix(`will:${clientId}:${type}:`);
    // Highest stored version, not how many are stored — see fna-versioning.ts.
    // A will is the record where "the count dropped, so reuse that number"
    // costs the most: deleting one draft used to let the next create silently
    // replace a surviving one.
    const version = nextVersion(existingWills);

    // `-${versionSuffix()}` carries the uniqueness the version cannot: the
    // version comes from a read-then-write, so two drafts created in the same
    // window agree on it. `parseWillId` above accepts the segment, and every
    // reader builds its key from the whole id, so nothing else changes.
    const willId = `${clientId}-${type}-v${version}-${versionSuffix()}`;
    const timestamp = new Date().toISOString();

    const will = {
      id: willId,
      clientId,
      clientName: data?.personalDetails?.fullName || '',
      type,
      version,
      status: 'draft',
      data,
      createdBy: user?.id || user?.email || 'admin',
      createdAt: timestamp,
      updatedAt: timestamp,
      finalizedAt: null,
      finalizedBy: null,
    };

    const key = `will:${clientId}:${type}:${willId}`;
    await kv.set(key, will);

    log.info('✅ Will draft created:', { willId, type });

    return c.json({
      success: true,
      data: will,
    });
  } catch (error: unknown) {
    log.error('❌ Error creating will draft:', error);
    return fnaErrorResponse(c, error);
  }
});

app.put('/wills/:willId', async (c) => {
  try {
    log.info('📥 PUT /estate-planning-fna/wills/:willId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-write');

    const key = `will:${clientId}:${type}:${willId}`;
    const existingWill = await kv.get(key);

    if (!existingWill) {
      return c.json(
        {
          success: false,
          error: 'Will not found',
        },
        404,
      );
    }

    if (existingWill.status === 'finalized') {
      return c.json(
        {
          success: false,
          error: 'Cannot update a finalized will',
        },
        400,
      );
    }

    const body = await c.req.json();
    const { data } = body;

    if (!data) {
      return c.json(
        {
          success: false,
          error: 'Missing required field: data',
        },
        400,
      );
    }

    const updatedWill = {
      ...existingWill,
      data,
      updatedAt: new Date().toISOString(),
    };

    await kv.set(key, updatedWill);

    log.info('✅ Will draft updated:', { willId });

    return c.json({
      success: true,
      data: updatedWill,
    });
  } catch (error: unknown) {
    log.error('❌ Error updating will draft:', error);
    return fnaErrorResponse(c, error);
  }
});

app.get('/wills/client/:clientId', async (c) => {
  try {
    log.info('📥 GET /estate-planning-fna/wills/client/:clientId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const clientId = c.req.param('clientId')!;
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-list');

    const wills = await kv.getByPrefix(`will:${clientId}:`);
    const sortedWills = (wills || []).sort(
      (a: VersionedSession, b: VersionedSession) =>
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );

    log.info(`✅ Retrieved ${sortedWills.length} wills for client:`, { clientId });

    return c.json({
      success: true,
      data: await withStaffNames(sortedWills),
    });
  } catch (error: unknown) {
    log.error('❌ Error fetching wills:', error);
    return fnaErrorResponse(c, error);
  }
});

app.get('/wills/:willId', async (c) => {
  try {
    log.info('📥 GET /estate-planning-fna/wills/:willId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-write');

    const key = `will:${clientId}:${type}:${willId}`;
    const will = await kv.get(key);

    if (!will) {
      return c.json(
        {
          success: false,
          error: 'Will not found',
        },
        404,
      );
    }

    log.info('✅ Will retrieved:', { willId });

    return c.json({
      success: true,
      data: will,
    });
  } catch (error: unknown) {
    log.error('❌ Error fetching will:', error);
    return fnaErrorResponse(c, error);
  }
});

app.put('/wills/:willId/finalize', async (c) => {
  try {
    log.info('📥 PUT /estate-planning-fna/wills/:willId/finalize');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-finalize');

    const key = `will:${clientId}:${type}:${willId}`;
    const will = await kv.get(key);

    if (!will) {
      return c.json(
        {
          success: false,
          error: 'Will not found',
        },
        404,
      );
    }

    if (will.status === 'finalized') {
      return c.json(
        {
          success: false,
          error: 'Will is already finalized',
        },
        400,
      );
    }

    if (will.status === 'signed') {
      return c.json(
        {
          success: false,
          error: 'Will already has a signed copy attached',
        },
        400,
      );
    }

    const updatedWill = {
      ...will,
      status: 'finalized',
      updatedAt: new Date().toISOString(),
      finalizedAt: new Date().toISOString(),
      finalizedBy: user.id,
    };

    await kv.set(key, updatedWill);

    log.info('✅ Will finalized:', { willId });

    return c.json({
      success: true,
      data: updatedWill,
    });
  } catch (error: unknown) {
    log.error('❌ Error finalizing will:', error);
    return fnaErrorResponse(c, error);
  }
});

app.delete('/wills/:willId', async (c) => {
  try {
    log.info('📥 DELETE /estate-planning-fna/wills/:willId');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-write');

    const key = `will:${clientId}:${type}:${willId}`;
    const existingWill = await kv.get(key);

    if (!existingWill) {
      return c.json(
        {
          success: false,
          error: 'Will not found',
        },
        404,
      );
    }

    // Only draft wills may be deleted — published/finalized wills are retained for compliance
    if (existingWill.status !== 'draft') {
      return c.json(
        {
          success: false,
          error: `Cannot delete a ${existingWill.status} will. Only draft wills can be discarded.`,
        },
        400,
      );
    }

    await kv.del(key);

    log.info('✅ Draft will discarded:', { willId, type });

    return c.json({
      success: true,
    });
  } catch (error: unknown) {
    log.error('❌ Error deleting will:', error);
    return fnaErrorResponse(c, error);
  }
});

/**
 * Changes a will as it stands now. Storage takes a moment, so the will that was
 * read before it can be out of date, or deleted: then there is nothing to change.
 */
async function changeWill(kvKey: string, change: Record<string, unknown>) {
  const will = await kv.get(kvKey);
  if (!will) return null;
  const updated = { ...will, ...change, updatedAt: new Date().toISOString() };
  await kv.set(kvKey, updated);
  return updated;
}

app.post('/wills/:willId/attach-signed', async (c) => {
  try {
    log.info('POST /estate-planning-fna/wills/:willId/attach-signed');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-attach-signed');
    await ensureLegalDocsBucket();

    const kvKey = `will:${clientId}:${type}:${willId}`;
    const will = await kv.get(kvKey);

    if (!will) {
      return c.json({ success: false, error: 'Will not found' }, 404);
    }

    if (will.status === 'draft') {
      return c.json(
        {
          success: false,
          error: 'Cannot attach a signed document to a draft will. Please finalize the will first.',
        },
        400,
      );
    }

    const formData = await c.req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return c.json({ success: false, error: 'No file provided' }, 400);
    }

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedTypes.includes(file.type)) {
      return c.json(
        {
          success: false,
          error: 'Invalid file type. Only PDF, JPEG, and PNG files are allowed.',
        },
        400,
      );
    }

    const fileExtension = file.name.split('.').pop() || 'pdf';
    const storagePath = `signed-wills/${clientId}/${willId}.${fileExtension}`;
    const fileBuffer = await file.arrayBuffer();

    const supabase = getSupabase();
    const { error: uploadError } = await supabase.storage
      .from(LEGAL_DOCS_BUCKET)
      .upload(storagePath, fileBuffer, {
        contentType: file.type,
        upsert: true, // Allow re-uploading (replacing previous signed copy)
      });

    if (uploadError) {
      log.error('Storage upload failed for signed will document:', uploadError);
      return c.json(
        {
          success: false,
          error: `Failed to upload signed document: ${uploadError.message}`,
        },
        500,
      );
    }

    const updatedWill = await changeWill(kvKey, {
      status: 'signed',
      signedDocumentPath: storagePath,
      signedDocumentFileName: file.name,
      signedDocumentFileSize: file.size,
      signedAt: new Date().toISOString(),
      signedBy: user?.email || user?.id || 'admin',
    });
    if (!updatedWill) {
      // Deleted while its document was on the way: keep no file that nothing names.
      await supabase.storage.from(LEGAL_DOCS_BUCKET).remove([storagePath]);
      return c.json({ success: false, error: 'Will not found' }, 404);
    }

    log.info('Signed document attached to will:', { willId, storagePath });

    return c.json({
      success: true,
      data: updatedWill,
    });
  } catch (error: unknown) {
    log.error('Error attaching signed document to will:', error);
    return fnaErrorResponse(c, error);
  }
});

app.get('/wills/:willId/signed-document', async (c) => {
  try {
    log.info('GET /estate-planning-fna/wills/:willId/signed-document');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-signed-document');

    const kvKey = `will:${clientId}:${type}:${willId}`;
    const will = await kv.get(kvKey);

    if (!will) {
      return c.json({ success: false, error: 'Will not found' }, 404);
    }

    if (!will.signedDocumentPath) {
      return c.json({ success: false, error: 'No signed document attached to this will' }, 404);
    }

    const supabase = getSupabase();
    const { data, error } = await supabase.storage
      .from(LEGAL_DOCS_BUCKET)
      .createSignedUrl(will.signedDocumentPath, 3600); // 1 hour expiry

    if (error || !data?.signedUrl) {
      log.error('Failed to create signed URL for will document:', error);
      return c.json({ success: false, error: 'Failed to generate download URL' }, 500);
    }

    return c.json({
      success: true,
      url: data.signedUrl,
      fileName: will.signedDocumentFileName || 'signed-will.pdf',
    });
  } catch (error: unknown) {
    log.error('Error fetching signed document URL:', error);
    return fnaErrorResponse(c, error);
  }
});

app.delete('/wills/:willId/signed-document', async (c) => {
  try {
    log.info('DELETE /estate-planning-fna/wills/:willId/signed-document');
    const user = await authenticateUser(c.req.header('Authorization'));

    const willId = c.req.param('willId')!;
    const { clientId, type } = parseWillId(willId);
    await assertStaffClientAccess(user, clientId, 'estate-planning-fna:will-signed-document');

    const kvKey = `will:${clientId}:${type}:${willId}`;
    const will = await kv.get(kvKey);

    if (!will) {
      return c.json({ success: false, error: 'Will not found' }, 404);
    }

    if (!will.signedDocumentPath) {
      return c.json({ success: false, error: 'No signed document to remove' }, 404);
    }

    const supabase = getSupabase();
    const { error: deleteError } = await supabase.storage
      .from(LEGAL_DOCS_BUCKET)
      .remove([will.signedDocumentPath]);

    // Keep the will signed, with its document, when the file stays: clearing
    // it anyway left the signed will in storage with nothing pointing at it.
    // A missing file is no error here.
    if (deleteError) {
      log.error('Failed to delete signed document from storage', { error: String(deleteError) });
      return c.json(
        {
          success: false,
          error:
            'The signed document could not be removed from storage, so it is still attached. Please try again.',
        },
        502,
      );
    }

    const updatedWill = await changeWill(kvKey, {
      status: 'finalized',
      signedDocumentPath: null,
      signedDocumentFileName: null,
      signedDocumentFileSize: null,
      signedAt: null,
      signedBy: null,
    });
    if (!updatedWill) return c.json({ success: false, error: 'Will not found' }, 404);

    log.info('Signed document removed from will:', { willId });

    return c.json({ success: true, data: updatedWill });
  } catch (error: unknown) {
    log.error('Error removing signed document:', error);
    return fnaErrorResponse(c, error);
  }
});

export default app;
