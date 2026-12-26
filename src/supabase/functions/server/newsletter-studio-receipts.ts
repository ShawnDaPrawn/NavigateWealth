/** Once the provider accepted a message only the receipt may be retried. */
import type { DeliveryRow } from './email-delivery-log.ts';
import { sleep } from './publications-notification-state.ts';
import {
  newsletterRecipients,
  recipientRecordId,
} from './repositories/newsletter-studio-repository.ts';
import type { NewsletterCampaignRecipient } from './newsletter-studio-types.ts';

const RECEIPT_RETRY_DELAYS_MS = [250, 750];

export async function saveAcceptedDelivery(
  record: NewsletterCampaignRecipient,
  sentAt: string,
): Promise<void> {
  const id = recipientRecordId(record.campaignId, record.token);
  const receipt: NewsletterCampaignRecipient = {
    ...record,
    deliveryStatus: 'sent',
    deliveryError: null,
    sentAt,
  };
  for (let attempt = 0; ; attempt++) {
    try {
      await newsletterRecipients.put(id, receipt);
      return;
    } catch (error) {
      const delay = RECEIPT_RETRY_DELAYS_MS[attempt];
      if (!delay) throw error;
      await sleep(delay);
    }
  }
}

/**
 * A worker can stop between provider acceptance and the receipt write.
 * The email service logs the outcome independently. Only a recorded failure
 * from this attempt permits automatic redelivery. Missing history is ambiguous.
 */
export async function reconcileInterruptedDelivery(
  record: NewsletterCampaignRecipient,
  history: DeliveryRow[],
): Promise<'sent' | 'terminal' | null> {
  const attempts = history.filter((row) => row.recipient === record.email.toLowerCase());
  const accepted = attempts.find((row) => row.status === 'sent');
  if (accepted) {
    await saveAcceptedDelivery(record, accepted.createdAt);
    return 'sent';
  }
  const failed = attempts.some(
    (row) =>
      row.status === 'failed' &&
      Date.parse(row.createdAt) >= Date.parse(record.lastAttemptedAt ?? ''),
  );
  if (failed) return null;
  await newsletterRecipients.put(recipientRecordId(record.campaignId, record.token), {
    ...record,
    deliveryStatus: 'failed_terminal',
    deliveryError: 'Delivery could not be verified. Check the email history before sending again.',
  });
  return 'terminal';
}
