/**
 * Publications Feature - useArticleForm Hook
 *
 * Hook for managing article form state with validation and auto-save.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { PublicationsAPI } from '../api';
import { generateSlug, calculateReadingTime, validateArticleForm } from '../utils';
import { DEFAULT_ARTICLE, EDITOR_CONFIG } from '../constants';
import type { Article, ArticleFormData } from '../types';

interface UseArticleFormOptions {
  article?: Article | null;
  onSuccess?: (article: Article) => void;
  onError?: (error: string) => void;
  autoSave?: boolean;
}

interface UseArticleFormReturn {
  formData: ArticleFormData;
  /** The article as the server last returned it; null until a new one has been saved. */
  stored: Article | null;
  setStored: (article: Article) => void;
  isDirty: boolean;
  isSaving: boolean;
  errors: string[];

  // Form field updates
  updateField: <K extends keyof ArticleFormData>(field: K, value: ArticleFormData[K]) => void;
  updateMultipleFields: (updates: Partial<ArticleFormData>) => void;

  // Utilities
  generateSlugFromTitle: () => void;
  calculateReadingTimeFromBody: () => void;

  // Actions
  save: () => Promise<Article | null>;
  /** Saves without `onSuccess`, which closes the editor. Errors are still reported. */
  saveInPlace: () => Promise<Article | null>;
  validate: () => boolean;
  reset: () => void;
}

