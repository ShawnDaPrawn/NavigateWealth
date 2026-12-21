/** One procedure as staff, Vasco and agents read it. Used by To-Do and the Agent Hub. */
import type { ManualEntry } from '../../../shared/operating-manual';
import { DsCard, DsCardBody, DsSection, Notice } from '../layout/page';

export function ManualInstructions({ skill }: { skill: ManualEntry }) {
  return (
    <DsCard>
      <DsCardBody className="grid gap-4 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <p>{skill.whenToUse}</p>
        {skill.requirements && <DsSection title="Before you start">{skill.requirements}</DsSection>}
        <DsSection title="Steps">
          <ol className="list-decimal space-y-2 pl-6">
            {skill.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </DsSection>
        {skill.stopWhen && (
          <Notice kind="attention" title="Stop when">
            {skill.stopWhen}
          </Notice>
        )}
        <DsSection title="Completion criteria">{skill.completion}</DsSection>
      </DsCardBody>
    </DsCard>
  );
}
