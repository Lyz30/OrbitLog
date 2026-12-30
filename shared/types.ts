export const ORBITLOG_VERSION = "0.4.0";

export type ProviderId =
  | "antigravity"
  | "claude_code"
  | "codex"
  | "cursor"
  | "gemini"
  | "chatgpt"
  | "claude_web";

export type MessageRole = "user" | "assistant" | "system" | "tool";

export type ToolCategory =
  | "file_read"
  | "file_write"
  | "command"
  | "search"
  | "mcp"
  | "subagent"
  | "browser"
  | "other";

export interface UnifiedToolCall {
  id: string;
  sessionId: string;
  messageId: string;
  name: string;
  category: ToolCategory;
  mcpServer: string | null;
  argsPreview: string;
  status: "ok" | "error";
  timestamp: number;
}

export interface UnifiedMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: MessageRole;
  timestamp: number;
  model: string | null;
  content: string;
  thinking: string | null;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  status: "done" | "error";
  errorText: string | null;
  toolCalls: UnifiedToolCall[];
}

export interface UnifiedArtifact {
  id: string;
  sessionId: string;
  name: string;
  relativePath: string;
  sizeBytes: number;
  updatedAt: number;
  preview: string;
}

export interface UnifiedSession {
  id: string;
  externalId: string;
  provider: ProviderId;
  subSource: string;
  title: string;
  project: string | null;
  gitBranch: string | null;
  primaryModel: string | null;
  models: string[];
  startedAt: number;
  endedAt: number;
  durationMs: number;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  toolCallCount: number;
  errorCount: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  tokensEstimated: boolean;
  estimatedCostUsd: number;
  parentSessionId: string | null;
  nestingDepth: number;
  agentName: string | null;
  sourcePath: string | null;
  isDemo: boolean;
  starred?: boolean;
  tags?: string[];
  note?: string;
  metadata?: Record<string, unknown>;
}

export interface SessionAnnotation {
  sessionId: string;
  starred: boolean;
  tags: string[];
  note: string;
  updatedAt: number;
}

export interface ParsedSessionBundle {
  session: UnifiedSession;
  messages: UnifiedMessage[];
  artifacts: UnifiedArtifact[];
}

export interface SessionDetail {
  session: UnifiedSession;
  messages: UnifiedMessage[];
  artifacts: UnifiedArtifact[];
  childSessions: UnifiedSession[];
  parentSession: UnifiedSession | null;
  cacheSavedUsd: number;
}

export interface SearchHit {
  messageId: string;
  sessionId: string;
  sessionTitle: string;
  provider: ProviderId;
  model: string | null;
  role: MessageRole;
  timestamp: number;
  snippet: string;
}

export interface UsageLedgerEntry {
  id: string;
  source: "cc_switch_rollup" | "cc_switch_log";
  provider: ProviderId;
  sessionId: string | null;
  date: string; // YYYY-MM-DD (local)
  hour: number | null; // 0..23 or null for daily rollups
  model: string;
  requestCount: number;
  inputTokens: number; // inclusive total input (uncached + cacheRead)
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalTokens: number; // inputTokens + cacheWriteTokens + outputTokens
  costUsd: number;
  cacheSavedUsd: number;
  isDemo: boolean;
}

export interface ProviderBreakdown {
  provider: ProviderId;
  label: string;
  sessions: number;
  requests: number;
  messages: number;
  toolCalls: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface ModelBreakdown {
  model: string;
  provider: ProviderId;
  sessions: number;
  turns: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface DailyActivity {
  date: string; // YYYY-MM-DD (local)
  sessions: number;
  requests: number;
  messages: number;
  toolCalls: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface HourlyActivity {
  hour: number; // 0..23
  requests: number;
  messages: number;
  sessions: number;
  totalTokens: number;
}

export interface ToolStat {
  name: string;
  category: ToolCategory;
  mcpServer: string | null;
  count: number;
  errorCount: number;
}

export interface ProjectStat {
  project: string;
  sessions: number;
  messages: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface StatsOverview {
  mode: "local" | "demo";
  activeProvider: ProviderId | "all";
  dateRange: { start: string | null; end: string | null };
  totals: {
    sessions: number;
    requests: number;
    messages: number;
    userMessages: number;
    assistantMessages: number;
    toolCalls: number;
    errors: number;
    artifacts: number;
    activeDays: number;
    longestStreakDays: number;
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    totalTokens: number;
    cacheHitRate: number;
    estimatedCostUsd: number;
    cacheSavedUsd: number;
    totalDurationMs: number;
    subagentSessions: number;
    maxNestingDepth: number;
    thinkingMessages: number;
    ledgerSources: string[];
  };
  providers: ProviderBreakdown[];
  models: ModelBreakdown[];
  daily: DailyActivity[];
  hourly: HourlyActivity[];
  toolCategories: Array<{
    category: ToolCategory;
    label: string;
    count: number;
  }>;
  mcpServers: Array<{
    server: string;
    calls: number;
    tools: number;
  }>;
  topTools: ToolStat[];
  topProjects: ProjectStat[];
  channels: Array<{
    channel: string;
    label: string;
    sessions: number;
    messages: number;
    totalTokens: number;
  }>;
  antigravity: AntigravityStats;
}

export interface AntigravityStats {
  sessions: number;
  rootSessions: number;
  subagentSessions: number;
  maxNestingDepth: number;
  messages: number;
  toolCalls: number;
  errors: number;
  errorRate: number;
  artifacts: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitRate: number;
  estimatedCostUsd: number;
  cacheSavedUsd: number;
  avgMessagesPerSession: number;
  avgToolsPerSession: number;
  thinkingMessages: number;
  channels: Array<{
    channel: string;
    label: string;
    sessions: number;
    messages: number;
    totalTokens: number;
  }>;
  models: ModelBreakdown[];
  toolCategories: Array<{
    category: ToolCategory;
    label: string;
    count: number;
  }>;
  topTools: ToolStat[];
  mcpServers: Array<{
    server: string;
    calls: number;
    tools: number;
  }>;
  daily: DailyActivity[];
  hourly: HourlyActivity[];
}

export interface ScanSourceStatus {
  provider: ProviderId | "cc_switch";
  label: string;
  detectedPaths: string[];
  filesScanned: number;
  sessionsImported: number;
  sessionsSkipped: number;
  errors: string[];
}

export interface ScanSummary {
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  totalSessions: number;
  imported: number;
  skipped: number;
  sources: ScanSourceStatus[];
}

export interface ExportRequest {
  format: "html" | "markdown" | "json";
  sessionIds?: string[];
  provider?: ProviderId | "all";
  starredOnly?: boolean;
  title?: string;
  theme?: string;
  includeThinking?: boolean;
  includeToolCalls?: boolean;
}
