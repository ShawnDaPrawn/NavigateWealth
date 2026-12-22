import { useState, useRef, useMemo, useCallback } from 'react';
import ReactQuill, { type Quill } from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import { Paperclip, X, ArrowLeft, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '../../../../../ui/card';
import { Input } from '../../../../../ui/input';
import { Button } from '../../../../../ui/button';
import { Label } from '../../../../../ui/label';
import { Badge } from '../../../../../ui/badge';
import { Tabs } from '../../../../../ui/tabs';
import { cn } from '../../../../../ui/utils';
import {
  FormErrorBanner,
  SegmentedList,
  SegmentedTrigger,
  SoonBadge,
} from '../../../../layout/page';
import { CommunicationDraft } from '../../types';
import { communicationApi } from '../../api';
import { sanitizeComposerHtml } from '../../composerHtml';
import { COMPOSER_IMAGE_TYPES, insertEmailImages } from '../../composerImages';
import { renderEmailLayout } from '@/shared/email/emailLayout';
import {
  EmailPreviewFrame,
  EmailSchemeToggle,
  type EmailPreviewScheme,
} from '../EmailPreviewFrame';
import { toast } from 'sonner';

interface Step2Props {
  draft: CommunicationDraft;
  updateDraft: (updates: Partial<CommunicationDraft>) => void;
  onNext: () => void;
  onBack: () => void;
}

const MERGE_FIELDS = [
  { key: '{{first_name}}', label: 'First name', example: 'John' },
  { key: '{{surname}}', label: 'Surname', example: 'Doe' },
  { key: '{{full_name}}', label: 'Full name', example: 'John Doe' },
  { key: '{{email}}', label: 'Email', example: 'john@example.com' },
  { key: '{{phone}}', label: 'Phone', example: '+27 82 123 4567' },
  { key: '{{advisor_name}}', label: 'Adviser name', example: 'Sarah Jenkins' },
  { key: '{{product_provider}}', label: 'Product provider', example: 'Allan Gray' },
  { key: '{{policy_count}}', label: 'Policy count', example: '3' },
];

/** Mail providers refuse much more than this, and so do many inboxes. */
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** The sender every campaign goes out as. */
const FROM_ADDRESS = 'Navigate Wealth <info@navigatewealth.co>';

export function Step2Compose({ draft, updateDraft, onNext, onBack }: Step2Props) {
  // Field errors show once Continue has been pressed.
  const [showErrors, setShowErrors] = useState(false);
  const [previewScheme, setPreviewScheme] = useState<EmailPreviewScheme>('light');
  const quillRef = useRef<ReactQuill>(null);
  const attachmentsRef = useRef(draft.attachments);
  attachmentsRef.current = draft.attachments;
  // Continue waits for uploads, so nothing is sent without a file still on its way.
  const [uploads, setUploads] = useState(0);
  const whileUploading = useCallback(async (work: () => Promise<void>) => {
    setUploads((n) => n + 1);
    try {
      await work();
    } finally {
      setUploads((n) => n - 1);
    }
  }, []);

  const modules = useMemo(
    () => ({
      toolbar: [
        ['bold', 'italic', 'underline'],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ align: [] }],
        ['link', 'image'],
        ['clean'],
      ],
      // Every image, picked, pasted or dropped, comes through here.
      uploader: {
        mimetypes: COMPOSER_IMAGE_TYPES,
        handler(this: { quill: Quill }, range: { index: number; length: number }, files: File[]) {
          void whileUploading(() => insertEmailImages(this.quill, range, files));
        },
      },
    }),
    [whileUploading],
  );

  const formats = ['bold', 'italic', 'underline', 'list', 'align', 'link', 'image'];

  const handleInsertMergeField = (field: string) => {
    const editor = quillRef.current?.getEditor();
    if (editor) {
      editor.focus();
      const range = editor.getSelection();
      if (range) {
        editor.insertText(range.index, field);
        editor.setSelection(range.index + field.length);
      } else {
        const length = editor.getLength();
        editor.insertText(length - 1, field);
      }
    } else {
      updateDraft({ bodyHtml: (draft.bodyHtml || '') + ' ' + field });
    }
  };

  const handleAttachment = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;

      const total = [...attachmentsRef.current, ...files].reduce((sum, f) => sum + f.size, 0);
      if (total > MAX_ATTACHMENT_BYTES) {
        toast.error('Attachments can be 10 MB in total. Remove one or use a smaller file.');
        return;
      }

      const toastId = toast.loading('Uploading attachment');
      await whileUploading(async () => {
        try {
          for (const file of files) {
            const uploaded = await communicationApi.uploadFile(file);
            // Read from the ref: another upload may have finished meanwhile.
            attachmentsRef.current = [...attachmentsRef.current, uploaded];
            updateDraft({ attachments: attachmentsRef.current });
          }
          toast.success(files.length > 1 ? 'Files attached' : 'File attached', { id: toastId });
        } catch (err) {
          console.error(err);
          toast.error('Failed to upload file', { id: toastId });
        }
      });
    };
    input.click();
  };

  const removeAttachment = (id: string) => {
    updateDraft({ attachments: draft.attachments.filter((a) => a.id !== id) });
  };

  /** Resolve merge field placeholders with example data for preview */
  const resolvePreviewMergeFields = (text: string): string => {
    if (!text) return '';
    return text
      .replace(/\{\{first_name\}\}/g, 'John')
      .replace(/\{\{surname\}\}/g, 'Doe')
      .replace(/\{\{full_name\}\}/g, 'John Doe')
      .replace(/\{\{email\}\}/g, 'john@example.com')
      .replace(/\{\{phone\}\}/g, '+27 82 123 4567')
      .replace(/\{\{advisor_name\}\}/g, 'Sarah Jenkins')
      .replace(/\{\{product_provider\}\}/g, 'Allan Gray')
      .replace(/\{\{policy_count\}\}/g, '3');
  };

  const plainBody = draft.bodyHtml.replace(/<[^>]*>/g, '').trim();
  const errors = {
    subject: draft.subject.trim() ? undefined : 'Add a subject line',
    body: plainBody ? undefined : 'Write the message',
  };
  const errorCount = Object.values(errors).filter(Boolean).length;

  const handleContinue = () => {
    if (errorCount > 0) {
      setShowErrors(true);
      if (errors.subject) document.getElementById('subject')?.focus();
      else quillRef.current?.focus();
      return;
    }
    onNext();
  };

  return (
    <div className="space-y-6">
      <style>{`
        .ql-container {
          border-bottom-left-radius: 0.5rem;
          border-bottom-right-radius: 0.5rem;
          font-size: 16px;
          font-family: inherit;
        }
        .ql-toolbar {
          border-top-left-radius: 0.5rem;
          border-top-right-radius: 0.5rem;
          background-color: #f9fafb;
        }
        .ql-editor {
          min-h: 400px;
        }
      `}</style>

      {/* Channel: only email can be sent today. */}
      <Tabs value="email">
        <SegmentedList aria-label="Channel">
          <SegmentedTrigger value="email">Email</SegmentedTrigger>
          <SegmentedTrigger value="whatsapp" disabled>
            WhatsApp <SoonBadge />
          </SegmentedTrigger>
        </SegmentedList>
      </Tabs>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Editor */}
        <Card>
          <CardContent className="space-y-4 p-6">
            {showErrors && <FormErrorBanner count={errorCount} action="continue to review" />}
            <div className="space-y-1.5">
              <Label>From</Label>
              <p className="rounded-md border border-nw-line bg-nw-bg px-3 py-2 text-sm text-nw-text-2">
                {FROM_ADDRESS}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="subject">Subject</Label>
              <Input
                id="subject"
                placeholder="Enter email subject…"
                value={draft.subject}
                onChange={(e) => updateDraft({ subject: e.target.value })}
                aria-invalid={showErrors && errors.subject ? true : undefined}
                aria-describedby={showErrors && errors.subject ? 'subject-error' : undefined}
                className={cn(
                  'text-base font-medium',
                  showErrors && errors.subject && 'border-red-400 focus-visible:ring-red-400',
                )}
              />
              {showErrors && errors.subject && (
                <p id="subject-error" className="text-xs text-red-600">
                  {errors.subject}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="title" className="text-xs text-muted-foreground">
                Internal title (optional)
              </Label>
              <Input
                id="title"
                placeholder="Campaign title (internal use only)…"
                value={draft.title || ''}
                onChange={(e) => updateDraft({ title: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-nw-text-2">Insert a merge field</p>
              <div className="flex flex-wrap gap-1.5">
                {MERGE_FIELDS.map((field) => (
                  <button
                    key={field.key}
                    type="button"
                    onClick={() => handleInsertMergeField(field.key)}
                    title={field.key}
                    className="inline-flex h-7 items-center rounded-full border border-nw-line bg-white px-2.5 text-xs text-nw-text-2 transition-colors hover:border-nw-violet hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                  >
                    {field.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Message</Label>
              <div className={cn('rounded-lg', showErrors && errors.body && 'ring-1 ring-red-400')}>
                {/* The editor gets back exactly what it reported; anything else loops
                    (see composerHtml.ts). Sanitising happens at the preview and the send. */}
                <ReactQuill
                  ref={quillRef}
                  theme="snow"
                  value={draft.bodyHtml}
                  onChange={(content) => updateDraft({ bodyHtml: content })}
                  modules={modules}
                  formats={formats}
                  placeholder="Write your message here…"
                  className="bg-white"
                />
              </div>
              {showErrors && errors.body && <p className="text-xs text-red-600">{errors.body}</p>}
            </div>

            {/* Attachments Area */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-2">
                  <Paperclip className="h-4 w-4" aria-hidden="true" /> Attachments
                </Label>
                <Button variant="outline" size="sm" onClick={handleAttachment}>
                  Attach files
                </Button>
              </div>

              {draft.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {draft.attachments.map((file) => (
                    <Badge
                      key={file.id}
                      variant="secondary"
                      className="pl-3 pr-1 py-1 h-8 flex items-center gap-2"
                    >
                      {file.name}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 rounded-full hover:bg-muted"
                        onClick={() => removeAttachment(file.id)}
                        aria-label={`Remove attachment ${file.name}`}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Live preview beside the editor */}
        <Card className="h-fit xl:sticky xl:top-4">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-nw-ink">Preview</h3>
                <p className="text-xs text-nw-text-3">
                  As the recipient will see it. Merge fields show example data.
                </p>
              </div>
              <EmailSchemeToggle value={previewScheme} onChange={setPreviewScheme} />
            </div>
            <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs">
              <p>
                <span className="text-muted-foreground">From:</span> {FROM_ADDRESS}
              </p>
              <p>
                <span className="text-muted-foreground">Subject:</span>{' '}
                <span className="font-semibold">
                  {resolvePreviewMergeFields(draft.subject) || '(No subject)'}
                </span>
              </p>
            </div>
            {/* The real email layout — the same renderer the server sends with. */}
            <div className="overflow-hidden rounded-xl border">
              <EmailPreviewFrame
                html={renderEmailLayout({
                  title: resolvePreviewMergeFields(draft.subject) || 'Navigate Wealth',
                  bodyHtml: draft.bodyHtml
                    ? sanitizeComposerHtml(resolvePreviewMergeFields(draft.bodyHtml))
                    : '<p style="color:#9ca3af;font-style:italic;">No content yet...</p>',
                })}
                scheme={previewScheme}
                maxHeight={720}
                title="Email preview"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Back / Continue stay pinned to the bottom of the page */}
      <div className="sticky bottom-0 z-10 flex justify-between border-t border-nw-line bg-white/95 py-3 backdrop-blur">
        <Button variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
        </Button>
        <Button onClick={handleContinue} disabled={uploads > 0} className="gap-2">
          Continue to review <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
