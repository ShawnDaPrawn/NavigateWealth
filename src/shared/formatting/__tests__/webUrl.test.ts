import { describe, expect, it } from 'vitest';
import { toLink, toWebUrl } from '../webUrl';

describe('a web address as it was typed', () => {
  it.each([
    ['', ''],
    ['   ', ''],
    [' www.linkedin.com/in/ada ', 'https://www.linkedin.com/in/ada'],
    ['linkedin.com/in/ada', 'https://linkedin.com/in/ada'],
    ['https://linkedin.com/in/ada', 'https://linkedin.com/in/ada'],
    ['HTTP://linkedin.com', 'HTTP://linkedin.com'],
    ['javascript:alert(1)', ''],
    ['data:text/html,x', ''],
    ['mailto:ada@example.test', ''],
  ])('%j becomes %j', (typed, address) => expect(toWebUrl(typed)).toBe(address));

  it.each([
    ['ada@example.test', 'mailto:ada@example.test'],
    ['mailto:ada@example.test', 'mailto:ada@example.test'],
    ['tel:0120001111', 'tel:0120001111'],
    ['x.com/navigate', 'https://x.com/navigate'],
    // A path may hold an @ without being a mailbox.
    ['medium.com/@ada', 'https://medium.com/@ada'],
    ['javascript:alert(1)', ''],
    ['', ''],
  ])('as a link that may also reach a mailbox, %j becomes %j', (typed, address) =>
    expect(toLink(typed)).toBe(address),
  );
});
