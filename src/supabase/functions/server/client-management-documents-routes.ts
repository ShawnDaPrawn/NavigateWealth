import { Hono } from 'npm:hono';
import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from 'npm:@zip.js/zip.js';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import * as kv from './kv_store.tsx';
import { sendEmail } from './email-service.ts';
import { createServiceClient } from './client-management-utils.ts';
import { requireClientAccess, requireStaffClientAccess } from './client-access.ts';
import { requireAdmin } from './auth-mw.ts';
import { CLIENT_DOCUMENTS_BUCKET } from './repositories/client-documents-repository.ts';
import { clientProfileId, clientProfiles } from './repositories/client-adviser-repository.ts';

const app = new Hono();
const log = createModuleLogger('client-management-documents');

// The bucket itself takes larger files and Office documents.
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const UPLOAD_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];

/** A path inside this client's own folder, as `/upload` writes them. */
const isOwnPath = (userId: string, path: unknown): path is string =>
  typeof path === 'string' && path.startsWith(`${userId}/`) && !path.includes('..');

/**
 * POST /upload
 * Upload a document to Supabase Storage
 */
app.post('/upload', async (c) => {
  try {
    const body = await c.req.parseBody();
    const file = body['file'];
    const userId = body['userId'];

    if (!file || !(file instanceof File)) {
      return c.json({ error: 'No file uploaded' }, 400);
    }

    // Required, and checked. It used to be optional, and an upload without it
    // went to a shared `temp/` folder with no access check at all — free
    // storage for any signed-in user. Both SPA callers always send it.
    if (typeof userId !== 'string' || !userId) {
      return c.json({ error: 'userId is required' }, 400);
    }
    const accessDenied = await requireClientAccess(c, userId);
    if (accessDenied) return accessDenied;
    if (file.size > MAX_UPLOAD_BYTES || !UPLOAD_TYPES.includes(file.type)) {
      return c.json({ error: 'Upload a PDF, JPG or PNG file of up to 6 MB.' }, 400);
    }

    const supabase = createServiceClient();

    // Generate safe filename
    const timestamp = Date.now();
    const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const path = `${userId}/${timestamp}_${safeName}`;

    // Upload file
    const { data, error } = await supabase.storage
      .from(CLIENT_DOCUMENTS_BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });

    if (error) {
      log.error('Upload failed', error);
      return c.json({ error: error.message }, 500);
    }

    // Return the path: `/stored-file` below makes a link when staff open it.
    return c.json({
      success: true,
      path: data.path,
      fileName: file.name,
    });
  } catch (error) {
    log.error('Error in POST /upload', error);
    return c.json(
      {
        error: 'Upload failed',
        details: getErrMsg(error),
      },
      500,
    );
  }
});

/**
 * GET /stored-file/:userId/:recordId
 * A five-minute link to the file on one identity document or bank account, or
 * on `proof-of-residence`. Staff only. The path comes from the stored profile,
 * never from the caller, and must still lie in this client's own folder.
 */
app.get('/stored-file/:userId/:recordId', async (c) => {
  try {
    const { userId, recordId } = c.req.param();
    const accessDenied = await requireStaffClientAccess(c, userId);
    if (accessDenied) return accessDenied;

    const profile = await clientProfiles.get(clientProfileId(userId));
    const records = [profile?.identityDocuments, profile?.bankAccounts].flatMap((list) =>
      Array.isArray(list) ? list : [],
    );
    const record = records.find((item) => item?.id === recordId);
    const path =
      recordId === 'proof-of-residence'
        ? profile?.proofOfResidencePath
        : (record?.fileUrl ?? record?.proofOfBankDocument);
    if (!isOwnPath(userId, path)) {
      return c.json({ error: 'The file was not stored. Upload it again.' }, 404);
    }

    const { data, error } = await createServiceClient()
      .storage.from(CLIENT_DOCUMENTS_BUCKET)
      .createSignedUrl(path, 300);
    if (error || !data) throw error ?? new Error('Storage returned no link');
    return c.json({ success: true, url: data.signedUrl });
  } catch (error) {
    log.error('Error in GET /stored-file', error);
    return c.json({ error: 'The file could not be opened. Try again.' }, 500);
  }
});

