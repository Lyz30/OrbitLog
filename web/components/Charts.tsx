import React from "react";
import type { DailyActivity, HourlyActivity } from "../../shared/types";
import { fmtTokens } from "../api";

export function AreaTrendChart({
  data,
  height = 170,
  emptyLabel = "暂无每日趋势数据",
}: {
  data: DailyActivity[];
  height?: number;
  emptyLabel?: string;
}) {
  if (data.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-xs"
        style={{ height, color: "var(--text-muted)" }}
      >
        {emptyLabel}
      </div>
    );
  }

  const points = data.slice(-30);
  const maxVal = Math.max(1, ...points.map((d) => d.totalTokens));
  const w = 640;
  const h = height;
  const padX = 12;
  const padTop = 14;
  const padBottom = 26;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;

  const coords = points.map((d, i) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (i / (points.length - 1)) * plotW;
    const y = padTop + plotH - (d.totalTokens / maxVal) * plotH;
    return { x, y, d };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
    `L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Daily token trend"
      >
        <defs>
          <linearGradient id="orbitAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH * (1 - ratio);
          return (
            <g key={ratio}>
              <line
                x1={padX}
                x2={w - padX}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="3 4"
              />
              <text
                x={w - padX}
                y={y - 4}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
              >
                {fmtTokens(Math.round(maxVal * ratio))}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="url(#orbitAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {coords.map((c) => (
          <g key={c.d.date}>
            <circle
              cx={c.x}
              cy={c.y}
              r="3.2"
              fill="var(--accent)"
              stroke="var(--bg-card)"
              strokeWidth="1.5"
            >
              <title>
                {`${c.d.date}: ${fmtTokens(c.d.totalTokens)} tokens · ${c.d.sessions} 会话`}
              </title>
            </circle>
          </g>
        ))}
        {coords
          .filter(
            (_, idx) =>
              idx === 0 ||
              idx === coords.length - 1 ||
              idx === Math.floor(coords.length / 2)
          )
          .map((c) => (
            <text
              key={c.d.date + "_lbl"}
              x={c.x}
              y={h - 6}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-muted)"
            >
              {c.d.date.slice(5)}
            </text>
          ))}
      </svg>
    </div>
  );
}

export function HourlyRhythmChart({ data }: { data: HourlyActivity[] }) {
  const maxMsg = Math.max(1, ...data.map((d) => d.messages));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-1 h-28 pt-2">
        {data.map((h) => {
          const pct = Math.max(4, Math.round((h.messages / maxMsg) * 100));
          const isNight = h.hour >= 22 || h.hour <= 4;
          return (
            <div
              key={h.hour}
              className="flex-1 flex flex-col items-center justify-end h-full group"
              title={`${String(h.hour).padStart(2, "0")}:00 — ${h.messages} 条消息 / ${fmtTokens(h.totalTokens)} tokens`}
            >
              <div
                className="w-full rounded-t-sm transition-all duration-200 group-hover:brightness-125"
                style={{
                  height: `${pct}%`,
                  background: isNight
                    ? "linear-gradient(180deg, #f59e0b, var(--accent))"
                    : "var(--accent)",
                  opacity: h.messages === 0 ? 0.14 : 0.88,
                }}
              />
            </div>
          );
        })}
      </div>
      <div
        className="flex justify-between text-[11px] px-0.5"
        style={{ color: "var(--text-muted)" }}
      >
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </div>
  );
}

export function ContributionHeatmap({
  data,
  days = 91,
}: {
  data: DailyActivity[];
  days?: number;
}) {
  const byDate = new Map(data.map((d) => [d.date, d]));
  const maxVal = Math.max(1, ...data.map((d) => d.totalTokens));
  const today = new Date();
  const cells: Array<{ date: string; tokens: number; sessions: number; level: number }> = [];

  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(today.getTime() - i * 86_400_000);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const item = byDate.get(key);
    const tokens = item?.totalTokens ?? 0;
    const ratio = tokens / maxVal;
    const level =
      tokens === 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.75 ? 3 : 4;
    cells.push({
      date: key,
      tokens,
      sessions: item?.sessions ?? 0,
      level,
    });
  }

  const opacities = [0.08, 0.3, 0.52, 0.75, 1];

  return (
    <div className="flex flex-col gap-2">
      <div
        className="grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${Math.ceil(days / 7)}, minmax(0, 1fr))`,
          gridTemplateRows: "repeat(7, 13px)",
          gridAutoFlow: "column",
        }}
      >
        {cells.map((c) => (
          <div
            key={c.date}
            className="rounded-[3px] transition-transform hover:scale-125"
            style={{
              background:
                c.level === 0 ? "var(--border-strong)" : "var(--accent)",
              opacity: opacities[c.level],
            }}
            title={`${c.date}: ${c.sessions} 会话 · ${fmtTokens(c.tokens)} tokens`}
          />
        ))}
      </div>
      <div
        className="flex items-center justify-between text-[11px]"
        style={{ color: "var(--text-muted)" }}
      >
        <span>近 {days} 天活跃轨迹</span>
        <div className="flex items-center gap-1">
          <span>少</span>
          {opacities.map((op, i) => (
            <span
              key={i}
              className="inline-block w-2.5 h-2.5 rounded-[2px]"
              style={{
                background: i === 0 ? "var(--border-strong)" : "var(--accent)",
                opacity: op,
              }}
            />
          ))}
          <span>多</span>
        </div>
      </div>
    </div>
  );
}

export function HorizontalBars({
  items,
}: {
  items: Array<{
    key: string;
    label: string;
    subLabel?: string;
    value: number;
    valueText: string;
    color?: string;
  }>;
}) {
  if (items.length === 0) {
    return (
      <div className="text-xs py-6 text-center" style={{ color: "var(--text-muted)" }}>
        暂无数据
      </div>
    );
  }
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => (
        <div key={item.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="font-medium truncate">
              {item.label}
              {item.subLabel ? (
                <span className="ml-1.5" style={{ color: "var(--text-muted)" }}>
                  {item.subLabel}
                </span>
              ) : null}
            </span>
            <span className="code-font shrink-0" style={{ color: "var(--text-muted)" }}>
              {item.valueText}
            </span>
          </div>
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{ background: "var(--bg-subtle)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(2, (item.value / max) * 100)}%`,
                background: item.color || "var(--accent)",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
