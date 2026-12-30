import React from "react";
import {
  AlertTriangle,
  Bot,
  Brain,
  Cpu,
  FileText,
  GitBranch,
  Plug,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { AntigravityStats } from "../../shared/types";
import { fmtCost, fmtTokens } from "../api";
import { AreaTrendChart, HorizontalBars, HourlyRhythmChart } from "./Charts";

export function AntigravityView({
  stats,
  onOpenAgySessions,
}: {
  stats: AntigravityStats;
  onOpenAgySessions: () => void;
}) {
  const kpis = [
    {
      label: "反重力会话总量",
      value: stats.sessions.toLocaleString(),
      sub: `根会话 ${stats.rootSessions} · 子代理 ${stats.subagentSessions} (最大深度 ${stats.maxNestingDepth})`,
      icon: GitBranch,
    },
    {
      label: "Token 与缓存命中",
      value: fmtTokens(stats.totalTokens),
      sub: `输入 ${fmtTokens(stats.inputTokens)} · 缓存命中 ${(stats.cacheHitRate * 100).toFixed(1)}% · 输出 ${fmtTokens(stats.outputTokens)}`,
      icon: Cpu,
    },
    {
      label: "估算算力与缓存省钱",
      value: fmtCost(stats.estimatedCostUsd),
      sub:
        stats.cacheSavedUsd > 0
          ? `Cache 省下 ${fmtCost(stats.cacheSavedUsd)} · 思考 ${stats.thinkingMessages} 条`
          : `深度思考消息 ${stats.thinkingMessages} 条 · 产物 ${stats.artifacts} 份`,
      icon: Brain,
    },
    {
      label: "Agent 工具与异常",
      value: stats.toolCalls.toLocaleString(),
      sub: `报错 ${stats.errors} 次 · 错误率 ${(stats.errorRate * 100).toFixed(1)}%`,
      icon: AlertTriangle,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Dedicated Header */}
      <div
        className="card p-6 flex flex-wrap items-center justify-between gap-4"
        style={{
          background:
            "radial-gradient(circle at top right, color-mix(in srgb, var(--accent) 28%, transparent), transparent 55%), var(--bg-card)",
        }}
      >
        <div className="flex items-center gap-3.5">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg"
            style={{
              background:
                "linear-gradient(135deg, var(--accent), #38bdf8)",
              color: "#fff",
            }}
          >
            <Sparkles size={22} />
          </div>
          <div>
            <h2 className="text-lg font-bold m-0">
              Antigravity（反重力）专项统计中心
            </h2>
            <p className="text-xs mt-1 m-0" style={{ color: "var(--text-muted)" }}>
              深度解析本地 <code className="code-font">~/.gemini/antigravity</code> 与 T3 Code <code className="code-font">antigravity-acp</code> 轨迹、子代理协作、MCP 扩展与 Artifacts 产物。
            </p>
          </div>
        </div>
        <button className="btn-primary" onClick={onOpenAgySessions}>
          只看反重力会话 ({stats.sessions})
        </button>
      </div>

      {/* KPIs */}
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
              <div className="text-2xl font-bold code-font">{k.value}</div>
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {k.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Channels + Models */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="card p-5 lg:col-span-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Bot size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">运行通道分布</h3>
          </div>
          <HorizontalBars
            items={stats.channels.map((c) => ({
              key: c.channel,
              label: c.label,
              subLabel: `${c.sessions} 会话 · ${c.messages} 消息`,
              value: c.totalTokens || c.sessions,
              valueText: fmtTokens(c.totalTokens),
            }))}
          />
          <div className="pt-3 border-t flex flex-col gap-2" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2">
              <FileText size={15} style={{ color: "var(--accent)" }} />
              <span className="text-xs font-semibold">行为特征指标</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="card-subtle p-2.5 text-center">
                <div className="text-base font-bold code-font">
                  {stats.sessions > 0
                    ? `${Math.round((stats.subagentSessions / stats.sessions) * 100)}%`
                    : "0%"}
                </div>
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  子代理会话占比
                </div>
              </div>
              <div className="card-subtle p-2.5 text-center">
                <div className="text-base font-bold code-font">
                  {stats.avgMessagesPerSession}
                </div>
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  单会话均消息
                </div>
              </div>
              <div className="card-subtle p-2.5 text-center">
                <div className="text-base font-bold code-font">
                  {stats.avgToolsPerSession}
                </div>
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  单会话工具调用
                </div>
              </div>
              <div className="card-subtle p-2.5 text-center">
                <div className="text-base font-bold code-font text-emerald-400">
                  {fmtCost(stats.cacheSavedUsd)}
                </div>
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  缓存省下费用
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="card p-5 lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Cpu size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">反重力模型消耗排行</h3>
          </div>
          <HorizontalBars
            items={stats.models.slice(0, 10).map((m) => ({
              key: m.model,
              label: m.model,
              subLabel: `${m.sessions} 会话 · ${m.turns} 步`,
              value: m.totalTokens || m.turns,
              valueText: `${fmtTokens(m.totalTokens)} · ${fmtCost(m.estimatedCostUsd)}`,
            }))}
          />
        </div>
      </div>

      {/* Tool Behavior + MCP Server Rank + Top Tools */}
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
              valueText: `${c.count} 次`,
            }))}
          />
        </div>

        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Plug size={16} style={{ color: "var(--accent)" }} />
            <h3 className="text-sm font-semibold m-0">MCP Server 调用排行</h3>
          </div>
          <HorizontalBars
            items={stats.mcpServers.map((m) => ({
              key: m.server,
              label: m.server,
              subLabel: `${m.tools} 个工具`,
              value: m.calls,
              valueText: `${m.calls} 次`,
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
            items={stats.topTools.slice(0, 10).map((t) => ({
              key: t.name,
              label: t.name,
              subLabel: t.errorCount > 0 ? `(${t.errorCount} 失败)` : undefined,
              value: t.count,
              valueText: `${t.count} 次`,
            }))}
          />
        </div>
      </div>

      {/* Daily Trend & 24h Rhythm */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="card p-5 lg:col-span-7 flex flex-col gap-3">
          <h3 className="text-sm font-semibold m-0">反重力每日 Token 轨迹</h3>
          <AreaTrendChart
            data={stats.daily}
            emptyLabel="暂无反重力历史记录，点击右上角「扫描本机」即可自动导入"
          />
        </div>
        <div className="card p-5 lg:col-span-5 flex flex-col gap-3">
          <h3 className="text-sm font-semibold m-0">反重力 24 小时活跃节律</h3>
          <HourlyRhythmChart data={stats.hourly} />
        </div>
      </div>
    </div>
  );
}
