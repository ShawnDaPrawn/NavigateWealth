/**
 * What a client has agreed to
 * ===========================
 *
 * It is written down in four places, depending on how somebody came to the firm:
 *
 *   - on the application they sent in on the website;
 *   - on their profile, once that application was approved (`_applicationMeta`);
 *   - on their profile, when they signed in for the first time to an account
 *     that staff had made for them (`_termsConsent`);
 *   - on their profile, under "Consents", where they can agree or refuse at any
 *     time (`complianceDeclarations.consents`).
 *
 * The last one answers exactly this question and can be changed, so it counts
 * before the others, a refusal as much as an agreement. Whoever reads one place
 * only calls somebody who agreed a client without consent, or writes to
 * somebody who said no.
 */

type Fields = Record<string, unknown>;

export interface ClientConsents {
  /** Their personal information may be processed. */
  popia: boolean;
  /** They have read the disclosure about the adviser and the firm. */
  fais: boolean;
  /** Documents may reach them electronically. */
  electronic: boolean;
  /** Newsletters, market updates, birthday wishes. */
  marketing: boolean;
}

const fields = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {};

/** What a client answered under "Consents" on their profile. */
export interface OwnAnswer {
  /** '' while they have not answered. */
  status: '' | 'granted' | 'declined';
  recordedAt: string;
}

function ownAnswer(profile: unknown, name: string): OwnAnswer {
  const given = fields(fields(fields(fields(profile).complianceDeclarations).consents)[name]);
  return {
    status: given.status === 'granted' || given.status === 'declined' ? given.status : '',
    recordedAt: typeof given.recordedAt === 'string' ? given.recordedAt : '',
  };
}

/** The client's own answer about newsletters, market updates and offers. */
export const marketingAnswer = (profile: unknown): OwnAnswer => ownAnswer(profile, 'marketing');

/**
 * @param profile the client's stored profile
 * @param sentIn the answers of the application they sent in (`application_data`),
 *   where the caller has read it. Approved ones count as well: an approval did
 *   not always copy the answers to the profile.
 */
export function clientConsents(profile: unknown, sentIn?: unknown): ClientConsents {
  const stored = fields(profile);
  const places = [stored._applicationMeta, stored._termsConsent, sentIn].map(fields);

  const agreed = (name: string, ownName?: string) => {
    const answer = ownName ? ownAnswer(profile, ownName).status : '';
    return answer ? answer === 'granted' : places.some((place) => place[name] === true);
  };
  return {
    popia: agreed('popiaConsent', 'dataProcessing'),
    fais: agreed('faisAcknowledged'),
    electronic: agreed('electronicCommunicationConsent', 'electronicDelivery'),
    marketing: agreed('communicationConsent', 'marketing'),
  };
}
