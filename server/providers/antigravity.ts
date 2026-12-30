import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ParsedSessionBundle,
  UnifiedArtifact,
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
} from "./utils.js";

export interface AntigravityRoot {
  dir: string;
  channel: "native" | "t3_acp" | "custom";
}

interface SummaryMeta {
  title: string;
  workspaceUri: string | null;
  parentConversationId: string | null;
  nestingDepth: number;
  agentName: string | null;
  lastModifiedTime: number | null;
}

export function discoverAntigravityRoots(customPaths: string[] = []): AntigravityRoot[] {
  const roots: AntigravityRoot[] = [];
  const seen = new Set<string>();
  const home = os.homedir();

  const add = (dir: string, channel: AntigravityRoot["channel"]) => {
    const resolved = path.resolve(dir);
    if (seen.has(resolved)) return;
    if (fs.existsSync(path.join(resolved, "brain"))) {
      seen.add(resolved);
      roots.push({ dir: resolved, channel });
    }
  };

  // 1. Official Antigravity directory (~/.gemini/antigravity)
  add(path.join(home, ".gemini", "antigravity"), "native");

  // 2. T3 Code Antigravity ACP provider directories
  const t3AgyBase = path.join(home, ".t3", "userdata", "providers", "antigravity");
  if (fs.existsSync(t3AgyBase)) {
    try {
      for (const entry of fs.readdirSync(t3AgyBase, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        add(path.join(t3AgyBase, entry.name, "antigravity-acp"), "t3_acp");
        add(path.join(t3AgyBase, entry.name), "t3_acp");
      }
    } catch {
      // ignore permission errors
    }
  }

  // 3. User-configured custom roots
  for (const cp of customPaths) {
    add(cp, "custom");
  }

  return roots;
}

function loadSummariesDb(rootDir: string): Map<string, SummaryMeta> {
  const map = new Map<string, SummaryMeta>();
  const dbPath = path.join(rootDir, "conversation_summaries.db");
  if (!fs.existsSync(dbPath)) return map;

  let db: Database.Database | null = null;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const rows = db
      .prepare(
        `SELECT conversation_id, title, workspace_uris, parent_conversation_id,
                nesting_depth, agent_name, last_modified_time
         FROM conversation_summaries`
      )
      .all() as Record<string, unknown>[];

    for (const r of rows) {
      const id = String(r.conversation_id ?? "");
      if (!id) continue;
      let workspaceUri: string | null = null;
      const rawWs = String(r.workspace_uris ?? "").trim();
      if (rawWs) {
        try {
          const parsed = JSON.parse(rawWs);
          if (Array.isArray(parsed) && parsed.length > 0) {
            workspaceUri = String(parsed[0]);
          } else if (typeof parsed === "string") {
            workspaceUri = parsed;
          }
        } catch {
          workspaceUri = rawWs.split(/[,\n]/)[0]?.trim() || null;
        }
      }
      map.set(id, {
        title: String(r.title ?? "").trim(),
        workspaceUri,
        parentConversationId: r.parent_conversation_id
          ? String(r.parent_conversation_id).trim() || null
          : null,
        nestingDepth: Number(r.nesting_depth ?? 0),
        agentName: r.agent_name ? String(r.agent_name).trim() || null : null,
        lastModifiedTime: r.last_modified_time
          ? parseTimestamp(r.last_modified_time, 0) || null
          : null,
      });
    }
  } catch {
    // Ignore locked/corrupt summary db; transcripts alone remain fully readable
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
  return map;
}

function collectBrainArtifacts(
  convDir: string,
  sessionId: string
): UnifiedArtifact[] {
  const artifacts: UnifiedArtifact[] = [];
  if (!fs.existsSync(convDir)) return artifacts;

  const ignoreDirs = new Set([
    ".system_generated",
    ".user_uploaded",
    "scratch",
    "node_modules",
  ]);

  function walk(dir: string, depth: number) {
    if (depth > 2) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!ignoreDirs.has(e.name)) {
          walk(path.join(dir, e.name), depth + 1);
        }
        continue;
      }
      if (!e.isFile()) continue;
      if (!/\.(md|txt|json|html|mmd)$/i.test(e.name)) continue;
      if (e.name.endsWith(".metadata.json") || e.name.endsWith(".resolved")) {
        continue;
      }
      const full = path.join(dir, e.name);
      try {
        const stat = fs.statSync(full);
        const raw = fs.readFileSync(full, "utf8");
        const rel = path.relative(convDir, full).replace(/\\/g, "/");
        artifacts.push({
          id: `${sessionId}:art:${rel}`,
          sessionId,
          name: e.name,
          relativePath: rel,
          sizeBytes: stat.size,
          updatedAt: Math.trunc(stat.mtimeMs),
          preview: raw.slice(0, 1200),
        });
      } catch {
        // skip unreadable file
      }
    }
  }

  walk(convDir, 0);
  return artifacts;
}

