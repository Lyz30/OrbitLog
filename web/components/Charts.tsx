import React, { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { DailyActivity, HourlyActivity } from "../../shared/types";
import {
  type CurrencyMode,
  fmtCost,
  fmtRequestsCn,
  fmtTokens,
  fmtTokensCn,
  toLocalDateString,
} from "../api";

type TrendMetric = "tokens" | "cost" | "requests";

export function AreaTrendChart({
  data,
  height = 175,
  emptyLabel = "暂无每日趋势数据",
  showMetricToggle = false,
  currency = "CNY",
}: {
  data: DailyActivity[];
  height?: number;
  emptyLabel?: string;
  showMetricToggle?: boolean;
  currency?: CurrencyMode;
}) {
  const gradId = useId().replace(/:/g, "");
  const [metric, setMetric] = useState<TrendMetric>("tokens");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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

  const points = data.slice(-45);
  const getValue = (d: DailyActivity) =>
    metric === "cost"
      ? d.estimatedCostUsd
      : metric === "requests"
        ? d.requests || d.sessions
        : d.totalTokens;
  const formatVal = (v: number) =>
    metric === "cost"
      ? fmtCost(v, currency)
      : metric === "requests"
        ? `${Math.round(v).toLocaleString()}`
        : fmtTokens(Math.round(v));

  const maxVal = Math.max(metric === "cost" ? 0.01 : 1, ...points.map(getValue));
  const w = 640;
  const h = height;
  const padX = 14;
  const padTop = 14;
  const padBottom = 26;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;

  const coords = points.map((d, i) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (i / (points.length - 1)) * plotW;
    const y = padTop + plotH - (getValue(d) / maxVal) * plotH;
    return { x, y, d };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
    `L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const hovered = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const hitBandW = points.length > 1 ? plotW / (points.length - 1) : plotW;

  return (
    <div className="w-full flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 min-h-[24px] flex-wrap">
        <div
          className="text-[11px] code-font"
          style={{ color: "var(--text-muted)" }}
        >
          {hovered ? (
            <span style={{ color: "var(--text)" }}>
              <strong>{hovered.d.date}</strong> · {fmtTokens(hovered.d.totalTokens)} tok ·{" "}
              {fmtCost(hovered.d.estimatedCostUsd, currency)} ·{" "}
              {(hovered.d.requests || hovered.d.sessions).toLocaleString()} 请求
            </span>
          ) : (
            <span>悬停折线查看每日明细（近 {points.length} 个活跃日）</span>
          )}
        </div>
        {showMetricToggle && (
          <div
            className="flex p-0.5 rounded-lg border"
            style={{
              background: "var(--bg-subtle)",
              borderColor: "var(--border)",
            }}
          >
            {(
              [
                ["tokens", "Token"],
                ["cost", "费用"],
                ["requests", "请求"],
              ] as Array<[TrendMetric, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setMetric(k)}
                className="px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer border-0"
                style={{
                  background: metric === k ? "var(--bg-card)" : "transparent",
                  color: metric === k ? "var(--text)" : "var(--text-muted)",
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Daily activity trend"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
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
                  {formatVal(maxVal * ratio)}
                </text>
              </g>
            );
          })}
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {hovered && (
            <line
              x1={hovered.x}
              x2={hovered.x}
              y1={padTop}
              y2={padTop + plotH}
              stroke="var(--accent)"
              strokeOpacity="0.45"
              strokeDasharray="3 3"
            />
          )}

          {coords.map((c, idx) => {
            const active = idx === hoveredIdx;
            return (
              <g key={c.d.date}>
                <rect
                  x={Math.max(0, c.x - hitBandW / 2)}
                  y={padTop}
                  width={Math.max(10, hitBandW)}
                  height={plotH}
                  fill="transparent"
                  style={{ cursor: "crosshair" }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                />
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={active ? 5 : 2.8}
                  fill="var(--accent)"
                  stroke="var(--bg-card)"
                  strokeWidth={active ? 2.2 : 1.4}
                  style={{ pointerEvents: "none", transition: "r 0.12s ease" }}
                />
              </g>
            );
          })}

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
    </div>
  );
}

export function HourlyRhythmChart({ data }: { data: HourlyActivity[] }) {
  const [hovered, setHovered] = useState<HourlyActivity | null>(null);
  const valOf = (h: HourlyActivity) => h.requests || h.messages;
  const maxVal = Math.max(1, ...data.map(valOf));

  return (
    <div className="flex flex-col gap-2" onMouseLeave={() => setHovered(null)}>
      <div
        className="text-[11px] code-font min-h-[18px]"
        style={{ color: hovered ? "var(--text)" : "var(--text-muted)" }}
      >
        {hovered
          ? `${String(hovered.hour).padStart(2, "0")}:00 ~ ${String(hovered.hour).padStart(2, "0")}:59 · ${valOf(hovered).toLocaleString()} 次请求 · ${fmtTokens(hovered.totalTokens)} tok`
          : "悬停柱条查看各时段活跃详情"}
      </div>
      <div className="flex items-end gap-1 h-28 pt-1">
        {data.map((h) => {
          const v = valOf(h);
          const pct = Math.max(4, Math.round((v / maxVal) * 100));
          const isNight = h.hour >= 22 || h.hour <= 4;
          const isActive = hovered?.hour === h.hour;
          return (
            <div
              key={h.hour}
              onMouseEnter={() => setHovered(h)}
              className="flex-1 flex flex-col items-center justify-end h-full cursor-pointer"
            >
              <div
                className="w-full rounded-t-sm transition-all duration-150"
                style={{
                  height: `${pct}%`,
                  background: isNight
                    ? "linear-gradient(180deg, #f59e0b, var(--accent))"
                    : "var(--accent)",
                  opacity: isActive ? 1 : v === 0 ? 0.14 : 0.84,
                  transform: isActive ? "scaleY(1.04)" : "none",
                  transformOrigin: "bottom",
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

const WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function parseYmdLocal(ymd: string): Date | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

/**
 * Adaptive calendar usage heatmap that responds dynamically to the selected dateRange:
 * - "7d": 7-day detailed daily heat cards
 * - "30d": 30-day calendar heat matrix (Mon..Sun rows with date numbers)
 * - "90d": ~14-week compact heatmap
 * - "1y": 53-week annual heatmap
 * - "all": exact span from earliest active date (min 13 weeks) up to today
 */
export function AnnualUsageHeatmap({
  data,
  dateRange = "all",
  earliestDate = null,
  currency = "CNY",
}: {
  data: DailyActivity[];
  dateRange?: "all" | "7d" | "30d" | "90d" | "1y";
  earliestDate?: string | null;
  currency?: CurrencyMode;
}) {
  const [hovered, setHovered] = useState<{
    date: string;
    tokens: number;
    requests: number;
    costUsd: number;
  } | null>(null);

  const byDate = new Map(data.map((d) => [d.date, d]));

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMs = today.getTime();

  // Compute exact inclusive start date of the selected range
  let rangeStart = new Date(todayMs);
  if (dateRange === "7d") {
    rangeStart.setDate(rangeStart.getDate() - 6);
  } else if (dateRange === "30d") {
    rangeStart.setDate(rangeStart.getDate() - 29);
  } else if (dateRange === "90d") {
    rangeStart.setDate(rangeStart.getDate() - 89);
  } else if (dateRange === "1y") {
    rangeStart.setDate(rangeStart.getDate() - 364);
  } else {
    // "all": align to earliest data point (at least 90 days so sparse data still looks balanced)
    const parsedEarliest = earliestDate ? parseYmdLocal(earliestDate) : null;
    const minFallback = new Date(todayMs);
    minFallback.setDate(minFallback.getDate() - 89);
    if (parsedEarliest && parsedEarliest.getTime() < minFallback.getTime()) {
      rangeStart = parsedEarliest;
    } else if (parsedEarliest) {
      rangeStart = parsedEarliest;
    } else {
      rangeStart = new Date(todayMs);
      rangeStart.setDate(rangeStart.getDate() - 364);
    }
  }
  rangeStart.setHours(0, 0, 0, 0);
  const rangeStartMs = rangeStart.getTime();

  // Build exact days in [rangeStart, today] for summary totals & color scale
  interface DayDatum {
    date: string;
    dt: Date;
    tokens: number;
    requests: number;
    costUsd: number;
    inRange: boolean;
    level: number;
  }

  let windowTokens = 0;
  let windowReqs = 0;
  let windowCostUsd = 0;
  const activeVals: number[] = [];

  for (let ms = rangeStartMs; ms <= todayMs; ms += 86_400_000) {
    const dt = new Date(ms);
    const key = toLocalDateString(dt);
    const item = byDate.get(key);
    if (item) {
      windowTokens += item.totalTokens;
      windowReqs += item.requests || item.sessions;
      windowCostUsd += item.estimatedCostUsd;
      if (item.totalTokens > 0) activeVals.push(item.totalTokens);
    }
  }

  activeVals.sort((a, b) => a - b);
  const scaleRef =
    activeVals.length > 0
      ? activeVals[
          Math.min(activeVals.length - 1, Math.floor(activeVals.length * 0.92))
        ]
      : 1;

  const toLevel = (tokens: number): number => {
    if (tokens <= 0) return 0;
    const ratio = tokens / Math.max(1, scaleRef);
    return ratio < 0.2 ? 1 : ratio < 0.45 ? 2 : ratio < 0.75 ? 3 : 4;
  };

  const opacities = [0.09, 0.3, 0.54, 0.78, 1];
  const rangeStartStr = toLocalDateString(rangeStart);
  const rangeEndStr = toLocalDateString(today);

  // Header strip shared by all views
  const headerBar = (
    <div className="flex items-baseline justify-between flex-wrap gap-2">
      <div className="flex items-baseline gap-2.5 flex-wrap">
        <span className="text-xs font-semibold code-font">
          {rangeStartStr} – {rangeEndStr}
        </span>
        <span
          className="text-xs code-font"
          style={{ color: "var(--text-muted)" }}
        >
          {fmtTokensCn(windowTokens)} · {fmtRequestsCn(windowReqs)} ·{" "}
          {fmtCost(windowCostUsd, currency)}
        </span>
      </div>
      <div
        className="text-[11px] code-font min-h-[16px]"
        style={{ color: hovered ? "var(--text)" : "var(--text-muted)" }}
      >
        {hovered
          ? `${hovered.date} · ${fmtTokens(hovered.tokens)} tok · ${hovered.requests.toLocaleString()} 请求 · ${fmtCost(hovered.costUsd, currency)}`
          : "悬停方块查看当日用量"}
      </div>
    </div>
  );

  const legendFooter = (label: string) => (
    <div
      className="flex items-center justify-between text-[11px]"
      style={{ color: "var(--text-muted)" }}
    >
      <span>{label}</span>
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
  );

  // View 1: 7-day spacious daily heat cards
  if (dateRange === "7d") {
    const days7: DayDatum[] = [];
    for (let ms = rangeStartMs; ms <= todayMs; ms += 86_400_000) {
      const dt = new Date(ms);
      const key = toLocalDateString(dt);
      const item = byDate.get(key);
      const tokens = item?.totalTokens ?? 0;
      days7.push({
        date: key,
        dt,
        tokens,
        requests: item ? item.requests || item.sessions : 0,
        costUsd: item?.estimatedCostUsd ?? 0,
        inRange: true,
        level: toLevel(tokens),
      });
    }

    return (
      <div className="flex flex-col gap-3" onMouseLeave={() => setHovered(null)}>
        {headerBar}
        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
          {days7.map((c) => {
            const dow = WEEKDAY_NAMES[(c.dt.getDay() + 6) % 7];
            const heatAlpha =
              c.level === 0
                ? 0.04
                : c.level === 1
                  ? 0.14
                  : c.level === 2
                    ? 0.24
                    : c.level === 3
                      ? 0.36
                      : 0.5;
            return (
              <div
                key={c.date}
                onMouseEnter={() => setHovered(c)}
                className="rounded-xl p-3 flex flex-col gap-1.5 transition-transform hover:-translate-y-0.5 cursor-pointer border"
                style={{
                  background: `color-mix(in srgb, var(--accent) ${Math.round(heatAlpha * 100)}%, var(--bg-subtle))`,
                  borderColor:
                    hovered?.date === c.date
                      ? "var(--accent)"
                      : "var(--border)",
                }}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold code-font">{c.date.slice(5)}</span>
                  <span style={{ color: "var(--text-muted)" }}>{dow}</span>
                </div>
                <div className="text-base font-bold code-font">
                  {c.tokens > 0 ? fmtTokens(c.tokens) : "—"}
                </div>
                <div
                  className="text-[10px] code-font truncate"
                  style={{ color: "var(--text-muted)" }}
                >
                  {c.requests > 0
                    ? `${c.requests.toLocaleString()} 请求 · ${fmtCost(c.costUsd, currency)}`
                    : "无记录"}
                </div>
              </div>
            );
          })}
        </div>
        {legendFooter("最近 7 天每日用量热力卡片")}
      </div>
    );
  }

  // View 2: 30-day calendar matrix (Mon..Sun columns x ~5 rows with day numbers)
  if (dateRange === "30d") {
    const startDow = (rangeStart.getDay() + 6) % 7;
    const gridStart = new Date(rangeStartMs - startDow * 86_400_000);
    const todayDow = (today.getDay() + 6) % 7;
    const gridEnd = new Date(todayMs + (6 - todayDow) * 86_400_000);
    const cells: DayDatum[] = [];

    for (let ms = gridStart.getTime(); ms <= gridEnd.getTime(); ms += 86_400_000) {
      const dt = new Date(ms);
      const key = toLocalDateString(dt);
      const inRange = ms >= rangeStartMs && ms <= todayMs;
      const item = inRange ? byDate.get(key) : undefined;
      const tokens = item?.totalTokens ?? 0;
      cells.push({
        date: key,
        dt,
        tokens,
        requests: item ? item.requests || item.sessions : 0,
        costUsd: item?.estimatedCostUsd ?? 0,
        inRange,
        level: inRange ? toLevel(tokens) : 0,
      });
    }

    return (
      <div className="flex flex-col gap-3" onMouseLeave={() => setHovered(null)}>
        {headerBar}
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAY_NAMES.map((w) => (
            <div
              key={w}
              className="text-[10px] text-center font-medium pb-0.5"
              style={{ color: "var(--text-muted)" }}
            >
              {w}
            </div>
          ))}
          {cells.map((c) => {
            const heatPct =
              !c.inRange || c.level === 0
                ? 0
                : c.level === 1
                  ? 18
                  : c.level === 2
                    ? 34
                    : c.level === 3
                      ? 52
                      : 72;
            return (
              <div
                key={c.date}
                onMouseEnter={() => {
                  if (c.inRange) setHovered(c);
                }}
                className="rounded-lg px-2 py-1.5 min-h-[44px] flex flex-col justify-between transition-all border"
                style={{
                  opacity: c.inRange ? 1 : 0.2,
                  cursor: c.inRange ? "pointer" : "default",
                  background:
                    heatPct > 0
                      ? `color-mix(in srgb, var(--accent) ${heatPct}%, var(--bg-subtle))`
                      : "var(--bg-subtle)",
                  borderColor:
                    hovered?.date === c.date
                      ? "var(--accent)"
                      : "var(--border)",
                }}
              >
                <span
                  className="text-[10px] code-font leading-none"
                  style={{ color: "var(--text-muted)" }}
                >
                  {c.dt.getDate() === 1 ? `${c.dt.getMonth() + 1}月1日` : c.date.slice(5)}
                </span>
                <span className="text-[11px] font-bold code-font truncate mt-1">
                  {c.inRange && c.tokens > 0 ? fmtTokens(c.tokens) : ""}
                </span>
              </div>
            );
          })}
        </div>
        {legendFooter("最近 30 天日历用量热力矩阵")}
      </div>
    );
  }

  // View 3: Multi-week GitHub/CC-Switch column heatmap ("90d", "1y", "all")
  const startDow = (rangeStart.getDay() + 6) % 7;
  const startMonday = new Date(rangeStartMs - startDow * 86_400_000);
  const todayDow = (today.getDay() + 6) % 7;
  const endSunday = new Date(todayMs + (6 - todayDow) * 86_400_000);
  const weeks = Math.max(
    1,
    Math.round((endSunday.getTime() - startMonday.getTime()) / (7 * 86_400_000)) + 1
  );

  const cells: DayDatum[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const dt = new Date(startMonday.getTime() + i * 86_400_000);
    const ms = dt.getTime();
    const key = toLocalDateString(dt);
    const inRange = ms >= rangeStartMs && ms <= todayMs;
    const item = inRange ? byDate.get(key) : undefined;
    const tokens = item?.totalTokens ?? 0;
    cells.push({
      date: key,
      dt,
      tokens,
      requests: item ? item.requests || item.sessions : 0,
      costUsd: item?.estimatedCostUsd ?? 0,
      inRange,
      level: inRange ? toLevel(tokens) : 0,
    });
  }

  const monthLabels: Array<{ col: number; label: string }> = [];
  let lastMonth = -1;
  for (let col = 0; col < weeks; col++) {
    const dt = new Date(startMonday.getTime() + col * 7 * 86_400_000);
    const m = dt.getMonth();
    if (m !== lastMonth) {
      monthLabels.push({ col, label: `${m + 1}月` });
      lastMonth = m;
    }
  }

  const cellSize = weeks <= 18 ? 16 : 13;

  return (
    <div className="flex flex-col gap-3" onMouseLeave={() => setHovered(null)}>
      {headerBar}

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1 min-w-full">
          {/* Month labels row */}
          <div className="flex items-center pl-8">
            <div
              className="grid flex-1 gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${weeks}, minmax(${cellSize - 2}px, 1fr))`,
              }}
            >
              {Array.from({ length: weeks }, (_, col) => {
                const hit = monthLabels.find((m) => m.col === col);
                return (
                  <div
                    key={col}
                    className="text-[10px] leading-none whitespace-nowrap"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {hit ? hit.label : ""}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Weekday labels + week grid */}
          <div className="flex gap-1.5 items-stretch">
            <div
              className="w-7 shrink-0 grid text-[10px] leading-none items-center"
              style={{
                gridTemplateRows: `repeat(7, ${cellSize}px)`,
                gap: "3px",
                color: "var(--text-muted)",
              }}
            >
              <span>周一</span>
              <span />
              <span>周三</span>
              <span />
              <span>周五</span>
              <span />
              <span>周日</span>
            </div>

            <div
              className="grid flex-1 gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${weeks}, minmax(${cellSize - 2}px, 1fr))`,
                gridTemplateRows: `repeat(7, ${cellSize}px)`,
                gridAutoFlow: "column",
              }}
            >
              {cells.map((c) => (
                <div
                  key={c.date}
                  onMouseEnter={() => {
                    if (c.inRange) setHovered(c);
                  }}
                  className="rounded-[3px] transition-transform hover:scale-125"
                  style={{
                    cursor: c.inRange ? "pointer" : "default",
                    background:
                      c.level === 0 ? "var(--border-strong)" : "var(--accent)",
                    opacity: !c.inRange ? 0.03 : opacities[c.level],
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {legendFooter(
        dateRange === "90d"
          ? `最近 90 天（${weeks} 周）每日用量热力图`
          : dateRange === "1y"
            ? `最近 1 年（${weeks} 周）每日用量热力图`
            : `全部历史（共 ${weeks} 周）每日用量热力图`
      )}
    </div>
  );
}

export function HorizontalBars({
  items,
  onSelect,
}: {
  items: Array<{
    key: string;
    label: string;
    subLabel?: string;
    value: number;
    valueText: string;
    color?: string;
  }>;
  onSelect?: (key: string) => void;
}) {
  if (items.length === 0) {
    return (
      <div
        className="text-xs py-6 text-center"
        style={{ color: "var(--text-muted)" }}
      >
        暂无数据
      </div>
    );
  }
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="flex flex-col gap-2">
      {items.map((item) => {
        const clickable = Boolean(onSelect);
        return (
          <div
            key={item.key}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onSelect?.(item.key) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect?.(item.key);
                    }
                  }
                : undefined
            }
            className={`flex flex-col gap-1 rounded-lg px-1.5 py-1 -mx-1.5 transition-colors ${
              clickable ? "cursor-pointer hover:bg-white/5" : ""
            }`}
            title={clickable ? `点击筛选「${item.label}」` : undefined}
          >
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-medium truncate flex items-center gap-1">
                <span className="truncate">{item.label}</span>
                {item.subLabel ? (
                  <span
                    className="shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {item.subLabel}
                  </span>
                ) : null}
              </span>
              <span
                className="code-font shrink-0 inline-flex items-center gap-0.5"
                style={{ color: "var(--text-muted)" }}
              >
                {item.valueText}
                {clickable && <ChevronRight size={12} className="opacity-60" />}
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
        );
      })}
    </div>
  );
}
