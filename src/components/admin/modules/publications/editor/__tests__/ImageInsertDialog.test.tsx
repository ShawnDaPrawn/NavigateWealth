/**
 * The window asked for a picture to be dropped on it, but nothing took one: the
 * browser opened the picture instead. It also kept the last picture's address
 * and words for the next one.
 */
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ImageInsertDialog } from '../ImageInsertDialog';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({ api: { post } }));

const picture = (name = 'tree.png', type = 'image/png') => new File(['x'], name, { type });
const insert = vi.fn();

function Editor() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button onClick={() => setIsOpen(true)}>Picture</button>
      <ImageInsertDialog isOpen={isOpen} onClose={() => setIsOpen(false)} onInsert={insert} />
    </>
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const area = () => screen.getByRole('button', { name: /select or drag an image/ });
const words = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Alt Text' });
const drop = (...files: File[]) =>
  fireEvent.drop(area(), { dataTransfer: { files, types: ['Files'] } });

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ url: 'https://files.example/tree.png' });
  render(<Editor />);
  click('Picture');
});
afterEach(() => vi.restoreAllMocks());

it('takes a picture that is dropped on it, and puts it in the article with its words', async () => {
  click('Upload');
  expect(fireEvent.dragOver(area())).toBe(false);
  expect(drop(picture())).toBe(false);
  await screen.findByRole('img', { name: 'Preview' });
  expect((post.mock.calls[0][1] as FormData).get('file')).toMatchObject({ name: 'tree.png' });

  fireEvent.change(words(), { target: { value: ' A tree ' } });
  click('Insert Image');
  expect(insert).toHaveBeenCalledWith('https://files.example/tree.png', 'A tree');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  // The next picture starts without the last one's address and words.
  click('Picture');
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Image URL' }).value).toBe('');
  expect(words().value).toBe('');
});

it('refuses what is no picture, or too large, and says why', () => {
  click('Upload');
  drop(picture('notes.pdf', 'application/pdf'));
  expect(screen.getByText('Please select an image file')).toBeTruthy();
  const large = picture();
  Object.defineProperty(large, 'size', { value: 5 * 1024 * 1024 + 1 });
  drop(large);
  expect(screen.getByText('Image must be less than 5MB')).toBeTruthy();
  // Something that is no file at all, such as a piece of text.
  drop();
  expect(post).not.toHaveBeenCalled();
});

it('opens the file chooser with the keyboard, and takes the same file twice', async () => {
  click('Upload');
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  const choose = vi.spyOn(input, 'click').mockImplementation(() => {});
  fireEvent.keyDown(area(), { key: 'Enter' });
  expect(choose).toHaveBeenCalledOnce();

  vi.spyOn(console, 'error').mockImplementation(() => {});
  post.mockRejectedValueOnce(new Error('The file store is full'));
  const emptied = vi.spyOn(input, 'value', 'set');
  fireEvent.change(input, { target: { files: [picture()] } });
  await screen.findByText('The file store is full');
  // Without this the browser reports no change when the same file is chosen.
  expect(emptied).toHaveBeenLastCalledWith('');
  fireEvent.change(input, { target: { files: [picture()] } });
  await screen.findByRole('img', { name: 'Preview' });
  expect(screen.queryByText('The file store is full')).toBeNull();
});

it('does not show a picture that arrives late in the next window', async () => {
  let arrive = (_: { url: string }) => {};
  post.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  click('Upload');
  drop(picture());
  await screen.findByText('Uploading...');
  click('Cancel');
  click('Picture');
  await act(async () => arrive({ url: 'https://files.example/late.png' }));
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Image URL' }).value).toBe('');
  expect(screen.queryByRole('img', { name: 'Preview' })).toBeNull();
});
