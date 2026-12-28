/**
 * A form with sections, as a client opens it from a link: the questions of a
 * section are asked and required while the section is shown, and what was
 * typed in one that is hidden again is not sent.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { NavigatorRequestCompletionPage } from '../pages/NavigatorRequestCompletionPage';

const grid = (id: string, key: string, label: string) => ({
  id,
  type: 'field_grid',
  data: { fields: [{ key, label, required: true }] },
});

const REQUEST = {
  id: 'req-1',
  formName: 'Client Information Request',
  recipientName: 'Thandi Mokoena',
  status: 'sent',
  blocks: [
    {
      id: 'r',
      type: 'radio_options',
      data: { label: 'Children?', options: ['Yes', 'No'], key: 'children' },
    },
    // As the builder adds a section: no condition yet, so always shown.
    {
      id: 'c1',
      type: 'container',
      data: {
        conditionVariable: '',
        conditionValue: '',
        blocks: [grid('g1', 'doctor', 'Your doctor')],
      },
    },
    {
      id: 'c2',
      type: 'container',
      data: {
        conditionVariable: 'children',
        conditionOperator: 'equals',
        conditionValue: 'Yes',
        blocks: [grid('g2', 'school', 'Their school')],
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('asks the questions of a section, requires them, and sends no answer that is hidden again', async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    status: 200,
    json: async () => ({ request: REQUEST }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter initialEntries={['/requests/req-1']}>
      <Routes>
        <Route path="/requests/:id" element={<NavigatorRequestCompletionPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const submit = () => fireEvent.click(screen.getByRole('button', { name: /submit/i }));

  expect(await screen.findByText('0/1 required')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
  fireEvent.change(await screen.findByLabelText(/Their school/), {
    target: { value: 'Laerskool' },
  });
  expect(screen.getByText('1/2 required')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'No' }));
  submit();
  expect(await screen.findByText(/Please fill in all required fields: Your doctor/)).toBeTruthy();

  fireEvent.change(screen.getByLabelText(/Your doctor/), { target: { value: 'Dr Naidoo' } });
  submit();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
    responses: { children: 'No', doctor: 'Dr Naidoo' },
  });
});
