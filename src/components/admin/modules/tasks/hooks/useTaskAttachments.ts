import { useEffect, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { api } from '../../../../../utils/api';
import { logger } from '../../../../../utils/logger';
import type { useConfirm } from '../../../layout/page';
import type { Attachment } from '../components/taskFormModalModel';

/** A task's files. A new task's can be added before it is saved, under the id it will have. */
export function useTaskAttachments(
  taskId: string,
  saved: boolean,
  editable: boolean,
  confirm: ReturnType<typeof useConfirm>['confirm'],
) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const load = async () => {
      setIsLoading(true);
      try {
        const data = await api.get<{ attachments?: Attachment[] }>(`/todo/attachments/${taskId}`);
        setAttachments(data.attachments || []);
      } catch (e) {
        logger.error('Error loading attachments', e);
        toast.error("Couldn't load the attachments", {
          description: 'Reopen the task to try again.',
        });
      } finally {
        setIsLoading(false);
      }
    };
    void load();
  }, [taskId, saved]);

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
      if (data.attachment) setAttachments((prev) => [...prev, data.attachment!]);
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

  return { attachments, isUploading, isLoading, upload, remove };
}
