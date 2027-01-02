/**
 * Sends a finished record for signature through the E-Signature module: the
 * issued PDF, the people who sign it, and the boxes it was drawn with.
 */
import { namesOf, recordReference } from '../../../../../shared/advice-records/record';
import {
  SIGN_WITHIN_DAYS,
  signingRequest,
  type Signer,
} from '../../../../../shared/advice-records/signing';
import {
  adviceRecordsApi,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';

export const signingTitle = ({ number, content }: ShownRecord['record']) =>
  `Record of Advice ${recordReference(number)}, ${namesOf(content)}`;

/**
 * Answers who could not be emailed. `onPrepared` is given the record once the
 * document is with the E-Signature module, before anybody is emailed: if the
 * emails fail, the next try sends that same document.
 */
export async function sendForSignature(
  shown: ShownRecord,
  signers: Signer[],
  onPrepared: (shown: ShownRecord) => void,
): Promise<string[]> {
  const { record, places, signing } = shown;
  const { esignApi } = await import('../../esign');
  const title = signingTitle(record);
  let envelopeId = signing && signing.state === null ? signing.envelopeId : '';
  if (!envelopeId) {
    const pdf = await adviceRecordsApi.pdf(record.id);
    const { envelope } = await esignApi.uploadDocument({
      files: [new File([pdf], `${title}.pdf`, { type: 'application/pdf' })],
      context: { clientId: record.clientId, title, expiryDays: SIGN_WITHIN_DAYS },
    });
    const prepared = await adviceRecordsApi.sentIn(record.id, envelope.id);
    // Another window may have prepared it first: then that one goes out.
    envelopeId = prepared.signing?.envelopeId ?? envelope.id;
    onPrepared(prepared);
  }
  const { refused = [] } = await esignApi.sendInvites(envelopeId, signingRequest(places, signers));
  return refused;
}
