import React from "react";
import {
  Activity,
  Bot,
  Coins,
  Cpu,
  Flame,
  FolderGit2,
  Gauge,
  Layers,
  MessageSquareText,
  Plug,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import type { ProviderId, StatsOverview } from "../../shared/types";
import { type CurrencyMode, fmtCost, fmtTokens } from "../api";
import type { DateRangePreset } from "../App";
import {
  AnnualUsageHeatmap,
  AreaTrendChart,
  HorizontalBars,
  HourlyRhythmChart,
} from "./Charts";

export const PROVIDER_COLORS: Record<string, string> = {
  codex: "#10b981",
  claude_code: "#f97316",
  antigravity: "#7c6af7",
  cursor: "#3b82f6",
  gemini: "#38bdf8",
  chatgpt: "#06b6d4",
  claude_web: "#ec4899",
};

export function DashboardView({
  stats,
  activeProvider,
  dateRange,
  currency,
  onSelectProvider,
  onDrilldown,
}: {
  stats: StatsOverview;
  activeProvider: ProviderId | "all";
  dateRange: DateRangePreset;
  currency: CurrencyMode;
  onSelectProvider: (provider: ProviderId | "all") => void;
  onDrilldown: (filter: {
    provider?: ProviderId | "all";
    model?: string;
    project?: string;
  }) => void;
}) {
  const t = stats.totals;
  const activeProvInfo =
    activeProvider !== "all"
      ? stats.providers.find((p) => p.provider === activeProvider)
      : null;

  const kpis = [
    {
      label: "总成本",
      value: fmtCost(t.estimatedCostUsd, currency),
      sub:
        t.cacheSavedUsd > 0
          ? `Prompt Cache 省下 ${fmtCost(t.cacheSavedUsd, currency)}`
          : "按公开阶梯单价透明估算",
      icon: Coins,
    },
    {
      label: "总请求数",
      value: t.requests.toLocaleString(),
      sub: `完整归档 ${t.sessions.toLocaleString()} 会话 · 活跃 ${t.activeDays} 天`,
      icon: Zap,
    },
    {
      label: "真实消耗 Tokens",
      value: fmtTokens(t.totalTokens),
      sub: `输入 ${fmtTokens(t.inputTokens)} · 输出 ${fmtTokens(t.outputTokens)}`,
      icon: Cpu,
    },
    {
      label: "缓存命中率",
      value: `${(t.cacheHitRate * 100).toFixed(1)}%`,
      sub: `缓存读取 ${fmtTokens(t.cacheReadTokens)} · 工具调用 ${t.toolCalls.toLocaleString()}`,
      icon: Gauge,
    },
  ];

  const hasToolInsights =
    stats.toolCategories.length > 0 ||
    stats.mcpServers.length > 0 ||
    stats.topTools.length > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Unified Platform Filter Bar (All platforms side-by-side: Codex/GPT, Claude, Antigravity, Cursor, Gemini...) */}
      <div className="card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => onSelectProvider("all")}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border-0 transition-all inline-flex items-center gap-1.5"
            style={{
              background:
                activeProvider === "all" ? "var(--accent)" : "var(--bg-subtle)",
              color: activeProvider === "all" ? "#ffffff" : "var(--text)",
            }}
          >
            全部平台
            <span className="text-[10px] code-font opacity-80">
              {stats.providers.length}
            </span>
          </button>

          {stats.providers.map((p) => {
            const active = activeProvider === p.provider;
            const dotColor = PROVIDER_COLORS[p.provider] || "var(--accent)";
            return (
              <button
                key={p.provider}
                onClick={() => onSelectProvider(p.provider)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-all inline-flex items-center gap-1.5"
                style={{
                  background: active ? "var(--accent-soft)" : "var(--bg-subtle)",
                  border: active
                    ? `1px solid ${dotColor}`
                    : "1px solid transparent",
                  color: active ? "var(--text)" : "var(--text-muted)",
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: dotColor }}
                />
                <span>{p.label}</span>
                <span className="text-[10px] code-font opacity-75">
                  {fmtTokens(p.totalTokens)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {t.ledgerSources.length > 0 && (
            <span className="badge-accent">
              已合并 {t.ledgerSources.join(" + ")} 全年账本
            </span>
          )}
          <button
            className="btn-ghost py-1.5 px-3 text-xs"
            onClick={() => onDrilldown({ provider: activeProvider })}
          >
            <MessageSquareText size={13} />
            {activeProvInfo
              ? `查看 ${activeProvInfo.label} 对话 (${activeProvInfo.sessions})`
              : `浏览归档对话 (${t.sessions})`}
          </button>
        </div>
      </div>

      {/* 4 Core KPI cards (aligned cleanly with Cost / Requests / Tokens / Cache Hit Rate) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  {k.label}
                </span>
                <Icon size={16} style={{ color: "var(--accent)" }} />
              </div>
              <div className="text-2xl font-bold tracking-tight code-font">
                {k.value}
              </div>
              <div
                className="text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {k.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Adaptive Usage Heatmap (follows topbar dateRange preset) */}
      <div className="card p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Flame size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">
              用量热力图（
              {dateRange === "7d"
                ? "近 7 天"
                : dateRange === "30d"
                  ? "近 30 天"
                  : dateRange === "90d"
                    ? "近 90 天"
                    : dateRange === "1y"
                      ? "近 1 年 / 53 周"
                      : "全部时间"}
              ）
            </h3>
          </div>
          <span
            className="text-xs code-font"
            style={{ color: "var(--text-muted)" }}
          >
            最长连续活跃 {t.longestStreakDays} 天 · 累计 {t.activeDays} 活跃日
          </span>
        </div>
        <AnnualUsageHeatmap
          data={stats.daily}
          dateRange={dateRange}
          earliestDate={stats.dateRange.start}
          currency={currency}
        />
      </div>

      {/* Daily Trend & 24h Rhythm */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="card p-5 lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Activity size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">活跃日消耗与请求趋势</h3>
            </div>
            <span
              className="text-xs code-font"
              style={{ color: "var(--text-muted)" }}
            >
              {stats.dateRange.start && stats.dateRange.end
                ? `${stats.dateRange.start} ~ ${stats.dateRange.end}`
                : "暂无日期范围"}
            </span>
          </div>
          <AreaTrendChart
            data={stats.daily}
            showMetricToggle
            currency={currency}
          />
        </div>

        <div className="card p-5 lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">24 小时协作节律</h3>
            </div>
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              夜间高亮 22:00-04:00
            </span>
          </div>
          <HourlyRhythmChart data={stats.hourly} />
          <div
            className="grid grid-cols-3 gap-2 pt-2 border-t"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="card-subtle p-2 text-center">
              <div className="text-sm font-bold code-font">
                {t.thinkingMessages.toLocaleString()}
              </div>
              <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                深度思考条数
              </div>
            </div>
            <div className="card-subtle p-2 text-center">
              <div className="text-sm font-bold code-font">
                {t.subagentSessions}
              </div>
              <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                子代理会话
              </div>
            </div>
            <div className="card-subtle p-2 text-center">
              <div className="text-sm font-bold code-font">
                {t.artifacts}
              </div>
              <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                产物 Artifacts
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Primary Breakdown Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {activeProvider === "all" ? (
          <div className="card p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers size={16} style={{ color: "var(--accent)" }} />
                <h3 className="text-sm font-semibold m-0">各平台用量占比</h3>
              </div>
              <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                点击切换视角
              </span>
            </div>
            <HorizontalBars
              items={stats.providers.map((p) => ({
                key: p.provider,
                label: p.label,
                subLabel: `${p.requests.toLocaleString()} 请求`,
                value: p.totalTokens || p.requests,
                valueText: `${fmtTokens(p.totalTokens)} · ${fmtCost(p.estimatedCostUsd, currency)}`,
                color: PROVIDER_COLORS[p.provider] || "var(--accent)",
              }))}
              onSelect={(prov) => onSelectProvider(prov as ProviderId)}
            />
          </div>
        ) : (
          <div className="card p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Bot size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">运行通道与协作指标</h3>
            </div>
            <HorizontalBars
              items={stats.channels.map((c) => ({
                key: c.channel,
                label: c.label,
                subLabel: `${c.sessions} 会话`,
                value: c.totalTokens || c.sessions,
                valueText: fmtTokens(c.totalTokens),
              }))}
              onSelect={() => onDrilldown({ provider: activeProvider })}
            />
            {t.maxNestingDepth > 0 && (
              <div
                className="text-[11px] pt-2 border-t"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text-muted)",
                }}
              >
                子代理会话：{t.subagentSessions} · 最大嵌套深度：{t.maxNestingDepth}
              </div>
            )}
          </div>
        )}

        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">主力模型 Top 10</h3>
            </div>
            <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
              点击钻取会话
            </span>
          </div>
          <HorizontalBars
            items={stats.models.slice(0, 10).map((m) => ({
              key: `${m.provider}::${m.model}`,
              label: m.model,
              subLabel: `${m.turns.toLocaleString()} 次`,
              value: m.totalTokens || m.turns,
              valueText: `${fmtTokens(m.totalTokens)} · ${fmtCost(m.estimatedCostUsd, currency)}`,
              color: PROVIDER_COLORS[m.provider] || "var(--accent)",
            }))}
            onSelect={(composite) => {
              const [prov, ...rest] = composite.split("::");
              onDrilldown({
                provider: prov as ProviderId,
                model: rest.join("::"),
              });
            }}
          />
        </div>

        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderGit2 size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">高频项目 / 工作区</h3>
            </div>
            <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
              点击钻取会话
            </span>
          </div>
          <HorizontalBars
            items={stats.topProjects.slice(0, 10).map((p) => ({
              key: p.project,
              label: p.project,
              subLabel: `${p.sessions} 会话`,
              value: p.totalTokens || p.sessions,
              valueText: `${fmtTokens(p.totalTokens)} · ${fmtCost(p.estimatedCostUsd, currency)}`,
            }))}
            onSelect={(proj) =>
              onDrilldown({
                provider: activeProvider,
                project: proj,
              })
            }
          />
        </div>
      </div>

      {/* Unified Agent Tool & MCP Behavior Insights (applies equally to Claude Code, Codex, Antigravity, Cursor) */}
      {hasToolInsights && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="card p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Wrench size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">Agent 行动分类画像</h3>
            </div>
            <HorizontalBars
              items={stats.toolCategories.map((c) => ({
                key: c.category,
                label: c.label,
                value: c.count,
                valueText: `${c.count.toLocaleString()} 次`,
              }))}
            />
          </div>

          <div className="card p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Plug size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">MCP Server 调用排行</h3>
            </div>
            <HorizontalBars
              items={stats.mcpServers.slice(0, 10).map((m) => ({
                key: m.server,
                label: m.server,
                subLabel: `${m.tools} 个工具`,
                value: m.calls,
                valueText: `${m.calls.toLocaleString()} 次`,
                color: "#10b981",
              }))}
            />
          </div>

          <div className="card p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Sparkles size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">高频工具 Top 10</h3>
            </div>
            <HorizontalBars
              items={stats.topTools.slice(0, 10).map((tl) => ({
                key: tl.name,
                label: tl.name,
                subLabel:
                  tl.errorCount > 0 ? `(${tl.errorCount} 失败)` : undefined,
                value: tl.count,
                valueText: `${tl.count.toLocaleString()} 次`,
              }))}
            />
          </div>
        </div>
      )}
    </div>
  );
}
