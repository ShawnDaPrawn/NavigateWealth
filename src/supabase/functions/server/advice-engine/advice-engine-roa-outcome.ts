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

export function completionGuardsPass(
  contract: RoAModuleContract,
  record: RoAModuleConversationRecord,
): boolean {
  const completion = contract.conversation?.completion;
  if (!completion) return true;
  const userTurns = record.messages.filter((m) => m.role === 'user').length;
  if (completion.minTurns && userTurns < completion.minTurns) return false;
  if (completion.requireAllUploads) {
    const requiredIds = (contract.conversation?.uploads || [])
      .filter((u) => u.required)
      .map((u) => u.id);
    const presentUploadIds = new Set(
      record.uploads.map((u) => u.uploadId).filter((id): id is string => !!id),
    );
    // Every required upload id must be satisfied by an attached file.
    if (!requiredIds.every((id) => presentUploadIds.has(id))) return false;
  }
  return true;
}
