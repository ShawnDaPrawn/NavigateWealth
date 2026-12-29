import type { RoAModuleContract } from './advice-engine-roa-contract-types.ts';
import type {
  RoAModuleConversationRecord,
  RoAModuleNarrative,
} from './advice-engine-roa-draft-types.ts';

export function mapNarrative(
  contract: RoAModuleContract,
  moduleId: string,
  sections: Array<{ id: string; markdown: string }>,
): RoAModuleNarrative {
  const byId = new Map(sections.map((s) => [s.id, s.markdown]));
  const ordered = (contract.conversation?.narrativeSections || [])
    .slice()
    .sort((a, b) => a.order - b.order);
  const mapped = ordered.map((section) => ({
    id: section.id,
    title: section.title,
    markdown: byId.get(section.id) ?? '',
  }));
  // Preserve any extra sections the model returned that aren't in the contract.
  for (const section of sections) {
    if (!ordered.some((s) => s.id === section.id)) {
      mapped.push({ id: section.id, title: section.id, markdown: section.markdown });
    }
  }
  return { moduleId, sections: mapped, generatedAt: new Date().toISOString() };
}

/** What the contract asks for before a module may be finished, as a sentence; '' when all is there. */
export function stillMissing(
  contract: RoAModuleContract,
  record: RoAModuleConversationRecord,
): string {
  const { completion, uploads = [] } = contract.conversation ?? {};
  const minTurns = completion?.minTurns ?? 0;
  if (record.messages.filter((m) => m.role === 'user').length < minTurns) {
    return `Write at least ${minTurns} message${minTurns === 1 ? '' : 's'} in this conversation first.`;
  }
  if (!completion?.requireAllUploads) return '';
  // Every required upload id must be satisfied by an attached file.
  const attached = new Set(record.uploads.map((u) => u.uploadId));
  const missing = uploads.filter((u) => u.required && !attached.has(u.id));
  return missing.length ? `Attach this first: ${missing.map((u) => u.label).join(', ')}.` : '';
}
