// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { saveGatewaySession } from '../gatewaySession';
import { saveSession } from '../productQuoteSession';
import { keepQuoteAnswersFor, QUOTE_ANSWER_KEYS } from '../quoteAnswerStorage';

const models = Object.values(
  import.meta.glob<{ saveDraft(draft: unknown): void }>('../components/*/model.ts', {
    eager: true,
  }),
);

function answerEveryForm() {
  models.forEach((model) => model.saveDraft({ health: 'Asthma' }));
  saveGatewaySession({ firstName: 'Test' });
  saveSession('medical-aid', { age: '40' });
}
const stored = () => Object.keys(sessionStorage).filter((key) => key.includes('quote'));

beforeEach(() => sessionStorage.clear());

describe('the list of quote answers', () => {
  const SRC = path.join(process.cwd(), 'src');
  const code = ['components/pages', 'components/portal', 'site']
    .flatMap((dir) =>
      readdirSync(path.join(SRC, dir), { recursive: true, encoding: 'utf8' }).map((file) =>
        path.posix.join(dir, file),
      ),
    )
    .filter((file) => /\.tsx?$/.test(file) && !/__tests__|quoteAnswerStorage/.test(file))
    .map((file) => ({ file, text: readFileSync(path.join(SRC, file), 'utf8') }));

  it('names every key the quote code uses, and no other', () => {
    const used = code.flatMap(({ text }) =>
      [...text.matchAll(/['"`](nw_\w*quote\w*)/g)].map((match) => match[1]),
    );
    expect([...new Set(used)].sort()).toEqual([...QUOTE_ANSWER_KEYS].sort());
  });

  it('covers every quote file that stores something', () => {
    const unlisted = code
      .filter(({ file }) => file.startsWith('components/pages/quote/'))
      .filter(({ text }) => text.includes('sessionStorage.setItem'))
      .filter(({ text }) => !QUOTE_ANSWER_KEYS.some((key) => text.includes(`'${key}'`)));
    expect(unlisted.map(({ file }) => file)).toEqual([]);
  });
});

describe('keepQuoteAnswersFor', () => {
  it('removes everything the forms stored when the person signs out', () => {
    keepQuoteAnswersFor('client-1');
    answerEveryForm();
    expect(stored().length).toBeGreaterThan(models.length);
    sessionStorage.setItem('nw_show_2fa_prompt', 'true');

    keepQuoteAnswersFor(null);

    expect(Object.keys(sessionStorage)).toEqual(['nw_show_2fa_prompt']);
  });

  it('removes them for the next person when the sign-out happened in another tab', () => {
    // The browser had put this tab to sleep, so it never saw the sign-out.
    keepQuoteAnswersFor('client-1');
    answerEveryForm();

    keepQuoteAnswersFor('client-2');

    expect(stored()).toEqual(['nw_quote_answers_owner']);
  });

  it("keeps a visitor's own answers, also when that visitor then signs in", () => {
    answerEveryForm();
    const answers = stored();

    keepQuoteAnswersFor(null);
    expect(stored()).toEqual(answers);

    keepQuoteAnswersFor('client-1');
    expect(stored()).toEqual(expect.arrayContaining(answers));
  });
});
