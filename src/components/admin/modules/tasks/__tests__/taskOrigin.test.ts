import { describe, expect, it } from 'vitest';
import { fromLabel, originLine } from '../taskOrigin';

const at = '2026-12-18T09:00:00';

describe('the line under a task title', () => {
  it('names the person and where the task came from', () => {
    expect(originLine({ created_at: at, source: { kind: 'note', ref: 'n1' } }, 'Alex Brown')).toBe(
      'Created by Alex Brown from a note on 18 Dec 2026',
    );
    expect(originLine({ created_at: at, source: { kind: 'manual' } }, 'Alex Brown')).toBe(
      'Created by Alex Brown on 18 Dec 2026',
    );
    expect(originLine({ created_at: at, source: { kind: 'copy', ref: 't1' } }, 'Alex Brown')).toBe(
      'Copied by Alex Brown from another task on 18 Dec 2026',
    );
  });

  it('names the agent that made it', () => {
    const agent = 'Claude';
    expect(originLine({ created_at: at, source: { kind: 'email', ref: 'm', agent } })).toBe(
      'Created by Claude from an email on 18 Dec 2026',
    );
    expect(originLine({ created_at: at, source: { kind: 'agent', agent } })).toBe(
      'Created by Claude on 18 Dec 2026',
    );
    expect(fromLabel({ created_at: at, source: { kind: 'email', ref: 'm', agent } })).toBe(
      'From an email, 18 Dec',
    );
    expect(fromLabel({ created_at: at, source: { kind: 'agent', agent } })).toBe(
      'Made by Claude, 18 Dec',
    );
    expect(fromLabel({ created_at: at, source: { kind: 'agent' } })).toBeNull();
  });

  it('leaves the person out when an automation or an unknown author made it', () => {
    expect(originLine({ created_at: at, source: { kind: 'email' } })).toBe(
      'Created from an email on 18 Dec 2026',
    );
    expect(originLine({ created_at: at, source: { kind: 'ask_vasco' } }, null)).toBe(
      'Created from Ask Vasco on 18 Dec 2026',
    );
    expect(originLine({ created_at: at })).toBe('Created on 18 Dec 2026');
  });

  it('says nothing it cannot read', () => {
    const unknown = { kind: 'later' } as unknown as { kind: 'manual' };
    expect(originLine({ created_at: 'not a date', source: unknown })).toBe('Created');
    const undated = {} as { created_at: string };
    expect(originLine(undated, 'Alex Brown')).toBe('Created by Alex Brown');
  });
});

describe('where a card came from, on the board', () => {
  it('says where and when, briefly', () => {
    expect(fromLabel({ created_at: at, source: { kind: 'email' } })).toBe('From an email, 18 Dec');
    expect(fromLabel({ created_at: at, source: { kind: 'ask_vasco', ref: 'r1' } })).toBe(
      'From Ask Vasco, 18 Dec',
    );
    expect(fromLabel({ created_at: at, source: { kind: 'submission', ref: 'sub_1' } })).toBe(
      'From a submission, 18 Dec',
    );
    expect(fromLabel({ created_at: at, source: { kind: 'copy', ref: 't1' } })).toBe(
      'Copied from another task, 18 Dec',
    );
  });

  it('says nothing for a task someone typed in, or a source it does not know', () => {
    expect(fromLabel({ created_at: at, source: { kind: 'manual' } })).toBeNull();
    expect(fromLabel({ created_at: at })).toBeNull();
    const unknown = { kind: 'later' } as unknown as { kind: 'manual' };
    expect(fromLabel({ created_at: at, source: unknown })).toBeNull();
    expect(fromLabel({ created_at: 'not a date', source: { kind: 'note' } })).toBe('From a note');
  });
});
