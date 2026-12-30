import React from "react";
import {
  Activity,
  Coins,
  Cpu,
  Flame,
  FolderGit2,
  Layers,
  MessageSquare,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { StatsOverview } from "../../shared/types";
import { fmtCost, fmtTokens } from "../api";
import {
  AreaTrendChart,
  ContributionHeatmap,
  HorizontalBars,
  HourlyRhythmChart,
} from "./Charts";

const PROVIDER_COLORS: Record<string, string> = {
  antigravity: "#7c6af7",
  claude_code: "#f97316",
  codex: "#10b981",
  chatgpt: "#06b6d4",
  claude_web: "#ec4899",
  cursor: "#3b82f6",
};

export function DashboardView({
  stats,
  onJumpAntigravity,
  onJumpSessions,
}: {
  stats: StatsOverview;
  onJumpAntigravity: () => void;
  onJumpSessions: () => void;
}) {
  const t = stats.totals;
  const kpis = [
    {
      label: "总归档会话",
      value: t.sessions.toLocaleString(),
      sub: `${t.messages.toLocaleString()} 条消息 · ${t.activeDays} 活跃天`,
      icon: MessageSquare,
    },
    {
      label: "累计 Token 轨迹",
      value: fmtTokens(t.totalTokens),
      sub: `缓存命中 ${(t.cacheHitRate * 100).toFixed(1)}% · 输出 ${fmtTokens(t.outputTokens)}`,
      icon: Cpu,
    },
    {
      label: "估算算力价值",
      value: fmtCost(t.estimatedCostUsd),
      sub:
        t.cacheSavedUsd > 0
          ? `Prompt Cache 帮你省了 ${fmtCost(t.cacheSavedUsd)}`
          : "按公开阶梯单价透明估算",
      icon: Coins,
    },
    {
      label: "Agent 工具调用",
      value: t.toolCalls.toLocaleString(),
      sub: `最长连续活跃 ${t.longestStreakDays} 天 · ${t.artifacts} 产物`,
      icon: Wrench,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Antigravity quick highlight banner */}
      <div
        className="card p-5 flex flex-wrap items-center justify-between gap-4 relative overflow-hidden"
        style={{
          background:
            "linear-gradient(125deg, color-mix(in srgb, var(--accent) 22%, var(--bg-card)), var(--bg-card) 62%)",
        }}
      >
        <div className="flex items-start gap-3.5">
          <div
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            <Sparkles size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold m-0">
                Antigravity (反重力) 一等公民统计已就绪
              </h2>
              <span className="badge-accent">
                {stats.antigravity.sessions} 会话 · {fmtTokens(stats.antigravity.totalTokens)} tok
              </span>
            </div>
            <p className="text-xs mt-1 m-0" style={{ color: "var(--text-muted)" }}>
              自动聚合原生 Antigravity 与 T3 Code ACP 通道：模型占比、MCP Server 排行、子代理协作深度、Thinking 深度思考与 Artifacts 产物。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-primary" onClick={onJumpAntigravity}>
            进入反重力统计
          </button>
          <button className="btn-ghost" onClick={onJumpSessions}>
            浏览全部对话
          </button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  {k.label}
                </span>
                <Icon size={16} style={{ color: "var(--accent)" }} />
              </div>
              <div className="text-2xl font-bold tracking-tight code-font">
                {k.value}
              </div>
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {k.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Trend & Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="card p-5 lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">近 30 个活跃日 Token 消耗趋势</h3>
            </div>
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              {stats.dateRange.start && stats.dateRange.end
                ? `${stats.dateRange.start} ~ ${stats.dateRange.end}`
                : "暂无日期范围"}
            </span>
          </div>
          <AreaTrendChart data={stats.daily} />
        </div>

        <div className="card p-5 lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame size={16} style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold m-0">24 小时 AI 协作节律</h3>
            </div>
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              夜间高亮 22:00-04:00
            </span>
          </div>
          <HourlyRhythmChart data={stats.hourly} />
          <div className="pt-2 border-t" style={{ borderColor: "var(--border)" }}>
            <ContributionHeatmap data={stats.daily} days={91} />
          </div>
        </div>
      </div>

      {/* Breakdown row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Layers size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">各平台算力与会话占比</h3>
          </div>
          <HorizontalBars
            items={stats.providers.map((p) => ({
              key: p.provider,
              label: p.label,
              subLabel: `${p.sessions} 会话`,
              value: p.totalTokens || p.sessions,
              valueText: `${fmtTokens(p.totalTokens)} · ${fmtCost(p.estimatedCostUsd)}`,
              color: PROVIDER_COLORS[p.provider] || "var(--accent)",
            }))}
          />
        </div>

        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Cpu size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">主力模型 Top 8</h3>
          </div>
          <HorizontalBars
            items={stats.models.slice(0, 8).map((m) => ({
              key: `${m.provider}:${m.model}`,
              label: m.model,
              subLabel: `${m.turns} 轮`,
              value: m.totalTokens || m.turns,
              valueText: `${fmtTokens(m.totalTokens)}`,
              color: PROVIDER_COLORS[m.provider] || "var(--accent)",
            }))}
          />
        </div>

        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <FolderGit2 size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">高频项目 / 工作区</h3>
          </div>
          <HorizontalBars
            items={stats.topProjects.slice(0, 8).map((p) => ({
              key: p.project,
              label: p.project,
              subLabel: `${p.sessions} 会话`,
              value: p.totalTokens || p.sessions,
              valueText: `${fmtTokens(p.totalTokens)} · ${fmtCost(p.estimatedCostUsd)}`,
            }))}
          />
        </div>
      </div>
    </div>
  );
}
