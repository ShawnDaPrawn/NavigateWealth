/**
 * An invitation to sign: the email, the text message for a signer who asked for
 * one, and the record of both.
 *
 * The first signer, everybody at once, the next in line and the steps of a
 * packet are all invited here. While each had its own copy, only the first
 * signer ever got the text message.
 */
import { sendEmail } from './email-service.ts';
import { createSigningInviteEmail } from './esign-email-templates.ts';
import { getEnvelopeSigners, logAuditEvent } from './esign-services.ts';
import { isCarbonCopy } from './esign-signer-guards.ts';
import type { EsignEnvelope, EsignSigner } from './esign-types.ts';
import { signerRecords } from './repositories/esign-signers-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { sendInviteSms } from './sms-service.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('esign-invitations');

export type InvitedSigner = Pick<
  EsignSigner,
  'id' | 'name' | 'email' | 'phone' | 'sms_opt_in' | 'access_token'
>;

export interface Invitation {
  envelope: Pick<EsignEnvelope, 'id' | 'title'>;
  signer: InvitedSigner;
  /** Who asks for the signature, as the email names them. */
  senderName?: string;
  message?: string;
  /** Where the request came from. */
  request?: { ip?: string; userAgent?: string };
  /** What else the activity log should say about it. */
  note?: Record<string, unknown>;
}

/** The activity log's line about somebody who counts as invited from now on. */
const logInvited = (envelopeId: string, { id, email }: Pick<EsignSigner, 'id' | 'email'>) =>
  logAuditEvent({
    envelopeId,
    actorType: 'signer',
    actorId: id,
    action: 'signer_status_changed',
    email,
    metadata: { from: 'pending', to: 'sent' },
  });

/**
 * A reminder reached a signer. When their invitation had failed, this is it:
 * the page says that they were asked, the automatic reminders begin, and they
 * hear of it when the document is taken back.
 */
export async function reminderDelivered(
  envelopeId: string,
  signer: Pick<EsignSigner, 'id' | 'email'>,
): Promise<void> {
  const was = await signerRecords.reminded(signer.id, new Date().toISOString());
  if (was) await logInvited(envelopeId, signer);
}

const signingLink = (token: string) => `https://www.navigatewealth.co/sign?token=${token}`;

/** Invite one signer. False when the email was refused: they are not invited then. */
export async function inviteToSign(invitation: Invitation): Promise<boolean> {
  const { envelope, signer, request = {}, note = {} } = invitation;
  const link = signingLink(signer.access_token);
  const email = await createSigningInviteEmail({
    signerName: signer.name,
    envelopeTitle: envelope.title,
    senderName: invitation.senderName || 'Navigate Wealth',
    signingLink: link,
    message: invitation.message,
  });
  const sent = await sendEmail({
    kind: 'esign_invitation',
    to: signer.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });

  const event = {
    envelopeId: envelope.id,
    actorType: 'system' as const,
    email: signer.email,
    ...request,
  };
  if (sent) {
    const was = await signerRecords.invited(signer.id, new Date().toISOString());
    if (was?.status === 'pending') await logInvited(envelope.id, signer);
  }
  await logAuditEvent({
    ...event,
    action: sent ? 'invite_sent' : 'invite_send_failed',
    metadata: { signerId: signer.id, signerName: signer.name, ...note },
  });
  if (signer.sms_opt_in && signer.phone) await textInvitation(invitation, link, event);
  return !!sent;
}

/** The email is the invitation that counts, so a text message that fails stops nothing. */
async function textInvitation(
  { envelope, signer }: Invitation,
  link: string,
  event: Omit<Parameters<typeof logAuditEvent>[0], 'action'>,
): Promise<void> {
  try {
    const result = await sendInviteSms({
      to: signer.phone!,
      signerName: signer.name,
      envelopeTitle: envelope.title,
      signingUrl: link,
    });
    if (!result.delivered) return;
    await logAuditEvent({
      ...event,
      action: 'invite_sms_sent',
      phone: signer.phone,
      metadata: {
        signerId: signer.id,
        provider: result.provider,
        messageId: result.messageId,
      },
    });
  } catch (error) {
    log.warn(`SMS invite failed for signer ${signer.id}: ${getErrMsg(error)}`);
  }
}

/** How many were invited, and the names of those whose email was refused. */
export interface InvitationsSent {
  invited: number;
  refused: string[];
}
export const NOBODY: InvitationsSent = { invited: 0, refused: [] };

/** Invite every signer of a sent document who has no invitation yet. */
export async function inviteEverybody(
  envelope: Pick<EsignEnvelope, 'id' | 'title' | 'message'>,
  { senderName, request }: Pick<Invitation, 'senderName' | 'request'>,
): Promise<InvitationsSent> {
  const waiting = (await getEnvelopeSigners(envelope.id)).filter(
    (signer) => signer.status === 'pending' && !isCarbonCopy(signer),
  );
  const refused: string[] = [];
  for (const signer of waiting) {
    const sent = await inviteToSign({
      envelope,
      signer,
      senderName,
      message: envelope.message,
      request,
      note: { signingMode: 'parallel' },
    });
    if (!sent) refused.push(signer.name);
  }
  return { invited: waiting.length - refused.length, refused };
}

/**
 * Who is to be told that it is their turn, now that `signed` has signed in a
 * document that is signed one after the other.
 *
 * Usually nobody has written to the next signer yet. When the document could
 * first be signed in any order, everybody has an invitation, but opening it
 * told them to wait: they are written to again.
 */
export function nextInLine<T extends Pick<EsignSigner, 'order' | 'status' | 'kind'>>(
  signers: readonly T[],
  signed: Pick<EsignSigner, 'order'>,
): T | undefined {
  const next = [...signers]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .find((signer) => signer.status !== 'signed' && !isCarbonCopy(signer));
  if (!next) return undefined;
  const couldSignBefore = (next.order || 0) <= (signed.order || 0);
  return next.status === 'pending' || !couldSignBefore ? next : undefined;
}
