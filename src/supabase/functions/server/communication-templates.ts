/**
 * The wording and on/off switch of the automatic emails, and the shared footer.
 *
 * `DEFAULT_TEMPLATES` is the list. A stored row holds what an admin changed and
 * is laid over the default by `getEmailTemplate`, the same call the senders
 * make, so this screen shows what is sent. Rows written before 2026-12-23 hold
 * a body under `content` that no email ever used; `bodyHtml` is the real one.
 */
import { createModuleLogger } from './stderr-logger.ts';
import * as kv from './kv_store.tsx';
import type { z } from 'npm:zod@4.6.7';
import { NotFoundError, ValidationError } from './error.middleware.ts';
import { DEFAULT_TEMPLATES, getEmailTemplate, KV_PREFIX_TEMPLATE } from './email-core.ts';
import type { Template } from './communication-types.ts';
import type { UpdateTemplateSchema } from './communication-validation.ts';

const log = createModuleLogger('communication-service');

const FIELD = /\{\{(?:\s|&nbsp;)*\.(\w+)(?:\s|&nbsp;)*\}\}/g;

/** Fields a sender fills in that its default wording does not use. */
const EXTRA_FIELDS: Record<string, string[]> = {
  application_invite: ['ApplicationNumber'],
  goaml_scan_digest: ['UpdateCount', 'NewCount'],
};

/** The fields a sender fills in. */
function templateFields(id: string): string[] {
  const names = Object.values(DEFAULT_TEMPLATES[id]).flatMap((value) =>
    typeof value === 'string' ? [...value.matchAll(FIELD)].map((match) => match[1]) : [],
  );
  return [...new Set([...names, ...(EXTRA_FIELDS[id] ?? [])])];
}

async function readTemplate(id: string): Promise<Template> {
  const { bodyHtml, ...template } = await getEmailTemplate(id);
  return {
    ...template,
    content: bodyHtml,
    createdAt: template.createdAt ?? '',
    fields: templateFields(id),
  };
}

export async function getAllTemplates(): Promise<Template[]> {
  return await Promise.all(Object.keys(DEFAULT_TEMPLATES).map(readTemplate));
}

export async function getTemplateById(id: string): Promise<Template | null> {
  return Object.hasOwn(DEFAULT_TEMPLATES, id) ? await readTemplate(id) : null;
}

/** Fields written the way the senders look for them; the editor turns spaces into &nbsp;. */
function checkedWording(id: string, text: string): string {
  const fields = templateFields(id);
  const tidy = text.replace(FIELD, '{{ .$1 }}');
  const unknown = tidy
    .replace(FIELD, (match, name: string) => (fields.includes(name) ? '' : match))
    .match(/\{\{[^}]*(\}\})?/);
  if (unknown) {
    const allowed = fields.map((name) => `{{ .${name} }}`).join(', ');
    throw new ValidationError(
      `This email cannot fill in ${unknown[0]}. ` +
        (allowed ? `You can use ${allowed}.` : 'It has no fields to fill in.'),
    );
  }
  return tidy;
}

export async function updateTemplate(
  id: string,
  { enabled, content, ...wording }: z.infer<typeof UpdateTemplateSchema>,
): Promise<Template> {
  if (!Object.hasOwn(DEFAULT_TEMPLATES, id)) throw new NotFoundError('Template not found');

  if (enabled === false && id === 'signature_request') {
    throw new ValidationError(
      'This email cannot be switched off: it carries the link a signer needs to sign.',
    );
  }

  const changes: Record<string, unknown> = {};
  if (enabled !== undefined) changes.enabled = enabled;
  if (content !== undefined) changes.bodyHtml = checkedWording(id, content);
  for (const [key, text] of Object.entries(wording)) {
    if (text !== undefined) changes[key] = checkedWording(id, text);
  }

  const key = `${KV_PREFIX_TEMPLATE}${id}`;
  await kv.set(key, { ...((await kv.get(key)) ?? { id }), ...changes });
  log.success('Template updated', { templateId: id });

  return await readTemplate(id);
}

export async function getFooterSettings(): Promise<Record<string, unknown>> {
  const settings = await kv.get('email_footer_settings');

  if (!settings) {
    // Return default settings
    return {
      companyName: 'Navigate Wealth',
      address: '',
      contactEmail: '',
      contactPhone: '',
      socialLinks: {},
      copyrightText: '© 2026 Navigate Wealth. All rights reserved.',
    };
  }

  return settings;
}

export async function saveFooterSettings(settings: Record<string, unknown>): Promise<void> {
  await kv.set('email_footer_settings', settings);
  log.success('Email footer settings saved');
}
