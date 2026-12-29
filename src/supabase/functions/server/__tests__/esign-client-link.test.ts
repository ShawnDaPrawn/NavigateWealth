import { describe, expect, it } from 'vitest';
import { clientOfDraft, NO_CLIENT } from '../esign-client-link.ts';

const people = (...ids: (string | undefined)[]) => ids.map((clientId) => ({ clientId }));

describe('which client a draft belongs to', () => {
  it.each([
    ['the first recipient who is a client', NO_CLIENT, NO_CLIENT, people(undefined, 'a', 'b'), 'a'],
    ['the client who replaced the first', NO_CLIENT, 'a', people('b'), 'b'],
    ['the client it has, while they are on it', NO_CLIENT, 'a', people('b', 'a'), 'a'],
    ['nobody, once the only client is taken off', NO_CLIENT, 'a', people(undefined), NO_CLIENT],
    ['nobody, while nobody is on it', NO_CLIENT, NO_CLIENT, [], NO_CLIENT],
    ['the client in whose file it was started', 'mine', 'mine', people('spouse', 'mine'), 'mine'],
    ['that client again, once they are back on it', 'mine', 'b', people('b', 'mine'), 'mine'],
    ['whoever signs, when that client does not', 'mine', 'mine', people('spouse'), 'spouse'],
    ['that client, when no client signs', 'mine', 'spouse', people(undefined), 'mine'],
  ])('is %s', (_rule, file_client_id, client_id, recipients, expected) => {
    expect(clientOfDraft({ file_client_id, client_id }, recipients)).toBe(expected);
  });

  it('leaves an older draft, which does not say where it was started, with its client', () => {
    expect(clientOfDraft({ client_id: 'a' }, people(undefined))).toBe('a');
    expect(clientOfDraft({ client_id: 'a' }, people('b'))).toBe('b');
  });

  it('reads nothing but text as a client', () => {
    const odd = [{ clientId: 7 }, { clientId: null }, { clientId: '' }, {}];
    expect(clientOfDraft({ client_id: 'a', file_client_id: NO_CLIENT }, odd)).toBe(NO_CLIENT);
  });
});
