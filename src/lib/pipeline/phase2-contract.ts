import { WIDGET_CATALOG_MAP, type WidgetCatalogEntry } from "@/lib/catalog/components";
import type { QuadrantId } from "@/lib/catalog/quadrants";
import type { FiveQuestions } from "@/lib/schemas/intent";
import type { DataContract } from "@/lib/schemas/widgets";
import type { DataTrackPayload, ThemePolish } from "@/lib/schemas/runtime";
import type { UiBlueprint } from "@/lib/schemas/pipeline";

export interface Phase2ComponentBinding {
  widgetId: string;
  componentType: WidgetCatalogEntry["type"];
  shadcnPrimitives: string[];
  appleHigCategory: WidgetCatalogEntry["appleHigCategory"];
  appleHigComponents: string[];
  liquidGlassLayer: WidgetCatalogEntry["liquidGlassLayer"];
  title: string;
  readsState: string[];
  writesState: string[];
  propsSummary: Array<{ key: string; value: string }>;
}

export interface Phase2RenderBundle {
  schemaVersion: "0.2.0";
  blueprintGeneratedAt: string;
  prompt: string;
  taskTitle: string;
  quadrant: QuadrantId;
  fiveQuestions: FiveQuestions;
  archetype: UiBlueprint["layoutPlan"]["archetype"];
  viewport: UiBlueprint["layoutPlan"]["viewport"];
  stateModel: UiBlueprint["widgetPlan"]["stateModel"];
  dataContract: DataContract;
  dataTrack: DataTrackPayload;
  polish: ThemePolish;
  sections: UiBlueprint["layoutPlan"]["sections"];
  componentBindings: Phase2ComponentBinding[];
  integrityValid: boolean;
}

export interface Phase2RenderOutput {
  mode: "declarative_json" | "react_tsx";
  payload: string;
  usedPrimitives: string[];
}

export interface UiRendererStage {
  readonly name: string;
  render(bundle: Phase2RenderBundle): Promise<Phase2RenderOutput>;
}

export function buildPhase2Bundle(blueprint: UiBlueprint): Phase2RenderBundle {
  const componentBindings: Phase2ComponentBinding[] =
    blueprint.widgetPlan.widgets.map((widget) => {
      const entry = WIDGET_CATALOG_MAP[widget.componentType];
      return {
        widgetId: widget.id,
        componentType: widget.componentType,
        shadcnPrimitives: entry.shadcnPrimitives,
        appleHigCategory: entry.appleHigCategory,
        appleHigComponents: entry.appleHigComponents,
        liquidGlassLayer: entry.liquidGlassLayer,
        title: widget.title,
        readsState: widget.readsState,
        writesState: widget.writesState,
        propsSummary: widget.propsSummary,
      };
    });

  return {
    schemaVersion: "0.2.0",
    blueprintGeneratedAt: blueprint.generatedAt,
    prompt: blueprint.prompt,
    taskTitle: blueprint.intent.taskTitle,
    quadrant: blueprint.intent.quadrantAssessment.quadrant,
    fiveQuestions: blueprint.intent.fiveQuestions,
    archetype: blueprint.layoutPlan.archetype,
    viewport: blueprint.layoutPlan.viewport,
    stateModel: blueprint.widgetPlan.stateModel,
    dataContract: blueprint.widgetPlan.dataContract,
    dataTrack: blueprint.dataTrack,
    polish: blueprint.polish,
    sections: blueprint.layoutPlan.sections,
    componentBindings,
    integrityValid: blueprint.integrity.valid,
  };
}
