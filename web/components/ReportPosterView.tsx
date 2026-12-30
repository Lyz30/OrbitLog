import React, { useEffect, useState } from "react";
import { Check, Copy, Download, Sparkles } from "lucide-react";
import type { ProviderId, StatsOverview } from "../../shared/types";
import { api, type CurrencyMode, fmtCost, fmtTokens } from "../api";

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

function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + "…").width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return cut + "…";
}

export function ReportPosterView({
  stats: initialStats,
  mode,
  startDate,
  currency,
  onToast,
}: {
  stats: StatsOverview;
  mode: "local" | "demo";
  startDate?: string;
  currency: CurrencyMode;
  onToast: (msg: string) => void;
}) {
  const [scope, setScope] = useState<ProviderId | "all">("all");
  const [scopedStats, setScopedStats] = useState<StatsOverview>(initialStats);
  const [skinId, setSkinId] = useState<string>("nebula");
  const [handleName, setHandleName] = useState<string>("我的 AI 年度轨迹报告");
  const [copiedImg, setCopiedImg] = useState(false);
  const skin = SKINS.find((s) => s.id === skinId) ?? SKINS[0];

  useEffect(() => {
    if (scope === initialStats.activeProvider) {
      setScopedStats(initialStats);
      return;
    }
    let alive = true;
    api
      .stats(mode, { provider: scope, startDate })
      .then((res) => {
        if (alive) setScopedStats(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [scope, mode, startDate, initialStats]);

  const activeProvMeta =
    scope !== "all"
      ? scopedStats.providers.find((p) => p.provider === scope)
      : null;
  const scopeTitle = activeProvMeta
    ? `ORBITLOG · ${activeProvMeta.label.toUpperCase()} 报告`
    : "ORBITLOG · ALL-PLATFORM AI 报告";

  const t = scopedStats.totals;
  const topModels = scopedStats.models.slice(0, 3);
  const topModel = topModels[0]?.model ?? "—";
  const topTool = scopedStats.topTools[0]?.name ?? "—";

  const hourly = scopedStats.hourly;
  const peakHour = hourly.reduce(
    (best, cur) =>
      (cur.requests || cur.messages) > (best.requests || best.messages)
        ? cur
        : best,
    { hour: 22, requests: 0, messages: 0, sessions: 0, totalTokens: 0 }
  );

  const persona =
    peakHour.hour >= 22 || peakHour.hour <= 3
      ? "深夜星轨架构师"
      : t.toolCalls > t.sessions * 4
        ? "全自动 Agent 指挥官"
        : "高频 AI 共创极客";

  const renderPosterCanvas = (): HTMLCanvasElement | null => {
    const W = 1080;
    const H = 1480;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, skin.bg1);
    grad.addColorStop(1, skin.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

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
    const contentW = W - pad * 2;

    ctx.fillStyle = skin.accent;
    ctx.font = '700 26px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(scopeTitle, pad, 118);

    ctx.fillStyle = skin.text;
    ctx.font = '800 62px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(
      fitCanvasText(ctx, handleName || "我的 AI 轨迹报告", contentW),
      pad,
      200
    );

    ctx.fillStyle = skin.muted;
    ctx.font = '500 26px "Segoe UI", "PingFang SC", sans-serif';
    const rangeLabel =
      scopedStats.dateRange.start && scopedStats.dateRange.end
        ? `统计区间 ${scopedStats.dateRange.start} ~ ${scopedStats.dateRange.end}`
        : `生成于 ${new Date().toISOString().slice(0, 10)}`;
    ctx.fillText(
      fitCanvasText(ctx, `${rangeLabel}  ·  称号：${persona}`, contentW),
      pad,
      254
    );

    const boxes = [
      {
        label: "真实消耗 TOKENS",
        val: fmtTokens(t.totalTokens),
        sub: `缓存命中率 ${(t.cacheHitRate * 100).toFixed(1)}%`,
      },
      {
        label: "总请求数",
        val: t.requests.toLocaleString(),
        sub: `活跃 ${t.activeDays} 天 · 连击 ${t.longestStreakDays} 天`,
      },
      {
        label: "总算力成本",
        val: fmtCost(t.estimatedCostUsd, currency),
        sub:
          t.cacheSavedUsd > 0
            ? `Prompt Cache 省下 ${fmtCost(t.cacheSavedUsd, currency)}`
            : `主力模型：${topModel}`,
      },
      {
        label: "归档会话与工具",
        val: t.toolCalls > 0 ? t.toolCalls.toLocaleString() : String(t.sessions),
        sub:
          t.toolCalls > 0
            ? `最爱工具：${topTool}`
            : `完整归档 ${t.sessions} 会话`,
      },
    ];

    const drawRoundRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number
    ) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    const boxW = (contentW - 28) / 2;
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
      ctx.font = '800 54px Consolas, "Segoe UI", monospace';
      ctx.fillText(fitCanvasText(ctx, b.val, boxW - 64), x + 32, y + 132);

      ctx.fillStyle = skin.accent;
      ctx.font = '500 22px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText(fitCanvasText(ctx, b.sub, boxW - 64), x + 32, y + 188);
    });

    // 24h Rhythm card
    const ryY = 825;
    const ryH = 310;
    drawRoundRect(pad, ryY, contentW, ryH, 28);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();

    ctx.fillStyle = skin.text;
    ctx.font = '700 28px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(
      `24 小时活跃节律 · 最高峰 ${String(peakHour.hour).padStart(2, "0")}:00`,
      pad + 34,
      ryY + 56
    );

    const maxHVal = Math.max(1, ...hourly.map((h) => h.requests || h.messages));
    const barAreaW = contentW - 68;
    const barW = barAreaW / 24 - 8;
    hourly.forEach((h, idx) => {
      const v = h.requests || h.messages;
      const bx = pad + 34 + idx * (barW + 8);
      const bh = Math.max(10, (v / maxHVal) * 165);
      const by = ryY + ryH - 54 - bh;
      drawRoundRect(bx, by, barW, bh, 6);
      ctx.fillStyle = skin.accent;
      ctx.globalAlpha = v === 0 ? 0.18 : 0.9;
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
    drawRoundRect(pad, mY, contentW, 195, 28);
    ctx.fillStyle = skin.cardBg;
    ctx.fill();
    ctx.fillStyle = skin.text;
    ctx.font = '700 26px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText("主力模型榜单", pad + 34, mY + 52);

    if (topModels.length === 0) {
      ctx.fillStyle = skin.muted;
      ctx.font = '500 22px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText("暂无模型记录", pad + 34, mY + 102);
    } else {
      topModels.forEach((m, i) => {
        ctx.fillStyle = skin.muted;
        ctx.font = '600 23px Consolas, "PingFang SC", monospace';
        const line = `${i + 1}. ${m.model}   ·   ${fmtTokens(m.totalTokens)} tokens (${m.turns.toLocaleString()} 次)`;
        ctx.fillText(
          fitCanvasText(ctx, line, contentW - 68),
          pad + 34,
          mY + 98 + i * 36
        );
      });
    }

    // Footer
    ctx.fillStyle = skin.muted;
    ctx.font = '500 22px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(
      "Generated locally by OrbitLog · 100% Offline & Open Source",
      pad,
      H - 52
    );

    return canvas;
  };

  const downloadCanvasPng = () => {
    const canvas = renderPosterCanvas();
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `orbitlog-${scope}-poster.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    onToast("高清 PNG 海报已保存！");
  };

  const copyCanvasPng = async () => {
    const canvas = renderPosterCanvas();
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png")
      );
      if (!blob || typeof ClipboardItem === "undefined") {
        throw new Error("当前浏览器不支持直接复制图片，请点击下载 PNG");
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setCopiedImg(true);
      onToast("海报图片已复制到剪贴板，可直接粘贴发送！");
      setTimeout(() => setCopiedImg(false), 1800);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "复制图片失败，请点击导出 PNG"
      );
    }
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
            纯本地 Canvas 渲染 2x 高清长图，绝不上传任何数据，支持按全部平台或任意单一平台生成。
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold">平台视角</label>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as ProviderId | "all")}
            className="w-full px-3 py-2 text-xs rounded-xl outline-none"
            style={{
              background: "var(--bg-subtle)",
              border: "1px solid var(--border)",
              color: "var(--text)",
            }}
          >
            <option value="all">全部平台汇总</option>
            {scopedStats.providers.map((p) => (
              <option key={p.provider} value={p.provider}>
                仅 {p.label} ({fmtTokens(p.totalTokens)})
              </option>
            ))}
          </select>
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
            placeholder="例如：我的 2026 AI 年度报告"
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

        <div className="flex flex-col gap-2">
          <button
            className="btn-primary justify-center py-2.5 text-sm"
            onClick={downloadCanvasPng}
          >
            <Download size={16} />
            导出高清 PNG 海报 (1080×1480)
          </button>
          <button
            className="btn-ghost justify-center py-2 text-xs"
            onClick={copyCanvasPng}
          >
            {copiedImg ? <Check size={14} /> : <Copy size={14} />}
            {copiedImg ? "已复制高清图片" : "复制海报图片到剪贴板"}
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div className="lg:col-span-8 flex justify-center">
        <div
          className="w-full max-w-[540px] rounded-3xl p-8 shadow-2xl flex flex-col gap-5 relative overflow-hidden"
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
              {scopeTitle}
            </div>
            <h2 className="text-2xl font-extrabold mt-2 mb-1 truncate">
              {handleName || "我的 AI 轨迹报告"}
            </h2>
            <div className="text-xs" style={{ color: skin.muted }}>
              称号：{persona} · 最高峰 {String(peakHour.hour).padStart(2, "0")}:00
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            {[
              {
                label: "真实消耗 Tokens",
                val: fmtTokens(t.totalTokens),
                sub: `缓存命中 ${(t.cacheHitRate * 100).toFixed(1)}%`,
              },
              {
                label: "总请求数",
                val: t.requests.toLocaleString(),
                sub: `活跃 ${t.activeDays} 天 · 连击 ${t.longestStreakDays} 天`,
              },
              {
                label: "总算力成本",
                val: fmtCost(t.estimatedCostUsd, currency),
                sub:
                  t.cacheSavedUsd > 0
                    ? `Cache 省下 ${fmtCost(t.cacheSavedUsd, currency)}`
                    : topModel,
              },
              {
                label: "归档会话与工具",
                val:
                  t.toolCalls > 0
                    ? t.toolCalls.toLocaleString()
                    : String(t.sessions),
                sub:
                  t.toolCalls > 0
                    ? `Top: ${topTool}`
                    : `完整归档 ${t.sessions} 会话`,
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
                <div
                  className="text-[11px] font-semibold"
                  style={{ color: skin.muted }}
                >
                  {b.label}
                </div>
                <div className="text-2xl font-extrabold code-font mt-1.5 truncate">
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
                const max = Math.max(
                  1,
                  ...hourly.map((x) => x.requests || x.messages)
                );
                const v = h.requests || h.messages;
                const pct = Math.max(6, Math.round((v / max) * 100));
                return (
                  <div
                    key={h.hour}
                    className="flex-1 rounded-t"
                    style={{
                      height: `${pct}%`,
                      background: skin.accent,
                      opacity: v === 0 ? 0.18 : 0.9,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl p-4" style={{ background: skin.cardBg }}>
            <div className="text-xs font-semibold mb-2">主力模型榜单</div>
            {topModels.length === 0 ? (
              <div className="text-[11px]" style={{ color: skin.muted }}>
                暂无模型记录
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {topModels.map((m, idx) => (
                  <div
                    key={`${m.provider}:${m.model}`}
                    className="text-[11px] code-font truncate"
                    style={{ color: skin.muted }}
                  >
                    {idx + 1}. {m.model} · {fmtTokens(m.totalTokens)} tok (
                    {m.turns.toLocaleString()} 次)
                  </div>
                ))}
              </div>
            )}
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
