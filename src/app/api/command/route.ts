import { requireOwnerApi } from "@/lib/auth";
import { logEvent, logEventStrict } from "@/lib/audit";
import { createTask, runTask } from "@/lib/engine";
import { isConversationalRequest, localConversationReply } from "@/lib/conversation";
import { resolveProvider, respondWithProvider } from "@/lib/llm";
import { MAX_COMMAND_LENGTH, commandLimiter, tooManyRequests } from "@/lib/ratelimit";
import { clientKey } from "@/lib/session";
import { getPolicy } from "@/lib/policy";
import { memoryRecall } from "@/lib/tools/memory";
import { validateMemoryContent } from "@/lib/memory-core";

export const dynamic = "force-dynamic";

type ConversationTurn = { role: "user" | "assistant"; content: string };

function parseHistory(value: unknown): ConversationTurn[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-8)
    .flatMap((item): ConversationTurn[] => {
      if (typeof item !== "object" || item === null) return [];
      const turn = item as Record<string, unknown>;
      if (
        (turn.role !== "user" && turn.role !== "assistant") ||
        typeof turn.content !== "string" ||
        turn.content.trim().length === 0
      ) {
        return [];
      }
      return [{ role: turn.role, content: turn.content.slice(0, 2_000) }];
    });
}

export async function POST(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const limited = commandLimiter.consume(clientKey(request.headers));
  if (!limited.ok) return tooManyRequests(limited.retryAfterMs);

  try {
    const body = (await request.json()) as {
      command?: string;
      useLlm?: boolean;
      history?: unknown;
    };
    const command = typeof body.command === "string" ? body.command : "";
    if (command.trim().length < 3) {
      return Response.json({ ok: false, error: "اكتب طلباً واضحاً (3 أحرف على الأقل)." }, { status: 400 });
    }
    if (command.length > MAX_COMMAND_LENGTH) {
      return Response.json(
        { ok: false, error: `الطلب طويل جداً (الحد ${MAX_COMMAND_LENGTH} حرف).` },
        { status: 413 },
      );
    }

    const useLlm = body.useLlm === true;

    if (isConversationalRequest(command)) {
      let reply: string;
      let source: "local" | "provider" = "local";

      if (useLlm) {
        const policy = await getPolicy();
        if (!policy.cloud_model.enabled) {
          return Response.json(
            { ok: false, error: "النموذج الخارجي معطّل في السياسة الأمنية." },
            { status: 403 },
          );
        }
        const provider = resolveProvider(policy.cloud_model.provider);
        if (!provider) {
          return Response.json(
            { ok: false, error: "لا يوجد مزوّد نموذج لغوي مهيأ." },
            { status: 503 },
          );
        }

        const history = parseHistory(body.history);
        await logEventStrict("CONVERSATION_MODEL_REQUESTED", {
          actor: "owner",
          severity: "notice",
          detail: {
            provider: provider.name,
            model: provider.model,
            commandLength: command.length,
            historyMessages: history.length,
            historyCharacters: history.reduce((total, turn) => total + turn.content.length, 0),
            toolsAvailable: false,
            workspaceDataIncluded: false,
          },
        });
        const recalled = await memoryRecall.run(
          { query: command, limit: 6 },
          { taskId: 0, taskTitle: "محادثة", command, previous: [], policy },
        );
        const rawItems = Array.isArray(recalled.data?.items)
          ? (recalled.data.items as Record<string, unknown>[])
          : [];
        const memoryContext = rawItems.filter((item) => {
          if (typeof item.content !== "string") return false;
          const combined = typeof item.rationale === "string" && item.rationale
            ? `${item.content}\\n${item.rationale}`
            : item.content;
          return validateMemoryContent(combined).ok;
        });
        await logEvent("CONVERSATION_MEMORY_CONTEXT_SELECTED", {
          actor: "system",
          severity: "info",
          detail: { provider: provider.name, items: memoryContext.length },
        });
        reply = await respondWithProvider(provider, command, history, memoryContext);
        source = "provider";
        await logEvent("CONVERSATION_REPLIED", {
          actor: "system",
          severity: "notice",
          detail: { source, provider: provider.name, replyLength: reply.length },
        });
      } else {
        reply = localConversationReply(command);
        await logEvent("CONVERSATION_REPLIED", {
          actor: "system",
          severity: "info",
          detail: { source, commandLength: command.length, toolsExecuted: false },
        });
      }

      return Response.json({ ok: true, kind: "conversation", reply, source });
    }

    const created = await createTask(command, { useLlm });
    const advanced = await runTask(created.task.id);
    return Response.json({ ok: true, kind: "task", task: advanced ?? created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطأ غير متوقع";
    await logEvent("COMMAND_FAILED", {
      severity: "warning",
      detail: { error: message.slice(0, 200) },
    });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
