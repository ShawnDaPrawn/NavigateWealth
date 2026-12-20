/**
 * Resources API
 * Client-side API for resources, forms, training, and knowledge base
 */

import { api } from '../../../../utils/api/client';
import type { CalculatorPrefillSource } from '../../../../shared/calculators/types';
import {
  LegalDocumentDefinitionResponse,
  LegalDocumentDetailResponse,
  LegalDocumentMigrationBatchResponse,
  LegalDocumentAuditEntry,
  LegalDocumentVersionResponse,
  UpsertLegalDocumentDraftRequest,
  ResourceResponse,
  CreateResourceRequest,
  UpdateResourceRequest,
  ListResourcesFilters,
  TrainingResource,
  KnowledgeArticle,
} from './types';

// ============================================================================
// FORM REQUESTS
// ============================================================================

/** Who a form is sent to: a client, or someone named. */
export interface FormRequestRecipient {
  clientId?: string;
  recipientName: string;
  recipientEmail?: string;
}

export const formRequestsApi = {
  /** Make a link that sends the form, as saved now, to one person to fill in. */
  async create(
    resourceId: string,
    recipient: FormRequestRecipient,
  ): Promise<{ id: string; expiresAt: string }> {
    const response = await api.post<{ request: { id: string; expiresAt: string } }>(
      '/form-requests',
      { resourceId, ...recipient },
    );
    return response.request;
  },
};

// ============================================================================
// FORM PACKS
// ============================================================================

/** A named set of forms that open, fill from one client and download together. */
export interface FormPack {
  id: string;
  name: string;
  /** The forms in the order they print: built forms' and uploaded PDFs' ids. */
  formIds: string[];
  createdAt: string;
  updatedAt: string;
}

export const formPacksApi = {
  /** Every pack by name; `truncated` when the server stopped short of them all. */
  async list(): Promise<{ packs: FormPack[]; truncated: boolean }> {
    const response = await api.get<{ packs?: FormPack[]; truncated?: boolean }>('/form-packs');
    return { packs: response.packs ?? [], truncated: response.truncated === true };
  },
  /** Keeps these forms, in this order, under a name no other pack has. */
  async create(name: string, formIds: string[]): Promise<FormPack> {
    const response = await api.post<{ pack: FormPack }>('/form-packs', { name, formIds });
    return response.pack;
  },
  /** Gives the pack a new name and forms, in the order they print: the whole pack. */
  async update(id: string, name: string, formIds: string[]): Promise<FormPack> {
    const response = await api.patch<{ pack: FormPack }>(`/form-packs/${encodeURIComponent(id)}`, {
      name,
      formIds,
    });
    return response.pack;
  },
  /** Deletes the pack; its forms stay on the forms page. */
  async remove(id: string): Promise<void> {
    await api.delete(`/form-packs/${encodeURIComponent(id)}`);
  },
};

// ============================================================================
// CALCULATOR SCENARIOS
// ============================================================================

/** The inputs an adviser saved for a client in one calculator. */
export interface CalculatorScenario {
  id: string;
  clientId: string;
  name: string;
  inputs: Record<string, number | string | boolean>;
  updatedAt: string;
}

export const calculatorScenariosApi = {
  async list(calculatorId: string, clientId: string): Promise<CalculatorScenario[]> {
    const response = await api.get<{ scenarios?: CalculatorScenario[] }>(
      `/resources/calculators/${calculatorId}/scenarios/${clientId}`,
    );
    // Scenarios saved before inputs were stored have nothing to reopen.
    return (response.scenarios ?? []).filter(
      (scenario) => scenario && typeof scenario.inputs === 'object' && scenario.inputs !== null,
    );
  },

  async save(
    calculatorId: string,
    scenario: Pick<CalculatorScenario, 'clientId' | 'name' | 'inputs'>,
  ): Promise<CalculatorScenario> {
    const response = await api.post<{ scenario: CalculatorScenario }>(
      `/resources/calculators/${calculatorId}/scenarios`,
      scenario,
    );
    return response.scenario;
  },

  async remove(calculatorId: string, clientId: string, scenarioId: string): Promise<void> {
    await api.delete(`/resources/calculators/${calculatorId}/scenarios/${clientId}/${scenarioId}`);
  },
};

/**
 * What the system already holds about a client, for a calculator to start
 * from. Each source is the FNA auto-populate of the same name, so a calculator
 * and its FNA read a client's figures the same way.
 */
