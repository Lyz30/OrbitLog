import React, { useEffect, useState } from "react";
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileText,
  GitBranch,
  Search,
  Wrench,
} from "lucide-react";
import { MarkdownBody } from "./MarkdownBody";
import type {
  ProviderId,
  SearchHit,
  SessionDetail,
  UnifiedSession,
} from "../../shared/types";
import {
  api,
  fmtCost,
  fmtDateTime,
  fmtDuration,
  fmtTokens,
  triggerFileDownload,
} from "../api";

const PROVIDER_BADGE: Record<ProviderId, { label: string; color: string }> = {
  antigravity: { label: "Antigravity", color: "#7c6af7" },
  claude_code: { label: "Claude Code", color: "#f97316" },
  codex: { label: "Codex", color: "#10b981" },
  chatgpt: { label: "ChatGPT", color: "#06b6d4" },
  claude_web: { label: "Claude Web", color: "#ec4899" },
  cursor: { label: "Cursor", color: "#3b82f6" },
};

export function SessionsView({
  mode,
  accent,
  initialProvider = "all",
  onToast,
}: {
  mode: "local" | "demo";
  accent: string;
  initialProvider?: ProviderId | "all";
  onToast: (msg: string) => void;
}) {
  const [provider, setProvider] = useState<ProviderId | "all">(initialProvider);
  const [sortBy, setSortBy] = useState<string>("ended_at");
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState<UnifiedSession[]>([]);
  const [total, setTotal] = useState(0);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showThinking, setShowThinking] = useState(true);

  useEffect(() => {
    setProvider(initialProvider);
  }, [initialProvider]);

  useEffect(() => {
    let alive = true;
    setLoadingList(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.sessions({
          mode,
          provider,
          search: query.trim() || undefined,
          sortBy,
          limit: 80,
        });
        if (!alive) return;
        setSessions(res.items);
        setTotal(res.total);
        if (res.items.length > 0) {
          setSelectedId((prev) =>
            prev && res.items.some((s) => s.id === prev) ? prev : res.items[0].id
          );
        } else {
          setSelectedId(null);
          setDetail(null);
        }

        if (query.trim().length >= 2) {
          const hitRes = await api.search(query.trim(), mode, provider);
          if (alive) setSearchHits(hitRes.hits);
        } else {
          setSearchHits([]);
        }
      } finally {
        if (alive) setLoadingList(false);
      }
    }, 180);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [mode, provider, sortBy, query]);

  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    setLoadingDetail(true);
    api
      .sessionDetail(selectedId)
      .then((d) => {
        if (alive) setDetail(d);
      })
      .finally(() => {
        if (alive) setLoadingDetail(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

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
              onChange={(e) => setQuery(e.target.value)}
              placeholder="全文搜索标题、正文、思考过程…"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderId | "all")}
              className="flex-1 text-xs py-1.5 px-2.5 rounded-lg outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="all">全部平台 ({total})</option>
              <option value="antigravity">Antigravity (反重力)</option>
              <option value="claude_code">Claude Code</option>
              <option value="codex">OpenAI Codex</option>
              <option value="cursor">Cursor</option>
              <option value="chatgpt">ChatGPT</option>
              <option value="claude_web">Claude Web</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="text-xs py-1.5 px-2.5 rounded-lg outline-none"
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
          </div>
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
              <div className="text-[11px] font-semibold mb-1.5" style={{ color: "var(--accent)" }}>
                全文命中片段 ({searchHits.length})
              </div>
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                {searchHits.slice(0, 6).map((h) => (
                  <button
                    key={h.messageId}
                    onClick={() => setSelectedId(h.sessionId)}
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
            <div className="text-xs text-center py-8" style={{ color: "var(--text-muted)" }}>
              加载会话中…
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-xs text-center py-10" style={{ color: "var(--text-muted)" }}>
              暂无匹配会话
            </div>
          ) : (
            sessions.map((s) => {
              const badge = PROVIDER_BADGE[s.provider] ?? {
                label: s.provider,
                color: "var(--accent)",
              };
              const active = s.id === selectedId;
              return (
                <button
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className="text-left p-3 rounded-xl cursor-pointer transition-all"
                  style={{
                    background: active ? "var(--accent-soft)" : "transparent",
                    border: active
                      ? "1px solid var(--accent)"
                      : "1px solid transparent",
                    color: "var(--text)",
                  }}
                >
                  <div className="text-xs font-semibold line-clamp-2 leading-snug">
                    {s.title}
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
                    <span
                      className="text-[10px] code-font ml-auto"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {fmtTokens(s.totalTokens)} · {fmtDateTime(s.endedAt)}
                    </span>
                  </div>
                </button>
              );
            })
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
            {loadingDetail ? "正在载入对话记录…" : "请从左侧选择一条会话进行离线精读"}
          </div>
        ) : (
          <>
            <div
              className="p-4 border-b flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: "var(--border)" }}
            >
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold m-0 truncate">
                  {detail.session.title}
                </h3>
                <div
                  className="flex items-center gap-2.5 flex-wrap text-[11px] mt-1"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span>
                    {PROVIDER_BADGE[detail.session.provider]?.label ??
                      detail.session.provider}{" "}
                    ({detail.session.subSource})
                  </span>
                  {detail.session.primaryModel && (
                    <span className="code-font">{detail.session.primaryModel}</span>
                  )}
                  {detail.session.project && (
                    <span>项目: {detail.session.project}</span>
                  )}
                  <span className="code-font">
                    {fmtTokens(detail.session.totalTokens)} tok (
                    {fmtCost(detail.session.estimatedCostUsd)})
                  </span>
                  <span>耗时 {fmtDuration(detail.session.durationMs)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  className="btn-ghost"
                  onClick={() => setShowThinking((v) => !v)}
                  title="显示或隐藏思考链"
                >
                  <Brain size={14} />
                  {showThinking ? "隐藏思考" : "显示思考"}
                </button>
                <button
                  className="btn-ghost"
                  onClick={() => handleExportSingle("markdown")}
                >
                  <FileCode2 size={14} />
                  MD
                </button>
                <button
                  className="btn-primary"
                  onClick={() => handleExportSingle("html")}
                >
                  <Download size={14} />
                  离线 HTML
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
              {/* Linked artifacts & child subagents */}
              {(detail.artifacts.length > 0 ||
                detail.childSessions.length > 0) && (
                <div className="flex flex-wrap gap-2">
                  {detail.artifacts.map((art) => (
                    <details
                      key={art.id}
                      className="card-subtle px-3 py-2 text-xs w-full"
                    >
                      <summary className="cursor-pointer font-semibold flex items-center gap-1.5">
                        <FileText size={13} style={{ color: "var(--accent)" }} />
                        产物 Artifact：{art.name} ({art.sizeBytes} B)
                      </summary>
                      <pre
                        className="mt-2 text-[11px] whitespace-pre-wrap code-font m-0"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {art.preview}
                      </pre>
                    </details>
                  ))}
                  {detail.childSessions.map((child) => (
                    <button
                      key={child.id}
                      onClick={() => setSelectedId(child.id)}
                      className="btn-ghost text-xs"
                    >
                      <GitBranch size={13} style={{ color: "var(--accent)" }} />
                      子代理：{child.agentName || child.title} (
                      {fmtTokens(child.totalTokens)})
                    </button>
                  ))}
                </div>
              )}

              {/* Messages */}
              {detail.messages.map((m) => (
                <MessageCard
                  key={m.id}
                  message={m}
                  showThinking={showThinking}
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
}: {
  message: SessionDetail["messages"][number];
  showThinking: boolean;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [thinkOpen, setThinkOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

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
      className="rounded-2xl p-4 flex flex-col gap-2.5"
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

      {message.content && <MarkdownBody content={message.content} />}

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
                    <span className="font-semibold" style={{ color: "var(--accent)" }}>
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
