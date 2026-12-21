import { describe, expect, it } from 'vitest';
import { clientAddress, taskAddress } from '../taskLink';

describe('taskAddress', () => {
  it('is the To-Do address with the task open (the Dashboard "Due today" link)', () => {
    expect(taskAddress('t-42').toString()).toBe('module=tasks&task=t-42');
  });
});

describe('clientAddress', () => {
  it("is the client's notes in Client Management", () => {
    expect(clientAddress('c-7')).toBe('?module=clients&client=c-7&ctab=notes');
  });
});
