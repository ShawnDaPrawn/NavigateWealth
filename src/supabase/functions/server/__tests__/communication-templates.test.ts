/** The Transactional emails screen and the senders must agree on what is stored. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: Record<string, unknown>) => void store.set(key, value)),
}));

import { DEFAULT_TEMPLATES, getEmailTemplate } from '../email-core.ts';
import { getAllTemplates, getTemplateById, updateTemplate } from '../communication-templates.ts';

const ID = 'signature_request';

beforeEach(() => store.clear());

describe('email templates', () => {
  it('lists every email with a sender, and nothing stored for one without', async () => {
    store.set('email_template:welcome_email', { id: 'welcome_email', name: 'Welcome' });
    expect((await getAllTemplates()).map((t) => t.id)).toEqual(Object.keys(DEFAULT_TEMPLATES));
    expect(await getTemplateById('welcome_email')).toBeNull();
    await expect(updateTemplate('welcome_email', { enabled: false })).rejects.toThrow('not found');
  });

  it('switches an email off and leaves its wording alone', async () => {
    const id = 'client_birthday';
    await updateTemplate(id, { enabled: false });
    expect(await getEmailTemplate(id)).toEqual({ ...DEFAULT_TEMPLATES[id], enabled: false });
  });

  it('will not switch off the signature request, which carries the signing link', async () => {
    await expect(updateTemplate(ID, { enabled: false })).rejects.toThrow('cannot be switched off');
    expect((await getEmailTemplate(ID)).enabled).toBe(true);
  });

  it('sends the wording that was saved', async () => {
    const saved = await updateTemplate(ID, {
      subject: 'Please sign {{ .DocumentName }}',
      content: '<p>Sign it, {{&nbsp;.RecipientName&nbsp;}}</p>',
      footerNote: '',
    });
    expect(saved.content).toBe('<p>Sign it, {{ .RecipientName }}</p>');
    expect(await getEmailTemplate(ID)).toMatchObject({
      enabled: true,
      subject: 'Please sign {{ .DocumentName }}',
      bodyHtml: '<p>Sign it, {{ .RecipientName }}</p>',
      footerNote: '',
      title: DEFAULT_TEMPLATES[ID].title,
    });
  });

  it('sends people to the address the website answers on, whatever an older row holds', async () => {
    const id = 'new_documents_notification';
    store.set(`email_template:${id}`, { id, buttonUrl: 'https://navigatewealth.co/login' });
    expect((await getEmailTemplate(id)).buttonUrl).toBe('https://www.navigatewealth.co/login');
    expect((await getTemplateById(id))?.buttonUrl).toBe('https://www.navigatewealth.co/login');
    // The link that a sender fills in, and an address elsewhere, stay as they are.
    expect((await getEmailTemplate(ID)).buttonUrl).toBe('{{ .SigningUrl }}');
    expect((await getEmailTemplate('goaml_scan_digest')).buttonUrl).toBe(
      DEFAULT_TEMPLATES.goaml_scan_digest.buttonUrl,
    );
  });

  it('shows the body that is sent, not the unused copy older rows hold', async () => {
    store.set(`email_template:${ID}`, { id: ID, content: '<p>January</p>', enabled: true });
    expect((await getTemplateById(ID))?.content).toBe(DEFAULT_TEMPLATES[ID].bodyHtml);
  });

  it.each([
    ['goaml_scan_digest', '{{ .UpdateCount }} updates, {{ .NewCount }} new'],
    ['application_invite', 'Your application {{ .ApplicationNumber }}'],
  ])('accepts a field %s fills in but does not use by default', async (id, subject) => {
    expect((await updateTemplate(id, { subject })).subject).toBe(subject);
  });

  it.each(['{{ .Name }}', '{{first_name}}', 'Hi {{ .RecipientName'])(
    'refuses a field the email cannot fill in: %s',
    async (greeting) => {
      await expect(updateTemplate(ID, { greeting })).rejects.toThrow('{{ .RecipientName }}');
      expect(store.size).toBe(0);
    },
  );
});
