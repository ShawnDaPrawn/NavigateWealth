import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AskVascoBar } from '../AskVascoBar';

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function open(at = '/products-services-dashboard') {
  render(
    <MemoryRouter initialEntries={[at]}>
      <AskVascoBar />
      <input aria-label="Some other field" />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId('where').textContent;

describe('Ask Vasco from the navigation', () => {
  it('sends a question to Vasco’s page with Enter', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Ask Vasco/ }));
    const box = screen.getByRole('combobox', { name: 'Ask Vasco' });
    fireEvent.change(box, { target: { value: 'who gets paid if I die' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(where()).toBe('/ai-advisor?ask=who%20gets%20paid%20if%20I%20die');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers questions for the page it was opened on', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Ask Vasco/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Which policy pays if I cannot work?' }),
    );
    expect(where()).toBe('/ai-advisor?ask=Which%20policy%20pays%20if%20I%20cannot%20work%3F');
  });

  it('goes to the page the client’s words name', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Ask Vasco/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Ask Vasco' }), {
      target: { value: 'tax certificates' },
    });
    const goTo = screen.getByRole('list', { name: 'Go to' });
    fireEvent.click(within(goTo).getByRole('link', { name: 'Documents' }));
    expect(where()).toBe('/transactions-documents');
  });

  it('opens on "/" from the page, not from inside a field', () => {
    open();
    fireEvent.keyDown(screen.getByLabelText('Some other field'), { key: '/' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('is not offered on Vasco’s own page', () => {
    open('/ai-advisor');
    expect(screen.queryByRole('button', { name: /Ask Vasco/ })).toBeNull();
  });

  it('gives its button and every choice a 44px target', () => {
    open();
    const trigger = screen.getByRole('button', { name: /Ask Vasco/ });
    expect(trigger.className).toContain('min-h-[44px]');
    fireEvent.click(trigger);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ask Vasco' }), {
      target: { value: 'budget' },
    });
    for (const el of screen.getByRole('dialog').querySelectorAll('button, a, input')) {
      expect(el.className, el.getAttribute('aria-label') ?? el.textContent ?? '').toMatch(
        /min-h-\[44px\]|size-\[44px\]/,
      );
    }
  });
});

describe('Ask Vasco on a phone', () => {
  it('leaves the field to the desktop bar; a phone reaches Vasco from its middle tab', () => {
    open();
    const trigger = screen.getByRole('button', { name: 'Ask Vasco about your money' });
    expect(trigger.className).toMatch(/(^| )hidden( |$)/);
    expect(trigger.className).toContain('lg:flex');
    // "/" still opens it wherever the bar is mounted.
    fireEvent.keyDown(document.body, { key: '/' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
