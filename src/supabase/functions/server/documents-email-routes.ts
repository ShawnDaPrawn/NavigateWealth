/**
 * documents-email-routes.ts — POST /:userId/email (Phase 7 max-lines split).
 * Extracted verbatim from documents.ts; mounted via
 * `app.route('/', documentsEmailRoutes)`. Builds an encrypted ZIP of the
 * selected client documents and emails it to the client. Behaviour-preserving;
 * getSupabase is duplicated (repo's per-module lazy-client pattern).
 */
import { Hono } from 'npm:hono';
import { createClient } from './supabase-sdk.ts';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from 'npm:@zip.js/zip.js';
import {
  sendEmail,
  createEmailTemplate,
  getFooterSettings,
  getEmailTemplate,
} from './email-service.ts';
import { describeUndeliveredRecipients, normalizeEmailList } from './email-recipients.ts';
import { encodeBase64 } from 'jsr:@std/encoding/base64';
import type { DocumentMetadata } from './documents.ts';
import { requireAdmin } from './auth-mw.ts';
import { readClientFile } from './repositories/client-file-repository.ts';
import { escapeHtml } from './shared-validation-utils.ts';

const log = createModuleLogger('documents-email-routes');

// Lazy Supabase client — must NOT be top-level to avoid deployment crashes in edge functions.
const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const BUCKET_NAME = 'make-91ed8379-documents';

const documentsEmailRoutes = new Hono();

/**
 * POST /documents/:userId/email
 * Email selected documents to client (Encrypted ZIP)
 */
