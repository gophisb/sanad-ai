import type { PolicySectionName, RiskLevel, ToolSpec } from "@/lib/types";
import { dataAnalyze, mailRead } from "@/lib/tools/data";
import { fileRead, fileWrite, projectAudit, workspaceList } from "@/lib/tools/fs";
import { memoryRecall, memorySave } from "@/lib/tools/memory";
import { reportCreate } from "@/lib/tools/report";
import { webSearch } from "@/lib/tools/web";
import { dataCompare } from "@/lib/tools/compare";
import { fileSearch } from "@/lib/tools/search";
import { taskList } from "@/lib/tools/tasks";

/** The single registry every plan must go through. */
export const TOOLS: Record<string, ToolSpec> = {
  [workspaceList.name]: workspaceList,
  [fileRead.name]: fileRead,
  [fileWrite.name]: fileWrite,
  [projectAudit.name]: projectAudit,
  [dataAnalyze.name]: dataAnalyze,
  [mailRead.name]: mailRead,
  [reportCreate.name]: reportCreate,
  [memorySave.name]: memorySave,
  [memoryRecall.name]: memoryRecall,
  [webSearch.name]: webSearch,
  [fileSearch.name]: fileSearch,
  [dataCompare.name]: dataCompare,
  [taskList.name]: taskList,
};

export function getTool(name: string): ToolSpec | undefined {
  return TOOLS[name];
}

export type ToolCatalogEntry = {
  name: string;
  title: string;
  description: string;
  risk: RiskLevel;
  section: PolicySectionName;
  alsoRequires: PolicySectionName[];
  requiresEnabled: PolicySectionName[];
  inputs: string[];
};

export function toolCatalog(): ToolCatalogEntry[] {
  return Object.values(TOOLS).map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    risk: tool.risk,
    section: tool.section,
    alsoRequires: tool.alsoRequires ?? [],
    requiresEnabled: tool.requiresEnabled ?? [],
    inputs: tool.inputs,
  }));
}

/** Compact catalog description used inside the LLM planner prompt. */
export function catalogForPrompt(): string {
  return toolCatalog()
    .map(
      (tool) =>
        `- ${tool.name} — ${tool.title}: ${tool.description} | المدخلات: ${tool.inputs.join(", ") || "لا شيء"}`,
    )
    .join("\n");
}
