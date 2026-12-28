/** What the form for a knowledge base entry starts with, and the rules of its fields. */
import { importanceFromPriority, type KBImportance } from './constants';
import type { KBEntry, KBEntryStatus, KBEntryType } from './types';

export interface KBEntryFormValues {
  title: string;
  type: KBEntryType;
  status: KBEntryStatus;
  content: string;
  question: string;
  answer: string;
  category: string;
  tags: string;
  agentScope: string; // 'all' or comma-separated IDs
  importance: KBImportance;
  sourceUrl: string;
  refreshIntervalDays: string;
  sourceFileName: string;
}

export const EMPTY_ENTRY: KBEntryFormValues = {
  title: '',
  type: 'article',
  status: 'active',
  content: '',
  question: '',
  answer: '',
  category: 'General',
  tags: '',
  agentScope: 'all',
  importance: 'normal',
  sourceUrl: '',
  refreshIntervalDays: '30',
  sourceFileName: '',
};

export function toFormValues(entry: KBEntry): KBEntryFormValues {
  return {
    title: entry.title,
    type: entry.type,
    status: entry.status,
    content: entry.content,
    question: entry.question || '',
    answer: entry.answer || '',
    category: entry.category,
    tags: entry.tags.join(', '),
    agentScope: entry.agentScope === 'all' ? 'all' : (entry.agentScope as string[]).join(', '),
    importance: importanceFromPriority(entry.priority),
    sourceUrl: entry.sourceUrl || '',
    refreshIntervalDays: String(entry.refreshIntervalDays ?? 30),
    sourceFileName: entry.sourceFileName || '',
  };
}

/** Formats whose text may be long (handbooks, fetched pages). */
export function isLongFormat(type: KBEntryType): boolean {
  return type === 'reference' || type === 'link';
}

export function looksLikeWebAddress(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

export const AVAILABILITY: Array<{ id: KBEntryStatus; label: string; description: string }> = [
  { id: 'active', label: 'Live', description: 'Vasco can use this entry as soon as you save.' },
  {
    id: 'draft',
    label: 'Draft',
    description: 'Kept here, but hidden from Vasco until you switch it on.',
  },
];
