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

export function listClaudeCodeFiles(customPaths: string[] = []): {
  roots: string[];
  files: string[];
} {
  const candidates = [
    path.join(os.homedir(), ".claude", "projects"),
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
    const found = walkFiles(resolved, (name) => name.endsWith(".jsonl"), 5);
    files.push(...found);
  }

  return { roots, files };
}

export function parseClaudeCodeFile(
  filePath: string,
  fileMtimeMs?: number
): ParsedSessionBundle | null {
  const records = readJsonlLines(filePath);
  if (records.length === 0) return null;

  let externalId = path.basename(filePath, ".jsonl");
  for (const rec of records) {
    if (rec && typeof rec === "object") {
      const sid = (rec as Record<string, unknown>).sessionId;
      if (typeof sid === "string" && sid.trim()) {
        externalId = sid.trim();
        break;
      }
    }
  }
  let customTitle: string | null = null;
  let agentName: string | null = null;
  let cwd: string | null = null;
  let gitBranch: string | null = null;

  const sessionId = `claude_code:${externalId}`;
  const messages: UnifiedMessage[] = [];
  // Claude Code streams multiple JSONL rows per assistant message.id; merge them to prevent duplicate token counts
  const assistantByMsgId = new Map<string, UnifiedMessage>();
  let seq = 0;

  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec as Record<string, unknown>;
    const type = String(r.type ?? "");

    if (typeof r.sessionId === "string" && r.sessionId) {
      externalId = r.sessionId;
    }
    if (typeof r.cwd === "string" && r.cwd && !cwd) {
      cwd = r.cwd;
    }
    if (typeof r.gitBranch === "string" && r.gitBranch && !gitBranch) {
      gitBranch = r.gitBranch;
    }
    if (type === "custom-title" && typeof r.customTitle === "string") {
      customTitle = r.customTitle;
      continue;
    }
    if (type === "agent-name" && typeof r.agentName === "string") {
      agentName = r.agentName;
      continue;
    }

    const ts = parseTimestamp(r.timestamp, fileMtimeMs ?? Date.now());

    if (type === "user") {
      const msg = (r.message ?? {}) as Record<string, unknown>;
      const contentRaw = msg.content;
      const textParts: string[] = [];
      let isOnlyToolResult = false;
      let hasError = false;

      if (typeof contentRaw === "string") {
        textParts.push(contentRaw);
      } else if (Array.isArray(contentRaw)) {
        let nonToolCount = 0;
        let toolResCount = 0;
        for (const block of contentRaw) {
          if (!block || typeof block !== "object") continue;
          const b = block as Record<string, unknown>;
          if (b.type === "text" && typeof b.text === "string") {
            textParts.push(b.text);
            nonToolCount++;
          } else if (b.type === "tool_result") {
            toolResCount++;
            if (b.is_error === true) hasError = true;
          }
        }
        isOnlyToolResult = toolResCount > 0 && nonToolCount === 0;
      }

      if (isOnlyToolResult) {
        if (hasError) {
          messages.push({
            id: `${sessionId}:m:${seq}`,
            sessionId,
            seq: seq++,
            role: "tool",
            timestamp: ts,
            model: null,
            content: "[Tool returned an error]",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "error",
            errorText: "tool_result is_error=true",
            toolCalls: [],
          });
        }
        continue;
      }

      const cleaned = cleanUserPrompt(textParts.join("\n"));
      if (!cleaned) continue;

      messages.push({
        id: `${sessionId}:m:${String(r.uuid ?? seq)}`,
        sessionId,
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
      continue;
    }

    if (type === "assistant") {
      const msg = (r.message ?? {}) as Record<string, unknown>;
      const apiMsgId = String(msg.id ?? r.uuid ?? `a_${seq}`);
      const model = msg.model ? String(msg.model) : null;
      const usage = (msg.usage ?? {}) as Record<string, unknown>;
      const outDetails = (usage.output_tokens_details ?? {}) as Record<
        string,
        unknown
      >;

      const rawInTok = Number(usage.input_tokens ?? 0) || 0;
      const cacheRead = Number(usage.cache_read_input_tokens ?? 0) || 0;
      const cacheWrite = Number(usage.cache_creation_input_tokens ?? 0) || 0;
      const outTok = Number(usage.output_tokens ?? 0) || 0;
      const thinkTok = Number(outDetails.thinking_tokens ?? 0) || 0;
      // Anthropic API reports uncached input_tokens separately from cache_read_input_tokens;
      // normalize to inclusive total input tokens.
      const inTok = rawInTok + cacheRead;

      const textParts: string[] = [];
      const thinkingParts: string[] = [];
      const newCalls: UnifiedToolCall[] = [];

      if (typeof msg.content === "string") {
        textParts.push(msg.content);
      } else if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (!block || typeof block !== "object") continue;
          const b = block as Record<string, unknown>;
          if (b.type === "text" && typeof b.text === "string") {
            textParts.push(b.text);
          } else if (b.type === "thinking" && typeof b.thinking === "string") {
            thinkingParts.push(b.thinking);
          } else if (b.type === "tool_use") {
            const name = String(b.name ?? "tool_use");
            const { category, mcpServer } = classifyTool(name);
            newCalls.push({
              id: `${sessionId}:tc:${String(b.id ?? `${apiMsgId}_${newCalls.length}`)}`,
              sessionId,
              messageId: `${sessionId}:m:${apiMsgId}`,
              name,
              category,
              mcpServer,
              argsPreview: safeJsonPreview(b.input),
              status: "ok",
              timestamp: ts,
            });
          }
        }
      }

      const existing = assistantByMsgId.get(apiMsgId);
      if (existing) {
        if (textParts.length) {
          existing.content = [existing.content, ...textParts]
            .filter(Boolean)
            .join("\n");
        }
        if (thinkingParts.length) {
          existing.thinking = [existing.thinking, ...thinkingParts]
            .filter(Boolean)
            .join("\n");
        }
        const existingCallIds = new Set(existing.toolCalls.map((c) => c.id));
        for (const c of newCalls) {
          if (!existingCallIds.has(c.id)) {
            existing.toolCalls.push(c);
          }
        }
        existing.inputTokens = Math.max(existing.inputTokens, inTok);
        existing.cacheReadTokens = Math.max(existing.cacheReadTokens, cacheRead);
        existing.cacheWriteTokens = Math.max(
          existing.cacheWriteTokens,
          cacheWrite
        );
        existing.outputTokens = Math.max(existing.outputTokens, outTok);
        existing.thinkingTokens = Math.max(existing.thinkingTokens, thinkTok);
        if (!existing.model && model) existing.model = model;
      } else {
        const entry: UnifiedMessage = {
          id: `${sessionId}:m:${apiMsgId}`,
          sessionId,
          seq: seq++,
          role: "assistant",
          timestamp: ts,
          model,
          content: textParts.join("\n"),
          thinking: thinkingParts.length ? thinkingParts.join("\n") : null,
          inputTokens: inTok,
          cacheReadTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          outputTokens: outTok,
          thinkingTokens: thinkTok,
          status: "done",
          errorText: null,
          toolCalls: newCalls,
        };
        assistantByMsgId.set(apiMsgId, entry);
        messages.push(entry);
      }
    }
  }

  if (messages.length === 0) return null;

  return buildBundle({
    provider: "claude_code",
    externalId,
    subSource: "local_jsonl",
    title: customTitle,
    project: cwd,
    gitBranch,
    agentName,
    messages,
    sourcePath: filePath,
    fallbackTimestamp: fileMtimeMs ?? Date.now(),
  });
}
