/**
 * Calendar Module - Type Definitions
 * Backend
 *
 * Uses shared types for entities and DTOs.
 */

export * from './shared-calendar-types.ts';
import { EventType, EventStatus, ReminderStatus } from './shared-calendar-types.ts';

export interface EventFilters {
  /** Include earlier series for expansion and stop before the end of the agenda. */
  agenda?: boolean;
  start?: Date;
  end?: Date;
  search?: string;
  eventTypes?: EventType[];
  eventStatuses?: EventStatus[];
  clientId?: string;
}

export interface ReminderFilters {
  /** Read the full agenda strictly before this instant, including overdue reminders. */
  agendaBefore?: Date;
  start?: Date;
  end?: Date;
  status?: ReminderStatus;
  clientId?: string;
}

export interface EventCreate extends Omit<
  import('./shared-calendar-types.ts').CreateEventInput,
  'start_at' | 'end_at'
> {
  start_at: string;
  end_at: string;
}

export type EventUpdate = import('./shared-calendar-types.ts').UpdateEventInput;
export type ReminderCreate = import('./shared-calendar-types.ts').CreateReminderInput;
export type ReminderUpdate = import('./shared-calendar-types.ts').UpdateReminderInput;