export function parseAntigravityTranscriptFile(
  transcriptPath: string,
  opts: {
    conversationId: string;
    channel: AntigravityRoot["channel"];
    summary?: SummaryMeta;
    brainConvDir?: string;
    fileMtimeMs?: number;
  }
): ParsedSessionBundle | null {
  const records = readJsonlLines(transcriptPath);
  if (records.length === 0) return null;

  const sessionId = `antigravity:${opts.conversationId}`;
  const messages: UnifiedMessage[] = [];
  let seq = 0;

  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec as Record<string, unknown>;
    const type = String(r.type ?? "").toUpperCase();
    const status =
      String(r.status ?? "DONE").toUpperCase() === "ERROR" ? "error" : "done";
    const ts = parseTimestamp(r.created_at, opts.fileMtimeMs ?? Date.now());
    const stepIdx = r.step_index ?? seq;
    const msgId = `${sessionId}:m:${stepIdx}:${seq}`;

    if (type === "USER_INPUT") {
      const rawContent = String(r.content ?? "");
      const cleaned = cleanUserPrompt(rawContent);
      if (!cleaned && !rawContent) continue;
      messages.push({
        id: msgId,
        sessionId,
        seq: seq++,
        role: "user",
        timestamp: ts,
        model: null,
        content: cleaned || rawContent,
        thinking: null,
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        status,
        errorText: r.error ? String(r.error) : null,
        toolCalls: [],
      });
      continue;
    }

    if (type === "PLANNER_RESPONSE" || type === "ASSISTANT_RESPONSE") {
      const model = r.model ? String(r.model) : null;
      const content = String(r.content ?? "");
      const thinking = r.thinking ? String(r.thinking) : null;
      const rawInput = Number(r.input_tokens ?? 0) || 0;
      const cacheReadTokens = Number(r.cache_read_tokens ?? 0) || 0;
      const cacheWriteTokens = Number(r.cache_write_tokens ?? 0) || 0;
      const outputTokens = Number(r.output_tokens ?? 0) || 0;
      const thinkingTokens = Number(r.thinking_tokens ?? 0) || 0;
      // Antigravity logs uncached input_tokens separately from cache_read_tokens;
      // normalize inputTokens to total input (uncached + cacheRead) for cross-provider parity.
      const inputTokens = rawInput + cacheReadTokens;

      const rawCalls = Array.isArray(r.tool_calls) ? r.tool_calls : [];
      const toolCalls: UnifiedToolCall[] = rawCalls.map((tc, idx) => {
        const callObj = (tc ?? {}) as Record<string, unknown>;
        const name = String(callObj.name ?? "unknown_tool");
        const { category, mcpServer } = classifyTool(name);
        return {
          id: `${msgId}:tc:${idx}`,
          sessionId,
          messageId: msgId,
          name,
          category,
          mcpServer,
          argsPreview: safeJsonPreview(callObj.args ?? callObj.arguments ?? ""),
          status: status === "error" ? "error" : "ok",
          timestamp: ts,
        };
      });

      messages.push({
        id: msgId,
        sessionId,
        seq: seq++,
        role: "assistant",
        timestamp: ts,
        model,
        content,
        thinking,
        inputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        outputTokens,
        thinkingTokens,
        status,
        errorText: r.error ? String(r.error) : null,
        toolCalls,
      });
      continue;
    }

    if (type === "GENERIC" || type === "TOOL_RESULT" || type === "SYSTEM_MESSAGE") {
      const errorText = r.error ? String(r.error) : null;
      const content = String(r.content ?? "");
      // Keep errors and meaningful tool/system records without flooding empty scaffolding
      if (status === "error" || (type !== "SYSTEM_MESSAGE" && content.trim().length > 0)) {
        messages.push({
          id: msgId,
          sessionId,
          seq: seq++,
          role: type === "SYSTEM_MESSAGE" ? "system" : "tool",
          timestamp: ts,
          model: null,
          content: content.slice(0, 6000),
          thinking: null,
          inputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          status,
          errorText,
          toolCalls: [],
        });
      }
    }
  }

  if (messages.length === 0) return null;

  const artifacts = opts.brainConvDir
    ? collectBrainArtifacts(opts.brainConvDir, sessionId)
    : [];

  return buildBundle({
    provider: "antigravity",
    externalId: opts.conversationId,
    subSource: opts.channel,
    title: opts.summary?.title || null,
    project: opts.summary?.workspaceUri || null,
    messages,
    artifacts,
    parentSessionId: opts.summary?.parentConversationId ?? null,
    nestingDepth: opts.summary?.nestingDepth ?? 0,
    agentName: opts.summary?.agentName ?? null,
    sourcePath: transcriptPath,
    fallbackTimestamp:
      opts.summary?.lastModifiedTime ?? opts.fileMtimeMs ?? Date.now(),
    metadata: {
      channel: opts.channel,
      workspaceUri: opts.summary?.workspaceUri ?? null,
    },
  });
}

