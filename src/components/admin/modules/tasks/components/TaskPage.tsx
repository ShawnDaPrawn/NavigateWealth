import { useState, useEffect } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { TaskSkillSection } from './TaskSkillSection';
import type { Task, CreateTaskInput, TaskStatus, TaskPriority, ReminderFrequency } from '../types';
import { useCreateTask, useUpdateTask, useDeleteTask, useDuplicateTask } from '../hooks';
import { STATUS_DISPLAY_LABELS, PRIORITY_LABELS } from '../constants';
import { communicationApi } from '../../communication';
import { api } from '../../../../../utils/api';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import { Label } from '../../../../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import {
  Loader2,
  User,
  AlignLeft,
  Bell,
  MoreHorizontal,
  ArrowRight,
  CheckCircle2,
  RotateCw,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { BackLink } from '../../../layout/page/FilterControls';
import { FormErrorBanner, useConfirm } from '../../../layout/page';
import { toast } from 'sonner';
import { logger } from '../../../../../utils/logger';
import type { Attachment } from './taskFormModalModel';
import { useTaskComments } from '../hooks/useTaskComments';
import { useTaskChecklist } from '../hooks/useTaskChecklist';
import { TaskChecklistSection } from './TaskChecklistSection';
import { TaskAttachmentsSection } from './TaskAttachmentsSection';
import { TaskActivitySection } from './TaskActivitySection';

interface TaskPageProps {
  /** Leaves the page (back to the board or the archive). */
  onClose: () => void;
  task?: Task | null;
  mode: 'create' | 'edit' | 'view';
  /** Where "Back to …" goes, e.g. "board" or "archived tasks". */
  backLabel?: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

/**
 * A task as a page of its own (design system: records and long forms are
 * pages). Create and edit share it; the same sections as the old dialog.
 */
export function TaskPage(props: TaskPageProps) {
  // Reset drafts and in-flight UI state only when the selected record changes.
  return <TaskEditor key={props.task?.id ?? 'new'} {...props} />;
}

function TaskEditor({
  onClose,
  task,
  mode,
  backLabel = 'board',
  canEdit = true,
  canDelete = true,
}: TaskPageProps) {
  const duplicateTask = useDuplicateTask();
  const { confirm, confirmDialog } = useConfirm();
  const [titleError, setTitleError] = useState<string | null>(null);
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  // Creation is permission-checked by the board. A new task and its detail
  // records must share the same ID before the task itself has been saved.
  const [targetId] = useState(() => task?.id ?? crypto.randomUUID());
  const editable = !task || canEdit;
  const checklist = useTaskChecklist(targetId, !!task, editable);
  const activity = useTaskComments(targetId, !!task, editable);
  const linking = useIsMutating({ mutationKey: tasksKeys.skill(targetId) }) > 0;
  const savingDetails = checklist.saving || activity.saving || linking;

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingAttachments, setIsLoadingAttachments] = useState(false);

  const [formData, setFormData] = useState<Partial<Omit<CreateTaskInput, 'status'>>>({
    title: '',
    description: '',
    priority: 'medium',
    reminder_frequency: null,
    is_template: false,
    due_date: null,
    assignee_initials: '',
    tags: [],
    category: undefined,
  });

  const [tagsInput, setTagsInput] = useState('');

