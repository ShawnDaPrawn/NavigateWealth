/**
 * What a signer sees when their link does not open the document: the link was
 * used up by their own signature, the server gave no proper answer, or nobody
 * knows the link. All three used to read "Link Unavailable ... contact the
 * sender for a new link", which is only true of the last one.
 *
 * Both page designs, against the server's own answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import axe from 'axe-core';

vi.mock('../SigningWorkflow', () => ({ SigningWorkflow: () => null }));
vi.mock('../../../site/sections/ESignWorkspace', () => ({ ESignWorkspace: () => null }));

type Answer = { status: number; body: unknown } | 'dropped';
const answers: Answer[] = [];
const asked: string[] = [];

beforeEach(() => {
  sessionStorage.clear();
  asked.length = answers.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.split('/signer/')[1]);
    const answer = answers.shift();
    if (!answer || answer === 'dropped') throw new TypeError('Failed to fetch');
    return Response.json(answer.body, { status: answer.status });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(design: string, ...given: Answer[]) {
  answers.push(...given);
  vi.resetModules();
  vi.doMock('../../../site/design', () => ({ SITE_DESIGN: design }));
  const { SignerLandingPage } = await import('../SignerLandingPage');
  render(
    <MemoryRouter initialEntries={['/sign?token=made-up']}>
      <SignerLandingPage />
    </MemoryRouter>,
  );
}

const heading = (name: string) => screen.findByRole('heading', { name }, { timeout: 4000 });

async function expectAccessible() {
  const off = { enabled: false };
  const { violations } = await axe.run(document, {
    runOnly: ['wcag2a', 'wcag2aa'],
    rules: { 'color-contrast': off, 'document-title': off, 'html-has-lang': off },
  });
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}

const signed = {
  signer_status: 'signed',
  envelope_title: 'Record of advice',
  envelope_status: 'completed',
  signer_language: 'en',
};
const waiting = { ...signed, signer_status: 'pending', is_turn: false, all_signers: [] };

describe.each(['navigator', 'legacy'])('the %s design', (design) => {
  it('tells somebody who has signed that they have, in their language', async () => {
    await open(design, { status: 200, body: signed });
    await heading('You have already signed');
    expect(
      screen.getByText(
        'Your signature on Record of advice has been received. The signed copy is emailed to you once everyone has signed.',
      ),
    ).toBeTruthy();
    await expectAccessible();
    cleanup();

    await open(design, { status: 200, body: { ...signed, signer_language: 'af' } });
    await heading('Jy het reeds geteken');
    expect(asked).toEqual(['validate', 'validate']);
  });

  it('can open the document again after a lost connection', async () => {
    await open(design, 'dropped', { status: 200, body: waiting });
    await heading('Could Not Open the Document');
    expect(
      screen.getByText(
        'The server did not answer. Please check your internet connection and try again.',
      ),
    ).toBeTruthy();
    await expectAccessible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await heading('Waiting for Previous Signers');
  });

  it('gives the reason when too many requests came in, not the text of a server error', async () => {
    await open(design, { status: 429, body: { error: 'Too many requests. Try again later.' } });
    await heading('Could Not Open the Document');
    expect(screen.getByText('Too many requests. Try again later.')).toBeTruthy();
    cleanup();

    await open(design, { status: 500, body: { error: 'relation "kv" does not exist' } });
    await heading('Could Not Open the Document');
    expect(screen.queryByText(/relation/)).toBeNull();
  });

  it('says of an unknown link where a good one may be', async () => {
    await open(design, { status: 404, body: { error: 'Invalid or expired access token' } });
    await heading('Link Unavailable');
    expect(screen.queryByText('Invalid or expired access token')).toBeNull();
    expect(screen.getByText(/Please contact the sender for a new link/)).toBeTruthy();
    expect(screen.getByText(/use the link in the newest one/)).toBeTruthy();
  });
});
