import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ParsedSessionBundle,
  UnifiedMessage,
  UnifiedToolCall,
} from "../../shared/types.js";
import { classifyTool } from "../analytics/pricing.js";
import {
  buildBundle,
  cleanUserPrompt,
  parseTimestamp,
  readJsonlLines,
  safeJsonPreview,
  walkFiles,
} from "./utils.js";

export function listCodexFiles(customPaths: string[] = []): {
  roots: string[];
  files: string[];
} {
  const candidates = [
    path.join(os.homedir(), ".codex", "sessions"),
    path.join(os.homedir(), ".codex", "archived_sessions"),
    ...customPaths,
  ];
  const roots: string[] = [];
  const files: string[] = [];
  const seen = new Set<string>();

  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    if (seen.has(resolved) || !fs.existsSync(resolved)) continue;
    seen.add(resolved);
    roots.push(resolved);
    const found = walkFiles(resolved, (name) => name.endsWith(".jsonl"), 6);
    files.push(...found);
  }

  return { roots, files };
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const item of content) {
    if (typeof item === "string") {
      parts.push(item);
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      if (typeof obj.text === "string") parts.push(obj.text);
      else if (typeof obj.input_text === "string") parts.push(obj.input_text);
      else if (typeof obj.output_text === "string") parts.push(obj.output_text);
    }
  }
  return parts.join("\n").trim();
}

