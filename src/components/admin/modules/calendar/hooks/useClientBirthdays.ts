import { useCallback } from 'react';
import { reminderYears } from '../reminders';
import { useQuery } from '@tanstack/react-query';
import { clientApi } from '../../client-management';
import { CalendarEvent } from '../types';
import { parseISO, isValid } from 'date-fns';
import { calendarKeys } from './queryKeys';

type BirthdaySource = { id: string; name: string; email: string; month: number; day: number };

export function useClientBirthdays(currentDate: Date, exportYear?: number) {
  const currentYear = currentDate.getFullYear();
  return useQuery({
    queryKey: [...calendarKeys.birthdays(currentYear), 'sources'],
    queryFn: async () => {
      const response = await clientApi.getClients();
      const birthdays: BirthdaySource[] = [];
      (response.users ?? []).forEach((client) => {
        // Try to find date of birth in various locations based on the structure
        const dobString =
          client.profile?.personalInformation?.dateOfBirth ||
          client.user_metadata?.dateOfBirth ||
          (client.profile as Record<string, unknown>)?.dateOfBirth;

        if (typeof dobString !== 'string') return;

        const dob = parseISO(dobString);
        if (!isValid(dob)) return;

        const clientName =
          client.name ||
          `${client.user_metadata?.firstName || ''} ${client.user_metadata?.surname || ''}`.trim() ||
          client.email;

        // The persisted calendar cache only needs month and day, never year of birth.
        birthdays.push({
          id: client.id,
          name: clientName,
          email: client.email,
          month: dob.getMonth(),
          day: dob.getDate(),
        });
      });
      return birthdays;
    },
    select: useCallback(
      (birthdays: BirthdaySource[]) => {
        const events: CalendarEvent[] = [];
        const yearsToGenerate = reminderYears(currentYear, exportYear);
        birthdays.forEach((client) => {
          const clientName = client.name;
          yearsToGenerate.forEach((year) => {
            const startAt = new Date(year, client.month, client.day, 9);
            const endAt = new Date(year, client.month, client.day, 10);

            events.push({
              id: `birthday-${client.id}-${year}`,
              user_id: 'system',
              title: `Birthday: ${clientName}`,
              description: `Happy Birthday to ${clientName}!`,
              event_type: 'birthday',
              start_at: startAt.toISOString(),
              end_at: endAt.toISOString(),
              location_type: 'other',
              location: null,
              video_link: null,
              status: 'scheduled',
              client_id: client.id,
              created_by: 'system',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              recurrence_rule: 'FREQ=YEARLY',
              client: {
                id: client.id,
                full_name: clientName,
                email: client.email,
              },
            });
          });
        });

        return events;
      },
      [currentYear, exportYear],
    ),
    staleTime: 60 * 60 * 1000, // 1 hour
  });
}
