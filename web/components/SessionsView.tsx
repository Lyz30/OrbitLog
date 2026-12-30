import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpLeft,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileText,
  Filter,
  GitBranch,
  Plus,
  Search,
  Star,
  StickyNote,
  Tag,
  Wrench,
  X,
} from "lucide-react";
import type {
  ProviderId,
  SearchHit,
  SessionDetail,
  UnifiedSession,
} from "../../shared/types";
import {
  api,
  type CurrencyMode,
  fmtBytes,
  fmtCost,
  fmtDateTime,
  fmtDuration,
  fmtTokens,
  triggerFileDownload,
} from "../api";
import { MarkdownBody } from "./MarkdownBody";

export interface SessionDrilldown {
  provider?: ProviderId | "all";
  model?: string;
  project?: string;
  tag?: string;
  starredOnly?: boolean;
  search?: string;
  focusSessionId?: string;
  focusMessageId?: string;
  nonce: number;
}

const PROVIDER_BADGE: Record<ProviderId, { label: string; color: string }> = {
  antigravity: { label: "Antigravity", color: "#7c6af7" },
  claude_code: { label: "Claude Code", color: "#f97316" },
  codex: { label: "Codex", color: "#10b981" },
  cursor: { label: "Cursor", color: "#3b82f6" },
  gemini: { label: "Gemini", color: "#38bdf8" },
  chatgpt: { label: "ChatGPT", color: "#06b6d4" },
  claude_web: { label: "Claude Web", color: "#ec4899" },
};

const PAGE_SIZE = 60;

