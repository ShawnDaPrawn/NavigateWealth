/**
 * A save or a send happens once, however often its button is pressed.
 *
 * A second press comes before the first one is answered and asks for the same
 * thing again. It used to be done again: three quick presses on "Send Reminder"
 * sent a signer three emails, and only the link in the last one worked. Most
 * buttons are switched off while they wait, and each new one has to remember
 * to be. This is for the ones that do not.
 */

/** Longer without an answer, and pressing again is a decision, not a slip. */
const SLIP_MS = 10_000;

interface SentWrite {
  asked: string;
  at: number;
  answer: Promise<unknown>;
  repeated: boolean;
}

/** What is asked for, in words that can be compared. A file goes by its name, type and size. */
export function describeWrite(method: string, data: unknown): string {
  const said =
    data instanceof FormData
      ? [...data].map(([name, value]) =>
          typeof value === 'string' ? [name, value] : [name, value.name, value.type, value.size],
        )
      : data;
  return `${method} ${JSON.stringify(said)}`;
}

export class RepeatedWrites {
  /**
   * For each address the last write that is still on its way. Only the last:
   * with on, off, on, the third is not a repeat of the first, because something
   * else was asked in between. (Where on and off are two addresses, as with
   * publish and unpublish, the button changes only when the answer is there.)
   */
  private waiting = new Map<string, SentWrite>();

  /** Sends the write, or answers with the same one that is still on its way. */
  async once<T>(address: string, asked: string, send: () => Promise<T>): Promise<T> {
    let sent = this.waiting.get(address);
    if (sent && sent.asked === asked && Date.now() - sent.at < SLIP_MS) {
      sent.repeated = true;
    } else {
      const mine: SentWrite = { asked, at: Date.now(), answer: send(), repeated: false };
      const answered = () => {
        if (this.waiting.get(address) === mine) this.waiting.delete(address);
      };
      mine.answer.then(answered, answered);
      this.waiting.set(address, mine);
      sent = mine;
    }
    const answer = (await sent.answer) as T;
    // A file can be read only once, so each of several gets a copy.
    return sent.repeated && answer instanceof Response ? (answer.clone() as T) : answer;
  }
}
