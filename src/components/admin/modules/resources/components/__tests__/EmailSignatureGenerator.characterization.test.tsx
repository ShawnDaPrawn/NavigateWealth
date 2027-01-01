/**
 * The email signature generator: what a user walks away with.
 *
 * The output is the generated HTML (preview, clipboard, file) and the PNG
 * layout. These tests pin the one design, its two themes, the logo URLs a
 * recipient's mail client will fetch, escaping of typed values, the saved
 * formats (including ones saved under the old four templates), and the
 * regulated footer wording, which must not drift (§23.1).
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { EmailSignatureGenerator } from '../EmailSignatureGenerator';
import {
  DEFAULT_DATA,
  DEFAULT_LOGO_PATH,
  FSP_TAGLINE,
  SITE_ORIGIN,
  pickFormatFields,
} from '../emailSignature/signatureModel';
import { generateSignatureHtml } from '../emailSignature/signatureHtml';
import { layoutSignatureImage } from '../emailSignature/signatureImage';
import { wrapText } from '@/shared/brand/canvasText';

const writeText = vi.fn();

beforeEach(() => {
  localStorage.clear();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NAME_FIELD = 'e.g. John Smith';
const EMAIL_FIELD = 'name@navigatewealth.co';

function field(container: HTMLElement, placeholder: string): HTMLInputElement {
  const input = container.querySelector(`[placeholder="${placeholder}"]`);
  expect(input, `no field with placeholder "${placeholder}"`).toBeTruthy();
  return input as HTMLInputElement;
}

function renderReady(name = 'Zora Mkhize') {
  const result = render(<EmailSignatureGenerator />);
  fireEvent.change(field(result.container, NAME_FIELD), { target: { value: name } });
  return result;
}

function previewHtml(): string {
  return screen.getByTestId('signature-preview').innerHTML;
}

function copySignature(): string {
  fireEvent.click(screen.getAllByRole('button', { name: /Copy signature/i })[0]);
  return writeText.mock.calls.at(-1)![0] as string;
}

function pickTheme(name: 'Light' | 'Dark') {
  const group = screen.getByRole('group', { name: 'Theme' });
  fireEvent.click(within(group).getByRole('button', { name }));
}

describe('the preview is gated on a name being entered', () => {
  it('shows no signature with the default (empty) name', () => {
    render(<EmailSignatureGenerator />);
    expect(screen.queryByTestId('signature-preview')).toBeNull();
  });

  it('shows one once a name is typed', () => {
    renderReady();
    expect(previewHtml()).toContain('Zora Mkhize');
  });
});

describe('the generated signature', () => {
  it('carries an edited email through to the text and the mailto link', () => {
    const { container } = renderReady();
    fireEvent.change(field(container, EMAIL_FIELD), { target: { value: 'zora@example.co.za' } });

    const html = previewHtml();
    expect(html).toContain('zora@example.co.za');
    expect(html).toContain('mailto:zora@example.co.za');
  });

  it('prefills the firm’s office phone and address', () => {
    renderReady();
    const html = previewHtml();
    expect(html).toContain('+27 12 667 2505');
    expect(html).toContain('tel:+27126672505');
    expect(html).toContain('Route 21 Business Park');
  });

  it('escapes what is typed, so markup in a field cannot break the signature', () => {
    const html = generateSignatureHtml(
      { ...DEFAULT_DATA, fullName: 'A <b>bold</b> & "quoted" name' },
      'light',
      { assetOrigin: '' },
    );
    expect(html).toContain('A &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; name');
    expect(html).not.toContain('<b>bold</b>');
  });

  it('refuses a javascript: social link', () => {
    const html = generateSignatureHtml(
      { ...DEFAULT_DATA, fullName: 'Z', linkedinUrl: 'javascript:alert(1)' },
      'light',
      { assetOrigin: '' },
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('>LinkedIn<');
  });

  it('uses no inline SVG, which Gmail and Outlook drop', () => {
    expect(
      generateSignatureHtml({ ...DEFAULT_DATA, fullName: 'Z' }, 'dark', { assetOrigin: '' }),
    ).not.toContain('<svg');
  });
});

describe('light and dark themes', () => {
  it('light sits on the email background with the light logo', () => {
    renderReady();
    const html = previewHtml();
    expect(html).toContain('data-signature-theme="light"');
    expect(html).toContain(DEFAULT_LOGO_PATH.light);
    expect(html).not.toContain('bgcolor="#0d1626"');
  });

  it('dark is an ink panel with the reversed logo', () => {
    renderReady();
    pickTheme('Dark');
    const html = previewHtml();
    expect(html).toContain('data-signature-theme="dark"');
    expect(html).toContain('bgcolor="#0d1626"');
    expect(html).toContain(DEFAULT_LOGO_PATH.dark);
  });

  it('the copied signature follows the theme too', () => {
    renderReady();
    const light = copySignature();
    pickTheme('Dark');
    const dark = copySignature();
    expect(light).not.toBe(dark);
    expect(dark).toContain('Zora Mkhize');
  });
});

describe('the logo a recipient’s mail client loads', () => {
  it('the preview loads it from the admin’s own origin', () => {
    renderReady();
    expect(previewHtml()).toContain(`src="${DEFAULT_LOGO_PATH.light}"`);
  });

  it('the copied HTML points at the live site, never a relative path', () => {
    renderReady();
    expect(copySignature()).toContain(`src="${SITE_ORIGIN}${DEFAULT_LOGO_PATH.light}"`);
  });

  it('carries a width as well as a height, which Outlook for Windows needs', () => {
    const html = generateSignatureHtml({ ...DEFAULT_DATA, fullName: 'Z', logoSize: 24 }, 'light', {
      assetOrigin: SITE_ORIGIN,
    });
    expect(html).toMatch(/width="196" height="24"/);
  });

  it('uses a custom logo when one is set', () => {
    const html = generateSignatureHtml(
      { ...DEFAULT_DATA, fullName: 'Z', logoUrl: 'https://cdn.example.com/l.png' },
      'dark',
      { assetOrigin: SITE_ORIGIN, customLogoAspect: 4 },
    );
    expect(html).toContain('src="https://cdn.example.com/l.png"');
    expect(html).toMatch(/width="96" height="24"/);
  });
});

describe('copying', () => {
  it('falls back to the HTML source where rich clipboard writes are missing', () => {
    renderReady();
    const copied = copySignature();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copied).toContain('Zora Mkhize');
    expect(copied).toContain('<table');
  });

  it('copies formatted HTML and plain text where the browser allows it', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText, write } });
    class FakeClipboardItem {
      constructor(public items: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);

    renderReady();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Copy signature/i })[0]);
    });

    expect(write).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
    const item = write.mock.calls[0][0][0] as FakeClipboardItem;
    expect(Object.keys(item.items).sort()).toEqual(['text/html', 'text/plain']);
  });
});

describe('the regulated footer wording is kept verbatim (§23.1)', () => {
  it('keeps the default disclaimer and FSP line', () => {
    expect(DEFAULT_DATA.disclaimerText).toBe(
      'This email and any attachments are confidential and intended solely for the addressee. If you are not the intended recipient, please notify the sender immediately and delete this email. Navigate Wealth is an authorised financial services provider (FSP No. 54606).',
    );
    expect(FSP_TAGLINE).toBe('Proudly South African · Fiercely Independent · FSP 54606');
  });

  it('shows the FSP line until it is switched off', () => {
    renderReady();
    expect(previewHtml()).toContain('Fiercely Independent');
    fireEvent.click(screen.getByRole('switch'));
    expect(previewHtml()).not.toContain('Fiercely Independent');
  });
});

describe('saved formats survive a round trip through localStorage', () => {
  const STORAGE_KEY = 'navigate_wealth_signature_formats';

  it('writes a saved format, with its theme, under the documented key', () => {
    renderReady();
    pickTheme('Dark');

    fireEvent.click(screen.getByRole('button', { name: /Save signature format/i }));
    const dialog = screen.getByRole('dialog');
    // A format is kept in this browser and nowhere else: a colleague never sees it.
    expect(dialog.textContent).toMatch(/in this browser/);
    expect(dialog.textContent).not.toMatch(/other staff/);
    fireEvent.change(within(dialog).getByLabelText('Format name'), {
      target: { value: 'Adviser default' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save format' }));

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as Array<
      Record<string, unknown>
    >;
    expect(stored).toHaveLength(1);
    expect(stored[0].name).toBe('Adviser default');
    expect(stored[0].theme).toBe('dark');
    expect(stored[0].fields).not.toHaveProperty('fullName');
  });

  it('lists formats written before mount', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: '1', name: 'Preloaded', fields: {} }]));
    render(<EmailSignatureGenerator />);
    fireEvent.click(screen.getByLabelText('Saved format'));
    expect(screen.getByRole('option', { name: 'Preloaded' })).toBeTruthy();
  });

  it('survives corrupt storage rather than failing to render', () => {
    localStorage.setItem(STORAGE_KEY, 'not json');
    renderReady();
    expect(previewHtml()).toContain('Zora Mkhize');
  });

  it('loads a format saved under the old templates, keeping what still applies', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'f1',
          name: 'Bold house style',
          createdAt: '2026-11-01T00:00:00.000Z',
          template: 'bold',
          fields: {
            disclaimerText: 'Saved disclaimer text',
            primaryColour: '#ff0000',
            logoSize: 72,
          },
        },
      ]),
    );
    renderReady();
    fireEvent.click(screen.getByLabelText('Saved format'));
    fireEvent.click(screen.getByRole('option', { name: 'Bold house style' }));

    const html = copySignature();
    expect(html).toContain('Saved disclaimer text');
    expect(html).not.toContain('#ff0000');
    // Clamped to the largest size offered.
    expect(html).toContain('height="40"');
  });

  it('re-applies the same saved format after Reset', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        { id: 'f1', name: 'House', theme: 'dark', fields: { disclaimerText: 'House text' } },
      ]),
    );
    const { container } = renderReady();
    const pick = () => {
      fireEvent.click(screen.getByLabelText('Saved format'));
      fireEvent.click(screen.getByRole('option', { name: 'House' }));
    };

    pick();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.change(field(container, NAME_FIELD), { target: { value: 'Zora Mkhize' } });
    expect(previewHtml()).toContain('data-signature-theme="light"');
    pick();
    const html = copySignature();
    expect(html).toContain('House text');
    expect(html).toContain('data-signature-theme="dark"');
  });

  it('pickFormatFields ignores unknown and mistyped values', () => {
    expect(
      pickFormatFields({ website: 'x.co', template: 'bold', logoSize: 'big', showFspTagline: 1 }),
    ).toEqual({ website: 'x.co' });
  });
});

describe('reset returns the form to its defaults', () => {
  it('discards an edited name, taking the preview back behind its gate', () => {
    renderReady();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByTestId('signature-preview')).toBeNull();
  });
});

describe('the PNG layout', () => {
  // A stand-in for canvas text measurement: 6px a character.
  const measure = (text: string) => text.length * 6;

  it('draws the name, the contact lines and the logo', () => {
    const layout = layoutSignatureImage(
      { ...DEFAULT_DATA, fullName: 'Zora Mkhize', email: 'z@x.co' },
      'light',
      measure,
      { aspect: 8 },
    );
    const texts = layout.ops.flatMap((o) => (o.kind === 'text' ? [o.text] : []));
    expect(texts).toContain('Zora Mkhize');
    expect(texts).toContain('z@x.co');
    expect(layout.ops.some((o) => o.kind === 'image' && o.w === 192 && o.h === 24)).toBe(true);
  });

  it('paints the theme’s ground first: white for light, ink for dark', () => {
    const data = { ...DEFAULT_DATA, fullName: 'Z' };
    const light = layoutSignatureImage(data, 'light', measure, null).ops[0];
    const dark = layoutSignatureImage(data, 'dark', measure, null).ops[0];
    expect(light).toMatchObject({ kind: 'rect', x: 0, y: 0, colour: '#ffffff' });
    expect(dark).toMatchObject({ kind: 'rect', x: 0, y: 0, colour: '#0d1626' });
  });

  it('wraps the disclaimer within the content width', () => {
    const layout = layoutSignatureImage({ ...DEFAULT_DATA, fullName: 'Z' }, 'light', measure, null);
    const disclaimerLines = layout.ops.filter(
      (o) => o.kind === 'text' && o.style.font.startsWith('400 12px'),
    );
    expect(disclaimerLines.length).toBeGreaterThan(1);
    for (const line of disclaimerLines) {
      if (line.kind === 'text') expect(measure(line.text)).toBeLessThanOrEqual(layout.width);
    }
  });

  it('wrapText keeps every word and never exceeds the width with more than one', () => {
    const lines = wrapText('one two three four five', 20, { font: '' }, measure);
    expect(lines.join(' ')).toBe('one two three four five');
    for (const l of lines) if (l.includes(' ')) expect(measure(l)).toBeLessThanOrEqual(20);
  });
});
