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
import {
  type OrbitStore,
  parseLocalDateEnd,
  parseLocalDateStart,
} from "../db/store.js";
import {
  estimateCacheSavedUsd,
  estimateCostUsd,
  PROVIDER_LABELS,
  TOOL_CATEGORY_LABELS,
} from "./pricing.js";

const UUID_SUFFIX_RE =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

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

function sessionRequestCount(s: Record<string, unknown>): number {
  try {
    const meta = JSON.parse(String(s.metadata_json ?? "{}")) as {
      requestCount?: number;
    };
    if (typeof meta.requestCount === "number" && meta.requestCount > 0) {
      return meta.requestCount;
    }
  } catch {
    // ignore
  }
  const asst = Number(s.assistant_message_count ?? 0);
  return asst > 0 ? asst : Math.max(1, Number(s.message_count ?? 0));
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function computeStatsOverview(
  store: OrbitStore,
  opts: {
    mode: "local" | "demo";
    provider?: ProviderId | "all";
    startDate?: string;
    endDate?: string;
  }
): StatsOverview {
  const isDemo = opts.mode === "demo" ? 1 : 0;
  const activeProvider: ProviderId | "all" =
    opts.provider && opts.provider !== "all" ? opts.provider : "all";

  // 1. Build global live-session dedup indexes (across ALL dates for this mode)
  const allLiveSessions = store.db
    .prepare(
      `SELECT id, external_id, provider, started_at, total_tokens, metadata_json
       FROM sessions WHERE is_demo = ?`
    )
    .all(isDemo) as Array<Record<string, unknown>>;

  const liveSessionKeys = new Set<string>();
  const liveTokensByProvDate = new Map<string, number>();

  for (const s of allLiveSessions) {
    const prov = String(s.provider);
    const extId = String(s.external_id ?? "");
    if (extId) {
      liveSessionKeys.add(`${prov}:${extId}`);
      const m = extId.match(UUID_SUFFIX_RE);
      if (m) liveSessionKeys.add(`${prov}:${m[1]}`);
    }
    try {
      const meta = JSON.parse(String(s.metadata_json ?? "{}")) as {
        metaSessionId?: string;
      };
      if (meta.metaSessionId) {
        liveSessionKeys.add(`${prov}:${meta.metaSessionId}`);
      }
    } catch {
      // ignore
    }
    const startedAt = Number(s.started_at ?? 0);
    if (startedAt > 0) {
      const key = `${prov}:${toLocalDateKey(startedAt)}`;
      liveTokensByProvDate.set(
        key,
        (liveTokensByProvDate.get(key) ?? 0) + Number(s.total_tokens ?? 0)
      );
    }
  }

  // 2. Fetch sessions in date range (for ALL providers, so provider filter bar stays complete)
  const sConds: string[] = ["is_demo = ?"];
  const sParams: unknown[] = [isDemo];
  if (opts.startDate) {
    const ts = parseLocalDateStart(opts.startDate);
    if (ts !== null) {
      sConds.push("ended_at >= ?");
      sParams.push(ts);
    }
  }
  if (opts.endDate) {
    const ts = parseLocalDateEnd(opts.endDate);
    if (ts !== null) {
      sConds.push("started_at <= ?");
      sParams.push(ts);
    }
  }
  const allRangeSessions = store.db
    .prepare(
      `SELECT * FROM sessions WHERE ${sConds.join(" AND ")} ORDER BY started_at ASC`
    )
    .all(...sParams) as Record<string, unknown>[];

  const filteredSessions =
    activeProvider === "all"
      ? allRangeSessions
      : allRangeSessions.filter((s) => String(s.provider) === activeProvider);

  const filteredSessionSet = new Set(filteredSessions.map((s) => String(s.id)));
  const allRangeSessionSet = new Set(allRangeSessions.map((s) => String(s.id)));

  // 3. Fetch usage_ledger rows in date range (for ALL providers)
  const lConds: string[] = ["is_demo = ?"];
  const lParams: unknown[] = [isDemo];
  if (opts.startDate) {
    lConds.push("date >= ?");
    lParams.push(opts.startDate.slice(0, 10));
  }
  if (opts.endDate) {
    lConds.push("date <= ?");
    lParams.push(opts.endDate.slice(0, 10));
  }
  const rawLedgerRows = store.db
    .prepare(
      `SELECT * FROM usage_ledger WHERE ${lConds.join(" AND ")} ORDER BY date ASC`
    )
    .all(...lParams) as Record<string, unknown>[];

  // Pre-sum rollup tokens per (provider, date) for clean boundary-date delta scaling
  const rollupTokensByProvDate = new Map<string, number>();
  for (const r of rawLedgerRows) {
    if (String(r.source) === "cc_switch_rollup") {
      const k = `${String(r.provider)}:${String(r.date)}`;
      rollupTokensByProvDate.set(
        k,
        (rollupTokensByProvDate.get(k) ?? 0) + Number(r.total_tokens ?? 0)
      );
    }
  }

  // Deduplicated effective ledger rows (zero double-counting with live sessions!)
  interface EffectiveLedgerRow {
    source: string;
    provider: ProviderId;
    date: string;
    hour: number | null;
    model: string;
    requests: number;
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
    totalTokens: number;
    costUsd: number;
    cacheSavedUsd: number;
  }

  const effectiveLedger: EffectiveLedgerRow[] = [];
  const ledgerSourceSet = new Set<string>();

  for (const r of rawLedgerRows) {
    const src = String(r.source);
    const prov = String(r.provider) as ProviderId;
    const date = String(r.date);
    const sid = r.session_id ? String(r.session_id) : null;

    let scale = 1;
    if (src === "cc_switch_log") {
      if (sid && liveSessionKeys.has(`${prov}:${sid}`)) {
        continue; // already counted in live sessions
      }
    } else if (src === "cc_switch_rollup") {
      const pk = `${prov}:${date}`;
      const liveDayTok = liveTokensByProvDate.get(pk) ?? 0;
      if (liveDayTok > 0) {
        const rollupDayTok = rollupTokensByProvDate.get(pk) ?? 0;
        if (rollupDayTok <= liveDayTok) continue;
        scale = (rollupDayTok - liveDayTok) / rollupDayTok;
      }
    }

    const reqs = Math.round((Number(r.request_count ?? 0) || 0) * scale);
    const inTok = Math.round((Number(r.input_tokens ?? 0) || 0) * scale);
    const crTok = Math.round((Number(r.cache_read_tokens ?? 0) || 0) * scale);
    const cwTok = Math.round((Number(r.cache_write_tokens ?? 0) || 0) * scale);
    const outTok = Math.round((Number(r.output_tokens ?? 0) || 0) * scale);
    const totTok = inTok + cwTok + outTok;
    const costUsd = (Number(r.cost_usd ?? 0) || 0) * scale;
    const cacheSavedUsd = (Number(r.cache_saved_usd ?? 0) || 0) * scale;

    if (totTok <= 0 && reqs <= 0) continue;

    if (src.startsWith("cc_switch")) ledgerSourceSet.add("CC Switch");
    effectiveLedger.push({
      source: src,
      provider: prov,
      date,
      hour: r.hour === null || r.hour === undefined ? null : Number(r.hour),
      model: String(r.model ?? "unknown"),
      requests: reqs,
      inputTokens: inTok,
      cacheReadTokens: crTok,
      cacheWriteTokens: cwTok,
      outputTokens: outTok,
      totalTokens: totTok,
      costUsd,
      cacheSavedUsd,
    });
  }

  // 4. Provider breakdown across ALL providers (for the top switcher bar & comparison chart)
  const providerMap = new Map<ProviderId, ProviderBreakdown>();
  const ensureProviderEntry = (provider: ProviderId): ProviderBreakdown => {
    const existing = providerMap.get(provider);
    if (existing) return existing;
    const created: ProviderBreakdown = {
      provider,
      label: PROVIDER_LABELS[provider] ?? provider,
      sessions: 0,
      requests: 0,
      messages: 0,
      toolCalls: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    providerMap.set(provider, created);
    return created;
  };

  for (const s of allRangeSessions) {
    const prov = String(s.provider) as ProviderId;
    const pe = ensureProviderEntry(prov);
    pe.sessions += 1;
    pe.requests += sessionRequestCount(s);
    pe.messages += Number(s.message_count ?? 0);
    pe.toolCalls += Number(s.tool_call_count ?? 0);
    pe.inputTokens += Number(s.input_tokens ?? 0);
    pe.cacheReadTokens += Number(s.cache_read_tokens ?? 0);
    pe.outputTokens += Number(s.output_tokens ?? 0);
    pe.totalTokens += Number(s.total_tokens ?? 0);
    pe.estimatedCostUsd += Number(s.estimated_cost_usd ?? 0);
  }

  for (const le of effectiveLedger) {
    const pe = ensureProviderEntry(le.provider);
    pe.requests += le.requests;
    pe.inputTokens += le.inputTokens;
    pe.cacheReadTokens += le.cacheReadTokens;
    pe.outputTokens += le.outputTokens;
    pe.totalTokens += le.totalTokens;
    pe.estimatedCostUsd += le.costUsd;
  }

  // 5. Filtered totals, daily, hourly, projects, channels, and Antigravity rollup
  let requests = 0;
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
  let subagentSessions = 0;
  let maxNestingDepth = 0;

  const dailyMap = new Map<string, DailyActivity>();
  const hourlyMap = new Map<number, HourlyActivity>();
  for (let h = 0; h < 24; h++) {
    hourlyMap.set(h, { hour: h, requests: 0, messages: 0, sessions: 0, totalTokens: 0 });
  }
  const projectMap = new Map<string, ProjectStat>();
  const channelMap = new Map<
    string,
    { channel: string; label: string; sessions: number; messages: number; totalTokens: number }
  >();

  // Backwards-compatible Antigravity rollup (computed across allRangeSessions + effectiveLedger)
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
    agyHourlyMap.set(h, { hour: h, requests: 0, messages: 0, sessions: 0, totalTokens: 0 });
  }

  const channelLabel = (ch: string): string => {
    if (ch === "native") return "原生客户端";
    if (ch === "t3_acp") return "T3 Code (ACP)";
    if (ch === "local_jsonl") return "本地 JSONL";
    if (ch === "composer_kv") return "Cursor Composer";
    if (ch === "workspace_db") return "Cursor Workspace";
    if (ch === "export_zip" || ch === "export_json") return "Web 导出包";
    return ch;
  };

  for (const s of filteredSessions) {
    const reqCnt = sessionRequestCount(s);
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
    const dur = Number(s.duration_ms ?? 0);
    const startedAt = Number(s.started_at ?? 0);
    const depth = Number(s.nesting_depth ?? 0);
    if (Boolean(s.parent_session_id) || depth > 0) subagentSessions++;
    if (depth > maxNestingDepth) maxNestingDepth = depth;

    requests += reqCnt;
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
    totalDurationMs += dur;

    if (startedAt > 0) {
      const dateKey = toLocalDateKey(startedAt);
      const dEntry = dailyMap.get(dateKey) ?? {
        date: dateKey,
        sessions: 0,
        requests: 0,
        messages: 0,
        toolCalls: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      };
      dEntry.sessions += 1;
      dEntry.requests += reqCnt;
      dEntry.messages += mCount;
      dEntry.toolCalls += tcCount;
      dEntry.totalTokens += totTok;
      dEntry.estimatedCostUsd += cost;
      dailyMap.set(dateKey, dEntry);

      const h = new Date(startedAt).getHours();
      const hEntry = hourlyMap.get(h)!;
      hEntry.sessions += 1;
      hEntry.requests += reqCnt;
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

    const ch = String(s.sub_source ?? "default");
    const chEntry = channelMap.get(ch) ?? {
      channel: ch,
      label: channelLabel(ch),
      sessions: 0,
      messages: 0,
      totalTokens: 0,
    };
    chEntry.sessions += 1;
    chEntry.messages += mCount;
    chEntry.totalTokens += totTok;
    channelMap.set(ch, chEntry);
  }

  // Merge deduplicated ledger rows into filtered totals, daily, hourly, models
  const filteredLedger =
    activeProvider === "all"
      ? effectiveLedger
      : effectiveLedger.filter((le) => le.provider === activeProvider);

  for (const le of filteredLedger) {
    requests += le.requests;
    inputTokens += le.inputTokens;
    cacheReadTokens += le.cacheReadTokens;
    cacheWriteTokens += le.cacheWriteTokens;
    outputTokens += le.outputTokens;
    totalTokens += le.totalTokens;
    estimatedCostUsd += le.costUsd;
    cacheSavedUsd += le.cacheSavedUsd;

    const dEntry = dailyMap.get(le.date) ?? {
      date: le.date,
      sessions: 0,
      requests: 0,
      messages: 0,
      toolCalls: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    dEntry.requests += le.requests;
    dEntry.totalTokens += le.totalTokens;
    dEntry.estimatedCostUsd += le.costUsd;
    dailyMap.set(le.date, dEntry);

    if (le.hour !== null && hourlyMap.has(le.hour)) {
      const hEntry = hourlyMap.get(le.hour)!;
      hEntry.requests += le.requests;
      hEntry.messages += le.requests;
      hEntry.totalTokens += le.totalTokens;
    }
  }

  // Populate Antigravity backwards-compatible stats across allRangeSessions
  for (const s of allRangeSessions) {
    if (String(s.provider) !== "antigravity") continue;
    const sid = String(s.id);
    agySessionIds.add(sid);
    const depth = Number(s.nesting_depth ?? 0);
    if (Boolean(s.parent_session_id) || depth > 0) agySub += 1;
    else agyRoot += 1;
    if (depth > agyMaxDepth) agyMaxDepth = depth;

    const mCount = Number(s.message_count ?? 0);
    const tcCount = Number(s.tool_call_count ?? 0);
    const errCount = Number(s.error_count ?? 0);
    const inTok = Number(s.input_tokens ?? 0);
    const crTok = Number(s.cache_read_tokens ?? 0);
    const outTok = Number(s.output_tokens ?? 0);
    const totTok = Number(s.total_tokens ?? 0);
    const cost = Number(s.estimated_cost_usd ?? 0);
    const startedAt = Number(s.started_at ?? 0);

    agyMessages += mCount;
    agyToolCalls += tcCount;
    agyErrors += errCount;
    agyInput += inTok;
    agyCacheRead += crTok;
    agyOutput += outTok;
    agyTotalTokens += totTok;
    agyCost += cost;

    const ch = String(s.sub_source ?? "native");
    const chEntry = agyChannelMap.get(ch) ?? {
      channel: ch,
      label:
        ch === "native"
          ? "Antigravity 原生"
          : ch === "t3_acp"
            ? "T3 Code (Antigravity ACP)"
            : `自定义目录 (${ch})`,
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
        requests: 0,
        messages: 0,
        toolCalls: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      };
      ad.sessions += 1;
      ad.requests += sessionRequestCount(s);
      ad.messages += mCount;
      ad.toolCalls += tcCount;
      ad.totalTokens += totTok;
      ad.estimatedCostUsd += cost;
      agyDailyMap.set(dk, ad);

      const ah = agyHourlyMap.get(new Date(startedAt).getHours())!;
      ah.sessions += 1;
      ah.requests += sessionRequestCount(s);
      ah.messages += mCount;
      ah.totalTokens += totTok;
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
    if (filteredSessionSet.has(r.session_id)) totalArtifacts++;
    if (allRangeSessionSet.has(r.session_id) && r.provider === "antigravity") {
      agyArtifacts++;
    }
  }

  // Model breakdown from assistant messages + reconciled session totals + deduplicated ledger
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
  let thinkingMessages = 0;
  let agyThinkingMessages = 0;
  const msgTokensBySession = new Map<string, number>();
  const msgCacheSavedBySession = new Map<string, number>();

  for (const r of msgRows) {
    const sid = String(r.session_id);
    if (!allRangeSessionSet.has(sid)) continue;
    const provider = String(r.provider) as ProviderId;
    const model = r.model ? String(r.model) : "unknown";
    const inTok = Number(r.input_tokens ?? 0);
    const crTok = Number(r.cache_read_tokens ?? 0);
    const cwTok = Number(r.cache_write_tokens ?? 0);
    const outTok = Number(r.output_tokens ?? 0);
    const msgTokSum = inTok + outTok + cwTok;
    const cost = estimateCostUsd(model, {
      inputTokens: inTok,
      cacheReadTokens: crTok,
      cacheWriteTokens: cwTok,
      outputTokens: outTok,
    });
    const saved = estimateCacheSavedUsd(model, crTok);

    msgTokensBySession.set(sid, (msgTokensBySession.get(sid) ?? 0) + msgTokSum);
    if (saved > 0) {
      msgCacheSavedBySession.set(
        sid,
        (msgCacheSavedBySession.get(sid) ?? 0) + saved
      );
    }

    if (filteredSessionSet.has(sid)) {
      if (r.thinking && String(r.thinking).trim().length > 0) {
        thinkingMessages++;
      }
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
      entry.totalTokens += msgTokSum;
      entry.estimatedCostUsd += cost;
      modelMap.set(key, entry);
    }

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
      ae.totalTokens += msgTokSum;
      ae.estimatedCostUsd += cost;
      agyModelMap.set(model, ae);
    }
  }

  // Reconcile session-level totals & cacheSavedUsd for live sessions
  for (const s of allRangeSessions) {
    const sid = String(s.id);
    const provider = String(s.provider) as ProviderId;
    const sTotal = Number(s.total_tokens ?? 0);
    const sIn = Number(s.input_tokens ?? 0);
    const sCr = Number(s.cache_read_tokens ?? 0);
    const sOut = Number(s.output_tokens ?? 0);
    const sCost = Number(s.estimated_cost_usd ?? 0);
    const primaryModel = s.primary_model ? String(s.primary_model) : "unknown";

    const msgSaved = msgCacheSavedBySession.get(sid) ?? 0;
    const sessionSaved =
      msgSaved > 0 ? msgSaved : estimateCacheSavedUsd(primaryModel, sCr);

    if (filteredSessionSet.has(sid)) {
      cacheSavedUsd += sessionSaved;
    }
    if (provider === "antigravity") {
      agyCacheSaved += sessionSaved;
    }

    if (sTotal > 0 && (msgTokensBySession.get(sid) ?? 0) === 0) {
      if (filteredSessionSet.has(sid)) {
        const key = `${provider}::${primaryModel}`;
        const entry = modelMap.get(key) ?? {
          model: primaryModel,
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
        entry.turns += sessionRequestCount(s);
        entry.inputTokens += sIn;
        entry.cacheReadTokens += sCr;
        entry.outputTokens += sOut;
        entry.totalTokens += sTotal;
        entry.estimatedCostUsd += sCost;
        modelMap.set(key, entry);
      }

      if (provider === "antigravity") {
        const ae = agyModelMap.get(primaryModel) ?? {
          model: primaryModel,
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
        ae.turns += sessionRequestCount(s);
        ae.inputTokens += sIn;
        ae.cacheReadTokens += sCr;
        ae.outputTokens += sOut;
        ae.totalTokens += sTotal;
        ae.estimatedCostUsd += sCost;
        agyModelMap.set(primaryModel, ae);
      }
    }
  }

  // Merge ledger models into modelMap
  for (const le of filteredLedger) {
    const key = `${le.provider}::${le.model}`;
    const entry = modelMap.get(key) ?? {
      model: le.model,
      provider: le.provider,
      sessions: 0,
      turns: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      sessionSet: new Set<string>(),
    };
    entry.turns += le.requests;
    entry.inputTokens += le.inputTokens;
    entry.cacheReadTokens += le.cacheReadTokens;
    entry.outputTokens += le.outputTokens;
    entry.totalTokens += le.totalTokens;
    entry.estimatedCostUsd += le.costUsd;
    modelMap.set(key, entry);
  }

  // Tool calls stats (unified for activeProvider + Antigravity rollup)
  const toolRows = store.db
    .prepare(
      `SELECT t.session_id, s.provider, t.name, t.category, t.mcp_server, t.status
       FROM tool_calls t
       JOIN sessions s ON s.id = t.session_id
       WHERE s.is_demo = ?`
    )
    .all(isDemo) as Record<string, unknown>[];

  const toolMap = new Map<string, ToolStat>();
  const categoryMap = new Map<ToolCategory, number>();
  const mcpMap = new Map<string, { calls: number; toolNames: Set<string> }>();

  const agyToolMap = new Map<string, ToolStat>();
  const agyCategoryMap = new Map<ToolCategory, number>();
  const agyMcpMap = new Map<string, { calls: number; toolNames: Set<string> }>();

  for (const r of toolRows) {
    const sid = String(r.session_id);
    if (!allRangeSessionSet.has(sid)) continue;
    const provider = String(r.provider) as ProviderId;
    const name = String(r.name);
    const category = String(r.category) as ToolCategory;
    const mcpServer = r.mcp_server ? String(r.mcp_server) : null;
    const isErr = r.status === "error" ? 1 : 0;

    if (filteredSessionSet.has(sid)) {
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

      categoryMap.set(category, (categoryMap.get(category) ?? 0) + 1);
      if (mcpServer) {
        const me = mcpMap.get(mcpServer) ?? {
          calls: 0,
          toolNames: new Set<string>(),
        };
        me.calls += 1;
        me.toolNames.add(name);
        mcpMap.set(mcpServer, me);
      }
    }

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
        ? round4(Math.min(1, agyErrors / Math.max(1, agyToolCalls + agyMessages)))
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

  const totalInputWithCacheWrite = inputTokens + cacheWriteTokens;

  return {
    mode: opts.mode,
    activeProvider,
    dateRange: {
      start: sortedDateKeys[0] ?? null,
      end: sortedDateKeys[sortedDateKeys.length - 1] ?? null,
    },
    totals: {
      sessions: filteredSessions.length,
      requests,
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
        totalInputWithCacheWrite > 0
          ? round4(Math.min(1, cacheReadTokens / totalInputWithCacheWrite))
          : 0,
      estimatedCostUsd: round4(estimatedCostUsd),
      cacheSavedUsd: round4(cacheSavedUsd),
      totalDurationMs,
      subagentSessions,
      maxNestingDepth,
      thinkingMessages,
      ledgerSources: [...ledgerSourceSet],
    },
    providers: [...providerMap.values()]
      .map((p) => ({ ...p, estimatedCostUsd: round4(p.estimatedCostUsd) }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.sessions - a.sessions),
    models: finalizeModels(modelMap).slice(0, 20),
    daily,
    hourly: [...hourlyMap.values()],
    toolCategories: [...categoryMap.entries()]
      .map(([category, count]) => ({
        category,
        label: TOOL_CATEGORY_LABELS[category] ?? category,
        count,
      }))
      .sort((a, b) => b.count - a.count),
    mcpServers: [...mcpMap.entries()]
      .map(([server, info]) => ({
        server,
        calls: info.calls,
        tools: info.toolNames.size,
      }))
      .sort((a, b) => b.calls - a.calls),
    topTools: [...toolMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    topProjects: [...projectMap.values()]
      .map((p) => ({ ...p, estimatedCostUsd: round4(p.estimatedCostUsd) }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.sessions - a.sessions)
      .slice(0, 15),
    channels: [...channelMap.values()].sort(
      (a, b) => b.totalTokens - a.totalTokens || b.sessions - a.sessions
    ),
    antigravity,
  };
}
