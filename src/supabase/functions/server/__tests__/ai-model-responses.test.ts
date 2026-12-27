// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { callResponses, parseJsonResponse, type CallResponsesOptions } from '../ai-model-config.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
const send = vi.fn();
const prompt: CallResponsesOptions = {
  messages: [
    { role: 'system', content: 'Summarise the evidence' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Compare' },
        { type: 'image', dataBase64: 'AA==', mimeType: 'image/jpeg' },
        { type: 'file', dataBase64: 'AQ==', filename: 'test.pdf' },
      ],
    },
  ],
};
const body = (i: number) => JSON.parse(send.mock.calls[i][1].body);
beforeEach(() => {
  vi.stubGlobal('fetch', send.mockReset());
  vi.stubGlobal('Deno', {
    env: { get: (k: string) => (k === 'OPENAI_API_KEY' ? 'test' : undefined) },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('never lets the service keep what it is sent, and joins only visible response text', async () => {
  send.mockResolvedValueOnce(
    Response.json({
      output: [
        null,
        {},
        {
          content: [
            { type: 'output_text', text: 'First' },
            { type: 'reasoning', text: 'private' },
            { type: 'text' },
            { type: 'text', text: ' second' },
          ],
        },
      ],
    }),
  );
  expect((await callResponses(prompt)).text).toBe('First second');
  expect(send).toHaveBeenCalledOnce();
  expect(body(0)).toMatchObject({
    store: false,
    input: [
      { role: 'developer', content: 'Summarise the evidence' },
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'Compare' },
          { type: 'input_image', image_url: 'data:image/jpeg;base64,AA==' },
          {
            type: 'input_file',
            filename: 'test.pdf',
            file_data: 'data:application/pdf;base64,AQ==',
          },
        ],
      },
    ],
  });
});

it('keeps the attached evidence when the primary service returns no text', async () => {
  send
    .mockResolvedValueOnce(Response.json({ output: [] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Fallback' } }] }));
  expect((await callResponses({ ...prompt, fallbackModel: 'gpt-4o' })).text).toBe('Fallback');
  expect(body(1).store).toBe(false);
  expect(body(1).messages[1].content).toEqual([
    { type: 'text', text: 'Compare' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AA==' } },
    { type: 'file', file: { filename: 'test.pdf', file_data: 'data:application/pdf;base64,AQ==' } },
  ]);
});

it.each([
  [429, 'rate limit exceeded'],
  [503, 'request failed (503)'],
  [200, 'empty content'],
] as const)('reports the reason when the fallback returns %s', async (status, reason) => {
  send
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(Response.json({}, { status }));
  await expect(callResponses(prompt)).rejects.toThrow(reason);
  expect(send).toHaveBeenCalledTimes(2);
});

it('accepts bare and fenced JSON but rejects an incomplete reply', () => {
  const json = '{"summary":true}';
  for (const wrapper of ['', '```', '```json']) {
    const value = wrapper ? wrapper + '\n' + json + '\n```' : json;
    expect(parseJsonResponse(value)).toEqual({ summary: true });
  }
  expect(() => parseJsonResponse('{"summary":')).toThrow(SyntaxError);
});
