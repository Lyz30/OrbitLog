import type {
  AntigravityStats,
  DailyActivity,
  HourlyActivity,
  ModelBreakdown,
  ProjectStat,
  ProviderBreakdown,
  ProviderId,
  StatsOverview,
  ToolCategory,
  ToolStat,
} from "../../shared/types.js";
import type { OrbitStore } from "../db/store.js";
import {
  estimateCacheSavedUsd,
  estimateCostUsd,
  PROVIDER_LABELS,
  TOOL_CATEGORY_LABELS,
} from "./pricing.js";

function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function calcLongestStreak(sortedDates: string[]): number {
  if (sortedDates.length === 0) return 0;
  let longest = 1;
  let current = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = Date.parse(sortedDates[i - 1] + "T00:00:00Z");
    const curr = Date.parse(sortedDates[i] + "T00:00:00Z");
    const diffDays = Math.round((curr - prev) / 86_400_000);
    if (diffDays === 1) {
      current++;
      if (current > longest) longest = current;
    } else if (diffDays > 1) {
      current = 1;
    }
  }
  return longest;
}

export function computeStatsOverview(
  store: OrbitStore,
  opts: {
    mode: "local" | "demo";
    startDate?: string;
    endDate?: string;
  }
): StatsOverview {
  const isDemo = opts.mode === "demo" ? 1 : 0;
  const conditions: string[] = ["is_demo = ?"];
  const params: unknown[] = [isDemo];

  if (opts.startDate) {
    const ts = Date.parse(opts.startDate);
    if (!Number.isNaN(ts)) {
      conditions.push("ended_at >= ?");
      params.push(ts);
    }
  }
  if (opts.endDate) {
    const ts = Date.parse(opts.endDate);
    if (!Number.isNaN(ts)) {
      conditions.push("started_at <= ?");
      params.push(ts + 86_400_000);
    }
  }

  const where = conditions.join(" AND ");
  const sessions = store.db
    .prepare(`SELECT * FROM sessions WHERE ${where} ORDER BY started_at ASC`)
    .all(...params) as Record<string, unknown>[];

  const sessionIds = sessions.map((s) => String(s.id));
  const sessionSet = new Set(sessionIds);

  // Totals
  let messages = 0;
  let userMessages = 0;
  let assistantMessages = 0;
  let toolCalls = 0;
  let errors = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let cacheSavedUsd = 0;
  let totalDurationMs = 0;

  const providerMap = new Map<ProviderId, ProviderBreakdown>();
  const dailyMap = new Map<string, DailyActivity>();
  const hourlyMap = new Map<number, HourlyActivity>();
  for (let h = 0; h < 24; h++) {
    hourlyMap.set(h, { hour: h, messages: 0, sessions: 0, totalTokens: 0 });
  }
  const projectMap = new Map<string, ProjectStat>();

  // Antigravity specific accumulators
  const agySessionIds = new Set<string>();
  let agyRoot = 0;
  let agySub = 0;
  let agyMaxDepth = 0;
  let agyMessages = 0;
  let agyToolCalls = 0;
  let agyErrors = 0;
  let agyInput = 0;
  let agyCacheRead = 0;
  let agyOutput = 0;
  let agyTotalTokens = 0;
  let agyCost = 0;
  let agyCacheSaved = 0;
  const agyChannelMap = new Map<
    string,
    { channel: string; label: string; sessions: number; messages: number; totalTokens: number }
  >();
  const agyDailyMap = new Map<string, DailyActivity>();
  const agyHourlyMap = new Map<number, HourlyActivity>();
  for (let h = 0; h < 24; h++) {
    agyHourlyMap.set(h, { hour: h, messages: 0, sessions: 0, totalTokens: 0 });
  }

  for (const s of sessions) {
    const sid = String(s.id);
    const provider = String(s.provider) as ProviderId;
    const mCount = Number(s.message_count ?? 0);
    const uCount = Number(s.user_message_count ?? 0);
    const aCount = Number(s.assistant_message_count ?? 0);
    const tcCount = Number(s.tool_call_count ?? 0);
    const errCount = Number(s.error_count ?? 0);
    const inTok = Number(s.input_tokens ?? 0);
    const crTok = Number(s.cache_read_tokens ?? 0);
    const cwTok = Number(s.cache_write_tokens ?? 0);
    const outTok = Number(s.output_tokens ?? 0);
    const thTok = Number(s.thinking_tokens ?? 0);
    const totTok = Number(s.total_tokens ?? 0);
    const cost = Number(s.estimated_cost_usd ?? 0);
    const saved = estimateCacheSavedUsd(
      s.primary_model ? String(s.primary_model) : null,
      crTok
    );
    const dur = Number(s.duration_ms ?? 0);
    const startedAt = Number(s.started_at ?? 0);

    messages += mCount;
    userMessages += uCount;
    assistantMessages += aCount;
    toolCalls += tcCount;
    errors += errCount;
    inputTokens += inTok;
    cacheReadTokens += crTok;
    cacheWriteTokens += cwTok;
    outputTokens += outTok;
    thinkingTokens += thTok;
    totalTokens += totTok;
    estimatedCostUsd += cost;
    cacheSavedUsd += saved;
    totalDurationMs += dur;

    const pEntry = providerMap.get(provider) ?? {
      provider,
      label: PROVIDER_LABELS[provider] ?? provider,
      sessions: 0,
      messages: 0,
      toolCalls: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    pEntry.sessions += 1;
    pEntry.messages += mCount;
    pEntry.toolCalls += tcCount;
    pEntry.inputTokens += inTok;
    pEntry.cacheReadTokens += crTok;
    pEntry.outputTokens += outTok;
    pEntry.totalTokens += totTok;
    pEntry.estimatedCostUsd += cost;
    providerMap.set(provider, pEntry);

    if (startedAt > 0) {
      const dateKey = toLocalDateKey(startedAt);
      const dEntry = dailyMap.get(dateKey) ?? {
        date: dateKey,
        sessions: 0,
        messages: 0,
        toolCalls: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      };
      dEntry.sessions += 1;
      dEntry.messages += mCount;
      dEntry.toolCalls += tcCount;
      dEntry.totalTokens += totTok;
      dEntry.estimatedCostUsd += cost;
      dailyMap.set(dateKey, dEntry);

      const h = new Date(startedAt).getHours();
      const hEntry = hourlyMap.get(h)!;
      hEntry.sessions += 1;
      hEntry.messages += mCount;
      hEntry.totalTokens += totTok;
    }

    if (s.project) {
      const proj = String(s.project);
      const pr = projectMap.get(proj) ?? {
        project: proj,
        sessions: 0,
        messages: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      };
      pr.sessions += 1;
      pr.messages += mCount;
      pr.totalTokens += totTok;
      pr.estimatedCostUsd += cost;
      projectMap.set(proj, pr);
    }

    if (provider === "antigravity") {
      agySessionIds.add(sid);
      const depth = Number(s.nesting_depth ?? 0);
      const isSub = Boolean(s.parent_session_id) || depth > 0;
      if (isSub) agySub += 1;
      else agyRoot += 1;
      if (depth > agyMaxDepth) agyMaxDepth = depth;

      agyMessages += mCount;
      agyToolCalls += tcCount;
      agyErrors += errCount;
      agyInput += inTok;
      agyCacheRead += crTok;
      agyOutput += outTok;
      agyTotalTokens += totTok;
      agyCost += cost;
      agyCacheSaved += saved;

      const ch = String(s.sub_source ?? "native");
      const chLabel =
        ch === "native"
          ? "Antigravity 原生"
          : ch === "t3_acp"
            ? "T3 Code (Antigravity ACP)"
            : `自定义目录 (${ch})`;
      const chEntry = agyChannelMap.get(ch) ?? {
        channel: ch,
        label: chLabel,
        sessions: 0,
        messages: 0,
        totalTokens: 0,
      };
      chEntry.sessions += 1;
      chEntry.messages += mCount;
      chEntry.totalTokens += totTok;
      agyChannelMap.set(ch, chEntry);

      if (startedAt > 0) {
        const dk = toLocalDateKey(startedAt);
        const ad = agyDailyMap.get(dk) ?? {
          date: dk,
          sessions: 0,
          messages: 0,
          toolCalls: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
        };
        ad.sessions += 1;
        ad.messages += mCount;
        ad.toolCalls += tcCount;
        ad.totalTokens += totTok;
        ad.estimatedCostUsd += cost;
        agyDailyMap.set(dk, ad);

        const ah = agyHourlyMap.get(new Date(startedAt).getHours())!;
        ah.sessions += 1;
        ah.messages += mCount;
        ah.totalTokens += totTok;
      }
    }
  }

  // Artifacts count
  const artifactRows = store.db
    .prepare(
      `SELECT a.session_id, s.provider FROM artifacts a
       JOIN sessions s ON s.id = a.session_id
       WHERE s.is_demo = ?`
    )
    .all(isDemo) as Array<{ session_id: string; provider: string }>;
  let totalArtifacts = 0;
  let agyArtifacts = 0;
  for (const r of artifactRows) {
    if (!sessionSet.has(r.session_id)) continue;
    totalArtifacts++;
    if (r.provider === "antigravity") agyArtifacts++;
  }

  // Model breakdown from assistant messages (more accurate than primary_model alone)
  const msgRows = store.db
    .prepare(
      `SELECT m.session_id, s.provider, m.model, m.input_tokens, m.cache_read_tokens,
              m.cache_write_tokens, m.output_tokens, m.thinking
       FROM messages m
       JOIN sessions s ON s.id = m.session_id
       WHERE s.is_demo = ? AND m.role = 'assistant'`
    )
    .all(isDemo) as Record<string, unknown>[];

  const modelMap = new Map<string, ModelBreakdown & { sessionSet: Set<string> }>();
  const agyModelMap = new Map<
    string,
    ModelBreakdown & { sessionSet: Set<string> }
  >();
  let agyThinkingMessages = 0;

  for (const r of msgRows) {
    const sid = String(r.session_id);
    if (!sessionSet.has(sid)) continue;
    const provider = String(r.provider) as ProviderId;
    const model = r.model ? String(r.model) : "unknown";
    const inTok = Number(r.input_tokens ?? 0);
    const crTok = Number(r.cache_read_tokens ?? 0);
    const cwTok = Number(r.cache_write_tokens ?? 0);
    const outTok = Number(r.output_tokens ?? 0);
    const cost = estimateCostUsd(model, {
      inputTokens: inTok,
      cacheReadTokens: crTok,
      cacheWriteTokens: cwTok,
      outputTokens: outTok,
    });

    const key = `${provider}::${model}`;
    const entry = modelMap.get(key) ?? {
      model,
      provider,
      sessions: 0,
      turns: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      sessionSet: new Set<string>(),
    };
    entry.sessionSet.add(sid);
    entry.turns += 1;
    entry.inputTokens += inTok;
    entry.cacheReadTokens += crTok;
    entry.outputTokens += outTok;
    entry.totalTokens += inTok + outTok + cwTok;
    entry.estimatedCostUsd += cost;
    modelMap.set(key, entry);

    if (provider === "antigravity") {
      if (r.thinking && String(r.thinking).trim().length > 0) {
        agyThinkingMessages++;
      }
      const ae = agyModelMap.get(model) ?? {
        model,
        provider: "antigravity" as const,
        sessions: 0,
        turns: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        sessionSet: new Set<string>(),
      };
      ae.sessionSet.add(sid);
      ae.turns += 1;
      ae.inputTokens += inTok;
      ae.cacheReadTokens += crTok;
      ae.outputTokens += outTok;
      ae.totalTokens += inTok + outTok + cwTok;
      ae.estimatedCostUsd += cost;
      agyModelMap.set(model, ae);
    }
  }

  // Tool calls stats
  const toolRows = store.db
    .prepare(
      `SELECT t.session_id, s.provider, t.name, t.category, t.mcp_server, t.status
       FROM tool_calls t
       JOIN sessions s ON s.id = t.session_id
       WHERE s.is_demo = ?`
    )
    .all(isDemo) as Record<string, unknown>[];

  const toolMap = new Map<string, ToolStat>();
  const agyToolMap = new Map<string, ToolStat>();
  const agyCategoryMap = new Map<ToolCategory, number>();
  const agyMcpMap = new Map<string, { calls: number; toolNames: Set<string> }>();

  for (const r of toolRows) {
    const sid = String(r.session_id);
    if (!sessionSet.has(sid)) continue;
    const provider = String(r.provider) as ProviderId;
    const name = String(r.name);
    const category = String(r.category) as ToolCategory;
    const mcpServer = r.mcp_server ? String(r.mcp_server) : null;
    const isErr = r.status === "error" ? 1 : 0;

    const te = toolMap.get(name) ?? {
      name,
      category,
      mcpServer,
      count: 0,
      errorCount: 0,
    };
    te.count += 1;
    te.errorCount += isErr;
    toolMap.set(name, te);

    if (provider === "antigravity") {
      const ate = agyToolMap.get(name) ?? {
        name,
        category,
        mcpServer,
        count: 0,
        errorCount: 0,
      };
      ate.count += 1;
      ate.errorCount += isErr;
      agyToolMap.set(name, ate);

      agyCategoryMap.set(category, (agyCategoryMap.get(category) ?? 0) + 1);

      if (mcpServer) {
        const me = agyMcpMap.get(mcpServer) ?? {
          calls: 0,
          toolNames: new Set<string>(),
        };
        me.calls += 1;
        me.toolNames.add(name);
        agyMcpMap.set(mcpServer, me);
      }
    }
  }

  const daily = [...dailyMap.values()]
    .map((d) => ({ ...d, estimatedCostUsd: round4(d.estimatedCostUsd) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const sortedDateKeys = daily.map((d) => d.date);

  const finalizeModels = (
    map: Map<string, ModelBreakdown & { sessionSet: Set<string> }>
  ): ModelBreakdown[] =>
    [...map.values()]
      .map(({ sessionSet: ss, ...rest }) => ({
        ...rest,
        sessions: ss.size,
        estimatedCostUsd: round4(rest.estimatedCostUsd),
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.turns - a.turns);

  const antigravity: AntigravityStats = {
    sessions: agySessionIds.size,
    rootSessions: agyRoot,
    subagentSessions: agySub,
    maxNestingDepth: agyMaxDepth,
    messages: agyMessages,
    toolCalls: agyToolCalls,
    errors: agyErrors,
    errorRate:
      agyToolCalls + agyMessages > 0
        ? round4(agyErrors / Math.max(1, agyToolCalls))
        : 0,
    artifacts: agyArtifacts,
    inputTokens: agyInput,
    cacheReadTokens: agyCacheRead,
    outputTokens: agyOutput,
    totalTokens: agyTotalTokens,
    cacheHitRate: agyInput > 0 ? round4(Math.min(1, agyCacheRead / agyInput)) : 0,
    estimatedCostUsd: round4(agyCost),
    cacheSavedUsd: round4(agyCacheSaved),
    avgMessagesPerSession:
      agySessionIds.size > 0
        ? Math.round((agyMessages / agySessionIds.size) * 10) / 10
        : 0,
    avgToolsPerSession:
      agySessionIds.size > 0
        ? Math.round((agyToolCalls / agySessionIds.size) * 10) / 10
        : 0,
    thinkingMessages: agyThinkingMessages,
    channels: [...agyChannelMap.values()].sort(
      (a, b) => b.sessions - a.sessions
    ),
    models: finalizeModels(agyModelMap),
    toolCategories: [...agyCategoryMap.entries()]
      .map(([category, count]) => ({
        category,
        label: TOOL_CATEGORY_LABELS[category] ?? category,
        count,
      }))
      .sort((a, b) => b.count - a.count),
    topTools: [...agyToolMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    mcpServers: [...agyMcpMap.entries()]
      .map(([server, info]) => ({
        server,
        calls: info.calls,
        tools: info.toolNames.size,
      }))
      .sort((a, b) => b.calls - a.calls),
    daily: [...agyDailyMap.values()]
      .map((d) => ({ ...d, estimatedCostUsd: round4(d.estimatedCostUsd) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    hourly: [...agyHourlyMap.values()],
  };

  return {
    mode: opts.mode,
    dateRange: {
      start: sortedDateKeys[0] ?? null,
      end: sortedDateKeys[sortedDateKeys.length - 1] ?? null,
    },
    totals: {
      sessions: sessions.length,
      messages,
      userMessages,
      assistantMessages,
      toolCalls,
      errors,
      artifacts: totalArtifacts,
      activeDays: sortedDateKeys.length,
      longestStreakDays: calcLongestStreak(sortedDateKeys),
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
      thinkingTokens,
      totalTokens,
      cacheHitRate:
        inputTokens > 0 ? round4(Math.min(1, cacheReadTokens / inputTokens)) : 0,
      estimatedCostUsd: round4(estimatedCostUsd),
      cacheSavedUsd: round4(cacheSavedUsd),
      totalDurationMs,
    },
    providers: [...providerMap.values()]
      .map((p) => ({ ...p, estimatedCostUsd: round4(p.estimatedCostUsd) }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.sessions - a.sessions),
    models: finalizeModels(modelMap).slice(0, 20),
    daily,
    hourly: [...hourlyMap.values()],
    topTools: [...toolMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    topProjects: [...projectMap.values()]
      .map((p) => ({ ...p, estimatedCostUsd: round4(p.estimatedCostUsd) }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.sessions - a.sessions)
      .slice(0, 15),
    antigravity,
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
