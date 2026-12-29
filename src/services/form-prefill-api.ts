/**
 * Form Prefill API — client-side service for the unified prefill resolver.
 */

import { api } from '../utils/api';
import type {
  FormPrefillId,
  FormTemplateRecord,
  PrefillApplyAuditRequest,
  PrefillResolveRequest,
  PrefillResolveResponse,
  TemplatePrefillResolveResponse,
} from '../shared/form-prefill/types';

export async function listPrefillForms(): Promise<FormPrefillId[]> {
  const response = await api.get<{ success: boolean; data: FormPrefillId[] }>('/prefill/forms');
  return response.data;
}

export async function resolveFormPrefill(
  request: PrefillResolveRequest,
): Promise<PrefillResolveResponse> {
  const response = await api.post<{ success: boolean; data: PrefillResolveResponse }>(
    '/prefill/resolve',
    request,
  );
  return response.data;
}

export async function logPrefillAudit(request: PrefillApplyAuditRequest): Promise<void> {
  await api.post('/prefill/apply-audit', request);
}

export async function normalizeIntakeInputs(
  domain: string,
  inputs: Record<string, unknown>,
  clientId?: string,
): Promise<{ wizardInputs: Record<string, unknown>; prefill?: PrefillResolveResponse }> {
  const response = await api.post<{
    success: boolean;
    data: { wizardInputs: Record<string, unknown>; prefill?: PrefillResolveResponse };
  }>('/prefill/normalize-intake', { domain, inputs, clientId });
  return response.data;
}

export async function listFormTemplates(): Promise<FormTemplateRecord[]> {
  const response = await api.get<{ success: boolean; data: FormTemplateRecord[] }>(
    '/form-templates',
  );
  return response.data;
}

/** Uploads a provider's PDF. The server finds its boxes and links those it recognises. */
export async function uploadFormTemplate(file: File, name: string): Promise<FormTemplateRecord> {
  const response = await api.post<{ success: boolean; data: FormTemplateRecord }>(
    '/form-templates',
    {
      name,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      base64Content: await toBase64(file),
    },
  );
  return response.data;
}

async function toBase64(file: File): Promise<string> {
  let binary = '';
  for (const byte of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The form's PDF as uploaded, unfilled. */
export async function getFormTemplateFile(
  templateId: string,
): Promise<{ base64Content: string; fileName: string }> {
  const response = await api.get<{
    success: boolean;
    data: { base64Content: string; fileName: string };
  }>(`/form-templates/${templateId}/file`);
  return response.data;
}

/** Rename an uploaded form, describe it, or archive and restore it. */
export async function updateFormTemplate(
  templateId: string,
  changes: { name?: string; description?: string; archived?: boolean },
): Promise<FormTemplateRecord> {
  const response = await api.patch<{ success: boolean; data: FormTemplateRecord }>(
    `/form-templates/${templateId}`,
    changes,
  );
  return response.data;
}

/** Delete an uploaded form and its PDF (a super admin only). */
export async function deleteFormTemplate(templateId: string): Promise<void> {
  await api.delete(`/form-templates/${templateId}`);
}

export async function updateTemplateMappings(
  templateId: string,
  fields: FormTemplateRecord['fields'],
  status?: FormTemplateRecord['status'],
): Promise<FormTemplateRecord> {
  const response = await api.put<{ success: boolean; data: FormTemplateRecord }>(
    `/form-templates/${templateId}/mappings`,
    { fields, status },
  );
  return response.data;
}

export async function fillFormTemplate(
  templateId: string,
  clientId: string,
  options?: { attachToDocuments?: boolean },
): Promise<{
  filledBase64: string;
  filledFields: string[];
  unresolvedFields: string[];
  fileName: string;
  attachedDocument?: { documentId: string; filePath: string };
}> {
  const response = await api.post<{
    success: boolean;
    data: {
      filledBase64: string;
      filledFields: string[];
      unresolvedFields: string[];
      fileName: string;
      attachedDocument?: { documentId: string; filePath: string };
    };
  }>(`/form-templates/${templateId}/fill`, {
    clientId,
    attachToDocuments: options?.attachToDocuments ?? false,
  });
  return response.data;
}

export async function previewTemplatePrefill(
  templateId: string,
  clientId: string,
): Promise<TemplatePrefillResolveResponse> {
  const response = await api.post<{ success: boolean; data: TemplatePrefillResolveResponse }>(
    `/form-templates/${templateId}/preview`,
    { clientId },
  );
  return response.data;
}