/**
 * POST /send-documents
 * Send encrypted documents to client via email.
 *
 * Admin only, and only files inside the client's own folder. The storage paths
 * and the destination email both come from the client's profile, which the
 * client can edit: a client could list another client's file and have it
 * zipped and mailed to themselves. Nothing in the app calls this route.
 */
app.post('/send-documents', requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const { userId } = body;

    if (!userId) {
      return c.json({ error: 'User ID is required' }, 400);
    }

    const accessDenied = await requireClientAccess(c, userId);
    if (accessDenied) return accessDenied;

    log.info('Sending documents for user', { userId });

    const supabase = createServiceClient();

    // Fetch profile to get ID number (password) and email
    const profileKey = `user_profile:${userId}:personal_info`;
    const profile = await kv.get(profileKey);

    if (!profile) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    // Validate requirements
    const idNumber = profile.idNumber;
    const email = profile.email;
    const documents = profile.identityDocuments || [];

    if (!idNumber) {
      return c.json({ error: 'Client ID number is missing (required for password)' }, 400);
    }

    if (!email) {
      return c.json({ error: 'Client email is missing' }, 400);
    }

    const uploadedDocs = documents.filter(
      (d: Record<string, unknown>) => d.fileName && (d.fileUrl || d.path),
    );

    if (uploadedDocs.length === 0) {
      return c.json({ error: 'No uploaded documents found' }, 400);
    }

    // Create ZIP
    const zipWriter = new ZipWriter(new Uint8ArrayWriter());

    for (const doc of uploadedDocs) {
      const filePath = doc.fileUrl || doc.path; // Frontend saves path in fileUrl often
      if (!isOwnPath(userId, filePath)) {
        log.warn('Skipping a document outside the client folder', { userId });
        continue;
      }

      // Download file from Storage
      const { data: fileData, error: downloadError } = await supabase.storage
        .from(CLIENT_DOCUMENTS_BUCKET)
        .download(filePath);

      if (downloadError) {
        log.error('Failed to download a document for the ZIP', downloadError, {
          documentId: doc.id,
        });
        continue;
      }

      // Add to ZIP with password
      const fileBuffer = await fileData.arrayBuffer();
      await zipWriter.add(doc.fileName, new Uint8ArrayReader(new Uint8Array(fileBuffer)), {
        password: idNumber,
        level: 9, // Max compression
      });
    }

    const zipBlob = await zipWriter.close();

    // Convert to Base64
    let binary = '';
    const bytes = new Uint8Array(zipBlob);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64Zip = btoa(binary);

    // Send Email
    const emailHtml = `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>Secure Documents Attached</h2>
        <p>Dear ${profile.firstName || 'Client'},</p>
        <p>Your identity documents have been securely uploaded to your profile.</p>
        <p>Please find them attached in an encrypted ZIP file.</p>
        <p><strong>Password:</strong> Your National ID Number</p>
        <br/>
        <p>Best regards,</p>
        <p>Navigate Wealth Team</p>
      </div>
    `;

    const success = await sendEmail({
      kind: 'documents_sent',
      to: email,
      subject: 'Secure Document Upload Notification',
      html: emailHtml,
      attachments: [
        {
          content: base64Zip,
          filename: 'identity_documents.zip',
        },
      ],
    });

    if (!success) {
      return c.json({ error: 'Failed to send email' }, 500);
    }

    return c.json({ success: true, message: 'Documents sent successfully' });
  } catch (error) {
    log.error('Error in /send-documents', error);
    return c.json(
      {
        error: 'Failed to send documents',
        details: getErrMsg(error),
      },
      500,
    );
  }
});

export default app;
