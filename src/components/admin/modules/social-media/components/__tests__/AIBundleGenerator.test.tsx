import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIBundleGenerator } from '../AIBundleGenerator';

const bundle = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useSocialMediaAI', () => ({
  useSocialMediaAI: () => ({ isConfigured: true, generateBundle: bundle }),
}));

const post = {
  platform: 'linkedin',
  content: 'Plan ahead',
  hashtags: [],
  characterCount: 10,
  characterLimit: 3000,
  withinLimit: true,
};
const picture = { signedUrl: '/a.jpg', storagePath: 'me/a.jpg', dimensions: '1536x800' };

async function generate() {
  render(<AIBundleGenerator onUseBoth={vi.fn()} />);
  fireEvent.change(screen.getByLabelText(/Topic/), { target: { value: 'Saving' } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate Text + Image' }));
}

describe('a bundle of which one half failed', () => {
  beforeEach(() => bundle.mockReset());

  it('shows the text, and why there is no picture', async () => {
    const problem = 'The text is ready, but the picture is not. OpenAI is busy.';
    bundle.mockResolvedValue({
      success: true,
      data: { text: { posts: [post] }, image: null, problem },
    });
    await generate();
    expect(await screen.findByText('Plan ahead')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(problem);
    expect(screen.queryByRole('button', { name: 'Use Both in Post' })).toBeNull();
  });

  it('shows the picture when the text failed', async () => {
    bundle.mockResolvedValue({
      success: true,
      data: { text: null, image: { images: [picture] }, problem: 'No text.' },
    });
    await generate();
    expect((await screen.findByRole('img')).getAttribute('src')).toBe('/a.jpg');
  });
});