  useEffect(() => {
    if (task) {
      setFormData({
        title: task.title,
        description: task.description || '',
        priority: task.priority,
        reminder_frequency: task.reminder_frequency || null,
        is_template: task.is_template,
        due_date: task.due_date,
        assignee_initials: task.assignee_initials || '',
        tags: task.tags || [],
        category: task.category,
      });
      setTagsInput(task.tags?.join(', ') || '');
      fetchAttachments(task.id);
    } else {
      setFormData({
        title: '',
        description: '',
        priority: 'medium',
        reminder_frequency: null,
        is_template: false,
        due_date: null,
        assignee_initials: '',
        tags: [],
        category: undefined,
      });
      setTagsInput('');
      setAttachments([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when another task opens; a refetch must not wipe unsaved edits
  }, [task?.id]);

  const fetchAttachments = async (taskId: string) => {
    setIsLoadingAttachments(true);
    try {
      const data = await api.get<{ attachments?: Attachment[] }>(`/todo/attachments/${taskId}`);
      setAttachments(data.attachments || []);
    } catch (e) {
      logger.error('Error loading attachments', e);
      toast.error("Couldn't load the attachments", {
        description: 'Reopen the task to try again.',
      });
    } finally {
      setIsLoadingAttachments(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!editable) return;

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const data = await api.post<{ attachment?: Attachment }>(
        `/todo/attachments/${targetId}`,
        formData,
      );
      if (data.attachment) {
        setAttachments((prev) => [...prev, data.attachment!]);
      }
    } catch (e) {
      logger.error('Error uploading attachment', e);
      toast.error(`Could not upload ${file.name}. Please try again.`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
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
      await api.delete(`/todo/attachments/${targetId}/${attachmentId}`);
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success('Attachment removed');
    } catch (e) {
      logger.error('Error deleting attachment', e);
      toast.error('Could not remove the attachment. Please try again.');
    }
  };

  const ensureReminderTemplateExists = async () => {
    try {
      const templates = await communicationApi.getAllTemplates();
      const existing = templates.find((t) => t.name === 'Task Reminder');

      if (!existing) {
        await communicationApi.createTemplate({
          name: 'Task Reminder',
          subject: 'Task Reminder: {{task_title}}',
          title: 'Task Reminder',
          subtitle: 'You have a pending task',
          greeting: 'Hello {{assignee_name}},',
          bodyHtml:
            '<p>This is a reminder for the task <strong>{{task_title}}</strong>.</p><p>Please check the admin panel for more details.</p>',
          buttonLabel: 'View Task',
          buttonUrl: '{{task_url}}',
          category: 'internal',
          enabled: true,
          isSystem: true,
        });
        // We don't toast here to avoid spamming user, just log
        logger.info('Task Reminder email template created');
      }
    } catch (e) {
      console.error('Error checking/creating reminder template:', e);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!editable || savingDetails) return;

    if (!formData.title?.trim()) {
      setTitleError('Give the task a title');
      document.getElementById('task-title')?.focus();
      return;
    }

    if (formData.title.trim().length < 3) {
      setTitleError('Use at least 3 characters');
      document.getElementById('task-title')?.focus();
      return;
    }
    setTitleError(null);

    // Check/create reminder template if frequency is set
    if (formData.reminder_frequency) {
      ensureReminderTemplateExists();
    }

    // Parse tags from comma-separated input
    const tags = tagsInput
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const taskData = {
      ...formData,
      tags,
    };

    try {
      if (task) {
        // Existing task — always update, regardless of whether mode is 'edit' or 'view'
        // WORKAROUND: Previously checked `mode === 'edit' && task` but when the user
        // opened a task in 'view' mode, made changes, and submitted, the condition
        // failed and fell through to createTask, producing a duplicate card.
        // Proper fix: check task existence (not mode) to decide create vs update.
        await updateTask.mutateAsync({
          id: task.id,
          ...taskData,
        });
      } else {
        // No existing task — create a new one
        await createTask.mutateAsync({
          id: targetId,
          status: 'new',
          ...taskData,
        } as CreateTaskInput);
      }
    } catch {
      // The mutation hooks show the error toast; keep the form open so
      // nothing typed is lost.
      return;
    }

    onClose();
  };

  const handleDelete = async () => {
    if (!task) return;
    const ok = await confirm({
      title: 'Delete task',
      description: 'Are you sure you want to delete this task? This action cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteTask.mutateAsync(task.id);
    } catch {
      // The mutation hook shows the error toast; stay on the page.
      return;
    }
    onClose();
  };

  const handleArchive = async () => {
    if (!task) return;
    const ok = await confirm({
      title: 'Archive task',
      description: 'Are you sure you want to archive this task?',
      confirmLabel: 'Archive',
    });
    if (!ok) return;
    updateTask.mutate({ id: task.id, status: 'archived' });
    onClose();
  };

  const handleDuplicate = () => {
    if (!task) return;
    duplicateTask.mutate(task.id);
  };

  // Start / Complete / Reopen — the same quick moves as the board cards.
  const handleStatusChange = (newStatus: TaskStatus) => {
    if (!task) return;
    updateTask.mutate({
      id: task.id,
      status: newStatus,
      completed_at: newStatus === 'completed' ? new Date().toISOString() : null,
    });
  };

  const isSaving = createTask.isPending || updateTask.isPending;
  // Status can change while a draft is open. Only explicit moves may write it.
  const status = task?.status ?? 'new';
  const quickMove: { label: string; to: TaskStatus; icon: typeof ArrowRight } | null =
    !task || !canEdit
      ? null
      : status === 'new'
        ? { label: 'Start', to: 'in_progress', icon: ArrowRight }
        : status === 'in_progress'
          ? { label: 'Complete', to: 'completed', icon: CheckCircle2 }
          : status === 'completed'
            ? { label: 'Reopen', to: 'in_progress', icon: RotateCw }
            : null;
  const showMenu = !!task && (canEdit || canDelete);

  return (
    <div className="ds-page">
      <BackLink label={`Back to ${backLabel}`} onClick={onClose} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight break-words text-nw-ink">
            {mode === 'create' ? 'New task' : task?.title || 'Untitled task'}
          </h1>
          <p className="mt-1 text-sm text-nw-text-3">
            {mode === 'create'
              ? `Goes into ${STATUS_DISPLAY_LABELS.new}`
              : `Task · ${STATUS_DISPLAY_LABELS[status] || status}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {quickMove && (
            <Button
              variant="outline"
              onClick={() => handleStatusChange(quickMove.to)}
              disabled={updateTask.isPending || savingDetails}
            >
              <quickMove.icon className="h-4 w-4" aria-hidden="true" />
              {quickMove.label}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {showMenu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={savingDetails}
                  aria-label="More task actions"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {canEdit && (
                  <DropdownMenuItem onSelect={handleDuplicate}>Duplicate</DropdownMenuItem>
                )}
                {canEdit && status !== 'archived' && (
                  <DropdownMenuItem onSelect={() => void handleArchive()}>Archive</DropdownMenuItem>
                )}
                {canDelete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => void handleDelete()}
                      className="text-red-600 focus:bg-red-50 focus:text-red-700"
                    >
                      Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            onClick={() => void handleSubmit()}
            disabled={!editable || isSaving || savingDetails}
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Saving
              </>
            ) : mode === 'create' ? (
              'Create task'
            ) : (
              'Save changes'
            )}
          </Button>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="flex max-w-[880px] flex-col gap-8 rounded-xl border border-nw-line bg-white p-6"
      >
        {titleError && (
          <FormErrorBanner
            count={1}
            action={mode === 'create' ? 'create the task' : 'save the task'}
          />
        )}
        <div className="space-y-1.5">
          <Label htmlFor="task-title">
            Title <span className="text-red-600">*</span>
          </Label>
          <Input
            disabled={!editable}
            id="task-title"
            value={formData.title}
            onChange={(e) => {
              setFormData({ ...formData, title: e.target.value });
              if (titleError) setTitleError(null);
            }}
            aria-invalid={!!titleError}
            aria-describedby={titleError ? 'task-title-error' : undefined}
            autoFocus={mode === 'create'}
            placeholder="Task title"
          />
          {titleError && (
            <p id="task-title-error" className="text-xs text-red-600">
              {titleError}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="task-assignee">Assignee</Label>
            <div className="flex items-center gap-2">
              {formData.assignee_initials ? (
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-purple-200 bg-purple-100 text-xs font-bold text-purple-700"
                  aria-hidden="true"
                >
                  {formData.assignee_initials}
                </div>
              ) : (
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-gray-100 text-gray-400"
                  aria-hidden="true"
                >
                  <User className="h-4 w-4" />
                </div>
              )}
              <Input
                disabled={!editable}
                id="task-assignee"
                value={formData.assignee_initials || ''}
                onChange={(e) => setFormData({ ...formData, assignee_initials: e.target.value })}
                placeholder="Initials"
                maxLength={3}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-priority">Priority</Label>
            <Select
              disabled={!editable}
              value={formData.priority}
              onValueChange={(val) => setFormData({ ...formData, priority: val as TaskPriority })}
            >
              <SelectTrigger id="task-priority" className="w-full">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">{PRIORITY_LABELS.low}</SelectItem>
                <SelectItem value="medium">{PRIORITY_LABELS.medium}</SelectItem>
                <SelectItem value="high">{PRIORITY_LABELS.high}</SelectItem>
                <SelectItem value="critical">{PRIORITY_LABELS.critical}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-due">Due date</Label>
            <Input
              disabled={!editable}
              id="task-due"
              type="date"
              value={formData.due_date ? formData.due_date.split('T')[0] : ''}
              onChange={(e) => setFormData({ ...formData, due_date: e.target.value || null })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-reminder" className="flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-nw-violet" aria-hidden="true" />
              Reminder
            </Label>
            <Select
              disabled={!editable}
              value={formData.reminder_frequency || 'none'}
              onValueChange={(val) =>
                setFormData({
                  ...formData,
                  reminder_frequency: val === 'none' ? null : (val as ReminderFrequency),
                })
              }
            >
              <SelectTrigger id="task-reminder" className="w-full">
                <SelectValue placeholder="Frequency" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="daily">Daily</SelectItem>
                <SelectItem value="every_2_days">Every 2 days</SelectItem>
                <SelectItem value="weekly">Weekly</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-nw-text-3">
              Sends an email to the assignee at the selected interval.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="task-tags">Tags</Label>
          <Input
            disabled={!editable}
            id="task-tags"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Add tags… (separate with commas)"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="text-gray-500">
              <AlignLeft className="h-5 w-5" aria-hidden="true" />
            </div>
            <Label htmlFor="task-description" className="font-medium text-gray-900">
              Description
            </Label>
          </div>
          <div className="pl-9">
            <Textarea
              disabled={!editable}
              id="task-description"
              value={formData.description || ''}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Add a more detailed description…"
              className="min-h-[120px] resize-y text-sm"
            />
          </div>
        </div>

        {task && (
          <TaskSkillSection
            task={task}
            busy={isSaving || linking}
            editable={editable}
            checklistReady={
              !checklist.disabled && checklist.checklistItems.every((item) => item.completed)
            }
            canCreateChecklist={!checklist.disabled && !checklist.checklistItems.length}
          />
        )}

        <TaskChecklistSection {...checklist} disabled={checklist.disabled || linking} />

        <TaskAttachmentsSection
          readOnly={!editable}
          attachments={attachments}
          isUploading={isUploading}
          handleFileUpload={handleFileUpload}
          handleDeleteAttachment={handleDeleteAttachment}
          isLoading={isLoadingAttachments}
        />

        <TaskActivitySection {...activity} />
      </form>

      {confirmDialog}
    </div>
  );
}
