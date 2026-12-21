import { useState, useEffect } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { tasksKeys } from '../../../../../utils/queryKeys';
import { useTaskWork, type StartTask } from '../hooks/useStartTask';
import type { Task, CreateTaskInput, TaskStatus, TaskPriority, ReminderFrequency } from '../types';
import { useCreateTask, useUpdateTask, useDeleteTask, useDuplicateTask } from '../hooks';
import { PRIORITY_LABELS } from '../constants';
import { canSendForReview, COLUMN_LABELS, statusLine } from '../taskReview';
import { originLine } from '../taskOrigin';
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
import { Loader2, AlignLeft, Bell, MoreHorizontal, ArrowRight, RotateCw, Send } from 'lucide-react';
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
import { useTaskPeople } from '../hooks/useTaskQueries';
import { TaskWork } from './TaskWork';
import { isWaiting } from '../types';
import { TaskFollowUp, type FollowUpDraft } from './TaskFollowUp';
import { TaskAssignments } from './TaskAssignments';
import { assignments, roleChanges, type AssignmentEdit } from './taskRoles';
import { TaskClient } from './TaskClient';
import { TaskAttachmentsSection } from './TaskAttachmentsSection';
import { SendForReview } from './SendForReview';
import { TaskReview } from './TaskReview';

interface TaskPageProps {
  /** Leaves the page (back to the board or the archive). */
  onClose: () => void;
  task?: Task | null;
  boardStart?: StartTask;
  mode: 'create' | 'edit' | 'view';
  /** Where "Back to …" goes, e.g. "board" or "archived tasks". */
  backLabel?: string;
  canEdit?: boolean;
  canCreate?: boolean;
  canDelete?: boolean;
}

/**
 * A task as a page of its own (design system: records and long forms are
 * pages). Create and edit share it; the same sections as the old dialog.
 */
export function TaskPage(props: TaskPageProps) {
  // Reset drafts and in-flight UI state only when the selected record changes.
  const key = props.task ? props.task.id + ':' + props.task.created_at : 'new';
  return <TaskEditor key={key} {...props} />;
}

