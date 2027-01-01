import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { channelAssetsApi, socialMediaAIApi } from '../../api';
import { drawPicture } from '../../picture/drawPicture';
import { AIImageGenerator } from '../AIImageGenerator';

vi.mock('../../api', () => ({
  channelAssetsApi: { upload: vi.fn() },
  socialMediaAIApi: {
    getStatus: vi.fn(async () => ({ success: true, data: { configured: true } })),
    getHistory: vi.fn(async () => ({ success: true, data: [] })),
    getImageHistory: vi.fn(async () => ({ success: true, data: [] })),
    generateImage: vi.fn(),
    keepFinishedImage: vi.fn(),
  },
}));
vi.mock('../../picture/drawPicture', () => ({
  drawPicture: vi.fn(),
  loadWhiteLogo: vi.fn(async () => null),
  picturesFontsReady: vi.fn(async () => undefined),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const finished = new Blob(['with words'], { type: 'image/jpeg' });
const drawn = { signedUrl: 'https://pics.test/drawn.jpg', storagePath: 'u/drawn.jpg' };

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, blob: async () => new Blob(['drawn']) })),
  );
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({})),
  );
  HTMLCanvasElement.prototype.toBlob = (done) => done(finished);
  vi.mocked(socialMediaAIApi.generateImage).mockImplementation(async ({ platform }) => ({
    success: true,
    data: {
      generationId: 'g',
      images: [{ ...drawn, platform, dimensions: '', revisedPrompt: '' }],
    } as never,
  }));
  vi.mocked(socialMediaAIApi.keepFinishedImage).mockResolvedValue({
    signedUrl: 'https://pics.test/finished.jpg',
    storagePath: 'u/finished.jpg',
  });
  vi.mocked(channelAssetsApi.upload).mockResolvedValue({} as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function drawOne(headline = '') {
  const use = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AIImageGenerator onUseImage={use} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Instagram post/ }));
  fireEvent.click(screen.getByRole('button', { name: 'First home' }));
  if (headline)
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: headline } });
  const draw = screen.getByRole('button', { name: 'Draw the picture' });
  await waitFor(() => expect(draw.hasAttribute('disabled')).toBe(false));
  fireEvent.click(draw);
  const button = await screen.findByRole('button', { name: 'Use in a post' });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  return { use, button };
}

it('puts the picture with its words in the post, not the bare one', async () => {
  const { use, button } = await drawOne('Before the keys');
  expect(socialMediaAIApi.generateImage).toHaveBeenCalledWith(
    expect.objectContaining({ platform: 'instagram', spaceForHeadline: true }),
  );
  expect(vi.mocked(drawPicture).mock.lastCall?.[3]).toMatchObject({ headline: 'Before the keys' });
  fireEvent.click(button);
  await waitFor(() =>
    expect(use).toHaveBeenCalledWith(
      'https://pics.test/finished.jpg',
      'u/finished.jpg',
      'instagram',
    ),
  );
  expect(socialMediaAIApi.keepFinishedImage).toHaveBeenCalledWith(finished, 'instagram');
});

it('uses a picture without words as it was drawn', async () => {
  const { use, button } = await drawOne();
  fireEvent.click(button);
  await waitFor(() =>
    expect(use).toHaveBeenCalledWith(drawn.signedUrl, drawn.storagePath, 'instagram'),
  );
  expect(socialMediaAIApi.keepFinishedImage).not.toHaveBeenCalled();
});

it('asks for a change to the picture on the screen', async () => {
  await drawOne();
  fireEvent.change(screen.getByLabelText('Ask for a change'), { target: { value: 'Evening' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change it' }));
  await waitFor(() =>
    expect(socialMediaAIApi.generateImage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        changeOf: { storagePath: drawn.storagePath, instruction: 'Evening' },
      }),
    ),
  );
});

it('saves it to the shelf of its channel with the size and a description', async () => {
  await drawOne('Before the keys');
  fireEvent.click(screen.getByRole('button', { name: 'Save to Assets' }));
  await waitFor(() => expect(channelAssetsApi.upload).toHaveBeenCalled());
  const [channel, file, details] = vi.mocked(channelAssetsApi.upload).mock.lastCall!;
  expect(channel).toBe('instagram');
  expect(file.name).toMatch(/^navigate-wealth-instagram-\d+\.jpg$/);
  expect(details).toMatchObject({ width: 1088, height: 1360, source: 'branded-image' });
  expect(details?.altText).toMatch(/first home/);
});

it('sets the words again when a change fails, and never hands over an empty canvas', async () => {
  await drawOne('Before the keys');
  const first = vi.mocked(drawPicture).mock.lastCall?.[0];
  vi.mocked(socialMediaAIApi.generateImage).mockImplementationOnce(async () => {
    await screen.findByText(/This takes about/);
    return { success: false, error: 'No.' };
  });
  fireEvent.change(screen.getByLabelText('Ask for a change'), { target: { value: 'Evening' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change it' }));
  await screen.findByText(/No picture was drawn/);
  const shown = document.querySelector('canvas');
  expect(shown).not.toBe(first);
  expect(vi.mocked(drawPicture).mock.lastCall?.[0]).toBe(shown);
});

it('loads a picture again when asked to, after it could not be loaded', async () => {
  await drawOne();
  vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
  fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Before the keys' } });
  const download = () => screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement;
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(download().disabled).toBe(false));
});
