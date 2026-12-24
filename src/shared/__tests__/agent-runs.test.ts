/** The text a person copies into Claude or ChatGPT names tools the Agent Hub really has. */
import { expect, it } from 'vitest';
import { hubTools } from '../agent-hub-tools';
import { askItToCheck, ROUTINE } from '../agent-runs';

it('names only current task tools', () => {
  const named = [...new Set(ROUTINE.match(/\b[a-z]+(?:_[a-z]+)+\b/g))];
  expect(named).toEqual(['my_tasks', 'get_task', 'tick_step', 'ask_for_help', 'send_for_review']);
  for (const name of named)
    expect(hubTools.find((tool) => tool.name === name)).toMatchObject({ switch: 'tasks' });
});

it('goes on from an earlier run, and leaves a card another run may still be on', () => {
  expect(ROUTINE).toContain('Go on from its notes and ticked steps');
  expect(ROUTINE).toContain('less than an hour old, leave the card');
});

it('says where to ask an agent that has no schedule', () => {
  expect(askItToCheck({ name: 'Scout', tool: 'other' })).toContain('Ask it in its own tool');
  // An agent whose tool was never saved.
  expect(askItToCheck({ name: 'Scout', tool: null })).toContain('Ask it in its own tool');
});
