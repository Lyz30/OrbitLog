import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Database,
  Image as ImageIcon,
  LayoutDashboard,
  MessageSquareText,
  Moon,
  RefreshCw,
  Search,
  Star,
  Sun,
} from "lucide-react";
import type { SearchHit } from "../../shared/types";
import { api, fmtDateTime } from "../api";

interface QuickAction {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ size?: number }>;
  run: () => void;
}

export function CommandPalette({
  open,
  mode,
  themeMode,
  onClose,
  onJumpHit,
  onNavigate,
  onOpenStarred,
  onToggleTheme,
  onToggleMode,
  onQuickScan,
}: {
  open: boolean;
  mode: "local" | "demo";
  themeMode: "dark" | "light";
  onClose: () => void;
  onJumpHit: (hit: SearchHit, query: string) => void;
  onNavigate: (tab: "overview" | "sessions" | "poster" | "hub") => void;
  onOpenStarred: () => void;
  onToggleTheme: () => void;
  onToggleMode: () => void;
  onQuickScan: () => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actions = useMemo<QuickAction[]>(
    () => [
      {
        id: "starred",
        label: "浏览已收藏星标会话",
        hint: "知识库精选",
        icon: Star,
        run: () => {
          onOpenStarred();
          onClose();
        },
      },
      {
        id: "overview",
        label: "前往全平台用量看板",
        hint: "Dashboard",
        icon: LayoutDashboard,
        run: () => {
          onNavigate("overview");
          onClose();
        },
      },
      {
        id: "sessions",
        label: "前往会话列表与全文检索",
        hint: "Sessions",
        icon: MessageSquareText,
        run: () => {
          onNavigate("sessions");
          onClose();
        },
      },
      {
        id: "poster",
        label: "生成年度 / 阶段报告海报",
        hint: "PNG Export",
        icon: ImageIcon,
        run: () => {
          onNavigate("poster");
          onClose();
        },
      },
      {
        id: "hub",
        label: "打开数据中心与 MCP 配置",
        hint: "Data & MCP",
        icon: Database,
        run: () => {
          onNavigate("hub");
          onClose();
        },
      },
      {
        id: "scan",
        label: "立即增量扫描本机 AI 轨迹与 CC Switch 账本",
        hint: "Scan Local",
        icon: RefreshCw,
        run: () => {
          onQuickScan();
          onClose();
        },
      },
      {
        id: "mode",
        label: mode === "demo" ? "切换到本机真实数据" : "切换到演示体验数据",
        hint: mode === "demo" ? "Local" : "Demo",
        icon: Database,
        run: () => {
          onToggleMode();
          onClose();
        },
      },
      {
        id: "theme",
        label: themeMode === "dark" ? "切换为浅色主题" : "切换为深色主题",
        hint: "Theme",
        icon: themeMode === "dark" ? Sun : Moon,
        run: () => {
          onToggleTheme();
          onClose();
        },
      },
    ],
    [
      mode,
      themeMode,
      onClose,
      onNavigate,
      onOpenStarred,
      onQuickScan,
      onToggleMode,
      onToggleTheme,
    ]
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setHits([]);
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 1) {
      setHits([]);
      setActiveIdx(0);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.search(q, mode, "all");
        if (alive) {
          setHits(res.hits.slice(0, 12));
          setActiveIdx(0);
        }
      } catch {
        if (alive) setHits([]);
      } finally {
        if (alive) setSearching(false);
      }
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, query, mode]);

  if (!open) return null;

  const isSearchingMode = query.trim().length > 0;
  const itemCount = isSearchingMode ? hits.length : actions.length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (itemCount > 0) setActiveIdx((i) => (i + 1) % itemCount);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (itemCount > 0) setActiveIdx((i) => (i - 1 + itemCount) % itemCount);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (isSearchingMode) {
        const target = hits[activeIdx];
        if (target) {
          onJumpHit(target, query.trim());
          onClose();
        }
      } else {
        actions[activeIdx]?.run();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ background: "rgba(0, 0, 0, 0.56)", backdropFilter: "blur(4px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden border flex flex-col"
        style={{
          background: "var(--bg-elevated)",
          borderColor: "var(--border-strong)",
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: "var(--border)" }}
        >
          <Search size={16} style={{ color: "var(--accent)" }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`全局检索${mode === "demo" ? "演示" : "本机"}记忆片段，或选择快捷操作…`}
            className="flex-1 bg-transparent border-0 outline-none text-sm"
            style={{ color: "var(--text)" }}
          />
          <kbd
            className="text-[10px] code-font px-1.5 py-0.5 rounded"
            style={{
              background: "var(--bg-subtle)",
              color: "var(--text-muted)",
              border: "1px solid var(--border)",
            }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2 flex flex-col gap-1">
          {isSearchingMode ? (
            searching ? (
              <div
                className="text-xs text-center py-8"
                style={{ color: "var(--text-muted)" }}
              >
                正在全文检索…
              </div>
            ) : hits.length === 0 ? (
              <div
                className="text-xs text-center py-8"
                style={{ color: "var(--text-muted)" }}
              >
                未找到包含「{query.trim()}」的记忆片段
              </div>
            ) : (
              hits.map((h, idx) => {
                const active = idx === activeIdx;
                return (
                  <button
                    key={h.messageId}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      onJumpHit(h, query.trim());
                      onClose();
                    }}
                    className="text-left px-3 py-2.5 rounded-xl cursor-pointer border-0 transition-colors"
                    style={{
                      background: active ? "var(--accent-soft)" : "transparent",
                      color: "var(--text)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold truncate">{h.sessionTitle}</span>
                      <span
                        className="text-[10px] code-font shrink-0"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {h.provider} · {fmtDateTime(h.timestamp)}
                      </span>
                    </div>
                    <div
                      className="text-[11px] line-clamp-2 mt-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {h.snippet}
                    </div>
                  </button>
                );
              })
            )
          ) : (
            <>
              <div
                className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                快捷导航与操作
              </div>
              {actions.map((act, idx) => {
                const Icon = act.icon;
                const active = idx === activeIdx;
                return (
                  <button
                    key={act.id}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={act.run}
                    className="flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer border-0 transition-colors"
                    style={{
                      background: active ? "var(--accent-soft)" : "transparent",
                      color: active ? "var(--accent)" : "var(--text)",
                    }}
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Icon size={14} />
                      {act.label}
                    </span>
                    <span
                      className="text-[10px] code-font"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {act.hint}
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>

        <div
          className="px-4 py-2 border-t flex items-center justify-between text-[11px]"
          style={{
            borderColor: "var(--border)",
            color: "var(--text-muted)",
            background: "var(--bg-subtle)",
          }}
        >
          <span>↑↓ 选择 · Enter 跳转直达原消息</span>
          <span className="code-font">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
}
