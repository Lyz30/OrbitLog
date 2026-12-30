import React, { useCallback, useEffect, useState } from "react";
import {
  Database,
  Image as ImageIcon,
  LayoutDashboard,
  MessageSquareText,
  Moon,
  Orbit,
  RefreshCw,
  Sparkles,
  Sun,
} from "lucide-react";
import type { ProviderId, StatsOverview } from "../shared/types";
import { api } from "./api";
import { AntigravityView } from "./components/AntigravityView";
import { DashboardView } from "./components/DashboardView";
import { ImportExportView } from "./components/ImportExportView";
import { ReportPosterView } from "./components/ReportPosterView";
import { SessionsView } from "./components/SessionsView";

type TabId = "overview" | "antigravity" | "sessions" | "poster" | "hub";
type DateRangePreset = "all" | "7d" | "30d" | "90d";

function presetToStartDate(preset: DateRangePreset): string | undefined {
  if (preset === "all") return undefined;
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const dt = new Date(Date.now() - days * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

const ACCENTS = [
  { name: "星轨紫", hex: "#7c6af7" },
  { name: "反重力青", hex: "#14b8a6" },
  { name: "晴空蓝", hex: "#3b82f6" },
  { name: "绯樱粉", hex: "#ec4899" },
  { name: "琥珀橙", hex: "#f59e0b" },
  { name: "松林绿", hex: "#10b981" },
  { name: "赤霞红", hex: "#ef4444" },
  { name: "靛蓝灰", hex: "#6366f1" },
];

export function App() {
  const [tab, setTab] = useState<TabId>("overview");
  const [mode, setMode] = useState<"local" | "demo">("local");
  const [dateRange, setDateRange] = useState<DateRangePreset>("all");
  const [sessionFilterProvider, setSessionFilterProvider] = useState<
    ProviderId | "all"
  >("all");
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [themeMode, setThemeMode] = useState<"dark" | "light">(() =>
    (localStorage.getItem("orbitlog_theme") as "dark" | "light") || "dark"
  );
  const [accent, setAccent] = useState<string>(
    () => localStorage.getItem("orbitlog_accent") || ACCENTS[0].hex
  );

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === "light") root.classList.add("light");
    else root.classList.remove("light");
    localStorage.setItem("orbitlog_theme", themeMode);
  }, [themeMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-soft", `${accent}24`);
    localStorage.setItem("orbitlog_accent", accent);
  }, [accent]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const loadStats = useCallback(
    async (targetMode: "local" | "demo", preset: DateRangePreset = "all") => {
      setLoading(true);
      try {
        const data = await api.stats(targetMode, presetToStartDate(preset));
        setStats(data);
        return data;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Auto-detect whether local sessions exist; fall back cleanly to Demo Mode if empty
  useEffect(() => {
    api
      .health()
      .then((h) => {
        const initialMode = h.localSessions > 0 ? "local" : "demo";
        setMode(initialMode);
        return loadStats(initialMode, "all");
      })
      .catch(() => loadStats("demo", "all"));
  }, [loadStats]);

  const handleModeSwitch = (nextMode: "local" | "demo") => {
    setMode(nextMode);
    loadStats(nextMode, dateRange);
  };

  const handleRangeChange = (nextRange: DateRangePreset) => {
    setDateRange(nextRange);
    loadStats(mode, nextRange);
  };

  const handleQuickScan = async () => {
    setScanning(true);
    try {
      const summary = await api.scan(false);
      setMode("local");
      await loadStats("local", dateRange);
      showToast(
        `本机扫描完成：共 ${summary.totalSessions} 会话（本次更新 ${summary.imported} 条）`
      );
    } catch (err) {
      showToast(`扫描出错：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const navItems: Array<{ id: TabId; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: "overview", label: "总览看板", icon: LayoutDashboard },
    { id: "antigravity", label: "反重力统计", icon: Sparkles },
    { id: "sessions", label: "会话与检索", icon: MessageSquareText },
    { id: "poster", label: "年度报告海报", icon: ImageIcon },
    { id: "hub", label: "数据与 MCP", icon: Database },
  ];

  return (
    <div className="flex h-full overflow-hidden">
      {/* Sidebar */}
      <aside
        className="w-60 shrink-0 flex flex-col justify-between p-4 border-r"
        style={{
          background: "var(--bg-elevated)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex flex-col gap-5">
          {/* Logo */}
          <div className="flex items-center gap-2.5 px-1">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shadow-md"
              style={{ background: "var(--accent)", color: "#fff" }}
            >
              <Orbit size={20} />
            </div>
            <div>
              <div className="font-extrabold text-sm tracking-tight leading-none">
                OrbitLog
              </div>
              <div
                className="text-[11px] mt-1"
                style={{ color: "var(--text-muted)" }}
              >
                AI 记忆与反重力归档
              </div>
            </div>
          </div>

          {/* Nav */}
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all text-left border-0"
                  style={{
                    background: active ? "var(--accent-soft)" : "transparent",
                    color: active ? "var(--accent)" : "var(--text)",
                  }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                  {item.id === "antigravity" && stats && (
                    <span
                      className="ml-auto text-[10px] code-font px-1.5 py-0.5 rounded-full"
                      style={{
                        background: "var(--bg-subtle)",
                        color: "var(--text-muted)",
                      }}
                    >
                      {stats.antigravity.sessions}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Theme & 8 Accent Colors (Moect-inspired personal touch) */}
        <div
          className="pt-4 border-t flex flex-col gap-3"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
              主题色
            </span>
            <button
              className="btn-ghost py-1 px-2 text-xs"
              onClick={() =>
                setThemeMode((m) => (m === "dark" ? "light" : "dark"))
              }
            >
              {themeMode === "dark" ? <Sun size={13} /> : <Moon size={13} />}
              {themeMode === "dark" ? "浅色" : "深色"}
            </button>
          </div>
          <div className="grid grid-cols-8 gap-1.5">
            {ACCENTS.map((c) => (
              <button
                key={c.hex}
                title={c.name}
                onClick={() => setAccent(c.hex)}
                className="w-5 h-5 rounded-full cursor-pointer border-0 transition-transform hover:scale-110"
                style={{
                  background: c.hex,
                  outline: accent === c.hex ? "2px solid var(--text)" : "none",
                  outlineOffset: "2px",
                }}
              />
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header
          className="h-14 shrink-0 px-6 border-b flex items-center justify-between gap-4"
          style={{
            background: "var(--bg-elevated)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-bold m-0">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            {mode === "demo" && (
              <span className="badge-accent">虚构演示数据模式</span>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {(tab === "overview" || tab === "antigravity" || tab === "poster") && (
              <div
                className="flex p-0.5 rounded-xl border"
                style={{
                  background: "var(--bg-subtle)",
                  borderColor: "var(--border)",
                }}
              >
                {(
                  [
                    ["all", "全部"],
                    ["7d", "7天"],
                    ["30d", "30天"],
                    ["90d", "90天"],
                  ] as Array<[DateRangePreset, string]>
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    onClick={() => handleRangeChange(key)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border-0"
                    style={{
                      background:
                        dateRange === key ? "var(--bg-card)" : "transparent",
                      color:
                        dateRange === key ? "var(--text)" : "var(--text-muted)",
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            <div
              className="flex p-0.5 rounded-xl border"
              style={{
                background: "var(--bg-subtle)",
                borderColor: "var(--border)",
              }}
            >
              <button
                onClick={() => handleModeSwitch("local")}
                className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer border-0"
                style={{
                  background: mode === "local" ? "var(--bg-card)" : "transparent",
                  color: mode === "local" ? "var(--text)" : "var(--text-muted)",
                }}
              >
                本机数据
              </button>
              <button
                onClick={() => handleModeSwitch("demo")}
                className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer border-0"
                style={{
                  background: mode === "demo" ? "var(--bg-card)" : "transparent",
                  color: mode === "demo" ? "var(--text)" : "var(--text-muted)",
                }}
              >
                演示体验
              </button>
            </div>

            <button
              className="btn-primary"
              disabled={scanning}
              onClick={handleQuickScan}
            >
              <RefreshCw size={14} className={scanning ? "animate-spin" : ""} />
              扫描本机
            </button>
          </div>
        </header>

        {/* Scrollable page body */}
        <main className="flex-1 overflow-y-auto p-6">
          {loading && !stats ? (
            <div
              className="h-64 flex items-center justify-center text-sm"
              style={{ color: "var(--text-muted)" }}
            >
              正在加载 OrbitLog 数据…
            </div>
          ) : stats ? (
            <>
              {tab === "overview" && (
                <DashboardView
                  stats={stats}
                  onJumpAntigravity={() => setTab("antigravity")}
                  onJumpSessions={() => {
                    setSessionFilterProvider("all");
                    setTab("sessions");
                  }}
                />
              )}
              {tab === "antigravity" && (
                <AntigravityView
                  stats={stats.antigravity}
                  onOpenAgySessions={() => {
                    setSessionFilterProvider("antigravity");
                    setTab("sessions");
                  }}
                />
              )}
              {tab === "sessions" && (
                <SessionsView
                  mode={mode}
                  accent={accent}
                  initialProvider={sessionFilterProvider}
                  onToast={showToast}
                />
              )}
              {tab === "poster" && (
                <ReportPosterView stats={stats} onToast={showToast} />
              )}
              {tab === "hub" && (
                <ImportExportView
                  mode={mode}
                  accent={accent}
                  onDataChanged={() => loadStats(mode, dateRange)}
                  onToast={showToast}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className="fixed bottom-5 right-5 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xl z-50"
          style={{
            background: "var(--accent)",
            color: "#ffffff",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
