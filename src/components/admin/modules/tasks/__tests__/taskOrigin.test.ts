import { describe, expect, it } from 'vitest';
import { originLine } from '../taskOrigin';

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
