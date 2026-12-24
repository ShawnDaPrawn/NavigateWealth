/**
 * email-senders-esign.ts — e-signature emails sent from more than one place.
 * The words are in esign-email-templates.ts. email-service.ts re-exports this
 * module.
 */
import { sendEmail } from './email-core.ts';
import { createRecallEmail, createSigningReminderEmail } from './esign-email-templates.ts';

/** Remind a signer that a document is waiting. False when it was not accepted. */
export async function sendSigningReminder(params: {
  signerEmail: string;
  signerName: string;
  envelopeTitle: string;
  signingUrl: string;
  expiresAt?: string;
}): Promise<boolean> {
  const { html, text } = await createSigningReminderEmail({
    signerName: params.signerName,
    envelopeTitle: params.envelopeTitle,
    signingLink: params.signingUrl,
  });
  return await sendEmail({
    kind: 'esign_reminder',
    to: params.signerEmail,
    subject: `Reminder: Signature Request for ${params.envelopeTitle}`,
    html,
    text,
  });
}

/** Tell a signer the request was withdrawn. The reason stays internal. */
export async function sendRecallNotification(params: {
  signerEmail: string;
  signerName: string;
  envelopeTitle: string;
  reason?: string;
}): Promise<boolean> {
  const { html, text } = await createRecallEmail(params);
  return await sendEmail({
    kind: 'esign_recalled',
    to: params.signerEmail,
    subject: `Signature Request Recalled: ${params.envelopeTitle}`,
    html,
    text,
  });
}