export const calculatorPrefillApi: Record<
  CalculatorPrefillSource,
  (clientId: string) => Promise<Record<string, unknown>>
> = {
  async retirement(clientId) {
    const response = await api.get<{ data?: Record<string, unknown> }>(
      `/retirement-fna/client/${clientId}/auto-populate`,
    );
    return response.data ?? {};
  },
  async tax(clientId) {
    const response = await api.post<{ data?: Record<string, unknown> }>(
      `/tax-planning-fna/client/${clientId}/auto-populate`,
    );
    return response.data ?? {};
  },
};

// ============================================================================
// RESOURCES API
// ============================================================================

export const resourcesApi = {
  /**
   * Get all resources with optional filters
   */
  async getAll(filters?: ListResourcesFilters): Promise<ResourceResponse[]> {
    const params = new URLSearchParams();

    if (filters?.category) {
      params.append('category', filters.category.join(','));
    }
    if (filters?.search) {
      params.append('search', filters.search);
    }
    if (filters?.clientType) {
      params.append('clientType', filters.clientType);
    }
    if (filters?.limit) {
      params.append('limit', filters.limit.toString());
    }
    if (filters?.offset) {
      params.append('offset', filters.offset.toString());
    }

    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await api.get<{ resources: ResourceResponse[] }>(`/resources${query}`);
    return response.resources || [];
  },

  /**
   * Get a single resource by ID
   */
  async getById(id: string): Promise<ResourceResponse> {
    const response = await api.get<{ resource: ResourceResponse }>(`/resources/${id}`);
    return response.resource;
  },

  /**
   * Create a new resource
   */
  async create(resource: CreateResourceRequest): Promise<ResourceResponse> {
    const response = await api.post<{ resource: ResourceResponse }>('/resources', resource);
    return response.resource;
  },

  /**
   * Update an existing resource
   */
  async update(id: string, updates: Partial<UpdateResourceRequest>): Promise<ResourceResponse> {
    const response = await api.put<{ resource: ResourceResponse }>(`/resources/${id}`, updates);
    return response.resource;
  },

  /**
   * Delete a resource
   */
  async delete(id: string): Promise<void> {
    return api.delete<void>(`/resources/${id}`);
  },

  /**
   * Duplicate a resource
   */
  async duplicate(id: string): Promise<ResourceResponse> {
    const response = await api.post<{ resource: ResourceResponse }>(`/resources/${id}/duplicate`);
    return response.resource;
  },

  /**
   * Update resource status (draft/published/archived)
   * Phase 1 — Form lifecycle management
   */
  async updateStatus(
    id: string,
    status: 'draft' | 'published' | 'archived',
  ): Promise<ResourceResponse> {
    const response = await api.patch<{ resource: ResourceResponse }>(`/resources/${id}/status`, {
      status,
    });
    return response.resource;
  },

  /**
   * Get resource statistics
   */
  async getStats(): Promise<{
    total: number;
    byCategory: Record<string, number>;
    byClientType: Record<string, number>;
  }> {
    return api.get('/resources/stats');
  },

  /**
   * Adds any of the registry's legal documents that are missing, as their
   * first source; it skips those already there.
   */
  async seedLegalDocuments(
    documents: unknown[],
  ): Promise<{ seeded?: number; skipped?: number; total?: number }> {
    return api.post('/resources/legal/seed', { documents });
  },

  async getLegalDocuments(): Promise<LegalDocumentDefinitionResponse[]> {
    const response = await api.get<{ documents: LegalDocumentDefinitionResponse[] }>(
      '/resources/admin/legal-documents',
    );
    return response.documents || [];
  },

  async getLegalDocument(slug: string): Promise<LegalDocumentDetailResponse> {
    return api.get<LegalDocumentDetailResponse>(`/resources/admin/legal-documents/${slug}`);
  },

  async getLegalDocumentVersions(slug: string): Promise<LegalDocumentVersionResponse[]> {
    const response = await api.get<{ versions: LegalDocumentVersionResponse[] }>(
      `/resources/admin/legal-documents/${slug}/versions`,
    );
    return response.versions || [];
  },

  async getLegalDocumentAudit(slug: string): Promise<LegalDocumentAuditEntry[]> {
    const response = await api.get<{ entries: LegalDocumentAuditEntry[] }>(
      `/resources/admin/legal-documents/${slug}/audit`,
    );
    return response.entries || [];
  },

  async migrateLegalDocument(slug: string): Promise<LegalDocumentDetailResponse> {
    return api.post<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/migrate`,
    );
  },

  async migratePriorityLegalDocuments(): Promise<LegalDocumentMigrationBatchResponse> {
    return api.post<LegalDocumentMigrationBatchResponse>(
      '/resources/admin/legal-documents/migrate-priority',
    );
  },

  async createLegalDocumentDraft(
    slug: string,
    payload: UpsertLegalDocumentDraftRequest,
  ): Promise<LegalDocumentDetailResponse> {
    return api.post<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/drafts`,
      payload,
    );
  },

  async updateLegalDocumentDraft(
    slug: string,
    versionId: string,
    payload: UpsertLegalDocumentDraftRequest,
  ): Promise<LegalDocumentDetailResponse> {
    return api.put<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/versions/${versionId}`,
      payload,
    );
  },

  async publishLegalDocumentDraft(
    slug: string,
    versionId: string,
  ): Promise<LegalDocumentDetailResponse> {
    return api.post<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/versions/${versionId}/publish`,
    );
  },

  async archiveLegalDocumentVersion(
    slug: string,
    versionId: string,
  ): Promise<LegalDocumentDetailResponse> {
    return api.post<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/versions/${versionId}/archive`,
    );
  },

  async duplicateLegalDocumentVersion(
    slug: string,
    versionId: string,
  ): Promise<LegalDocumentDetailResponse> {
    return api.post<LegalDocumentDetailResponse>(
      `/resources/admin/legal-documents/${slug}/versions/${versionId}/duplicate`,
    );
  },
};

// ============================================================================
// TRAINING API
// ============================================================================

export const trainingApi = {
  /**
   * Get all training resources
   */
  async getAll(filters?: {
    type?: string;
    category?: string;
    difficulty?: string;
    search?: string;
  }): Promise<TrainingResource[]> {
    const params = new URLSearchParams();

    if (filters?.type) params.append('type', filters.type);
    if (filters?.category) params.append('category', filters.category);
    if (filters?.difficulty) params.append('difficulty', filters.difficulty);
    if (filters?.search) params.append('search', filters.search);

    const query = params.toString() ? `?${params.toString()}` : '';
    return api.get<TrainingResource[]>(`/resources/training${query}`);
  },

  /**
   * Get a single training resource
   */
  async getById(id: string): Promise<TrainingResource> {
    return api.get<TrainingResource>(`/resources/training/${id}`);
  },

  /**
   * Track training view
   */
  async trackView(id: string): Promise<void> {
    return api.post<void>(`/resources/training/${id}/view`);
  },

  /**
   * Rate training resource
   */
  async rate(id: string, rating: number): Promise<void> {
    return api.post<void>(`/resources/training/${id}/rate`, { rating });
  },
};

// ============================================================================
// KNOWLEDGE BASE API
// ============================================================================

export const knowledgeApi = {
  /**
   * Get all knowledge articles
   */
  async getAll(filters?: {
    category?: string;
    tags?: string[];
    search?: string;
  }): Promise<KnowledgeArticle[]> {
    const params = new URLSearchParams();

    if (filters?.category) params.append('category', filters.category);
    if (filters?.tags) params.append('tags', filters.tags.join(','));
    if (filters?.search) params.append('search', filters.search);

    const query = params.toString() ? `?${params.toString()}` : '';
    return api.get<KnowledgeArticle[]>(`/resources/knowledge${query}`);
  },

  /**
   * Get a single knowledge article
   */
  async getById(id: string): Promise<KnowledgeArticle> {
    return api.get<KnowledgeArticle>(`/resources/knowledge/${id}`);
  },

  /**
   * Track article view
   */
  async trackView(id: string): Promise<void> {
    return api.post<void>(`/resources/knowledge/${id}/view`);
  },

  /**
   * Mark article as helpful
   */
  async markHelpful(id: string): Promise<void> {
    return api.post<void>(`/resources/knowledge/${id}/helpful`);
  },

  /**
   * Search knowledge base
   */
  async search(query: string): Promise<KnowledgeArticle[]> {
    return api.get<KnowledgeArticle[]>(
      `/resources/knowledge/search?q=${encodeURIComponent(query)}`,
    );
  },
};

// ============================================================================
// EXPORT ALL
// ============================================================================

export default {
  resources: resourcesApi,
  training: trainingApi,
  knowledge: knowledgeApi,
};
