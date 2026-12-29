/**
 * Client Communication Module — API Layer
 *
 * Data boundary for all client-facing communication endpoints.
 * Guidelines refs: §5.1 (API layer), §3.2 (three-tier architecture)
 *
 * Raw API responses are mapped to stable application-level models here.
 * Raw errors never escape this layer.
 */

import { api } from '../../../utils/api';
import type { Communication, InboxResponse } from './types';

// ── Inbox API ───────────────────────────────────────────────────────────────

/**
 * Fetch the current user's inbox messages.
 * Maps backend DTO fields to the stable `Communication` model.
 */
export async function fetchInbox(): Promise<Communication[]> {
  const response = await api.get<InboxResponse>('/communication/inbox');
  const messages = response.messages || [];

  return messages.map((msg) => ({
    id: msg.id,
    from: msg.sender_name || msg.from || 'Navigate Wealth',
    fromRole: (msg.sender_role || msg.fromRole || 'System') as Communication['fromRole'],
    subject: msg.subject,
    message: msg.content || msg.message || '',
    category: (msg.category || 'General') as Communication['category'],
    timestamp: new Date(msg.created_at || msg.timestamp || Date.now()),
    read: msg.read || false,
    priority: (msg.priority || 'normal') as Communication['priority'],
    files: (msg.attachments ?? []).map(({ name, url, size }) => ({
      name: name || 'File',
      // Nothing but a web address may stand behind a link.
      url: url && /^https?:\/\//i.test(url) ? url : undefined,
      size,
    })),
  }));
}

/**
 * Mark a single message as read.
 */
export async function markAsRead(messageId: string): Promise<void> {
  await api.post(`/communication/read/${messageId}`);
}
