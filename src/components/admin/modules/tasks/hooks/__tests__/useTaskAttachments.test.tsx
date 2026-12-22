/** A task's files, as the attachments section shows and changes them. */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient as render, screen, waitFor } from '@/test/utils';

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', () => ({ api: server }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TaskAttachmentsSection } from '../../components/TaskAttachmentsSection';
import type { Attachment } from '../../components/taskFormModalModel';
import { useTaskAttachments } from '../useTaskAttachments';

const file = (id: string, name: string, uploadedBy?: string): Attachment => ({
  id,
  name,
  url: 'https://example.test/' + id,
  size: 22,
  type: '',
  uploadedAt: '2026-12-22',
  uploadedBy,
});
let stored: Attachment[];
const confirm = async () => true;

function Files({ saved = true }: { saved?: boolean }) {
  const files = useTaskAttachments('a', saved, true, confirm);
  return (
    <TaskAttachmentsSection
      attachments={files.attachments}
      isUploading={files.isUploading}
      readOnly={false}
      handleFileUpload={files.upload}
      handleDeleteAttachment={files.remove}
      isLoading={files.isLoading}
    />
  );
}
const add = (container: HTMLElement) =>
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['x'], 'New.pdf')] },
  });

beforeEach(() => {
  vi.clearAllMocks();
  stored = [file('x', 'Form.pdf'), file('y', 'Statement.pdf', 'Claude (agent)')];
  server.get.mockImplementation(async () => ({ attachments: stored }));
  server.post.mockImplementation(async () => {
    const attachment = file('z', 'New.pdf', 'Alex Jones');
    stored = [...stored, attachment];
    return { attachment };
  });
  server.delete.mockImplementation(async (url: string) => {
    stored = stored.filter((f) => !url.endsWith('/' + f.id));
  });
});

it('says who added a file, and takes a deleted one off the list', async () => {
  render(<Files />);
  await screen.findByText('Statement.pdf');
  expect(screen.getByText('Claude (agent)')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
  await waitFor(() => expect(screen.queryByText('Statement.pdf')).toBeNull());
  expect(server.delete).toHaveBeenCalledWith('/todo/attachments/a/y');
  expect(screen.getByText('Form.pdf')).toBeTruthy();
});

it('adds a file once, beside one that arrived meanwhile', async () => {
  const { container } = render(<Files />);
  await screen.findByText('Form.pdf');
  stored = [...stored, file('w', 'From the agent.md', 'Claude (agent)')];
  add(container);
  expect(await screen.findByText('From the agent.md')).toBeTruthy();
  expect(screen.getAllByText('New.pdf')).toHaveLength(1);
});

it('keeps the files of a task that is not saved yet without reading any', async () => {
  const { container } = render(<Files saved={false} />);
  add(container);
  expect(await screen.findByText('New.pdf')).toBeTruthy();
  expect(server.get).not.toHaveBeenCalled();
});
