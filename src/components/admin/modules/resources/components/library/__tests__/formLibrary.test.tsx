/**
 * What the forms page and a form's page share, and the frame that shrinks a
 * form's pages to a narrow screen.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, act } from '@/test/utils';
import type { FormDefinition } from '../../../types';
import {
  downloadTitle,
  formatDay,
  isArchived,
  isLibraryForm,
  kindOf,
  parseIds,
  prefillData,
} from '../formLibrary';
import { FitToWidth } from '../FormPages';

const form = (over: Partial<FormDefinition>) =>
  ({
    id: 'f',
    name: 'Client Consent Form',
    category: 'Forms',
    renderer: 'dynamic',
    ...over,
  }) as FormDefinition;

describe('formLibrary', () => {
  it('lists forms and letters, not the legal documents’ sources', () => {
    expect(isLibraryForm(form({}))).toBe(true);
    expect(isLibraryForm(form({ category: 'Letters' }))).toBe(true);
    expect(isLibraryForm(form({ category: 'Legal' }))).toBe(false);
    expect(isArchived(form({ status: 'archived' }))).toBe(true);
    expect(isArchived(form({ status: 'draft' }))).toBe(false);
    expect(kindOf(form({}))).toBe('Built form');
    expect(kindOf(form({ renderer: 'letter' }))).toBe('Letter');
  });

  it('writes a date as 18 Dec 2026, and nothing for none', () => {
    expect(formatDay('2026-12-18T09:00:00Z')).toBe('18 Dec 2026');
    expect(formatDay(undefined)).toBe('');
    expect(formatDay('not a date')).toBe('');
  });

  it('reads the forms in the address in order, each once', () => {
    expect(parseIds(null)).toEqual([]);
    expect(parseIds('a, b,,a,c')).toEqual(['a', 'b', 'c']);
  });

  it('names a download for its forms and client', () => {
    const one = [form({})];
    const two = [form({}), form({ id: 'g' })];
    const client = { id: 'c', firstName: 'Thandi', lastName: 'Mokoena', email: '' };
    expect(downloadTitle(one, null)).toBe('Client Consent Form');
    expect(downloadTitle(two, client)).toBe('2 forms - Thandi Mokoena');
  });

  it('fills from the client’s profile, and leaves details blank for no client', () => {
    const blank = prefillData(null) as { client: { name: string } };
    expect(blank.client.name).toBe('');

    const filled = prefillData({
      id: 'c',
      firstName: 'Thandi',
      lastName: 'Mokoena',
      email: 't@example.com',
      profile: {
        personalInformation: { passportNumber: 'P123', dateOfBirth: '1980-01-01' },
        contactInformation: { phone: '0215550100' },
        residentialAddress: { streetAddress: '1 Main Rd', city: 'Cape Town' },
      },
    }) as {
      client: { name: string; idNumber: string; phone: string; address: string };
      personalInformation: { dateOfBirth: string };
    };
    expect(filled.client).toMatchObject({
      name: 'Thandi Mokoena',
      idNumber: 'P123',
      phone: '0215550100',
      address: '1 Main Rd, Cape Town',
    });
    expect(filled.personalInformation.dateOfBirth).toBe('1980-01-01');

    const bare = prefillData({ id: 'c', firstName: 'A', lastName: 'B', email: '' }) as {
      client: { address: string; idNumber: string };
    };
    expect(bare.client).toMatchObject({ address: '', idNumber: '' });
  });
});

describe('FitToWidth', () => {
  const original = globalThis.ResizeObserver;
  afterEach(() => {
    globalThis.ResizeObserver = original;
    vi.restoreAllMocks();
  });

  it('shrinks wide pages to the width there is, and its height with them', () => {
    let notify = () => {};
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    let screenWidth = 397;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => screenWidth);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(794);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1000);

    render(
      <FitToWidth>
        <p>Pages</p>
      </FitToWidth>,
    );
    const inner = screen.getByText('Pages').parentElement as HTMLElement;
    const outer = inner.parentElement as HTMLElement;
    expect(inner.style.transform).toBe('scale(0.5)');
    expect(outer.style.height).toBe('500px');

    // Wider than the pages: shown at full size, never enlarged.
    screenWidth = 1200;
    act(() => notify());
    expect(inner.style.transform).toBe('');
    expect(outer.style.height).toBe('1000px');
  });

  it('leaves the pages alone where it cannot measure', () => {
    // @ts-expect-error: a browser without ResizeObserver
    globalThis.ResizeObserver = undefined;
    render(
      <FitToWidth>
        <p>Pages</p>
      </FitToWidth>,
    );
    expect((screen.getByText('Pages').parentElement as HTMLElement).style.transform).toBe('');
  });
});
