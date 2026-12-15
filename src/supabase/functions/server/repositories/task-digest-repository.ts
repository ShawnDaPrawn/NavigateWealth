import { createKvRepository } from './kv-repository.ts';

interface Receipt {
  date: string;
  overdueCount: number;
  attemptId?: string;
}
interface Claim {
  date: string;
  attemptId: string;
  overdueCount: number;
  startedAt: string;
}

const receipts = createKvRepository<Receipt>('tasks_digest:');
const attempts = createKvRepository<Claim>('tasks_digest:');

// Retain the existing last_sent key and one rolling claim. Old receipts have
// no attempt ID and remain valid until a new claim is made.
export async function digestState(date: string) {
  const claim = await attempts.get('attempt');
  const lastSent = await receipts.get('last_sent');
  const deliveryUnconfirmed =
    !!claim &&
    (claim.date > date ||
      (claim.date === date && (lastSent?.date !== date || claim.attemptId !== lastSent.attemptId)));
  return { date, claim, lastSent, deliveryUnconfirmed };
}

type State = Awaited<ReturnType<typeof digestState>>;

// Call only once the complete body is ready. A concurrent owner changes
// the ID, so a stale reader cannot send, even on a forced run.
export async function reserveDigest(state: State, overdueCount: number): Promise<Claim | null> {
  if (state.deliveryUnconfirmed) return null;
  const claim = {
    date: state.date,
    attemptId: crypto.randomUUID(),
    overdueCount,
    startedAt: new Date().toISOString(),
  };
  const won = state.claim
    ? await attempts.putIf('attempt', claim, 'attemptId', state.claim.attemptId)
    : await attempts.putIfAbsent('attempt', claim);
  return won ? claim : null;
}

// A missing receipt after dispatch is ambiguous. Keep the claim in place
// through the business day, including on a timeout or a failed write.
export async function recordDigest(
  { date, overdueCount, attemptId }: Claim,
  previous: Receipt | null,
) {
  const receipt = { date, overdueCount, attemptId };
  // A provider response can arrive after the next day has already sent.
  // Never replace the newer receipt. Retry only the conditional database write.
  const write = (prior: Receipt | null) =>
    prior
      ? receipts.putIf('last_sent', receipt, 'date', prior.date)
      : receipts.putIfAbsent('last_sent', receipt);
  if (previous && previous.date > date) return;
  if (await write(previous)) return;
  const latest = await receipts.get('last_sent');
  if (latest && (latest.date > date || latest.attemptId === attemptId)) return;
  if (latest && latest.date < date && (await write(latest))) return;
  throw new Error('Digest receipt changed');
}
