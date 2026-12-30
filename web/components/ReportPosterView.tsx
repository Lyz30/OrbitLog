import React, { useState } from "react";
import { Download, Sparkles } from "lucide-react";
import type { StatsOverview } from "../../shared/types";
import { fmtCost, fmtTokens } from "../api";

interface PosterSkin {
  id: string;
  name: string;
  bg1: string;
  bg2: string;
  accent: string;
  text: string;
  muted: string;
  cardBg: string;
}

const SKINS: PosterSkin[] = [
  {
    id: "nebula",
    name: "星云深紫",
    bg1: "#0f0c24",
    bg2: "#1f1645",
    accent: "#9b87ff",
    text: "#f8fafc",
    muted: "#a8b0d3",
    cardBg: "rgba(255,255,255,0.06)",
  },
  {
    id: "aurora",
    name: "极光深青",
    bg1: "#071a21",
    bg2: "#0d303c",
    accent: "#2dd4bf",
    text: "#f0fdfa",
    muted: "#99c2cc",
    cardBg: "rgba(255,255,255,0.06)",
  },
  {
    id: "solar",
    name: "琥珀日落",
    bg1: "#1d120b",
    bg2: "#3a2110",
    accent: "#fbbf24",
    text: "#fffbeb",
    muted: "#d6b892",
    cardBg: "rgba(255,255,255,0.07)",
  },
  {
    id: "paper",
    name: "极简画报白",
    bg1: "#f8f9fc",
    bg2: "#eceff7",
    accent: "#635bff",
    text: "#111827",
    muted: "#5b6478",
    cardBg: "rgba(15,23,42,0.045)",
  },
];

