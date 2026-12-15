# SKILLS_GUIDE — إضافة مهارة (أداة) دون لمس النواة

> COMMANDER AI منصة: المهارة الجديدة = أداة واحدة في السجل. البوابة والمحرك والتدقيق والواجهة
> وكتالوج النموذج الخارجي يتعاملون معها تلقائياً. لا تعديل في `engine.ts` أو `gate.ts`.

## 1. العقد

```ts
import type { ToolSpec } from "@/lib/types";

export const myTool: ToolSpec = {
  name: "domain.action",            // فريد وثابت (يُخزَّن في task_steps)
  title: "عنوان عربي قصير",
  description: "ماذا تفعل — يراه المالك والنموذج",
  risk: "sensitive",                // safe | sensitive | external
  section: "local_read",            // القسم الأساسي: يجب تفعيله + تُطبَّق موافقته
  alsoRequires: [],                 // أقسام إضافية بنفس الدلالة («الأشد يغلب»)
  requiresEnabled: [],              // أقسام يكفي تفعيلها دون قاعدة موافقتها
  inputs: ["path"],
  async run(input, ctx) {
    // ... تحقق، نفّذ، ثم:
    return { ok: true, summary: "جملة قصيرة", data: { markdown: "تفاصيل للتقرير" } };
  },
};
```

## 2. قواعد إلزامية

1. **لا تثق بالمدخلات:** `asString` / `asNumber` / `asRecord` من `@/lib/types`.
2. **أي مسار ملف** ← `resolveScopedPath(rel, ctx.policy.<section>.allowed_dirs)`؛ لا `fs` على مسار غير محقَّق.
3. **دفاع في العمق:** افحص `ctx.policy.<section>.enabled` داخل الأداة أيضاً.
4. **ممنوع:** `child_process`، `eval`، `new Function`، أي شبكة خارج قسم `internet`.
5. **الحجم:** احترم `local_read.max_bytes` / `file_write.max_bytes`.
6. **لا أسرار في النتيجة:** النتيجة تُخزَّن في `task_steps.result` وتظهر في الواجهة.
7. **الأخطاء:** أعد `{ ok: false, summary, error }` بدل رمي الاستثناءات.

## 3. التسجيل (السطر الوحيد في «النواة»)

```ts
// src/lib/tools/index.ts
import { myTool } from "@/lib/tools/my-tool";
export const TOOLS = { /* … */ [myTool.name]: myTool };
```

## 4. ربطها بالمخطط المحلي (اختياري)

في `src/lib/planner.ts`: أضف كلمات مفتاحية إلى `KEYWORDS`، ثم فرعاً يعيد خطة تستخدم الأداة.
المزوّد الخارجي يرى الأداة تلقائياً عبر `catalogForPrompt()`، و`validatePlan` يقبلها لأنها في السجل.

## 5. الاختبارات (إلزامية)

```ts
import { defaultPolicy } from "@/lib/policy";
import { myTool } from "@/lib/tools/my-tool";

const ctx = (mutate?: (p: ReturnType<typeof defaultPolicy>) => void) => {
  const policy = defaultPolicy(); mutate?.(policy);
  return { taskId: 0, taskTitle: "t", command: "t", previous: [], policy };
};

it("works in scope", async () => expect((await myTool.run({ path: "workspace/notes.md" }, ctx())).ok).toBe(true));
it("refuses out of scope", async () => expect((await myTool.run({ path: "../../.env" }, ctx())).ok).toBe(false));
it("refuses when its section is disabled", async () =>
  expect((await myTool.run({ path: "workspace/notes.md" }, ctx((p) => { p.local_read.enabled = false; }))).ok).toBe(false));
```

الاختبارات تعمل على جذر مشروع مؤقت (`COMMANDER_ROOT`) وقاعدة `commander_test` المعزولة.

## 6. قائمة تحقق قبل الدمج

- [ ] `section` صحيح و`alsoRequires`/`requiresEnabled` عند الحاجة
- [ ] تحقق من النطاق والتفعيل والحجم داخل الأداة
- [ ] اختبارات: داخل النطاق، خارجه، القسم معطّل
- [ ] `npx vitest run` و`npx tsc --noEmit` و`npm run build` ناجحة
- [ ] قيد في `docs/DECISIONS.md` إن أضفت قسم سياسة جديداً

## 7. أمثلة مرجعية

| الأداة | الملف | ما توضّحه |
| --- | --- | --- |
| `file.search` | `src/lib/tools/search.ts` | مسح مقيّد بالنطاق، لا روابط رمزية، حد للملفات |
| `data.compare` | `src/lib/tools/compare.ts` | قسمان («الأشد يغلب») + مرادفات عربية للأعمدة |
| `task.list` | `src/lib/tools/tasks.ts` | قراءة قاعدة البيانات دون أي صلاحية ملفات |
