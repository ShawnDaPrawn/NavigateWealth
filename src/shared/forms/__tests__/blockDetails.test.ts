import { describe, expect, it } from 'vitest';
import { TO_WRITE_IN, detailsNamedIn, fillDetails, withDetails } from '../blockDetails';

const record: Record<string, unknown> = {
  profile_first_name: 'Bongani',
  profile_last_name: 'O’Neill & <b>Sons</b>',
  fee: 0,
  blank: '  ',
  ticked: true,
};
const known = (key: string) => record[key];
const text = (content: string) => ({ id: 't', type: 'text', data: { content } });

describe('withDetails', () => {
  it('puts a detail where a text names it, and room to write where none is known', () => {
    const filled = withDetails(
      text(
        '<p>Dear <span class="variable-tag">{{profile_first_name}}</span>&nbsp;and {{ spouse }},</p>',
      ),
      known,
    );
    expect(filled.data.content).toBe(`<p>Dear <span>Bongani</span>&nbsp;and ${TO_WRITE_IN},</p>`);
  });

  it('reads a name with the spaces an editor stores, and never takes a detail for markup', () => {
    expect(withDetails(text('<p>{{&nbsp;profile_last_name&nbsp;}}</p>'), known).data.content).toBe(
      '<p>O’Neill &amp; &lt;b&gt;Sons&lt;/b&gt;</p>',
    );
  });

  it('fills fine print, and only the fixed cells of a table', () => {
    expect(
      withDetails({ id: 'f', type: 'fine_print', data: { content: '{{fee}}%', columns: 2 } }, known)
        .data,
    ).toEqual({ content: '0%', columns: 2 });
    const table = {
      id: 'g',
      type: 'table',
      data: {
        rows: [
          {
            id: 'r',
            cells: [
              { type: 'static', value: 'For {{profile_last_name}}' },
              { type: 'field', value: 'profile_first_name' },
              { type: 'static' },
            ],
          },
          { id: 'broken' },
        ],
      },
    };
    expect(withDetails(table, known).data).toEqual({
      rows: [
        {
          id: 'r',
          cells: [
            // Plain words, not HTML: drawn as they stand.
            { type: 'static', value: 'For O’Neill & <b>Sons</b>' },
            { type: 'field', value: 'profile_first_name' },
            { type: 'static' },
          ],
        },
        { id: 'broken' },
      ],
    });
  });

  it('uses a clause’s own value for a detail that is not known, in both ways to name one', () => {
    const clause = (content: string) => ({
      id: 'k',
      type: 'smart_clause',
      data: { content, variables: [{ key: 'rate', label: 'Rate', defaultValue: '1 < 2%' }] },
    });
    const filled = (content: string) => withDetails(clause(content), known).data.content;
    expect(filled('{{fee}} {fee} {{rate}} {rate} {{other}}')).toBe(
      `0 0 1 &lt; 2% 1 &lt; 2% ${TO_WRITE_IN}`,
    );
    // Braces around anything that is no detail of the clause are its author's words.
    expect(filled('{see note 4} {other}')).toBe('{see note 4} {other}');
  });

  it('leaves every other block, and an empty one, as it is', () => {
    const heading = { id: 'h', type: 'section_header', data: { title: '{{profile_first_name}}' } };
    expect(withDetails(heading, known)).toBe(heading);
    expect(withDetails({ id: 'e', type: 'text', data: {} }, known).data).toEqual({ content: '' });
    expect(withDetails({ id: 'n', type: 'smart_clause' } as never, known)).toMatchObject({
      data: { content: '' },
    });
  });
});

it('fills a line of plain words, such as the subject of a letter', () => {
  expect(fillDetails('Review for {{ profile_last_name }}', known)).toBe(
    'Review for O’Neill & <b>Sons</b>',
  );
  for (const key of ['blank', 'ticked', 'missing'])
    expect(fillDetails(`{{${key}}}`, known)).toBe(TO_WRITE_IN);
});

it('lists the details a text names, each once', () => {
  expect(detailsNamedIn('{{a}} {{ b.c }} {{&nbsp;a}} {d} {{not a name}}')).toEqual(['a', 'b.c']);
  expect(detailsNamedIn(undefined)).toEqual([]);
});