export function parseCodexFile(
  filePath: string,
  fileMtimeMs?: number
): ParsedSessionBundle | null {
  const records = readJsonlLines(filePath);
  if (records.length === 0) return null;

  const fileKey = path.basename(filePath, ".jsonl");
  const externalId = fileKey;
  let metaSessionId: string | null = null;
  let cwd: string | null = null;
  let currentModel: string | null = null;
  let cliVersion: string | null = null;
  let totalDurationMs = 0;

  // Track highest cumulative token totals reported by Codex & exact API request count
  let maxInput = 0;
  let maxCacheRead = 0;
  let maxCacheWrite = 0;
  let maxOutput = 0;
  let maxReasoning = 0;
  let tokenUsageRecords = 0;
  let tokenCountEvents = 0;
  let prevTotalSig = "";

  const messages: UnifiedMessage[] = [];
  const pendingToolCalls: UnifiedToolCall[] = [];
  let seq = 0;

  const getSessionId = () => `codex:${externalId}`;

  const flushPendingCallsAsAssistant = (ts: number) => {
    if (pendingToolCalls.length === 0) return;
    const sid = getSessionId();
    const mid = `${sid}:m:tc_${seq}`;
    const calls = pendingToolCalls.splice(0, pendingToolCalls.length).map((c) => ({
      ...c,
      sessionId: sid,
      messageId: mid,
    }));
    messages.push({
      id: mid,
      sessionId: sid,
      seq: seq++,
      role: "assistant",
      timestamp: ts,
      model: currentModel,
      content: "",
      thinking: null,
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      status: "done",
      errorText: null,
      toolCalls: calls,
    });
  };

  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec as Record<string, unknown>;
    const type = String(r.type ?? "");
    const payload = (r.payload ?? {}) as Record<string, unknown>;
    const ts = parseTimestamp(r.timestamp, fileMtimeMs ?? Date.now());

    if (type === "session_meta") {
      if (typeof payload.session_id === "string" && payload.session_id) {
        metaSessionId = payload.session_id;
      } else if (typeof payload.id === "string" && payload.id) {
        metaSessionId = payload.id;
      }
      if (typeof payload.cwd === "string" && payload.cwd) cwd = payload.cwd;
      if (typeof payload.cli_version === "string") cliVersion = payload.cli_version;
      const baseInstr = payload.base_instructions as
        | { provenance?: { model?: string } }
        | undefined;
      if (baseInstr?.provenance?.model) {
        currentModel = baseInstr.provenance.model;
      }
      continue;
    }

    if (type === "turn_context") {
      if (typeof payload.model === "string" && payload.model) {
        currentModel = payload.model;
      }
      if (typeof payload.cwd === "string" && payload.cwd && !cwd) {
        cwd = payload.cwd;
      }
      continue;
    }

    if (type === "token_usage_record") {
      tokenUsageRecords++;
      if (typeof payload.model === "string" && payload.model) {
        currentModel = payload.model;
      }
      const total = (payload.thread_token_usage ??
        payload.turn_token_usage ??
        payload.usage ??
        {}) as Record<string, unknown>;
      maxInput = Math.max(maxInput, Number(total.input_tokens ?? 0) || 0);
      maxCacheRead = Math.max(
        maxCacheRead,
        Number(total.cached_input_tokens ?? 0) || 0
      );
      maxCacheWrite = Math.max(
        maxCacheWrite,
        Number(total.cache_write_input_tokens ?? 0) || 0
      );
      maxOutput = Math.max(maxOutput, Number(total.output_tokens ?? 0) || 0);
      maxReasoning = Math.max(
        maxReasoning,
        Number(total.reasoning_output_tokens ?? 0) || 0
      );
      continue;
    }

    if (type === "response_item") {
      const pType = String(payload.type ?? "");
      if (pType === "message") {
        const role = String(payload.role ?? "");
        if (role === "developer" || role === "system") continue;
        const text = extractTextFromContent(payload.content);
        if (!text) continue;
        if (role === "user") {
          flushPendingCallsAsAssistant(ts);
          const cleaned = cleanUserPrompt(text);
          if (!cleaned) continue;
          messages.push({
            id: `${getSessionId()}:m:${seq}`,
            sessionId: getSessionId(),
            seq: seq++,
            role: "user",
            timestamp: ts,
            model: null,
            content: cleaned,
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          });
        } else if (role === "assistant") {
          const sid = getSessionId();
          const mid = `${sid}:m:${seq}`;
          const calls = pendingToolCalls
            .splice(0, pendingToolCalls.length)
            .map((c) => ({ ...c, sessionId: sid, messageId: mid }));
          messages.push({
            id: mid,
            sessionId: sid,
            seq: seq++,
            role: "assistant",
            timestamp: ts,
            model: currentModel,
            content: text,
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: calls,
          });
        }
      } else if (pType === "function_call" || pType === "custom_tool_call") {
        const name = String(payload.name ?? pType);
        const { category, mcpServer } = classifyTool(name);
        pendingToolCalls.push({
          id: `${getSessionId()}:tc:${String(payload.call_id ?? payload.id ?? seq)}_${pendingToolCalls.length}`,
          sessionId: getSessionId(),
          messageId: "",
          name,
          category,
          mcpServer,
          argsPreview: safeJsonPreview(payload.arguments ?? payload.input ?? ""),
          status: payload.status === "failed" ? "error" : "ok",
          timestamp: ts,
        });
      }
      continue;
    }

    if (type === "event_msg") {
      const pType = String(payload.type ?? "");
      if (pType === "token_count") {
        const info = (payload.info ?? {}) as Record<string, unknown>;
        const total = (info.total_token_usage ?? {}) as Record<string, unknown>;
        const sig = `${total.input_tokens ?? 0}:${total.output_tokens ?? 0}`;
        if (sig !== "0:0" && sig !== prevTotalSig) {
          tokenCountEvents++;
          prevTotalSig = sig;
        }
        maxInput = Math.max(maxInput, Number(total.input_tokens ?? 0) || 0);
        maxCacheRead = Math.max(
          maxCacheRead,
          Number(total.cached_input_tokens ?? 0) || 0
        );
        maxCacheWrite = Math.max(
          maxCacheWrite,
          Number(total.cache_write_input_tokens ?? 0) || 0
        );
        maxOutput = Math.max(maxOutput, Number(total.output_tokens ?? 0) || 0);
        maxReasoning = Math.max(
          maxReasoning,
          Number(total.reasoning_output_tokens ?? 0) || 0
        );
      } else if (pType === "item_completed") {
        const item = (payload.item ?? {}) as Record<string, unknown>;
        if (item.type === "UserMessage") {
          const text = cleanUserPrompt(extractTextFromContent(item.content));
          const last = messages[messages.length - 1];
          if (text && !(last?.role === "user" && last.content === text)) {
            flushPendingCallsAsAssistant(ts);
            messages.push({
              id: `${getSessionId()}:m:${seq}`,
              sessionId: getSessionId(),
              seq: seq++,
              role: "user",
              timestamp: ts,
              model: null,
              content: text,
              thinking: null,
              inputTokens: 0,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
              outputTokens: 0,
              thinkingTokens: 0,
              status: "done",
              errorText: null,
              toolCalls: [],
            });
          }
        }
      } else if (pType === "task_complete") {
        const dur = Number(payload.duration_ms ?? 0) || 0;
        totalDurationMs += dur;
        const lastMsg = String(payload.last_agent_message ?? "").trim();
        const prev = messages[messages.length - 1];
        if (
          lastMsg &&
          !(prev?.role === "assistant" && prev.content === lastMsg)
        ) {
          const sid = getSessionId();
          const mid = `${sid}:m:${seq}`;
          const calls = pendingToolCalls
            .splice(0, pendingToolCalls.length)
            .map((c) => ({ ...c, sessionId: sid, messageId: mid }));
          messages.push({
            id: mid,
            sessionId: sid,
            seq: seq++,
            role: "assistant",
            timestamp: ts,
            model: currentModel,
            content: lastMsg,
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: calls,
          });
        }
      }
    }
  }

  flushPendingCallsAsAssistant(fileMtimeMs ?? Date.now());
  if (messages.length === 0) return null;

  const hasExplicitTotals = maxInput > 0 || maxOutput > 0;

  return buildBundle({
    provider: "codex",
    externalId,
    subSource: "local_jsonl",
    project: cwd,
    messages,
    sourcePath: filePath,
    fallbackTimestamp: fileMtimeMs ?? Date.now(),
    explicitDurationMs: totalDurationMs > 0 ? totalDurationMs : undefined,
    explicitTotals: hasExplicitTotals
      ? {
          inputTokens: maxInput,
          cacheReadTokens: maxCacheRead,
          cacheWriteTokens: maxCacheWrite,
          outputTokens: maxOutput,
          thinkingTokens: maxReasoning,
        }
      : undefined,
    metadata: {
      cliVersion,
      metaSessionId,
      requestCount:
        tokenUsageRecords > 0
          ? tokenUsageRecords
          : tokenCountEvents > 0
            ? tokenCountEvents
            : undefined,
    },
  });
}
