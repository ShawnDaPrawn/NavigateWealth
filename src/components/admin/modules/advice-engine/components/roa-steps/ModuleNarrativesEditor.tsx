import { Badge } from '../../../../../ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Label } from '../../../../../ui/label';
import { Textarea } from '../../../../../ui/textarea';
import { MessageSquare, Save } from 'lucide-react';
import { RoADraft, RoAModule } from '../DraftRoAInterface';
import { getFallbackRuntimeModule } from '../../roaModuleRuntime';
import type { RoAModuleNarrative } from '../../types';
import { isConversationModule } from './roaReviewRender';
import type { NarrativeEdits } from './useNarrativeEdits';

interface ModuleNarrativesEditorProps {
  draft: RoADraft;
  edits: NarrativeEdits;
  disabled: boolean;
  modules?: RoAModule[];
}

/** The narratives that the module conversations wrote, for the adviser to refine in the review step. */
export function ModuleNarrativesEditor({
  draft,
  edits,
  disabled,
  modules,
}: ModuleNarrativesEditorProps) {
  const conversationModuleIds = draft.selectedModules.filter((moduleId) => {
    const module =
      modules?.find((item) => item.id === moduleId) || getFallbackRuntimeModule(moduleId);
    return isConversationModule(module) && Boolean(draft.moduleNarratives?.[moduleId]);
  });

  if (conversationModuleIds.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Module Narratives
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Review and refine the narratives generated from each module conversation. Edits are saved
          when you leave a section.
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {conversationModuleIds.map((moduleId) => {
          const module =
            modules?.find((item) => item.id === moduleId) || getFallbackRuntimeModule(moduleId);
          const narrative = draft.moduleNarratives?.[moduleId];
          if (!narrative) return null;
          return (
            <ModuleNarrativePanel
              key={moduleId}
              moduleId={moduleId}
              moduleTitle={module?.title || moduleId}
              narrative={narrative}
              edits={edits}
              disabled={disabled}
            />
          );
        })}
      </CardContent>
    </Card>
  );
}

interface ModuleNarrativePanelProps {
  moduleId: string;
  moduleTitle: string;
  narrative: RoAModuleNarrative;
  edits: NarrativeEdits;
  disabled: boolean;
}

function ModuleNarrativePanel({
  moduleId,
  moduleTitle,
  narrative,
  edits,
  disabled,
}: ModuleNarrativePanelProps) {
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{moduleTitle}</h3>
        <Badge variant="outline">{narrative.sections.length} sections</Badge>
      </div>
      {narrative.sections.map((section) => (
        <div key={section.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="font-medium">{section.title}</Label>
            {edits.isSaving(moduleId, section.id) && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Save className="h-3 w-3" />
                Saving...
              </span>
            )}
          </div>
          <Textarea
            value={edits.words(moduleId, section)}
            onChange={(event) => edits.type(moduleId, section, event.target.value)}
            onBlur={() => void edits.save(moduleId)}
            disabled={disabled}
            className="min-h-[140px] font-mono text-sm"
          />
        </div>
      ))}
    </div>
  );
}