export function useArticleForm(options: UseArticleFormOptions = {}): UseArticleFormReturn {
  const { article, onSuccess, onError, autoSave = false } = options;

  // Initialize form data
  const [formData, setFormData] = useState<ArticleFormData>(() => {
    if (article) {
      return {
        title: article.title,
        subtitle: article.subtitle || '',
        slug: article.slug,
        excerpt: article.excerpt,
        body: article.body || article.content || '',
        category_id: article.category_id,
        type_id: article.type_id,
        feature_image_url: article.hero_image_url || article.featured_image || '',
        thumbnail_image_url: article.thumbnail_image_url || '',
        author_name: article.author_name || '',
        reading_time_minutes: article.reading_time_minutes || 5,
        tags: [],
        status: article.status,
        is_featured: article.is_featured,
        scheduled_publish_at: article.scheduled_for || '',
        meta_title: article.seo_title || '',
        meta_description: article.meta_description || article.seo_description || '',
        press_category: article.press_category || null,
      };
    }
    return DEFAULT_ARTICLE;
  });

  const [stored, setStored] = useState<Article | null>(article ?? null);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  // Auto-save timer
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const initialFormDataRef = useRef<string>(JSON.stringify(formData));
  const latestFormDataRef = useRef<string>(initialFormDataRef.current);

  // Track if form has changed
  useEffect(() => {
    const currentData = JSON.stringify(formData);
    latestFormDataRef.current = currentData;
    setIsDirty(currentData !== initialFormDataRef.current);
  }, [formData]);

  // Update single field
  const updateField = useCallback(
    <K extends keyof ArticleFormData>(field: K, value: ArticleFormData[K]) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    [],
  );

  // Update multiple fields at once
  const updateMultipleFields = useCallback((updates: Partial<ArticleFormData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
  }, []);

  // Generate slug from title
  const generateSlugFromTitle = useCallback(() => {
    if (formData.title) {
      const slug = generateSlug(formData.title);
      updateField('slug', slug);
    }
  }, [formData.title, updateField]);

  // Calculate reading time from body
  const calculateReadingTimeFromBody = useCallback(() => {
    if (formData.body) {
      const minutes = calculateReadingTime(formData.body);
      updateField('reading_time_minutes', minutes);
    }
  }, [formData.body, updateField]);

  // Validate form
  const validate = useCallback((): boolean => {
    const validationErrors = validateArticleForm(formData);
    setErrors(validationErrors);
    return validationErrors.length === 0;
  }, [formData]);

  // Save article
  const saveInPlace = useCallback(async (): Promise<Article | null> => {
    // Validate first
    if (!validate()) {
      if (onError) {
        onError('Please fix validation errors before saving');
      }
      return null;
    }

    setIsSaving(true);
    setErrors([]);

    try {
      let savedArticle: Article;

      // Prepare API input (mapping formData to what server expects)
      // Server stores body as 'body' and the image as 'hero_image_url'.
      // `status` and the schedule stay out: the form holds them as they were when the
      // editor opened, and sending them back undid whatever had happened since. A live
      // article went back to draft; one taken offline went live and was emailed again.
      const apiInput: Record<string, string | number | boolean | null | undefined> = {
        title: formData.title,
        subtitle: formData.subtitle,
        slug: formData.slug,
        excerpt: formData.excerpt,
        body: formData.body,
        category_id: formData.category_id,
        type_id: formData.type_id,
        hero_image_url: formData.feature_image_url,
        thumbnail_image_url: formData.thumbnail_image_url,
        author_name: formData.author_name,
        reading_time_minutes: formData.reading_time_minutes,
        is_featured: formData.is_featured,
        seo_title: formData.meta_title,
        seo_description: formData.meta_description,
        seo_canonical_url: formData.canonical_url,
        press_category: formData.press_category || null,
      };

      if (stored?.id) {
        // Update existing article
        savedArticle = await PublicationsAPI.Articles.updateArticle({
          id: stored.id,
          expected_updated_at: stored.updated_at,
          ...apiInput,
        });
      } else {
        // Create new article
        savedArticle = await PublicationsAPI.Articles.createArticle(
          apiInput as unknown as Parameters<typeof PublicationsAPI.Articles.createArticle>[0],
        );
      }

      setStored(savedArticle);
      // What was sent is saved. Anything typed while it was on its way is not.
      initialFormDataRef.current = JSON.stringify(formData);
      setIsDirty(latestFormDataRef.current !== initialFormDataRef.current);

      return savedArticle;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to save article';
      setErrors([errorMessage]);

      if (onError) {
        onError(errorMessage);
      }

      return null;
    } finally {
      setIsSaving(false);
    }
  }, [stored, formData, validate, onError]);

  const save = useCallback(async (): Promise<Article | null> => {
    const savedArticle = await saveInPlace();
    if (savedArticle && onSuccess) onSuccess(savedArticle);
    return savedArticle;
  }, [saveInPlace, onSuccess]);

  // Auto-save functionality. In place, because the author has not asked to leave.
  // Never for a live article: readers see its text, so unfinished edits wait for the
  // author to press "Update article".
  const autoSaves = autoSave && !!stored && stored.status !== 'published';
  useEffect(() => {
    if (!autoSaves || !isDirty) return;

    // Clear existing timer
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    // Set new timer
    autoSaveTimerRef.current = setTimeout(() => {
      void saveInPlace();
    }, EDITOR_CONFIG.autoSaveInterval);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [formData, isDirty, autoSaves, saveInPlace]);

  // Reset form
  const reset = useCallback(() => {
    if (article) {
      setFormData({
        title: article.title,
        subtitle: article.subtitle || '',
        slug: article.slug,
        excerpt: article.excerpt,
        body: article.body || article.content || '',
        category_id: article.category_id,
        type_id: article.type_id,
        feature_image_url: article.hero_image_url || article.featured_image || '',
        thumbnail_image_url: article.thumbnail_image_url || '',
        author_name: article.author_name || '',
        reading_time_minutes: article.reading_time_minutes || 5,
        tags: [],
        status: article.status,
        is_featured: article.is_featured,
        scheduled_publish_at: article.scheduled_for || '',
        meta_title: article.seo_title || '',
        meta_description: article.meta_description || article.seo_description || '',
        press_category: article.press_category || null,
      });
    } else {
      setFormData(DEFAULT_ARTICLE);
    }

    initialFormDataRef.current = JSON.stringify(formData);
    setIsDirty(false);
    setErrors([]);
  }, [article, formData]);

  return {
    formData,
    stored,
    setStored,
    isDirty,
    isSaving,
    errors,
    updateField,
    updateMultipleFields,
    generateSlugFromTitle,
    calculateReadingTimeFromBody,
    save,
    saveInPlace,
    validate,
    reset,
  };
}
