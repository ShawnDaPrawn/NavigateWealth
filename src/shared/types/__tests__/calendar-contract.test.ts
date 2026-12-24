import { expect, expectTypeOf, it } from 'vitest';
import type * as Server from '../../../supabase/functions/server/calendar-types';
import {
  REMINDER_TYPE_COLORS,
  REMINDER_TYPE_LABELS,
  type CalendarEvent,
  type Reminder,
} from '../calendar';

it('keeps calendar payloads interchangeable between the service and the client', () => {
  expectTypeOf<Server.CalendarEvent>().toEqualTypeOf<CalendarEvent>();
  expectTypeOf<Server.Reminder>().toEqualTypeOf<Reminder>();
  expect(Object.keys(REMINDER_TYPE_COLORS).sort()).toEqual(
    Object.keys(REMINDER_TYPE_LABELS).sort(),
  );
  expect(REMINDER_TYPE_LABELS.section_14).toBe('Section 14');
  expect(REMINDER_TYPE_LABELS.compliance).toBe('Compliance');
});
