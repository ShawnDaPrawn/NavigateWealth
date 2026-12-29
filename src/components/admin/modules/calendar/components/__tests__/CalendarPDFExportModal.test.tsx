import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { onPaper } from '@/test/print-css';
import type { CalendarEvent } from '../../types';
import { CalendarPDFExportModal } from '../CalendarPDFExportModal';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 9, 0) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const event = (fields: Partial<CalendarEvent>) =>
  ({
    id: 'e1',
    title: 'Yearly review',
    event_type: 'review',
    start_at: new Date(2026, 11, 30, 10, 0).toISOString(),
    end_at: new Date(2026, 11, 30, 11, 30).toISOString(),
    location_type: 'in_person',
    location: null,
    status: 'scheduled',
    recurrence_rule: null,
    ...fields,
  }) as unknown as CalendarEvent;

/** Every row of the printed list: its three cells as text. */
function printed(events: CalendarEvent[], showCancelled?: boolean) {
  render(
    <CalendarPDFExportModal open onClose={vi.fn()} events={events} showCancelled={showCancelled} />,
  );
  return [...document.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

it('prints how a meeting is held and with whom, with the day before the month', () => {
  const rows = printed([
    event({ location: 'Our office', client: { full_name: 'Lindiwe Dube' } as never }),
    // Without a place these two were printed as "In Person".
    event({ id: 'e2', title: 'About the claim', event_type: 'call', location_type: 'phone' }),
    event({
      id: 'birthday-c1-2026',
      title: 'Birthday: Lindiwe Dube',
      event_type: 'birthday',
      location_type: 'other',
    }),
  ]);
  expect(rows).toEqual([
    ['Start: 10:00End: 11:30', 'Yearly reviewLindiwe Dube', 'ReviewIn person, Our office'],
    ['Start: 10:00End: 11:30', 'About the claim', 'CallPhone call'],
    ['All day', 'Birthday: Lindiwe Dube', 'Birthday'],
  ]);
  expect(screen.getByText('Wednesday, 30 December 2026')).toBeDefined();
});

it('leaves a cancelled meeting out, as the calendar does, unless one asks for those', () => {
  const events = [event({ id: 'e2', title: 'Called off', status: 'cancelled' }), event({})];
  expect(printed(events).map((row) => row[1])).toEqual(['Yearly review']);
  cleanup();
  expect(printed(events.slice(0, 1), true).map((row) => row[1])).toEqual([
    'Called off (cancelled)',
  ]);
});

it('prints a month of next year', () => {
  printed([event({ title: 'In January', start_at: '2027-01-14T08:00:00.000Z' })]);
  expect(screen.queryByText('In January')).toBeNull();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Year' }), { key: 'Enter' });
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    '2027',
    '2026',
    '2025',
    '2024',
    '2023',
    '2022',
    '2021',
  ]);
  fireEvent.click(screen.getByRole('option', { name: '2027' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Month' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: 'January' }));
  expect(screen.getByText('In January')).toBeDefined();
});

it('prints a schedule that is longer than one sheet to its end', () => {
  printed([event({ recurrence_rule: JSON.stringify({ frequency: 'daily', interval: 1 }) })]);
  fireEvent.click(screen.getByRole('button', { name: 'Print / save PDF' }));
  const sheet = document.querySelector('iframe')!.contentDocument!;
  expect(sheet.querySelectorAll('.day-section').length).toBe(2);
  // The page layout brings its own styles along: what counts is what wins over them.
  const css = [...sheet.querySelectorAll('style')].map((style) => style.textContent).join('');
  expect(onPaper(css, '@page').margin).toBe('10mm 0 14mm');
  expect(onPaper(css, '.pdf-page')).toMatchObject({ height: 'auto', overflow: 'visible' });
  // All of the days stand in one section; each of them stays together.
  expect(onPaper(css, '.section')['break-inside']).toBe('auto');
  expect(onPaper(css, '.day-section')['break-inside']).toBe('avoid');
});
