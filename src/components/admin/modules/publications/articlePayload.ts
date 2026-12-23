import type { ArticleFormData, CreateArticleInput } from './types';

/** Manual save, background save, publishing and scheduling must send the same edits. */
export function articlePayload(formData: ArticleFormData): CreateArticleInput {
  return {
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
    status: formData.status,
    is_featured: formData.is_featured,
    scheduled_for: formData.scheduled_publish_at,
    seo_title: formData.meta_title,
    seo_description: formData.meta_description,
    seo_canonical_url: formData.canonical_url,
    press_category: formData.press_category || null,
  };
}
