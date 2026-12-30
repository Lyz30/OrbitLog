import fs from "node:fs";
import path from "node:path";
import type {
  ParsedSessionBundle,
  ProviderId,
  UnifiedArtifact,
  UnifiedMessage,
  UnifiedSession,
} from "../../shared/types.js";
import {
  estimateCostUsd,
  estimateTextTokens,
} from "../analytics/pricing.js";

export function parseTimestamp(value: unknown, fallback = Date.now()): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    // Handle Unix seconds vs milliseconds
    return value > 1e12 ? Math.trunc(value) : Math.trunc(value * 1000);
  }
  if (typeof value === "string" && value.trim()) {
    const asNum = Number(value);
    if (!Number.isNaN(asNum) && asNum > 1e8) {
      return asNum > 1e12 ? Math.trunc(asNum) : Math.trunc(asNum * 1000);
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

export function cleanUserPrompt(raw: string): string {
  if (!raw) return "";
  let s = raw;
  // Prefer lowercase inner <user_request>...</user_request> (case-sensitive)
  const lowerInner = s.match(/<user_request>([\s\S]*?)<\/user_request>/);
  if (lowerInner) {
    s = lowerInner[1];
  } else {
    const upperInner = s.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
    if (upperInner) {
      s = upperInner[1];
    }
  }
  s = s
    .replace(/<t3_code_instructions>[\s\S]*?<\/t3_code_instructions>/gi, "")
    .replace(/<runtime_info>[\s\S]*?<\/runtime_info>/gi, "")
    .replace(/<\/?user_request>/gi, "")
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "")
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, "")
    .replace(
      /Use `t3_feedback` only when the user asks you to send T3 feedback\./gi,
      ""
    );
  return s.trim();
}

export function deriveTitle(
  explicitTitle: string | null | undefined,
  messages: UnifiedMessage[],
  fallbackId: string
): string {
  if (explicitTitle && explicitTitle.trim()) {
    return truncateOneLine(explicitTitle.trim(), 96);
  }
  const firstUser = messages.find(
    (m) => m.role === "user" && m.content.trim().length > 0
  );
  if (firstUser) {
    return truncateOneLine(firstUser.content, 84);
  }
  const firstAny = messages.find((m) => m.content.trim().length > 0);
  if (firstAny) {
    return truncateOneLine(firstAny.content, 84);
  }
  return `Session ${fallbackId.slice(0, 8)}`;
}

export function truncateOneLine(text: string, maxLen = 84): string {
  const single = text.replace(/\s+/g, " ").trim();
  if (single.length <= maxLen) return single;
  return single.slice(0, maxLen - 1) + "…";
}

export function normalizeProjectName(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  let p = raw.trim();
  // Strip file:// URI prefix
  p = p.replace(/^file:\/\/\/?/i, "");
  try {
    p = decodeURIComponent(p);
  } catch {
    // ignore malformed percent encoding
  }
  // Normalize Windows drive like /C:/... -> C:/...
  p = p.replace(/^\/([a-zA-Z]:[\\/])/, "$1");
  const base = path.basename(p.replace(/[\\/]+$/, ""));
  return base || p;
}

export function safeJsonPreview(obj: unknown, maxLen = 360): string {
  if (obj === null || obj === undefined) return "";
  if (typeof obj === "string") return obj.slice(0, maxLen);
  try {
    return JSON.stringify(obj).slice(0, maxLen);
  } catch {
    return String(obj).slice(0, maxLen);
  }
}

export function readJsonlLines(filePath: string): unknown[] {
  const raw = fs.readFileSync(filePath, "utf8");
  const out: unknown[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // tolerate trailing partial line in active logs
    }
  }
  return out;
}

export function walkFiles(
  rootDir: string,
  predicate: (fileName: string, fullPath: string) => boolean,
  maxDepth = 6
): string[] {
  const results: string[] = [];
  if (!fs.existsSync(rootDir)) return results;

  function recurse(dir: string, depth: number) {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        if (predicate(entry.name, full)) results.push(full);
      } else if (entry.isDirectory()) {
        if (
          entry.name === "node_modules" ||
          entry.name === ".git" ||
          entry.name === "cache"
        ) {
          continue;
        }
        recurse(full, depth + 1);
      }
    }
  }

  recurse(rootDir, 0);
  return results;
}

