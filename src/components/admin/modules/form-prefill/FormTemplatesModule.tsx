/**
 * External Form Templates - upload PDFs, map fields, fill from client data.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileUp, Loader2, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../ui/card';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Label } from '../../../ui/label';
import { Badge } from '../../../ui/badge';
import { Checkbox } from '../../../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../../ui/table';
import { Alert, AlertDescription } from '../../../ui/alert';
import type {
  FormTemplateRecord,
  TemplatePrefillResolveResponse,
} from '../../../../shared/form-prefill/types';
import {
  autoMapTemplateFields,
  TEMPLATE_MAPPING_OPTIONS,
} from '../../../../shared/form-prefill/template-field-mapping';
import {
  fillFormTemplate,
  listFormTemplates,
  previewTemplatePrefill,
  updateTemplateMappings,
  uploadFormTemplate,
} from '../../../../services/form-prefill-api';
import { PrefillReviewModal } from './PrefillReviewModal';
import { ErrorState } from '../../layout/page';
import { ClientPicker } from '../../../shared/ClientPicker';
import { fetchClientDirectory } from '../../../../shared/api/clientDirectory';
import { directoryPerson } from '../../../../shared/client-profile';
import { saveFile } from '../../../../utils/platform/saveFile';
import { resourceKeys } from '../../../../utils/queryKeys';

interface ClientOption {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface FormTemplatesModuleProps {
  selectedClientId?: string;
  /** The template to open on (an uploaded form's "Link the boxes"). */
  selectedTemplateId?: string;
}

