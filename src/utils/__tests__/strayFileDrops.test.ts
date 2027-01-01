// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createEvent, fireEvent } from '@testing-library/react';
import { ignoreStrayFileDrops } from '../strayFileDrops';

beforeAll(ignoreStrayFileDrops);
afterEach(() => {
  document.body.innerHTML = '';
});

/** Drag something over an element, then drop it: what the browser is left to do. */
function drop(on: Element, types: string[]) {
  return (['dragOver', 'drop'] as const).map((kind) => {
    const dataTransfer = { types, dropEffect: 'copy' };
    const event = createEvent[kind](on, { dataTransfer });
    fireEvent(on, event);
    return { left: !event.defaultPrevented, effect: dataTransfer.dropEffect };
  });
}

it('does not let the browser open a file that nothing took', () => {
  expect(drop(document.body, ['Files'])).toEqual([
    { left: false, effect: 'none' },
    { left: false, effect: 'none' },
  ]);
});

it('leaves text dragged into a field to the browser', () => {
  document.body.innerHTML = '<textarea></textarea>';
  expect(drop(document.querySelector('textarea')!, ['text/plain']).every((d) => d.left)).toBe(true);
});

it('leaves a file field its file, but no other field', () => {
  document.body.innerHTML = '<input type="file"><input type="text">';
  const [file, text] = document.querySelectorAll('input');
  expect(drop(file, ['Files']).every((d) => d.left && d.effect === 'copy')).toBe(true);
  expect(drop(text, ['Files']).every((d) => !d.left)).toBe(true);
});

it('does not touch a drop that an upload area has taken', () => {
  document.body.innerHTML = '<div></div>';
  const area = document.querySelector('div')!;
  const take = vi.fn((event: Event) => event.preventDefault());
  area.addEventListener('dragover', take);
  area.addEventListener('drop', take);
  expect(drop(area, ['Files']).map((d) => d.effect)).toEqual(['copy', 'copy']);
  expect(take).toHaveBeenCalledTimes(2);
});