function TaskEditor({
  onClose,
  task: record,
  boardStart,
  mode,
  backLabel = 'board',
  canEdit = true,
  canCreate = canEdit,
  canDelete = true,
}: TaskPageProps) {
  const work = useTaskWork(record, boardStart);
  const { task, working } = work;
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
  const activity = useTaskComments(targetId, task, editable);
  const linking = useIsMutating({ mutationKey: tasksKeys.skill(targetId) }) > 0;
  const linkingClient = useIsMutating({ mutationKey: tasksKeys.client(targetId) }) > 0;
  const [follow, setFollow] = useState<FollowUpDraft>();
  const [sending, setSending] = useState(false);
  const busy = checklist.saving || activity.saving || linking || linkingClient || work.pending;
  const savingDetails = busy || !!follow;

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingAttachments, setIsLoadingAttachments] = useState(false);

  // The editor is keyed by task ID. A status refresh must preserve unsaved
  // work and must not turn a colleague's changes into local edits.
  const latest: Partial<Omit<CreateTaskInput, 'status'>> = {
    title: task?.title ?? '',
    description: task?.description ?? '',
    priority: task?.priority ?? 'medium',
    reminder_frequency: task?.reminder_frequency || null,
    is_template: task?.is_template ?? false,
    due_date: task?.due_date ?? null,
    tags: task?.tags ?? [],
    category: task?.category,
  };
  const [initial] = useState(latest);
  const [formData, setFormData] = useState(initial);
  const [tagsInput, setTagsInput] = useState(initial.tags?.join(', ') ?? '');
  const [edit, setEdit] = useState<AssignmentEdit>();
  const directory = useTaskPeople().data;
  const names = new Map((directory?.people ?? []).map((person) => [person.id, person.name]));
  const self = directory?.selfId && names.has(directory.selfId) ? directory.selfId : null;
  const saved = assignments(task, self);
  const roles = edit?.value ?? saved;
  const rolePatch = roleChanges(saved, roles);
  const reassigning = Object.keys(rolePatch).length > 0;
  const changingReviewer = roles.reviewer_id !== saved.reviewer_id;
  const conflict =
    (task?.status === 'awaiting_approval' && changingReviewer) ||
    (reassigning && !!edit && Object.keys(roleChanges(edit.base, saved)).length > 0);
  const tags = tagsInput
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const patch = {
    ...Object.fromEntries(
      Object.entries(formData).filter(
        ([key, value]) => value !== initial[key as keyof typeof initial],
      ),
    ),
    ...(tagsInput !== initial.tags?.join(', ') && { tags }),
    ...rolePatch,
  };
  const unchanged = !!task && Object.keys(patch).length === 0;
  const approvalIssue =
    JSON.stringify(initial) !== JSON.stringify(latest)
      ? 'Reopen the task to review the latest details before approval.'
      : !unchanged
        ? 'Save your task edits and reopen the task before approval.'
        : null;

  useEffect(() => {
    if (task?.id) void fetchAttachments(task.id);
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
    if (!editable || savingDetails || unchanged || conflict || isSaving) return;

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
    if (
      formData.reminder_frequency &&
      (!task || formData.reminder_frequency !== initial.reminder_frequency)
    ) {
      ensureReminderTemplateExists();
    }

    try {
      if (task) {
        // Send only intentional edits. Initials, history and actor come from the server.
        await updateTask.mutateAsync({
          id: task.id,
          ...patch,
          ...(reassigning && { expected_updated_at: task.updated_at }),
        });
      } else {
        await createTask.mutateAsync({
          id: targetId,
          ...(checklist.checklistItems.length && { checklist: checklist.checklistItems }),
          status: 'new',
          ...formData,
          tags,
          ...rolePatch,
          // Say who owns it once that is known, even the creator, so Unassigned
          // stays unassigned. Until then the server gives it to the creator.
          ...((directory || edit) && { assignee_id: roles.assignee_id ?? null }),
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

  // Starting work is guarded separately to preserve active delegations. A
  // task reaches Completed only by approval on its review card.
  const handleStatusChange = (newStatus: TaskStatus) => {
    if (!task || !editable || savingDetails || isWaiting(task.status)) return;
    if (task.status === 'new') return work.begin(task);
    updateTask.mutate({ id: task.id, status: newStatus, completed_at: null });
  };

  const isSaving = createTask.isPending || updateTask.isPending;
  // Status can change while a draft is open. Only explicit moves may write it.
  const status = task?.status ?? 'new';
  const quickMove: { label: string; to: TaskStatus; icon: typeof ArrowRight } | null =
    !task || !canEdit || (status === 'new' && (working || task.is_template))
      ? null
      : status === 'new'
        ? { label: 'Start', to: 'in_progress', icon: ArrowRight }
        : status === 'completed'
          ? { label: 'Reopen', to: 'in_progress', icon: RotateCw }
          : null;
  const sendable = !!task && canEdit && canSendForReview(task);
  const inReview = !!task && status === 'awaiting_approval';
  const archive = canEdit && status !== 'archived' && !isWaiting(status);
  const remove = canDelete && status !== 'awaiting_approval';
  const showMenu = !!task && (archive || canCreate || remove);
  const workSections = (
    <TaskWork
      key="work"
      work={work}
      editable={editable}
      busy={isSaving || linking || linkingClient || work.pending}
      checklist={checklist}
      activity={activity}
    />
  );

  return (
    <div className="ds-page">
      <BackLink label={`Back to ${backLabel}`} onClick={onClose} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight break-words text-nw-ink">
            {mode === 'create' ? 'New task' : task?.title || 'Untitled task'}
          </h1>
          <p className="mt-1 text-sm text-nw-text-3">
            {mode === 'create' ? `Goes into ${COLUMN_LABELS.todo}` : `Task · ${statusLine(status)}`}
          </p>
          {task && (
            <p className="mt-0.5 text-sm text-nw-text-3">
              {originLine(task, names.get(task.created_by))}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {quickMove && (
            <Button
              variant="outline"
              type="button"
              onClick={(e) => {
                if (e.detail < 2) handleStatusChange(quickMove.to);
              }}
              disabled={updateTask.isPending || savingDetails}
            >
              <quickMove.icon className="h-4 w-4" aria-hidden="true" />
              {quickMove.label}
            </Button>
          )}
          {sendable && (
            <Button
              variant="outline"
              type="button"
              onClick={() => setSending(true)}
              disabled={updateTask.isPending || savingDetails || !unchanged}
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send for review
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
                {canCreate && (
                  <DropdownMenuItem onSelect={handleDuplicate}>Duplicate</DropdownMenuItem>
                )}
                {archive && (
                  <DropdownMenuItem onSelect={() => void handleArchive()}>Archive</DropdownMenuItem>
                )}
                {remove && (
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
            disabled={!editable || isSaving || savingDetails || unchanged || conflict}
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

      {task && inReview && (
        <TaskReview
          task={task}
          checklist={checklist.checklistItems}
          files={attachments.length}
          updates={activity.comments.filter((item) => !item.kind || item.kind === 'update').length}
          editable={editable}
          busy={busy || isSaving}
          approvalIssue={approvalIssue}
          save={(input, done) => updateTask.mutate(input, { onSuccess: () => done?.() })}
        />
      )}
      {task &&
        !inReview &&
        (follow ||
          isWaiting(status) ||
          (canEdit && !task.is_template && (status === 'new' || status === 'in_progress'))) && (
          <TaskFollowUp
            task={task}
            editable={editable}
            busy={busy || isSaving}
            draft={follow}
            edit={setFollow}
            save={(input) => updateTask.mutate(input, { onSuccess: () => setFollow(undefined) })}
          />
        )}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="flex min-w-0 max-w-[880px] flex-col gap-6 rounded-lg border border-nw-line bg-white p-3 sm:p-6"
      >
        {titleError && (
          <FormErrorBanner
            count={1}
            action={mode === 'create' ? 'create the task' : 'save the task'}
          />
        )}
        {working && workSections}
        {working && <h2 className="font-semibold border-t border-nw-line pt-4">Task details</h2>}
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

        {task && (
          <TaskClient task={task} editable={editable && !isSaving && !work.pending && !follow} />
        )}
        <TaskAssignments
          task={task}
          value={roles}
          disabled={!editable || isSaving}
          conflict={conflict}
          changed={!!edit}
          change={(value) => {
            const base = edit?.base ?? saved;
            setEdit(
              value && Object.keys(roleChanges(base, value)).length ? { base, value } : undefined,
            );
          }}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            <p className="text-xs text-nw-text-3">Reminder interval for the task owner.</p>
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

        {!working && workSections}

        <TaskAttachmentsSection
          readOnly={!editable}
          attachments={attachments}
          isUploading={isUploading}
          handleFileUpload={handleFileUpload}
          handleDeleteAttachment={handleDeleteAttachment}
          isLoading={isLoadingAttachments}
        />
      </form>

      <SendForReview task={sending && task ? task : null} onClose={() => setSending(false)} />
      {confirmDialog}
    </div>
  );
}