// Admin only. The parent router's client-access check let a client send
// firm-branded mail — their own subject, recipients and raw-HTML message — to
// any address. Every caller is in the admin panel.
//
// The password is the ID number on the client's file, read here. One that the
// request names is not used: for a client without a number the admin panel sent
// the words "Not provided", and the ZIP opened with those.
documentsEmailRoutes.post('/:userId/email', requireAdmin, async (c) => {
  try {
    const userId = c.req.param('userId')!;
    const {
      documentIds,
      email: providedEmail,
      emailType,
      customMessage,
      isHtml,
      ccAdmin: ccAdminRaw,
      subject: providedSubject,
      source,
      cc: providedCc,
    } = await c.req.json();
    const ccAdmin = ccAdminRaw;

    if (!documentIds || !Array.isArray(documentIds) || documentIds.length === 0) {
      return c.json({ success: false, error: 'No documents selected' }, 400);
    }

    const templateId =
      emailType === 'resend' ? 'resend_documents_notification' : 'new_documents_notification';
    const template = await getEmailTemplate(templateId);
    // A message written in the Communication tab is the admin's own, not this automatic one.
    if (!template.enabled && source !== 'communication_tab') {
      return c.json(
        {
          success: false,
          error: `"${template.name}" is switched off under Communication, Transactional emails. Nothing was sent.`,
        },
        409,
      );
    }

    log.info(`📧 Sending ${documentIds.length} documents to user: ${userId}`);

    let client: Record<string, unknown> | null;
    try {
      client = await readClientFile(userId);
    } catch (err) {
      log.error('Failed to read the client file, so no documents were sent', err, { userId });
      const error = "The client's details could not be read, so nothing was sent. Try again.";
      return c.json({ success: false, error }, 500);
    }
    const onFile = (field: string) => String(client?.[field] ?? '').trim();
    const email = providedEmail || onFile('email');
    const firstName = onFile('firstName') || 'Client';
    // Typed by the client as it is printed, so without the spaces a file may hold.
    const password = (onFile('idNumber') || onFile('passportNumber')).replace(/\s+/g, '');
    const passwordHint = onFile('idNumber') ? 'Your National ID Number' : 'Your Passport Number';

    if (!email) {
      log.error('❌ Client email not found in request or profile');
      return c.json({ success: false, error: 'Client email not found' }, 400);
    }

    if (!password) {
      return c.json(
        { success: false, error: 'No ID or passport number on file, and it is the password.' },
        400,
      );
    }

    // --------------------------------------------------------------------------------
    // ZIP STRATEGY (Multi-Zip Support)
    // --------------------------------------------------------------------------------
    // 1. Group documents by subcategory
    // 2. Create one Encrypted ZIP per subcategory
    // 3. Attach all ZIPs to the email
    // --------------------------------------------------------------------------------

    const docsBySubcategory: Record<string, DocumentMetadata[]> = {};
    const attachments: { content: string; filename: string; type: string; disposition: string }[] =
      [];

    // 1. Fetch and Group Documents
    for (const docId of documentIds) {
      const docData = await kv.get(`document:${userId}:${docId}`);

      // A link has no file to pack.
      if (docData?.type === 'link') continue;
      // The admin chose every one of these files, and is told that they were sent.
      if (docData?.type !== 'document' || !docData.filePath) {
        const error =
          "One of these documents is no longer in the client's file, so nothing was sent. Refresh the list and choose again.";
        return c.json({ success: false, error }, 409);
      }

      // Use subcategory if available, otherwise fallback to "Documents" (or packTitle if present?)
      // We want to avoid generic "Documents" if possible, but for loose files it's fine.
      // Sanitize key to be safe for filenames
      const rawKey = docData.subcategory || 'Documents';
      // Basic sanitization for map key (display name handled later)
      const key = rawKey;

      if (!docsBySubcategory[key]) {
        docsBySubcategory[key] = [];
      }
      docsBySubcategory[key].push(docData);
    }

    if (Object.keys(docsBySubcategory).length === 0) {
      return c.json({ success: false, error: 'No valid files found to send' }, 400);
    }

    // 2. Generate ZIPs
    const unreadable: string[] = [];
    for (const [subcatName, docs] of Object.entries(docsBySubcategory)) {
      const zipWriter = new ZipWriter(new Uint8ArrayWriter(), {
        bufferedWrite: true,
        useWebWorkers: false,
        zip64: false,
      });

      // Create a friendly folder name inside the zip
      // e.g. "Compliance" -> "Compliance/"
      const safeSubcatName = subcatName.replace(/[^a-zA-Z0-9\s-_]/g, '').trim() || 'Documents';
      const folderName = `${safeSubcatName}/`; // Folder inside zip matches subcategory name

      let filesAdded = 0;
      const packedNames = new Set<string>();

      for (const docData of docs) {
        // Download file
        const { data: fileData, error: downloadError } = await getSupabase()
          .storage.from(BUCKET_NAME)
          .download(docData.filePath!);

        if (downloadError) {
          log.error('Failed to download a document for the ZIP', downloadError, {
            documentId: docData.id,
          });
          unreadable.push(docData.fileName || docData.title);
          continue;
        }

        const fileBuffer = await fileData.arrayBuffer();

        // Sanitize filename
        const originalName = docData.fileName || `document_${docData.id}.pdf`;
        const lastDotIndex = originalName.lastIndexOf('.');
        let namePart = lastDotIndex !== -1 ? originalName.substring(0, lastDotIndex) : originalName;
        const extPart = lastDotIndex !== -1 ? originalName.substring(lastDotIndex) : '';

        namePart = namePart.replace(/[^a-zA-Z0-9_-]/g, '_');
        if (/^[^a-zA-Z0-9]/.test(namePart)) namePart = 'doc_' + namePart;
        if (namePart.length > 50) namePart = namePart.substring(0, 50);

        // Path inside zip: Subcategory/Filename.ext
        let safeFileName = `${folderName}${namePart}${extPart}`;
        // The ZIP refuses a name it already holds, and Windows ignores case.
        for (let copy = 2; packedNames.has(safeFileName.toLowerCase()); copy++) {
          safeFileName = `${folderName}${namePart}_${copy}${extPart}`;
        }
        packedNames.add(safeFileName.toLowerCase());

        await zipWriter.add(safeFileName, new Uint8ArrayReader(new Uint8Array(fileBuffer)), {
          level: 0, // No compression needed
          password, // Encrypt this file
          zipCrypto: true, // Standard ZipCrypto for compatibility
        });
        filesAdded++;
      }

      if (filesAdded > 0) {
        const finalZipBlob = await zipWriter.close();
        const base64Zip = encodeBase64(finalZipBlob);

        // Zip filename: Compliance.zip
        const zipFilename = `${safeSubcatName.replace(/\s+/g, '_')}.zip`;

        attachments.push({
          content: base64Zip,
          filename: zipFilename,
          type: 'application/zip',
          disposition: 'attachment',
        });

        log.info(`📦 Generated ZIP: ${zipFilename} (${base64Zip.length} chars)`);
      }
    }

    if (unreadable.length > 0) {
      const error = `${unreadable.join(', ')} could not be read, so nothing was sent. Try again, or send the other documents without it.`;
      return c.json({ success: false, error }, 500);
    }

    // Get email template and settings
    const footerSettings = await getFooterSettings();

    // Resolve variables
    const plain = (text: string) =>
      (text || '').replace(/\{\{ \.Name \}\}/g, () => firstName || 'Client');
    const resolve = (text: string) => {
      if (!text) return '';
      let resolved = text.replace(/\{\{ \.Name \}\}/g, () => escapeHtml(firstName || 'Client'));

      // Resolve CustomMessage with appropriate defaults
      const defaultMsg =
        emailType === 'resend'
          ? '<p>Please find attached the documents you requested.</p>'
          : '<p>New documents have been uploaded to your profile.</p>';

      let msg = defaultMsg;
      if (customMessage) {
        if (isHtml) {
          msg = customMessage;

          // Fix line spacing for Communication Tab
          if (source === 'communication_tab') {
            // 1. Force tight margins on paragraphs
            msg = msg.replace(/<p>/gi, '<p style="margin: 0 0 10px 0;">');
            // 2. Ensure div based editors don't cause issues
            msg = msg.replace(/<div>/gi, '<div style="margin: 0 0 10px 0;">');
          }
        } else {
          msg = `<p>${escapeHtml(customMessage).replace(/\n/g, '<br/>')}</p>`;
        }
      }

      resolved = resolved.replace(/\{\{ \.CustomMessage \}\}/g, msg);

      return resolved;
    };

    let subject = plain(template.subject);
    const title = resolve(template.title);
    const subtitle = resolve(template.subtitle);
    const bodyContent = resolve(template.bodyHtml).replaceAll(
      'Your National ID Number',
      passwordHint,
    );
    let greeting = resolve(template.greeting);
    const buttonLabel = resolve(template.buttonLabel);
    const buttonUrl = resolve(template.buttonUrl);
    const footerNote = resolve(template.footerNote);

    // Override for Communication Tab
    if (source === 'communication_tab') {
      // 1. Use custom subject if provided
      if (providedSubject) {
        subject = providedSubject;
      }

      // 2. Remove automatic greeting (user provides it in body)
      greeting = '';
    }

    // Construct plain text version to avoid spam filters
    const customMessageText = customMessage
      ? isHtml
        ? customMessage
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        : customMessage
      : emailType === 'resend'
        ? 'Please find attached the documents you requested.'
        : 'New documents have been uploaded to your profile.';

    const textBody = `
${plain(template.title)}
${plain(template.subtitle)}

${source === 'communication_tab' ? '' : plain(template.greeting)}

${customMessageText}

They are attached to this email in secure, encrypted ZIP files.
Password: ${passwordHint}

Please log in to your portal to view them online.

${plain(template.buttonLabel)}: ${buttonUrl}

${plain(template.footerNote)}
    `.trim();

    const emailHtml = createEmailTemplate(bodyContent, {
      title,
      subtitle,
      greeting,
      buttonUrl,
      buttonLabel,
      footerNote,
      footerSettings,
    });

    // Prepare CC list.
    // The old inline filter compared addresses case-sensitively and let blank
    // or malformed entries straight through — either of which makes the
    // provider reject the WHOLE message, so the client never got their
    // documents. normalizeEmailList drops those instead of the send.
    const { accepted: finalCc, dropped: droppedCc } = normalizeEmailList(
      [
        ...(ccAdmin ? ['info@navigatewealth.co'] : []),
        ...(Array.isArray(providedCc) ? providedCc : []),
      ],
      [email],
    );
    if (droppedCc.length > 0) {
      log.warn('Dropped unusable CC addresses', { reasons: droppedCc.map((d) => d.reason) });
    }

    const success = await sendEmail({
      kind: 'documents_sent',
      to: email,
      cc: finalCc.length > 0 ? finalCc : undefined,
      subject,
      html: emailHtml,
      text: textBody,
      attachments: attachments,
    });

    if (!success) {
      return c.json({ success: false, error: 'Failed to send email' }, 500);
    }

    return c.json({
      success: true,
      message: 'Documents sent successfully',
      cc: finalCc,
      // Only addresses that received NOTHING. This route is handed the admin
      // address twice when "CC Admin" is ticked — once in `cc`, once via the
      // `ccAdmin` flag — so the de-duplicated copy is always a `duplicate`, and
      // reporting it made the compose form claim the admin had not been copied
      // on every encrypted send.
      ccWarning: describeUndeliveredRecipients(droppedCc) || undefined,
    });
  } catch (error: unknown) {
    log.error('❌ Error sending documents email:', error);
    return c.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to send email' },
      500,
    );
  }
});

export default documentsEmailRoutes;
