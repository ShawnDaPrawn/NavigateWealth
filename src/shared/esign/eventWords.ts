/**
 * What happened to a document, in plain English: the same words in the
 * activity log staff read and on the certificate that goes with the signed copy.
 */

const EVENT_LABELS: Record<string, string> = {
  envelope_created: 'Envelope created',
  esign_envelope_created: 'Envelope created',
  envelope_created_from_template_api: 'Envelope created from a template',
  document_uploaded: 'Document uploaded',
  document_added: 'Document added',
  document_removed: 'Document removed',
  documents_reordered: 'Documents reordered',
  envelope_materialised: 'Documents combined for signing',
  page_manifest_updated: 'Pages updated',
  page_manifest_materialised: 'Pages updated',
  page_manifest_cleared: 'Page changes cleared',
  page_manifest_previewed: 'Page changes previewed',
  prefill_resolved: 'Fields pre-filled from the client record',
  fields_updated: 'Signature fields placed',
  field_deleted: 'Field removed',
  draft_settings_updated: 'Envelope settings changed',
  signing_mode_changed: 'Signing order changed',
  reminder_config_updated: 'Reminder settings changed',
  esign_invites_sent: 'Envelope sent',
  sent: 'Envelope sent',
  invite_sent: 'Invitation emailed',
  invite_sms_sent: 'Invitation sent by SMS',
  invite_send_failed: 'Invitation could not be sent',
  email_failed: 'Email could not be sent',
  reminder_sent: 'Reminder sent',
  esign_bulk_remind: 'Reminder sent',
  viewed: 'Document opened',
  otp_sent: 'One-time PIN sent',
  otp_resent: 'One-time PIN sent again',
  otp_verified: 'One-time PIN verified',
  kba_check: 'Identity check',
  consent_accepted: 'Consent accepted',
  attachment_uploaded: 'Attachment uploaded',
  signed: 'Document signed',
  declined: 'Declined to sign',
  signer_status_changed: 'Signer status changed',
  signer_token_rotated: 'Signing link replaced',
  status_changed: 'Envelope status changed',
  paused: 'Envelope paused',
  recalled: 'Envelope recalled',
  esign_envelope_recalled: 'Envelope recalled',
  restored: 'Envelope restored',
  esign_envelope_restored: 'Envelope restored',
  soft_deleted: 'Envelope moved to the recovery bin',
  esign_envelope_soft_deleted: 'Envelope moved to the recovery bin',
  envelope_expired_auto: 'Envelope expired',
  envelope_voided_bulk: 'Envelope voided',
  esign_bulk_void: 'Envelope voided',
  envelope_completion_queued: 'All signatures received',
  completion_enqueued: 'Completion started',
  completion_failed: 'Completion attempt failed',
  completion_dead_lettered: 'Completion stopped after repeated failures',
  completed: 'Envelope completed',
  digital_signature_applied: 'Digital seal applied',
  signed_copy_made_later: 'Missing signed copy made',
  stuck_alert_emitted: 'Sender told that it is still waiting',
  evidence_pack_exported: 'Evidence pack exported',
};

const ACRONYMS: Record<string, string> = {
  otp: 'OTP',
  kba: 'KBA',
  sms: 'SMS',
  pdf: 'PDF',
  ip: 'IP',
};

/** "otp_sent" → "One-time PIN sent"; unknown actions become sentence case. */
export function describeAction(action: string): string {
  if (EVENT_LABELS[action]) return EVENT_LABELS[action];
  const words = action
    .replace(/^esign_/, '')
    .split(/[_\s.]+/)
    .filter(Boolean)
    .map((w) => ACRONYMS[w.toLowerCase()] ?? w.toLowerCase());
  if (words.length === 0) return 'Event';
  const first = words[0];
  words[0] = first === first.toUpperCase() ? first : first[0].toUpperCase() + first.slice(1);
  return words.join(' ');
}
