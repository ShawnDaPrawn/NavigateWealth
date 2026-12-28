/**
 * A client's file, complete
 * =========================
 *
 * While a client's application waits for a decision, much of what the practice
 * knows about them stands only there. An import writes the ID number, the
 * address and the work to the application, and a person who applies on the
 * website types them there. The approval copies them to the profile, which may
 * be months later. Until then a reader of the profile alone took the client for
 * one without an ID number and without an address.
 *
 * So whatever shows or uses a client's details reads them here. Reading stores
 * nothing: the answers are added on the way out, only where the profile holds
 * none of its own, and `FROM_APPLICATION` names them.
 */

import { mgetBatched, mgetKeyed } from '../kv-batch.ts';
import { answersToCome, flatProfile, stillWaits } from '../profile-application-sync.ts';
import { clientProfileId, clientProfiles } from './client-adviser-repository.ts';
import { latestClientApplications } from './client-applications.ts';

type Profile = Record<string, unknown>;

/**
 * On a file: the fields whose answer stands only on the waiting application. An
 * editor that sends the whole file back sends this too, and so proves that it
 * showed them: a blank there means that somebody cleared the answer. A blank
 * from a page that never showed one means nothing (`changeTimes`).
 */
export const FROM_APPLICATION = '_answersFromApplication';

/** What the profile says while the application waits. An approved client needs no second read. */
const mayWait = (profile: Profile) =>
  profile.applicationStatus === 'submitted' || profile.applicationStatus === 'under_review';

const linkedId = (profile: Profile) => String(profile.applicationId ?? '');

/** The answers of each client's waiting application that their profile does not hold yet. */
async function answersFromApplications(profiles: Map<string, Profile>) {
  const waiting = [...profiles].filter(([, profile]) => mayWait(profile));
  // A profile names its application when staff added the client. One who applied
  // on the website is looked up.
  const unlinked = waiting.filter(([, profile]) => !linkedId(profile));
  const [linked, latest] = await Promise.all([
    mgetKeyed<Profile>(
      'application:',
      waiting.map(([, profile]) => linkedId(profile)),
    ),
    latestClientApplications(unlinked.map(([clientId]) => clientId)),
  ]);
  const answers = new Map<string, Profile>();
  for (const [clientId, profile] of waiting) {
    const application = linked.get(linkedId(profile)) ?? latest.get(clientId);
    if (stillWaits(application, clientId)) {
      answers.set(clientId, answersToCome(profile, application));
    }
  }
  return answers;
}

/** The files of these clients, from their stored profiles. */
export async function completeClientFiles(
  profiles: Map<string, Profile>,
): Promise<Map<string, Profile>> {
  const fromApplications = await answersFromApplications(profiles);
  return new Map(
    [...profiles].map(([clientId, { [FROM_APPLICATION]: _older, ...profile }]) => {
      const answers = fromApplications.get(clientId) ?? {};
      const names = Object.keys(answers);
      const file = { ...flatProfile(profile), ...answers };
      return [clientId, names.length > 0 ? { ...file, [FROM_APPLICATION]: names } : file];
    }),
  );
}

/** One client's file, from their stored profile. */
export async function completeClientFile(clientId: string, profile: Profile): Promise<Profile> {
  return (await completeClientFiles(new Map([[clientId, profile]]))).get(clientId)!;
}

/** One client's file, or null when nothing is stored about them. */
export async function readClientFile(clientId: string): Promise<Profile | null> {
  const profile = await clientProfiles.get(clientProfileId(clientId));
  return profile ? completeClientFile(clientId, profile) : null;
}

/** What the client list shows of a client, besides their sign-in account. */
export interface ClientDirectoryRow {
  profile: Profile | null;
  security: Profile | null;
}

/** The file and the account state of each of these clients, in a few reads for all of them. */
export async function readClientDirectory(
  clientIds: string[],
): Promise<Map<string, ClientDirectoryRow>> {
  const [profiles, security] = await Promise.all([
    mgetBatched<Profile>(clientIds.map((id) => clientProfiles.key(clientProfileId(id)))),
    mgetKeyed<Profile>('security:', clientIds),
  ]);
  const stored = new Map<string, Profile>();
  clientIds.forEach((id, index) => {
    const profile = profiles[index];
    if (profile) stored.set(id, profile);
  });
  const files = await completeClientFiles(stored);
  return new Map(
    clientIds.map((id) => [
      id,
      { profile: files.get(id) ?? null, security: security.get(id) ?? null },
    ]),
  );
}

/**
 * The answers of the application that an editor showed, going by the file it
 * sends back. They are compared with what was sent (`changeTimes`), so that one
 * cleared or corrected there is known as a change.
 */
export async function answersShown(
  clientId: string,
  sent: Profile,
  stored: Profile,
): Promise<Profile> {
  const names = sent[FROM_APPLICATION];
  if (!Array.isArray(names) || names.length === 0) return {};
  const answers =
    (await answersFromApplications(new Map([[clientId, stored]]))).get(clientId) ?? {};
  return Object.fromEntries(
    Object.entries(answers).filter(([name]) => names.includes(name) && name in sent),
  );
}
