import type { ToolInput } from "@/lib/types";

type StringField = { type: "string"; required?: boolean; maxLength: number; nonEmpty?: boolean };
type NumberField = { type: "integer"; required?: boolean; min: number; max: number };
type StringArrayField = { type: "string[]"; required?: boolean; maxItems: number; itemMaxLength: number; };
type Field = StringField | NumberField | StringArrayField;

type Contract = Record<string, Field>;

const STRING = (maxLength: number, required = true, nonEmpty = true): StringField => ({
  type: "string", maxLength, required, nonEmpty,
});
const INTEGER = (min: number, max: number, required = false): NumberField => ({
  type: "integer", min, max, required,
});
const STRINGS = (maxItems: number, itemMaxLength: number, required = false): StringArrayField => ({
  type: "string[]", maxItems, itemMaxLength, required,
});

/** Executable input contracts for every registered tool. Unknown keys are rejected. */
export const TOOL_INPUT_CONTRACTS: Record<string, Contract> = {
  "workspace.list": {},
  "file.read": { path: STRING(500) },
  "file.write": { path: STRING(500), content: STRING(10_485_760, false, false) },
  "project.audit": {},
  "data.analyze": { path: STRING(500) },
  "mail.read": {
    path: STRING(500, false),
    query: STRING(1_000, false, false),
    limit: INTEGER(1, 50),
  },
  "report.create": { title: STRING(140, false, false), content: STRING(10_485_760, false, false) },
  "memory.save": {
    content: STRING(4_000),
    kind: { type: "string", required: false, maxLength: 20, nonEmpty: true },
    tags: STRINGS(8, 64),
  },
  "memory.recall": { query: STRING(1_000, false, false), limit: INTEGER(1, 25) },
  "web.search": { query: STRING(1_000), limit: INTEGER(1, 10) },
  "file.search": { query: STRING(1_000), limit: INTEGER(1, 100) },
  "data.compare": {
    path: STRING(500),
    groupBy: STRING(120, false, false),
    metric: STRING(120, false, false),
  },
  "task.list": { limit: INTEGER(1, 50) },
};

export type ToolInputValidation =
  | { ok: true; input: ToolInput }
  | { ok: false; error: string };

export function validateToolInput(toolName: string, value: unknown): ToolInputValidation {
  const contract = TOOL_INPUT_CONTRACTS[toolName];
  if (!contract) return { ok: false, error: "لا يوجد عقد مدخلات مسجل لهذه الأداة." };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "مدخلات الأداة يجب أن تكون كائناً." };
  }

  const input = value as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!Object.prototype.hasOwnProperty.call(contract, key)) {
      return { ok: false, error: `حقل غير مسموح للأداة: ${key}` };
    }
  }

  for (const [key, field] of Object.entries(contract)) {
    const fieldValue = input[key];
    if (fieldValue === undefined || fieldValue === null) {
      if (field.required) return { ok: false, error: `حقل مطلوب مفقود: ${key}` };
      continue;
    }

    if (field.type === "string") {
      if (typeof fieldValue !== "string") return { ok: false, error: `نوع الحقل غير صالح: ${key}` };
      if (fieldValue.length > field.maxLength) return { ok: false, error: `الحقل يتجاوز الحد المسموح: ${key}` };
      if (field.nonEmpty && fieldValue.trim().length === 0) return { ok: false, error: `الحقل لا يجوز أن يكون فارغاً: ${key}` };
      if (key === "kind" && !["fact", "preference", "project", "note"].includes(fieldValue)) {
        return { ok: false, error: "تصنيف الذاكرة غير صالح." };
      }
      continue;
    }

    if (field.type === "integer") {
      if (typeof fieldValue !== "number" || !Number.isInteger(fieldValue) ||
          fieldValue < field.min || fieldValue > field.max) {
        return { ok: false, error: `قيمة عددية خارج النطاق أو غير صحيحة: ${key}` };
      }
      continue;
    }

    if (!Array.isArray(fieldValue) || fieldValue.length > field.maxItems ||
        fieldValue.some((item) => typeof item !== "string" || item.length > field.itemMaxLength)) {
      return { ok: false, error: `قائمة نصية غير صالحة: ${key}` };
    }
  }

  return { ok: true, input: input as ToolInput };
}
