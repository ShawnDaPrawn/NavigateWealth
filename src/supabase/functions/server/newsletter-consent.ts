/**
 * Who has left the newsletter.
 *
 * A record is inactive for one of two reasons: the person left, or somebody
 * typed their address into the form on the website and nobody has confirmed it
 * yet. Only the first is a wish to get no more emails. Both used to be taken for
 * one, so any visitor could stop a client's article emails, newsletters and
 * birthday wishes by typing their address, and a client who signed up twice lost
 * them until they found the confirmation email.
 *
 * Every way of leaving records the date. A sign-up that waits for confirmation
 * keeps the date of an earlier opt-out, so that one still counts.
 */
export function hasLeftNewsletter(
  record:
    { active?: boolean; confirmed?: boolean; unsubscribedAt?: string | null } | null | undefined,
): boolean {
  return record?.active === false && (record.confirmed !== false || !!record.unsubscribedAt);
}