export function buildBundle(params: {
  provider: ProviderId;
  externalId: string;
  subSource: string;
  title?: string | null;
  project?: string | null;
  gitBranch?: string | null;
  messages: UnifiedMessage[];
  artifacts?: UnifiedArtifact[];
  parentSessionId?: string | null;
  nestingDepth?: number;
  agentName?: string | null;
  sourcePath?: string | null;
  isDemo?: boolean;
  fallbackTimestamp?: number;
  explicitDurationMs?: number;
  explicitTotals?: {
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    thinkingTokens: number;
  };
  metadata?: Record<string, unknown>;
}): ParsedSessionBundle {
  const sessionId = `${params.provider}:${params.externalId}`;
  const seenMsgIds = new Set<string>();
  const seenTcIds = new Set<string>();
  const messages = params.messages.map((m, idx) => {
    let mid = m.id || `${sessionId}:m:${idx}`;
    if (seenMsgIds.has(mid)) {
      mid = `${mid}_${idx}`;
    }
    seenMsgIds.add(mid);
    return {
      ...m,
      id: mid,
      sessionId,
      seq: idx,
      toolCalls: m.toolCalls.map((tc, tcIdx) => {
        let tcId = tc.id || `${mid}:tc:${tcIdx}`;
        if (seenTcIds.has(tcId)) {
          tcId = `${tcId}_${idx}_${tcIdx}`;
        }
        seenTcIds.add(tcId);
        return {
          ...tc,
          id: tcId,
          sessionId,
          messageId: mid,
        };
      }),
    };
  });

  const timestamps = messages
    .map((m) => m.timestamp)
    .filter((t) => Number.isFinite(t) && t > 0);
  const fallbackTs = params.fallbackTimestamp ?? Date.now();
  const startedAt = timestamps.length ? Math.min(...timestamps) : fallbackTs;
  const endedAt = timestamps.length ? Math.max(...timestamps) : fallbackTs;
  const durationMs =
    params.explicitDurationMs && params.explicitDurationMs > 0
      ? params.explicitDurationMs
      : Math.max(0, endedAt - startedAt);

  const modelCounts = new Map<string, number>();
  let userMessageCount = 0;
  let assistantMessageCount = 0;
  let toolCallCount = 0;
  let errorCount = 0;

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let costAcc = 0;

  for (const m of messages) {
    if (m.role === "user") userMessageCount++;
    if (m.role === "assistant") assistantMessageCount++;
    if (m.status === "error") errorCount++;
    toolCallCount += m.toolCalls.length;
    for (const tc of m.toolCalls) {
      if (tc.status === "error") errorCount++;
    }
    if (m.model) {
      modelCounts.set(m.model, (modelCounts.get(m.model) ?? 0) + 1);
    }
    inputTokens += m.inputTokens;
    cacheReadTokens += m.cacheReadTokens;
    cacheWriteTokens += m.cacheWriteTokens;
    outputTokens += m.outputTokens;
    thinkingTokens += m.thinkingTokens;
    if (m.inputTokens > 0 || m.outputTokens > 0) {
      costAcc += estimateCostUsd(m.model, {
        inputTokens: m.inputTokens,
        cacheReadTokens: m.cacheReadTokens,
        cacheWriteTokens: m.cacheWriteTokens,
        outputTokens: m.outputTokens,
      });
    }
  }

  const models = [...modelCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([model]) => model);
  const primaryModel = models[0] ?? null;

  if (params.explicitTotals) {
    inputTokens = Math.max(inputTokens, params.explicitTotals.inputTokens);
    cacheReadTokens = Math.max(
      cacheReadTokens,
      params.explicitTotals.cacheReadTokens
    );
    cacheWriteTokens = Math.max(
      cacheWriteTokens,
      params.explicitTotals.cacheWriteTokens
    );
    outputTokens = Math.max(outputTokens, params.explicitTotals.outputTokens);
    thinkingTokens = Math.max(
      thinkingTokens,
      params.explicitTotals.thinkingTokens
    );
    costAcc = estimateCostUsd(primaryModel, {
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
    });
  }

  let tokensEstimated = false;
  if (inputTokens === 0 && outputTokens === 0 && messages.length > 0) {
    tokensEstimated = true;
    for (const m of messages) {
      const est = estimateTextTokens(m.content) + estimateTextTokens(m.thinking);
      if (m.role === "assistant") {
        outputTokens += est;
      } else {
        inputTokens += est;
      }
    }
    costAcc = estimateCostUsd(primaryModel, {
      inputTokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens,
    });
  }

  const totalTokens = inputTokens + outputTokens + cacheWriteTokens;

  const session: UnifiedSession = {
    id: sessionId,
    externalId: params.externalId,
    provider: params.provider,
    subSource: params.subSource,
    title: deriveTitle(params.title, messages, params.externalId),
    project: normalizeProjectName(params.project),
    gitBranch: params.gitBranch ?? null,
    primaryModel,
    models,
    startedAt,
    endedAt,
    durationMs,
    messageCount: messages.length,
    userMessageCount,
    assistantMessageCount,
    toolCallCount,
    errorCount,
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
    tokensEstimated,
    estimatedCostUsd: Math.round(costAcc * 10000) / 10000,
    parentSessionId: params.parentSessionId ?? null,
    nestingDepth: params.nestingDepth ?? 0,
    agentName: params.agentName ?? null,
    sourcePath: params.sourcePath ?? null,
    isDemo: Boolean(params.isDemo),
    metadata: params.metadata,
  };

  return {
    session,
    messages,
    artifacts: (params.artifacts ?? []).map((a) => ({ ...a, sessionId })),
  };
}