export interface DiscoveredAntigravityFile {
  conversationId: string;
  transcriptPath: string;
  brainConvDir: string;
  channel: AntigravityRoot["channel"];
  summary?: SummaryMeta;
  mtimeMs: number;
  sizeBytes: number;
}

export function listAntigravityFiles(
  customPaths: string[] = []
): { roots: string[]; files: DiscoveredAntigravityFile[] } {
  const discoveredRoots = discoverAntigravityRoots(customPaths);
  const files: DiscoveredAntigravityFile[] = [];

  for (const root of discoveredRoots) {
    const summaries = loadSummariesDb(root.dir);
    const brainDir = path.join(root.dir, "brain");
    let convDirs: fs.Dirent[];
    try {
      convDirs = fs.readdirSync(brainDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const d of convDirs) {
      if (!d.isDirectory()) continue;
      const convDir = path.join(brainDir, d.name);
      const compactPath = path.join(
        convDir,
        ".system_generated",
        "logs",
        "transcript.jsonl"
      );
      const fullPath = path.join(
        convDir,
        ".system_generated",
        "logs",
        "transcript_full.jsonl"
      );
      const target = fs.existsSync(compactPath)
        ? compactPath
        : fs.existsSync(fullPath)
          ? fullPath
          : null;
      if (!target) continue;
      try {
        const stat = fs.statSync(target);
        files.push({
          conversationId: d.name,
          transcriptPath: target,
          brainConvDir: convDir,
          channel: root.channel,
          summary: summaries.get(d.name),
          mtimeMs: stat.mtimeMs,
          sizeBytes: stat.size,
        });
      } catch {
        // skip
      }
    }
  }

  return {
    roots: discoveredRoots.map((r) => r.dir),
    files,
  };
}
