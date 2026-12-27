/**
 * Model of the Linktree tab: link/settings shapes, the quick-add template
 * roster, the social platform list, category labels, and the API bridge.
 * Split out of LinktreeTab.tsx.
 */
/**
 * Linktree Tab — Admin management UI for link-in-bio page
 *
 * CRUD for company links that render on a public /links page.
 * Persisted via KV store linktree:links / linktree:settings.
 *
 * Features:
 *   - Full CRUD for links with reordering
 *   - Quick Add templates for common Navigate Wealth links
 *   - Social profile management (icon row on public page)
 *   - Settings (title, bio, theme)
 *   - Click analytics per link
 *
 * @module social-media/LinktreeTab
 */

import {
  Globe,
  Instagram,
  Linkedin,
  Facebook,
  Mail,
  Phone,
  MapPin,
  CalendarCheck,
  FileText,
  BookOpen,
} from 'lucide-react';
import { XIcon } from '../../../../shared/XIcon';
import { api } from '../../../../../utils/api';
import { normalizeNavigateWealthUrl } from '../../../../../utils/siteOrigin';

// ============================================================================
// Types
// ============================================================================

export interface LinktreeLink {
  id: string;
  title: string;
  url: string;
  icon?: string;
  description?: string;
  enabled: boolean;
  order: number;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

export interface LinktreeSettings {
  title: string;
  bio: string;
  avatarUrl?: string;
  theme: 'navy' | 'gold' | 'light' | 'dark';
  showBranding: boolean;
  socialProfiles?: Record<string, string>;
}

// ============================================================================
// Quick Add Templates
// ============================================================================

export interface QuickAddTemplate {
  title: string;
  url: string;
  description: string;
  icon: React.ReactNode;
  category: 'website' | 'social' | 'contact' | 'content';
}

export const QUICK_ADD_TEMPLATES: QuickAddTemplate[] = [
  {
    title: 'Company Website',
    url: 'https://www.navigatewealth.co',
    description: 'Visit our official website',
    icon: <Globe className="h-4 w-4" />,
    category: 'website',
  },
  {
    title: 'Book a Consultation',
    url: 'https://www.navigatewealth.co/contact',
    description: 'Schedule a free financial planning session',
    icon: <CalendarCheck className="h-4 w-4" />,
    category: 'contact',
  },
  {
    title: 'Our Services',
    url: 'https://www.navigatewealth.co/services',
    description: 'Explore our financial planning solutions',
    icon: <FileText className="h-4 w-4" />,
    category: 'website',
  },
  {
    title: 'Latest Blog Posts',
    url: 'https://www.navigatewealth.co/resources',
    description: 'Financial insights and market updates',
    icon: <BookOpen className="h-4 w-4" />,
    category: 'content',
  },
  {
    title: 'LinkedIn',
    url: 'https://www.linkedin.com/company/navigate-wealth',
    description: 'Follow us on LinkedIn',
    icon: <Linkedin className="h-4 w-4" />,
    category: 'social',
  },
  {
    title: 'Instagram',
    url: 'https://www.instagram.com/navigatewealth',
    description: 'Follow us on Instagram',
    icon: <Instagram className="h-4 w-4" />,
    category: 'social',
  },
  {
    title: 'Facebook',
    url: 'https://www.facebook.com/navigatewealth',
    description: 'Like us on Facebook',
    icon: <Facebook className="h-4 w-4" />,
    category: 'social',
  },
  {
    title: 'X',
    url: 'https://x.com/Navigate_ZA',
    description: 'Follow us on X',
    icon: <XIcon className="h-4 w-4" />,
    category: 'social',
  },
  {
    title: 'Email Us',
    url: 'mailto:info@navigatewealth.co',
    description: 'Get in touch via email',
    icon: <Mail className="h-4 w-4" />,
    category: 'contact',
  },
  {
    title: 'Call Us',
    url: 'tel:+27126672505',
    description: '(012) 667 2505',
    icon: <Phone className="h-4 w-4" />,
    category: 'contact',
  },
  {
    title: 'Office Location',
    url: 'https://maps.google.com/?q=Milestone+Place+25+Sovereign+Drive+Route+21+Business+Park+Pretoria',
    description: 'Route 21 Business Park, Pretoria',
    icon: <MapPin className="h-4 w-4" />,
    category: 'contact',
  },
];

// Social profile platform definitions
export const SOCIAL_PLATFORMS = [
  {
    key: 'instagram',
    label: 'Instagram',
    icon: <Instagram className="h-4 w-4" />,
    placeholder: 'https://instagram.com/navigatewealth',
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    icon: <Linkedin className="h-4 w-4" />,
    placeholder: 'https://linkedin.com/company/navigate-wealth',
  },
  {
    key: 'facebook',
    label: 'Facebook',
    icon: <Facebook className="h-4 w-4" />,
    placeholder: 'https://facebook.com/navigatewealth',
  },
  {
    key: 'twitter',
    label: 'X',
    icon: <XIcon className="h-4 w-4" />,
    placeholder: 'https://x.com/Navigate_ZA',
  },
  {
    key: 'email',
    label: 'Email',
    icon: <Mail className="h-4 w-4" />,
    placeholder: 'mailto:info@navigatewealth.co',
  },
] as const;

export const CATEGORY_LABELS: Record<string, string> = {
  website: 'Website',
  social: 'Social Media',
  contact: 'Contact',
  content: 'Content',
};

// ============================================================================
// API
// ============================================================================

const BASE = '/linktree';

/** What the add / edit form holds. An empty description takes the old one away. */
export type LinkFields = Pick<LinktreeLink, 'title' | 'url' | 'enabled'> & { description: string };

export const linktreeApi = {
  links: async () => (await api.get<{ data?: LinktreeLink[] }>(`${BASE}/links`)).data ?? [],
  settings: async () => (await api.get<{ data: LinktreeSettings }>(`${BASE}/settings`)).data,
  add: (link: LinkFields) => api.post(`${BASE}/links`, link),
  update: (id: string, link: Partial<LinkFields>) => api.put(`${BASE}/links/${id}`, link),
  remove: (id: string) => api.delete(`${BASE}/links/${id}`),
  reorder: (orderedIds: string[]) => api.put(`${BASE}/reorder`, { orderedIds }),
  saveSettings: (settings: Partial<LinktreeSettings>) => api.put(`${BASE}/settings`, settings),
};

// ============================================================================
// Component
// ============================================================================

/** Inline validation for the add / edit link form. */
export function validateLinkForm(title: string, url: string): { title?: string; url?: string } {
  const errors: { title?: string; url?: string } = {};
  if (!title.trim()) errors.title = 'Add a title';
  const normalized = normalizeNavigateWealthUrl(url);
  let valid: boolean;
  try {
    const parsed = new URL(normalized);
    valid =
      ['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol) &&
      (parsed.protocol === 'mailto:' ||
        parsed.protocol === 'tel:' ||
        parsed.hostname.includes('.'));
  } catch {
    valid = false;
  }
  if (!valid) errors.url = 'Enter a full web address starting with https://';
  return errors;
}
