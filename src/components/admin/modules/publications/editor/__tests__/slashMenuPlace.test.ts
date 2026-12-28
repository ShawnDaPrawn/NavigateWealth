import { expect, it } from 'vitest';
import { slashMenuPlace } from '../slashMenuPlace';

const laptop = { innerWidth: 1280, innerHeight: 900 };
const line = (top: number, left = 320) => ({ top, bottom: top + 24, left });

it('stands under the line while there is room', () => {
  expect(slashMenuPlace(line(100), laptop)).toEqual({ left: 320, top: 132 });
  expect(slashMenuPlace(line(540), laptop)).toEqual({ left: 320, top: 572 });
});

it('stands above the line at the foot of the window', () => {
  expect(slashMenuPlace(line(860), laptop)).toEqual({ left: 320, bottom: 48 });
  // Too little room both ways: the side with more of it.
  expect(slashMenuPlace(line(200), { ...laptop, innerHeight: 500 })).toMatchObject({ top: 232 });
  expect(slashMenuPlace(line(300), { ...laptop, innerHeight: 500 })).toMatchObject({ bottom: 208 });
});

it('stays inside the window at its right edge, and on a phone', () => {
  expect(slashMenuPlace(line(100, 1200), laptop).left).toBe(984);
  expect(slashMenuPlace(line(100, 200), { innerWidth: 280, innerHeight: 640 }).left).toBe(8);
});
