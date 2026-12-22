import { useEffect, useState, type ChangeEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../../../utils/api';
import { logger } from '../../../../../utils/logger';
import { tasksKeys } from '../../../../../utils/queryKeys';
import type { useConfirm } from '../../../layout/page';
import type { Attachment } from '../components/taskFormModalModel';

/** A task's files. A new task's can be added before it is saved, under the id it will have. */
export function useTaskAttachments(
  taskId: string,
  saved: boolean,
  editable: boolean,
  confirm: ReturnType<typeof useConfirm>['confirm'],
) {
  const client = useQueryClient();
  const key = tasksKeys.files(taskId);
  // Read again when an agent working on the card adds one (`useTaskAgent`).
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await api.get<{ attachments?: Attachment[] }>(`/todo/attachments/${taskId}`)).attachments ??
      [],
    enabled: saved,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    // Each file carries a link that opens it.
    meta: { persist: false },
  });
  const attachments = query.data ?? [];
  const setAttachments = (next: (files: Attachment[]) => Attachment[]) => {
    client.setQueryData<Attachment[]>(key, (files) => next(files ?? []));
    // A read that began before this change must not put the old list back.
    void client.invalidateQueries({ queryKey: key });
  };
  const [isUploading, setIsUploading] = useState(false);

  const { error } = query;
  useEffect(() => {
    if (!error) return;
    logger.error('Error loading attachments', error);
    toast.error("Couldn't load the attachments", {
      description: 'Reopen the task to try again.',
    });
  }, [error]);

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editable) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const data = await api.post<{ attachment?: Attachment }>(
        `/todo/attachments/${taskId}`,
        formData,
      );
      const added = data.attachment;
      if (added) setAttachments((prev) => [...prev.filter((a) => a.id !== added.id), added]);
    } catch (error) {
      logger.error('Error uploading attachment', error);
      toast.error(`Could not upload ${file.name}. Please try again.`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const remove = async (attachmentId: string) => {
    if (!editable) return;
    const name = attachments.find((a) => a.id === attachmentId)?.name;
    const ok = await confirm({
      title: 'Delete attachment?',
      description: `${name ? `"${name}"` : 'This attachment'} will be removed from the task. This cannot be undone.`,
      confirmLabel: 'Delete attachment',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/todo/attachments/${taskId}/${attachmentId}`);
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success('Attachment removed');
    } catch (e) {
      logger.error('Error deleting attachment', e);
      toast.error('Could not remove the attachment. Please try again.');
    }
  };

  return { attachments, isUploading, isLoading: query.isLoading, upload, remove };
}