export function ReportPosterView({
  stats,
  onToast,
}: {
  stats: StatsOverview;
  onToast: (msg: string) => void;
}) {
  const [scope, setScope] = useState<"all" | "antigravity">("antigravity");
  const [skinId, setSkinId] = useState<string>("nebula");
  const [handleName, setHandleName] = useState<string>("AI 轨迹报告");
  const skin = SKINS.find((s) => s.id === skinId) ?? SKINS[0];

  const isAgy = scope === "antigravity";
  const sessions = isAgy ? stats.antigravity.sessions : stats.totals.sessions;
  const totalTokens = isAgy
    ? stats.antigravity.totalTokens
    : stats.totals.totalTokens;
  const cost = isAgy
    ? stats.antigravity.estimatedCostUsd
    : stats.totals.estimatedCostUsd;
  const cacheSaved = isAgy
    ? stats.antigravity.cacheSavedUsd
    : stats.totals.cacheSavedUsd;
  const toolCalls = isAgy ? stats.antigravity.toolCalls : stats.totals.toolCalls;
  const cacheHit = isAgy
    ? stats.antigravity.cacheHitRate
    : stats.totals.cacheHitRate;
  const topModel = isAgy
    ? stats.antigravity.models[0]?.model ?? "—"
    : stats.models[0]?.model ?? "—";
  const topTool = isAgy
    ? stats.antigravity.topTools[0]?.name ?? "—"
    : stats.topTools[0]?.name ?? "—";

  const hourly = isAgy ? stats.antigravity.hourly : stats.hourly;
  const peakHour = hourly.reduce(
    (best, cur) => (cur.messages > best.messages ? cur : best),
    { hour: 22, messages: 0, sessions: 0, totalTokens: 0 }
  );

  const persona =
    peakHour.hour >= 22 || peakHour.hour <= 3
      ? "深夜星轨架构师"
      : toolCalls > sessions * 4
        ? "全自动 Agent 指挥官"
        : "高频 AI 共创极客";

  const downloadCanvasPng = () => {
    const W = 1080;
    const H = 1480;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, skin.bg1);
    grad.addColorStop(1, skin.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative orbit rings
    ctx.save();
    ctx.strokeStyle = skin.accent;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W - 120, 160, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W - 120, 160, 380, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const pad = 76;
    ctx.fillStyle = skin.accent;
    ctx.font = '700 26px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(
      isAgy ? "ORBITLOG · ANTIGRAVITY 反重力报告" : "ORBITLOG · ALL-PLATFORM AI 报告",
      pad,
      118
    );

    ctx.fillStyle = skin.text;
    ctx.font = '800 62px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(handleName || "我的 AI 轨迹报告", pad, 200);

    ctx.fillStyle = skin.muted;
    ctx.font = '500 26px "Segoe UI", "PingFang SC", sans-serif';
    const rangeLabel =
      stats.dateRange.start && stats.dateRange.end
        ? `统计区间 ${stats.dateRange.start} ~ ${stats.dateRange.end}`
        : `生成于 ${new Date().toISOString().slice(0, 10)}`;
    ctx.fillText(`${rangeLabel}  ·  称号：${persona}`, pad, 254);

    // 4 metric boxes
    const boxes = [
      { label: "累计 TOKEN 轨迹", val: fmtTokens(totalTokens), sub: `缓存命中 ${(cacheHit * 100).toFixed(1)}%` },
      { label: "对话与任务会话", val: String(sessions), sub: isAgy ? `子代理 ${stats.antigravity.subagentSessions} · 产物 ${stats.antigravity.artifacts}` : `活跃 ${stats.totals.activeDays} 天 · 连击 ${stats.totals.longestStreakDays} 天` },
      { label: "AGENT 工具调用", val: toolCalls.toLocaleString(), sub: `最爱工具：${topTool}` },
      { label: "估算算力价值", val: fmtCost(cost), sub: cacheSaved > 0 ? `Prompt Cache 省下 ${fmtCost(cacheSaved)}` : `主力模型：${topModel}` },
    ];

    const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    const boxW = (W - pad * 2 - 28) / 2;
    const boxH = 225;
    boxes.forEach((b, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = pad + col * (boxW + 28);
      const y = 320 + row * (boxH + 28);
      drawRoundRect(x, y, boxW, boxH, 28);
      ctx.fillStyle = skin.cardBg;
      ctx.fill();
      ctx.strokeStyle = skin.accent;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = skin.muted;
      ctx.font = '600 22px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText(b.label, x + 32, y + 54);

      ctx.fillStyle = skin.text;
      ctx.font = '800 58px Consolas, "Segoe UI", monospace';
      ctx.fillText(b.val, x + 32, y + 132);

      ctx.fillStyle = skin.accent;
      ctx.font = '500 22px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText(b.sub.slice(0, 30), x + 32, y + 188);
    });

    // 24h Rhythm card
    const ryY = 825;
    const ryH = 310;
    drawRoundRect(pad, ryY, W - pad * 2, ryH, 28);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();

    ctx.fillStyle = skin.text;
    ctx.font = '700 28px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(
      `24 小时活跃节律 · 最高峰 ${String(peakHour.hour).padStart(2, "0")}:00`,
      pad + 34,
      ryY + 56
    );

    const maxHMsg = Math.max(1, ...hourly.map((h) => h.messages));
    const barAreaW = W - pad * 2 - 68;
    const barW = barAreaW / 24 - 8;
    hourly.forEach((h, idx) => {
      const bx = pad + 34 + idx * (barW + 8);
      const bh = Math.max(10, (h.messages / maxHMsg) * 165);
      const by = ryY + ryH - 54 - bh;
      drawRoundRect(bx, by, barW, bh, 6);
      ctx.fillStyle = skin.accent;
      ctx.globalAlpha = h.messages === 0 ? 0.18 : 0.9;
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    ctx.fillStyle = skin.muted;
    ctx.font = '500 20px Consolas, monospace';
    ctx.fillText("00:00", pad + 34, ryY + ryH - 22);
    ctx.fillText("12:00", pad + 34 + barAreaW / 2 - 28, ryY + ryH - 22);
    ctx.fillText("23:00", pad + 34 + barAreaW - 58, ryY + ryH - 22);

    // Top models summary box
    const mY = 1170;
    drawRoundRect(pad, mY, W - pad * 2, 195, 28);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.fillStyle = skin.text;
    ctx.font = '700 26px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText("主力模型榜单", pad + 34, mY + 52);

    const topModels = (isAgy ? stats.antigravity.models : stats.models).slice(0, 3);
    topModels.forEach((m, i) => {
      ctx.fillStyle = skin.muted;
      ctx.font = '600 23px Consolas, "PingFang SC", monospace';
      ctx.fillText(
        `${i + 1}. ${m.model}   ·   ${fmtTokens(m.totalTokens)} tokens (${m.turns} 轮)`,
        pad + 34,
        mY + 98 + i * 36
      );
    });

    // Footer
    ctx.fillStyle = skin.muted;
    ctx.font = '500 22px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText("Generated locally by OrbitLog · 100% Offline & Open Source", pad, H - 52);

    const link = document.createElement("a");
    link.download = `orbitlog-${scope}-poster.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    onToast("高清 PNG 海报已保存！");
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Controls */}
      <div className="card p-5 lg:col-span-4 flex flex-col gap-5">
        <div>
          <h3 className="text-base font-bold m-0 flex items-center gap-2">
            <Sparkles size={17} style={{ color: "var(--accent)" }} />
            AI 轨迹海报工坊
          </h3>
          <p className="text-xs mt-1 m-0" style={{ color: "var(--text-muted)" }}>
            纯本地 Canvas 渲染 2x 高清长图，绝不上传任何聊天数据，一键保存发群或社媒。
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold">统计视角</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setScope("antigravity")}
              className={scope === "antigravity" ? "btn-primary justify-center" : "btn-ghost justify-center"}
            >
              反重力专项
            </button>
            <button
              onClick={() => setScope("all")}
              className={scope === "all" ? "btn-primary justify-center" : "btn-ghost justify-center"}
            >
              全平台汇总
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold">海报主标题</label>
          <input
            value={handleName}
            onChange={(e) => setHandleName(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl outline-none"
            style={{
              background: "var(--bg-subtle)",
              border: "1px solid var(--border)",
              color: "var(--text)",
            }}
            placeholder="例如：我的 2026 反重力年报"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold">海报皮肤</label>
          <div className="grid grid-cols-2 gap-2">
            {SKINS.map((s) => (
              <button
                key={s.id}
                onClick={() => setSkinId(s.id)}
                className="p-2.5 rounded-xl text-xs font-medium cursor-pointer flex items-center gap-2"
                style={{
                  background: "var(--bg-subtle)",
                  color: "var(--text)",
                  border:
                    s.id === skin.id
                      ? "1.5px solid var(--accent)"
                      : "1px solid var(--border)",
                }}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${s.bg1}, ${s.accent})`,
                  }}
                />
                {s.name}
              </button>
            ))}
          </div>
        </div>

        <button
          className="btn-primary justify-center py-2.5 text-sm"
          onClick={downloadCanvasPng}
        >
          <Download size={16} />
          导出高清 PNG 海报 (1080×1480)
        </button>
      </div>

      {/* Live Preview */}
      <div className="lg:col-span-8 flex justify-center">
        <div
          className="w-full max-w-[540px] rounded-3xl p-8 shadow-2xl flex flex-col gap-6 relative overflow-hidden"
          style={{
            background: `linear-gradient(145deg, ${skin.bg1}, ${skin.bg2})`,
            color: skin.text,
          }}
        >
          <div>
            <div
              className="text-xs font-bold tracking-widest uppercase"
              style={{ color: skin.accent }}
            >
              {isAgy
                ? "ORBITLOG · ANTIGRAVITY 反重力报告"
                : "ORBITLOG · ALL-PLATFORM AI 报告"}
            </div>
            <h2 className="text-2xl font-extrabold mt-2 mb-1">{handleName}</h2>
            <div className="text-xs" style={{ color: skin.muted }}>
              称号：{persona} · 最高峰 {String(peakHour.hour).padStart(2, "0")}:00
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            {[
              {
                label: "累计 Token",
                val: fmtTokens(totalTokens),
                sub: `缓存命中 ${(cacheHit * 100).toFixed(1)}%`,
              },
              {
                label: "归档会话",
                val: String(sessions),
                sub: isAgy
                  ? `子代理 ${stats.antigravity.subagentSessions} · Artifacts ${stats.antigravity.artifacts}`
                  : `活跃 ${stats.totals.activeDays} 天`,
              },
              {
                label: "Agent 工具调用",
                val: toolCalls.toLocaleString(),
                sub: `Top: ${topTool}`,
              },
              {
                label: "估算算力价值",
                val: fmtCost(cost),
                sub:
                  cacheSaved > 0
                    ? `Cache 省下 ${fmtCost(cacheSaved)}`
                    : topModel,
              },
            ].map((b) => (
              <div
                key={b.label}
                className="rounded-2xl p-4"
                style={{
                  background: skin.cardBg,
                  border: `1px solid ${skin.accent}33`,
                }}
              >
                <div className="text-[11px] font-semibold" style={{ color: skin.muted }}>
                  {b.label}
                </div>
                <div className="text-2xl font-extrabold code-font mt-1.5">
                  {b.val}
                </div>
                <div
                  className="text-[11px] mt-1.5 truncate"
                  style={{ color: skin.accent }}
                >
                  {b.sub}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl p-4" style={{ background: skin.cardBg }}>
            <div className="text-xs font-semibold mb-2">24 小时活跃节律</div>
            <div className="flex items-end gap-1 h-20">
              {hourly.map((h) => {
                const max = Math.max(1, ...hourly.map((x) => x.messages));
                const pct = Math.max(6, Math.round((h.messages / max) * 100));
                return (
                  <div
                    key={h.hour}
                    className="flex-1 rounded-t"
                    style={{
                      height: `${pct}%`,
                      background: skin.accent,
                      opacity: h.messages === 0 ? 0.18 : 0.9,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div
            className="text-[11px] flex justify-between"
            style={{ color: skin.muted }}
          >
            <span>Generated locally by OrbitLog</span>
            <span>100% Offline · Open Source</span>
          </div>
        </div>
      </div>
    </div>
  );
}