export function SessionsView({
  mode,
  accent,
  currency = "CNY",
  drilldown,
  startDate,
  onToast,
}: {
  mode: "local" | "demo";
  accent: string;
  currency?: CurrencyMode;
  drilldown: SessionDrilldown | null;
  startDate?: string;
  onToast: (msg: string) => void;
}) {
  const [provider, setProvider] = useState<ProviderId | "all">(
    drilldown?.provider ?? "all"
  );
  const [modelFilter, setModelFilter] = useState<string>(drilldown?.model ?? "");
  const [projectFilter, setProjectFilter] = useState<string>(
    drilldown?.project ?? ""
  );
  const [tagFilter, setTagFilter] = useState<string>(drilldown?.tag ?? "");
  const [starredOnly, setStarredOnly] = useState<boolean>(
    Boolean(drilldown?.starredOnly)
  );
  const [sortBy, setSortBy] = useState<string>("ended_at");
  const [query, setQuery] = useState<string>(drilldown?.search ?? "");

  const [sessions, setSessions] = useState<UnifiedSession[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [allTags, setAllTags] = useState<Array<{ tag: string; count: number }>>(
    []
  );
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    drilldown?.focusSessionId ?? null
  );
  const [focusMessageId, setFocusMessageId] = useState<string | null>(
    drilldown?.focusMessageId ?? null
  );
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reader controls
  const [showThinking, setShowThinking] = useState(true);
  const [hideToolOnly, setHideToolOnly] = useState(false);
  const [showNotePanel, setShowNotePanel] = useState(false);
  const [newTagInput, setNewTagInput] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const readerScrollRef = useRef<HTMLDivElement | null>(null);

  // Apply external drilldown updates (from Dashboard / Antigravity / Ctrl+K)
  useEffect(() => {
    if (!drilldown) return;
    setProvider(drilldown.provider ?? "all");
    setModelFilter(drilldown.model ?? "");
    setProjectFilter(drilldown.project ?? "");
    setTagFilter(drilldown.tag ?? "");
    setStarredOnly(Boolean(drilldown.starredOnly));
    if (typeof drilldown.search === "string") {
      setQuery(drilldown.search);
    }
    if (drilldown.focusSessionId) {
      setSelectedId(drilldown.focusSessionId);
    }
    setFocusMessageId(drilldown.focusMessageId ?? null);
  }, [drilldown]);

  const refreshTags = useCallback(() => {
    api
      .tags(mode)
      .then((r) => setAllTags(r.tags))
      .catch(() => {});
  }, [mode]);

  useEffect(() => {
    refreshTags();
  }, [refreshTags]);

  // Fetch session list + search hits
  useEffect(() => {
    let alive = true;
    setLoadingList(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.sessions({
          mode,
          provider,
          model: modelFilter || undefined,
          project: projectFilter || undefined,
          tag: tagFilter || undefined,
          starred: starredOnly || undefined,
          startDate,
          search: query.trim() || undefined,
          sortBy,
          limit: PAGE_SIZE,
          offset: 0,
        });
        if (!alive) return;
        setSessions(res.items);
        setTotal(res.total);
        if (res.items.length > 0) {
          setSelectedId((prev) => {
            if (prev && res.items.some((s) => s.id === prev)) return prev;
            if (
              drilldown?.focusSessionId &&
              prev === drilldown.focusSessionId
            ) {
              return prev;
            }
            return res.items[0].id;
          });
        } else if (!drilldown?.focusSessionId) {
          setSelectedId(null);
          setDetail(null);
        }

        if (query.trim().length >= 1) {
          const hitRes = await api.search(query.trim(), mode, provider);
          if (alive) setSearchHits(hitRes.hits);
        } else {
          setSearchHits([]);
        }
      } finally {
        if (alive) setLoadingList(false);
      }
    }, 170);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [
    mode,
    provider,
    modelFilter,
    projectFilter,
    tagFilter,
    starredOnly,
    startDate,
    sortBy,
    query,
    drilldown?.focusSessionId,
  ]);

  // Load selected session detail
  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    setLoadingDetail(true);
    api
      .sessionDetail(selectedId)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
        setNoteDraft(d.session.note ?? "");
        setShowNotePanel(Boolean(d.session.note?.trim()));
      })
      .finally(() => {
        if (alive) setLoadingDetail(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

  // Scroll to focused search hit message when detail finishes loading
  useEffect(() => {
    if (!focusMessageId || !detail || loadingDetail) return;
    const el = readerScrollRef.current?.querySelector(
      `[data-msg-id="${CSS.escape(focusMessageId)}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [focusMessageId, detail, loadingDetail]);

  const handleLoadMore = async () => {
    if (loadingMore || sessions.length >= total) return;
    setLoadingMore(true);
    try {
      const res = await api.sessions({
        mode,
        provider,
        model: modelFilter || undefined,
        project: projectFilter || undefined,
        tag: tagFilter || undefined,
        starred: starredOnly || undefined,
        startDate,
        search: query.trim() || undefined,
        sortBy,
        limit: PAGE_SIZE,
        offset: sessions.length,
      });
      setSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const next = res.items.filter((s) => !seen.has(s.id));
        return [...prev, ...next];
      });
      setTotal(res.total);
    } finally {
      setLoadingMore(false);
    }
  };

  const syncSessionAnnotationLocally = (
    sid: string,
    patch: { starred?: boolean; tags?: string[]; note?: string }
  ) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sid
          ? {
              ...s,
              starred: patch.starred ?? s.starred,
              tags: patch.tags ?? s.tags,
              note: patch.note ?? s.note,
            }
          : s
      )
    );
    setDetail((prev) =>
      prev && prev.session.id === sid
        ? {
            ...prev,
            session: {
              ...prev.session,
              starred: patch.starred ?? prev.session.starred,
              tags: patch.tags ?? prev.session.tags,
              note: patch.note ?? prev.session.note,
            },
          }
        : prev
    );
  };

  const handleToggleStar = async (session: UnifiedSession, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextStar = !session.starred;
    try {
      const updated = await api.updateAnnotation(session.id, {
        starred: nextStar,
      });
      syncSessionAnnotationLocally(session.id, updated);
      onToast(nextStar ? "已加入收藏星标" : "已取消收藏");
    } catch (err) {
      onToast(`操作失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAddTag = async () => {
    if (!detail) return;
    const t = newTagInput.trim().replace(/^#/, "");
    if (!t) return;
    const nextTags = [...new Set([...(detail.session.tags ?? []), t])];
    try {
      const updated = await api.updateAnnotation(detail.session.id, {
        tags: nextTags,
      });
      syncSessionAnnotationLocally(detail.session.id, updated);
      setNewTagInput("");
      refreshTags();
      onToast(`已添加标签 #${t}`);
    } catch (err) {
      onToast(`添加失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!detail) return;
    const nextTags = (detail.session.tags ?? []).filter((t) => t !== tagToRemove);
    try {
      const updated = await api.updateAnnotation(detail.session.id, {
        tags: nextTags,
      });
      syncSessionAnnotationLocally(detail.session.id, updated);
      refreshTags();
    } catch (err) {
      onToast(`移除失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveNote = async () => {
    if (!detail) return;
    setSavingNote(true);
    try {
      const updated = await api.updateAnnotation(detail.session.id, {
        note: noteDraft,
      });
      syncSessionAnnotationLocally(detail.session.id, updated);
      onToast("个人备注已保存到本地 SQLite");
    } catch (err) {
      onToast(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingNote(false);
    }
  };

  const handleExportSingle = async (format: "html" | "markdown") => {
    if (!detail) return;
    try {
      const res = await api.exportArchive({
        mode,
        format,
        sessionIds: [detail.session.id],
        title: detail.session.title,
        theme: accent,
        includeThinking: true,
        includeToolCalls: true,
      });
      triggerFileDownload(res.content, res.fileName, res.mime);
      onToast(`已导出 ${format.toUpperCase()}：${res.fileName}`);
    } catch (err) {
      onToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const visibleMessages = detail
    ? hideToolOnly
      ? detail.messages.filter(
          (m) => m.role === "user" || (m.role === "assistant" && m.content.trim().length > 0)
        )
      : detail.messages
    : [];

  const activeChips: Array<{ label: string; clear: () => void }> = [];
  if (modelFilter) {
    activeChips.push({
      label: `模型: ${modelFilter}`,
      clear: () => setModelFilter(""),
    });
  }
  if (projectFilter) {
    activeChips.push({
      label: `项目: ${projectFilter}`,
      clear: () => setProjectFilter(""),
    });
  }
  if (tagFilter) {
    activeChips.push({
      label: `#${tagFilter}`,
      clear: () => setTagFilter(""),
    });
  }

  const sessionCacheHit =
    detail && detail.session.inputTokens > 0
      ? Math.min(1, detail.session.cacheReadTokens / detail.session.inputTokens)
      : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[calc(100vh-120px)] min-h-[540px]">
      {/* Left session list */}
      <div className="card lg:col-span-4 flex flex-col overflow-hidden">
        <div
          className="p-3.5 border-b flex flex-col gap-2.5"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setFocusMessageId(null);
              }}
              placeholder="全文搜索标题、正文、思考过程、标签…"
              className="w-full pl-8 pr-7 py-2 text-xs rounded-xl outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
            {query && (
              <button
                onClick={() => {
                  setQuery("");
                  setFocusMessageId(null);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer p-0.5"
                style={{ color: "var(--text-muted)" }}
                title="清空搜索"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId | "all")}
              className="flex-1 min-w-0 text-xs py-1.5 px-2 rounded-lg outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="all">全部平台 ({total})</option>
              <option value="claude_code">Claude Code</option>
              <option value="codex">OpenAI Codex</option>
              <option value="antigravity">Antigravity</option>
              <option value="cursor">Cursor</option>
              <option value="gemini">Gemini</option>
              <option value="chatgpt">ChatGPT</option>
              <option value="claude_web">Claude Web</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="text-xs py-1.5 px-2 rounded-lg outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="ended_at">按时间</option>
              <option value="total_tokens">按 Token</option>
              <option value="tool_call_count">按工具数</option>
              <option value="message_count">按消息数</option>
            </select>

            <button
              onClick={() => setStarredOnly((v) => !v)}
              title={starredOnly ? "显示全部会话" : "仅看已收藏星标"}
              className="py-1.5 px-2 rounded-lg cursor-pointer flex items-center gap-1 text-xs font-semibold shrink-0"
              style={{
                background: starredOnly ? "rgba(245, 158, 11, 0.18)" : "var(--bg-subtle)",
                border: starredOnly
                  ? "1px solid rgba(245, 158, 11, 0.5)"
                  : "1px solid var(--border)",
                color: starredOnly ? "#f59e0b" : "var(--text-muted)",
              }}
            >
              <Star size={13} fill={starredOnly ? "#f59e0b" : "none"} />
            </button>
          </div>

          {/* Optional tag quick bar & drilldown chips */}
          {(activeChips.length > 0 || allTags.length > 0) && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {activeChips.map((chip) => (
                <span
                  key={chip.label}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{
                    background: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  {chip.label}
                  <button
                    onClick={chip.clear}
                    className="bg-transparent border-0 p-0 cursor-pointer inline-flex"
                    style={{ color: "var(--accent)" }}
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
              {allTags.slice(0, 6).map((t) =>
                t.tag === tagFilter ? null : (
                  <button
                    key={t.tag}
                    onClick={() => setTagFilter(t.tag)}
                    className="text-[10px] px-2 py-0.5 rounded-full cursor-pointer border-0"
                    style={{
                      background: "var(--bg-subtle)",
                      color: "var(--text-muted)",
                    }}
                  >
                    #{t.tag} ({t.count})
                  </button>
                )
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
          {searchHits.length > 0 && (
            <div
              className="p-2 rounded-xl mb-1"
              style={{
                background: "var(--accent-soft)",
                border: "1px solid color-mix(in srgb, var(--accent) 28%, transparent)",
              }}
            >
              <div
                className="text-[11px] font-semibold mb-1.5"
                style={{ color: "var(--accent)" }}
              >
                全文命中片段 ({searchHits.length}) · 点击直达原消息
              </div>
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                {searchHits.slice(0, 8).map((h) => (
                  <button
                    key={h.messageId}
                    onClick={() => {
                      setSelectedId(h.sessionId);
                      setFocusMessageId(h.messageId);
                    }}
                    className="text-left p-1.5 rounded-lg text-[11px] hover:opacity-90 cursor-pointer border-0"
                    style={{ background: "var(--bg-card)", color: "var(--text)" }}
                  >
                    <div className="font-semibold truncate">{h.sessionTitle}</div>
                    <div
                      className="line-clamp-2 mt-0.5"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {h.snippet}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {loadingList ? (
            <div
              className="text-xs text-center py-8"
              style={{ color: "var(--text-muted)" }}
            >
              加载会话中…
            </div>
          ) : sessions.length === 0 ? (
            <div
              className="text-xs text-center py-10 flex flex-col items-center gap-2"
              style={{ color: "var(--text-muted)" }}
            >
              <span>暂无匹配会话</span>
              {(modelFilter || projectFilter || tagFilter || starredOnly || query) && (
                <button
                  className="btn-ghost text-xs"
                  onClick={() => {
                    setProvider("all");
                    setModelFilter("");
                    setProjectFilter("");
                    setTagFilter("");
                    setStarredOnly(false);
                    setQuery("");
                  }}
                >
                  清除全部筛选条件
                </button>
              )}
            </div>
          ) : (
            <>
              {sessions.map((s) => {
                const badge = PROVIDER_BADGE[s.provider] ?? {
                  label: s.provider,
                  color: "var(--accent)",
                };
                const active = s.id === selectedId;
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(s.id);
                      setFocusMessageId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        setSelectedId(s.id);
                        setFocusMessageId(null);
                      }
                    }}
                    className="text-left p-3 rounded-xl cursor-pointer transition-all group"
                    style={{
                      background: active ? "var(--accent-soft)" : "transparent",
                      border: active
                        ? "1px solid var(--accent)"
                        : "1px solid transparent",
                      color: "var(--text)",
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold line-clamp-2 leading-snug flex-1">
                        {s.title}
                      </div>
                      <button
                        onClick={(e) => handleToggleStar(s, e)}
                        title={s.starred ? "取消收藏" : "收藏此会话"}
                        className={`bg-transparent border-0 p-0.5 cursor-pointer shrink-0 transition-opacity ${
                          s.starred ? "opacity-100" : "opacity-0 group-hover:opacity-60"
                        }`}
                        style={{ color: s.starred ? "#f59e0b" : "var(--text-muted)" }}
                      >
                        <Star size={13} fill={s.starred ? "#f59e0b" : "none"} />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-2">
                      <span
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md"
                        style={{
                          background: `${badge.color}22`,
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </span>
                      {s.provider === "antigravity" && s.subSource === "t3_acp" && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-md"
                          style={{
                            background: "var(--bg-subtle)",
                            color: "var(--text-muted)",
                          }}
                        >
                          T3
                        </span>
                      )}
                      {s.nestingDepth > 0 && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-md"
                          style={{
                            background: "var(--bg-subtle)",
                            color: "var(--text-muted)",
                          }}
                        >
                          子代理
                        </span>
                      )}
                      {(s.tags ?? []).slice(0, 2).map((t) => (
                        <span
                          key={t}
                          className="text-[10px] px-1.5 py-0.5 rounded-md"
                          style={{
                            background: "var(--bg-subtle)",
                            color: "var(--accent)",
                          }}
                        >
                          #{t}
                        </span>
                      ))}
                      <span
                        className="text-[10px] code-font ml-auto"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {fmtTokens(s.totalTokens)} · {fmtDateTime(s.endedAt)}
                      </span>
                    </div>
                  </div>
                );
              })}

              {sessions.length < total && (
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="btn-ghost justify-center text-xs mt-1 py-2"
                >
                  {loadingMore
                    ? "加载中…"
                    : `加载更多（已显示 ${sessions.length} / ${total}）`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Right reader */}
      <div className="card lg:col-span-8 flex flex-col overflow-hidden">
        {!detail || loadingDetail ? (
          <div
            className="flex-1 flex items-center justify-center text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            {loadingDetail
              ? "正在载入对话记录…"
              : "请从左侧选择一条会话进行离线精读"}
          </div>
        ) : (
          <>
            <div
              className="p-4 border-b flex flex-col gap-2.5"
              style={{ borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleToggleStar(detail.session)}
                      title={detail.session.starred ? "取消收藏" : "收藏为精选记忆"}
                      className="bg-transparent border-0 p-0.5 cursor-pointer shrink-0"
                      style={{
                        color: detail.session.starred
                          ? "#f59e0b"
                          : "var(--text-muted)",
                      }}
                    >
                      <Star
                        size={16}
                        fill={detail.session.starred ? "#f59e0b" : "none"}
                      />
                    </button>
                    <h3 className="text-sm font-bold m-0 truncate">
                      {detail.session.title}
                    </h3>
                  </div>
                  <div
                    className="flex items-center gap-2.5 flex-wrap text-[11px] mt-1.5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <span>
                      {PROVIDER_BADGE[detail.session.provider]?.label ??
                        detail.session.provider}{" "}
                      ({detail.session.subSource})
                    </span>
                    {detail.session.primaryModel && (
                      <span className="code-font">
                        {detail.session.primaryModel}
                      </span>
                    )}
                    {detail.session.project && (
                      <span>项目: {detail.session.project}</span>
                    )}
                    <span className="code-font">
                      {fmtTokens(detail.session.totalTokens)} tok (
                      {fmtCost(detail.session.estimatedCostUsd, currency)})
                    </span>
                    {detail.session.cacheReadTokens > 0 && (
                      <span className="code-font text-emerald-400">
                        缓存 {(sessionCacheHit * 100).toFixed(0)}%
                        {detail.cacheSavedUsd > 0
                          ? ` · 省 ${fmtCost(detail.cacheSavedUsd, currency)}`
                          : ""}
                      </span>
                    )}
                    <span>耗时 {fmtDuration(detail.session.durationMs)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    className="btn-ghost text-xs py-1.5 px-2.5"
                    onClick={() => setShowNotePanel((v) => !v)}
                    title="编辑标签与个人备注"
                  >
                    <StickyNote size={13} />
                    备注
                  </button>
                  <button
                    className="btn-ghost text-xs py-1.5 px-2.5"
                    onClick={() => setHideToolOnly((v) => !v)}
                    title="仅查看核心问答，隐藏中间工具步骤"
                  >
                    <Filter size={13} />
                    {hideToolOnly ? "全部消息" : "精简问答"}
                  </button>
                  <button
                    className="btn-ghost text-xs py-1.5 px-2.5"
                    onClick={() => setShowThinking((v) => !v)}
                    title="显示或隐藏思考链"
                  >
                    <Brain size={13} />
                    {showThinking ? "隐藏思考" : "显示思考"}
                  </button>
                  <button
                    className="btn-ghost text-xs py-1.5 px-2.5"
                    onClick={() => handleExportSingle("markdown")}
                  >
                    <FileCode2 size={13} />
                    MD
                  </button>
                  <button
                    className="btn-primary text-xs py-1.5 px-2.5"
                    onClick={() => handleExportSingle("html")}
                  >
                    <Download size={13} />
                    离线 HTML
                  </button>
                </div>
              </div>

              {/* Tags row */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <Tag size={12} style={{ color: "var(--text-muted)" }} />
                {(detail.session.tags ?? []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full"
                    style={{
                      background: "var(--accent-soft)",
                      color: "var(--accent)",
                    }}
                  >
                    #{t}
                    <button
                      onClick={() => handleRemoveTag(t)}
                      className="bg-transparent border-0 p-0 cursor-pointer inline-flex"
                      style={{ color: "var(--accent)" }}
                      title="移除标签"
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="添加标签 (回车)"
                    className="px-2 py-0.5 text-[11px] rounded-full outline-none w-28"
                    style={{
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--border)",
                      color: "var(--text)",
                    }}
                  />
                  {newTagInput.trim() && (
                    <button
                      onClick={handleAddTag}
                      className="bg-transparent border-0 p-0.5 cursor-pointer"
                      style={{ color: "var(--accent)" }}
                    >
                      <Plus size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Expandable personal note box */}
              {showNotePanel && (
                <div className="flex items-start gap-2 pt-1">
                  <textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    rows={2}
                    placeholder="记录本条会话的核心结论、复盘要点或后续待办（持久保存在本地 SQLite，重新扫描不会丢失）…"
                    className="flex-1 px-3 py-2 text-xs rounded-xl outline-none resize-y"
                    style={{
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--border)",
                      color: "var(--text)",
                    }}
                  />
                  <button
                    className="btn-primary text-xs py-2 px-3 shrink-0"
                    disabled={savingNote}
                    onClick={handleSaveNote}
                  >
                    {savingNote ? "保存中…" : "保存备注"}
                  </button>
                </div>
              )}
            </div>

            <div
              ref={readerScrollRef}
              className="flex-1 overflow-y-auto p-5 flex flex-col gap-4"
            >
              {/* Parent session / linked artifacts / child subagents */}
              {(detail.parentSession ||
                detail.artifacts.length > 0 ||
                detail.childSessions.length > 0) && (
                <div className="flex flex-wrap gap-2">
                  {detail.parentSession && (
                    <button
                      onClick={() => {
                        setSelectedId(detail.parentSession!.id);
                        setFocusMessageId(null);
                      }}
                      className="btn-ghost text-xs"
                    >
                      <ArrowUpLeft size={13} style={{ color: "var(--accent)" }} />
                      返回父会话：{detail.parentSession.title}
                    </button>
                  )}
                  {detail.childSessions.map((child) => (
                    <button
                      key={child.id}
                      onClick={() => {
                        setSelectedId(child.id);
                        setFocusMessageId(null);
                      }}
                      className="btn-ghost text-xs"
                    >
                      <GitBranch size={13} style={{ color: "var(--accent)" }} />
                      子代理：{child.agentName || child.title} (
                      {fmtTokens(child.totalTokens)})
                    </button>
                  ))}
                  {detail.artifacts.map((art) => (
                    <details
                      key={art.id}
                      className="card-subtle px-3 py-2 text-xs w-full"
                    >
                      <summary className="cursor-pointer font-semibold flex items-center gap-1.5">
                        <FileText size={13} style={{ color: "var(--accent)" }} />
                        产物 Artifact：{art.name} ({fmtBytes(art.sizeBytes)})
                      </summary>
                      <pre
                        className="mt-2 text-[11px] whitespace-pre-wrap code-font m-0"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {art.preview}
                      </pre>
                    </details>
                  ))}
                </div>
              )}

              {/* Messages */}
              {visibleMessages.map((m) => (
                <MessageCard
                  key={m.id}
                  message={m}
                  showThinking={showThinking}
                  highlightQuery={query.trim() || undefined}
                  isFocused={m.id === focusMessageId}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MessageCard({
  message,
  showThinking,
  highlightQuery,
  isFocused,
}: {
  message: SessionDetail["messages"][number];
  showThinking: boolean;
  highlightQuery?: string;
  isFocused: boolean;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const thinkingMatchesQuery = Boolean(
    highlightQuery &&
      message.thinking &&
      message.thinking.toLowerCase().includes(highlightQuery.toLowerCase())
  );
  const [thinkOpen, setThinkOpen] = useState(thinkingMatchesQuery && isFocused);
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  useEffect(() => {
    if (isFocused && thinkingMatchesQuery) {
      setThinkOpen(true);
    }
  }, [isFocused, thinkingMatchesQuery]);

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-msg-id={message.id}
      className={`rounded-2xl p-4 flex flex-col gap-2.5 ${
        isFocused ? "msg-spotlight" : ""
      }`}
      style={{
        background: isUser ? "var(--accent-soft)" : "var(--bg-elevated)",
        border: isUser
          ? "1px solid color-mix(in srgb, var(--accent) 32%, transparent)"
          : "1px solid var(--border)",
      }}
    >
      <div
        className="flex items-center justify-between text-[11px] gap-2"
        style={{ color: "var(--text-muted)" }}
      >
        <span className="font-semibold" style={{ color: "var(--text)" }}>
          {isUser
            ? "你"
            : message.role === "assistant"
              ? `AI${message.model ? ` · ${message.model}` : ""}`
              : message.role.toUpperCase()}
        </span>
        <div className="flex items-center gap-2">
          <span className="code-font">
            {fmtDateTime(message.timestamp)}
            {message.inputTokens + message.outputTokens > 0
              ? ` · ${fmtTokens(message.inputTokens + message.outputTokens)} tok`
              : ""}
          </span>
          {message.content && (
            <button
              onClick={copyMessage}
              title="复制本条内容"
              className="inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer text-[11px] px-1.5 py-0.5 rounded hover:opacity-80"
              style={{ color: copied ? "#10b981" : "var(--text-muted)" }}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
            </button>
          )}
        </div>
      </div>

      {showThinking && message.thinking && (
        <div
          className="rounded-xl px-3 py-2 text-xs"
          style={{
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
          }}
        >
          <button
            onClick={() => setThinkOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer bg-transparent border-0 p-0"
            style={{ color: "var(--text-muted)" }}
          >
            {thinkOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Brain size={12} />
            思考过程 Thinking ({message.thinking.length} 字)
          </button>
          {thinkOpen && (
            <div
              className="mt-2 whitespace-pre-wrap leading-relaxed text-[12px]"
              style={{ color: "var(--text-muted)" }}
            >
              {message.thinking}
            </div>
          )}
        </div>
      )}

      {message.content && (
        <MarkdownBody content={message.content} highlightQuery={highlightQuery} />
      )}

      {message.errorText && (
        <div className="text-xs px-3 py-2 rounded-lg bg-red-500/15 text-red-400">
          ⚠ {message.errorText}
        </div>
      )}

      {message.toolCalls.length > 0 && (
        <div
          className="rounded-xl px-3 py-2"
          style={{
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
          }}
        >
          <button
            onClick={() => setToolsOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer bg-transparent border-0 p-0"
            style={{ color: "var(--text-muted)" }}
          >
            {toolsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Wrench size={12} />
            工具调用 ({message.toolCalls.length})：
            <span className="code-font font-normal">
              {message.toolCalls
                .slice(0, 4)
                .map((t) => t.name)
                .join(", ")}
              {message.toolCalls.length > 4 ? "…" : ""}
            </span>
          </button>
          {toolsOpen && (
            <div className="mt-2 flex flex-col gap-1.5">
              {message.toolCalls.map((tc) => (
                <div
                  key={tc.id}
                  className="text-[11px] code-font p-2 rounded-lg"
                  style={{ background: "var(--bg-card)" }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="font-semibold"
                      style={{ color: "var(--accent)" }}
                    >
                      {tc.name}
                    </span>
                    <span style={{ color: "var(--text-muted)" }}>
                      {tc.mcpServer ? `MCP:${tc.mcpServer}` : tc.category}
                    </span>
                  </div>
                  {tc.argsPreview && (
                    <div
                      className="mt-1 truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {tc.argsPreview}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