export function FormTemplatesModule({
  selectedClientId: selectedClientIdProp,
  selectedTemplateId: selectedTemplateIdProp,
}: FormTemplatesModuleProps) {
  const [templates, setTemplates] = useState<FormTemplateRecord[]>([]);
  const queryClient = useQueryClient();
  // The forms page lists these templates from its own cache, kept for five
  // minutes. Drop it after a change here, so going back from "Link the boxes"
  // shows the boxes as saved and fills them.
  const forgetFormsPageCopy = useCallback(
    () => void queryClient.resetQueries({ queryKey: resourceKeys.uploadedForms() }),
    [queryClient],
  );
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    selectedTemplateIdProp ?? '',
  );
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  // A new field after each upload: the old one would go on naming the file sent.
  const [uploads, setUploads] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [prefillResult, setPrefillResult] = useState<TemplatePrefillResolveResponse | null>(null);
  const [prefillLoading, setPrefillLoading] = useState(false);
  const [selectedClient, setSelectedClient] = useState<ClientOption | null>(null);
  const [attachToDocuments, setAttachToDocuments] = useState(true);
  const [linkedClientLabel, setLinkedClientLabel] = useState<string | null>(null);

  const effectiveClientId = selectedClientIdProp ?? selectedClient?.id;

  useEffect(() => {
    if (!selectedClientIdProp) {
      setLinkedClientLabel(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const { users, clients } = await fetchClientDirectory();
        const match = (users ?? clients ?? []).find((u) => u.id === selectedClientIdProp);
        if (cancelled || !match) return;
        setLinkedClientLabel(directoryPerson(match).name || 'Client');
      } catch {
        if (!cancelled) setLinkedClientLabel(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedClientIdProp]);

  const [loadError, setLoadError] = useState<string | null>(null);
  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listFormTemplates();
      setTemplates(data);
      setLoadError(null);
      if (data[0] && !selectedTemplateId) setSelectedTemplateId(data[0].id);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load form templates');
    } finally {
      setLoading(false);
    }
  }, [selectedTemplateId]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const selectedTemplate = templates.find((template) => template.id === selectedTemplateId) ?? null;
  const mappedFieldCount =
    selectedTemplate?.fields.filter((field) => Boolean(field.canonicalKey)).length ?? 0;

  const handleUpload = async () => {
    if (!file || !name.trim()) {
      toast.error('Provide a template name and PDF file');
      return;
    }

    setUploading(true);
    try {
      const created = await uploadFormTemplate(file, name.trim());
      const autoAssignedCount = created.fields.filter((field) =>
        Boolean(field.canonicalKey),
      ).length;
      toast.success(
        `Template uploaded, ${autoAssignedCount} of ${created.fields.length} fields auto-assigned`,
      );
      setName('');
      setFile(null);
      setUploads((count) => count + 1);
      setSelectedTemplateId(created.id);
      forgetFormsPageCopy();
      await loadTemplates();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  /**
   * Saves every field of a template. They stand on the screen at once, so a field that is
   * mapped while the one before is still being saved adds to it. The saves go out one after
   * another, and each brings what the ones before may have failed to bring. So the screen
   * waits for the last one: then it shows what is stored.
   */
  const lastSave = useRef(new Map<string, Promise<boolean>>());
  const saveFields = (id: string, fields: FormTemplateRecord['fields']) => {
    const show = (change: Partial<FormTemplateRecord>) =>
      setTemplates((prev) => prev.map((one) => (one.id === id ? { ...one, ...change } : one)));
    show({ fields });
    const before = lastSave.current.get(id);
    const save: Promise<boolean> = (async () => {
      await before;
      const isLast = () => lastSave.current.get(id) === save;
      try {
        const saved = await updateTemplateMappings(id, fields);
        if (isLast()) show(saved);
        forgetFormsPageCopy();
        return true;
      } catch {
        if (isLast()) await loadTemplates();
        return false;
      }
    })();
    lastSave.current.set(id, save);
    return save;
  };

  const handleAutoMap = async () => {
    if (!selectedTemplate) return;

    const { fields } = autoMapTemplateFields(selectedTemplate.fields, { onlyUnmapped: true });
    const assignedCount = fields.reduce((count, field, index) => {
      const previous = selectedTemplate.fields[index];
      return !previous?.canonicalKey && field.canonicalKey ? count + 1 : count;
    }, 0);

    if (assignedCount === 0) {
      toast.message('No additional field matches found');
      return;
    }

    if (await saveFields(selectedTemplate.id, fields)) {
      toast.success(`Auto-assigned ${assignedCount} ${assignedCount === 1 ? 'field' : 'fields'}`);
    } else {
      toast.error('Failed to auto-assign fields');
    }
  };

  const handleMappingChange = async (fieldId: string, canonicalKey: string) => {
    if (!selectedTemplate) return;

    const fields = selectedTemplate.fields.map((field) =>
      field.id === fieldId ? { ...field, canonicalKey } : field,
    );

    if (await saveFields(selectedTemplate.id, fields)) toast.success('Field mapping saved');
    else toast.error('Failed to save mapping');
  };

  const handleFillPreview = async () => {
    if (!selectedTemplate || !effectiveClientId) {
      toast.error('Select a client before previewing a template fill');
      return;
    }

    setPrefillLoading(true);
    setReviewOpen(true);
    try {
      const preview = await previewTemplatePrefill(selectedTemplate.id, effectiveClientId);
      setPrefillResult(preview);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Preview failed');
      setReviewOpen(false);
    } finally {
      setPrefillLoading(false);
    }
  };

  const downloadFilledPdf = async () => {
    if (!selectedTemplate || !effectiveClientId) return;

    try {
      const result = await fillFormTemplate(selectedTemplate.id, effectiveClientId, {
        attachToDocuments,
      });
      const bytes = Uint8Array.from(atob(result.filledBase64), (char) => char.charCodeAt(0));
      saveFile(new Blob([bytes], { type: 'application/pdf' }), result.fileName);
      const attachMsg = result.attachedDocument ? ', attached to the client’s documents' : '';
      toast.success(
        `Filled ${result.filledFields.length} of ${selectedTemplate.fields.length} fields${attachMsg}`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Fill failed');
    }
  };

  const templateReviewResult = prefillResult
    ? {
        clientId: prefillResult.clientId,
        matches: prefillResult.matches,
        unmatchedFormFields: prefillResult.unmatchedFormFields,
        proposedValues: Object.fromEntries(
          prefillResult.matches.map((match) => [match.formField, match.proposedValue]),
        ),
        resolverVersion: prefillResult.resolverVersion,
      }
    : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileUp className="h-5 w-5" />
            Form Template Library
          </CardTitle>
          <CardDescription>
            Upload insurer or provider PDFs once, auto-assign obvious fields, then fine-tune any
            exceptions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {selectedClientIdProp && (
            <Alert className="border-purple-100 bg-purple-50/40">
              <Sparkles className="h-4 w-4 text-purple-600" />
              <AlertDescription className="text-sm">
                Filling for{' '}
                <span className="font-medium">{linkedClientLabel ?? 'selected client'}</span> (from
                client drawer).{' '}
                <Link
                  to={`/admin?module=clients&clientId=${encodeURIComponent(selectedClientIdProp)}`}
                  className="font-medium text-primary hover:underline"
                >
                  Open client record
                </Link>
              </AlertDescription>
            </Alert>
          )}

          {!selectedClientIdProp && (
            <div className="space-y-2">
              <Label>Client for fill / preview</Label>
              <ClientPicker
                selectedClient={selectedClient}
                onSelect={(client) => setSelectedClient(client as ClientOption | null)}
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="template-name">Template name</Label>
              <Input
                id="template-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-file">PDF file</Label>
              <Input
                key={uploads}
                id="template-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          <Button onClick={() => void handleUpload()} disabled={uploading}>
            {uploading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileUp className="mr-2 h-4 w-4" />
            )}
            Upload template
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mapping studio</CardTitle>
          <CardDescription>
            The tool now auto-assigns what it can on upload, and you can re-run it for older
            templates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading templates...
            </div>
          ) : loadError ? (
            <ErrorState
              title="Unable to load form templates"
              onRetry={() => void loadTemplates()}
              details={loadError}
            />
          ) : templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No templates uploaded yet.</p>
          ) : (
            <>
              <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                <SelectTrigger aria-label="Template">
                  <SelectValue placeholder="Select template" />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedTemplate && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={selectedTemplate.status === 'ready' ? 'default' : 'outline'}>
                      {selectedTemplate.status}
                    </Badge>
                    <Badge variant="secondary">{selectedTemplate.fields.length} fields</Badge>
                    <Badge variant="outline">
                      {mappedFieldCount}/{selectedTemplate.fields.length} mapped
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => void handleAutoMap()}>
                      <Sparkles className="mr-1 h-4 w-4" />
                      Auto-assign unmapped
                    </Button>
                    {effectiveClientId && (
                      <Button size="sm" variant="outline" onClick={() => void handleFillPreview()}>
                        <Sparkles className="mr-1 h-4 w-4" />
                        Preview client fill
                      </Button>
                    )}
                    {effectiveClientId && (
                      <Button size="sm" onClick={() => void downloadFilledPdf()}>
                        Download filled PDF
                      </Button>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={attachToDocuments}
                      onCheckedChange={(value) => setAttachToDocuments(value === true)}
                    />
                    Attach filled PDF to client documents when downloading
                  </label>

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>PDF field</TableHead>
                        <TableHead>Client data key</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedTemplate.fields.map((field) => (
                        <TableRow key={field.id}>
                          <TableCell>{field.label}</TableCell>
                          <TableCell>
                            <Select
                              value={field.canonicalKey ?? '__none__'}
                              onValueChange={(value) =>
                                void handleMappingChange(
                                  field.id,
                                  value === '__none__' ? '' : value,
                                )
                              }
                            >
                              <SelectTrigger
                                aria-label={`Client data for ${field.label}`}
                                className="h-8"
                              >
                                <SelectValue placeholder="Map to client data" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__none__">Not mapped</SelectItem>
                                {TEMPLATE_MAPPING_OPTIONS.map((option) => (
                                  <SelectItem key={option.canonicalKey} value={option.canonicalKey}>
                                    {option.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <PrefillReviewModal
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        loading={prefillLoading}
        result={templateReviewResult}
        clientId={effectiveClientId}
        previewOnly
        onApply={() => undefined}
        onSkip={() => setReviewOpen(false)}
      />
    </div>
  );
}
