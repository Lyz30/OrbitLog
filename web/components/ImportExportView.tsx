import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  FolderSearch,
  Plug,
  RefreshCw,
  Upload,
} from "lucide-react";
import type { ProviderId, ScanSummary } from "../../shared/types";
import { api, fmtBytes, type HealthResponse, triggerFileDownload } from "../api";

interface SavedCustomPaths {
  antigravity: string;
  claudeCode: string;
  codex: string;
  cursor: string;
  ccSwitch: string;
}

function loadCustomPaths(): SavedCustomPaths {
  try {
    const raw = localStorage.getItem("orbitlog_custom_paths");
    if (raw) {
      const p = JSON.parse(raw) as Partial<SavedCustomPaths>;
      return {
        antigravity: p.antigravity ?? "",
        claudeCode: p.claudeCode ?? "",
        codex: p.codex ?? "",
        cursor: p.cursor ?? "",
        ccSwitch: p.ccSwitch ?? "",
      };
    }
  } catch {
    // ignore
  }
  return { antigravity: "", claudeCode: "", codex: "", cursor: "", ccSwitch: "" };
}

export function ImportExportView({
  mode,
  accent,
  onDataChanged,
  onToast,
}: {
  mode: "local" | "demo";
  accent: string;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanSummary | null>(null);
  const [customPaths, setCustomPaths] = useState<SavedCustomPaths>(loadCustomPaths);
  const [showAdvancedPaths, setShowAdvancedPaths] = useState(false);

  const [exportFormat, setExportFormat] = useState<"html" | "markdown" | "json">(
    "html"
  );
  const [exportProvider, setExportProvider] = useState<ProviderId | "all">("all");
  const [starredOnly, setStarredOnly] = useState(false);
  const [includeThinking, setIncludeThinking] = useState(true);
  const [includeToolCalls, setIncludeToolCalls] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [mcpJson, setMcpJson] = useState("");
  const [copied, setCopied] = useState(false);

  const loadMeta = () => {
    api
      .health()
      .then(setHealth)
      .catch(() => {});
    api
      .mcpConfig()
      .then((res) => setMcpJson(JSON.stringify(res.config, null, 2)))
      .catch(() => {});
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const updateCustomPath = (key: keyof SavedCustomPaths, value: string) => {
    setCustomPaths((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem("orbitlog_custom_paths", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleScan = async (force: boolean) => {
    setScanning(true);
    try {
      const splitPaths = (s: string) =>
        s
          .split(/[;\n]/)
          .map((x) => x.trim())
          .filter(Boolean);
      const payload: Record<string, string[]> = {};
      if (customPaths.antigravity.trim())
        payload.antigravity = splitPaths(customPaths.antigravity);
      if (customPaths.claudeCode.trim())
        payload.claudeCode = splitPaths(customPaths.claudeCode);
      if (customPaths.codex.trim()) payload.codex = splitPaths(customPaths.codex);
      if (customPaths.cursor.trim())
        payload.cursor = splitPaths(customPaths.cursor);
      if (customPaths.ccSwitch.trim())
        payload.ccSwitch = splitPaths(customPaths.ccSwitch);

      const summary = await api.scan(
        force,
        Object.keys(payload).length > 0 ? payload : undefined
      );
      setScanResult(summary);
      loadMeta();
      onDataChanged();
      onToast(
        `扫描完成 (${summary.durationMs}ms)：更新 ${summary.imported} 条，共 ${summary.totalSessions} 条本地会话`
      );
    } catch (err) {
      onToast(`扫描失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      let binary = "";
      const bytes = new Uint8Array(buf);
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const b64 = btoa(binary);
      const res = await api.uploadImport(file.name, b64);
      loadMeta();
      onDataChanged();
      onToast(`成功导入 ${res.imported} 条会话 (${res.providers.join(", ")})`);
    } catch (err) {
      onToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleBatchExport = async () => {
    setExporting(true);
    try {
      const res = await api.exportArchive({
        mode,
        format: exportFormat,
        provider: exportProvider,
        starredOnly,
        theme: accent,
        includeThinking,
        includeToolCalls,
        saveToDisk: true,
      });
      triggerFileDownload(res.content, res.fileName, res.mime);
      onToast(`已导出 ${res.count} 条会话 -> ${res.fileName}`);
    } catch (err) {
      onToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const copyMcp = async () => {
    try {
      await navigator.clipboard.writeText(mcpJson);
      setCopied(true);
      onToast("已复制 MCP 配置 JSON");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast("复制失败，请手动选中复制");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Local SQLite Status Bar */}
      {health && (
        <div className="card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database size={16} style={{ color: "var(--accent)" }} />
            <span className="font-semibold">本地隐私数据库</span>
            <code
              className="code-font text-[11px] truncate max-w-[420px]"
              style={{ color: "var(--text-muted)" }}
              title={health.dbPath}
            >
              {health.dbPath}
            </code>
          </div>
          <div className="flex items-center gap-3 code-font text-[11px]" style={{ color: "var(--text-muted)" }}>
            <span>体积 {fmtBytes(health.dbSizeBytes)}</span>
            <span>·</span>
            <span>本机 {health.localSessions} 会话</span>
            <span>·</span>
            <span>演示 {health.demoSessions} 会话</span>
            <span>·</span>
            <span style={{ color: "var(--accent)" }}>v{health.version}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Local Scanner */}
        <div className="card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold m-0 flex items-center gap-2">
              <FolderSearch size={16} style={{ color: "var(--accent)" }} />
              本机 AI 轨迹自动扫描
            </h3>
            <div className="flex gap-2">
              <button
                className="btn-primary"
                disabled={scanning}
                onClick={() => handleScan(false)}
              >
                <RefreshCw size={14} className={scanning ? "animate-spin" : ""} />
                增量扫描
              </button>
              <button
                className="btn-ghost"
                disabled={scanning}
                onClick={() => handleScan(true)}
              >
                全量重建
              </button>
            </div>
          </div>
          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            自动发现并只读同步本机的 <strong>Claude Code</strong>、<strong>OpenAI Codex</strong>、<strong>Antigravity</strong>、<strong>Cursor</strong> 与 <strong>CC Switch 历史用量账本</strong>（按 Session ID 自动去重，补齐已清理的历史用量）。你的收藏、标签与备注在重建时自动保留。
          </p>

          <div className="flex flex-col gap-2">
            <label
              className="text-xs font-medium"
              style={{ color: "var(--text-muted)" }}
            >
              自定义 Antigravity 数据目录（包含 brain 子目录，多路径用分号隔开）
            </label>
            <input
              value={customPaths.antigravity}
              onChange={(e) => updateCustomPath("antigravity", e.target.value)}
              placeholder="例如：C:\Users\you\.gemini\antigravity"
              className="w-full px-3 py-2 text-xs rounded-xl outline-none code-font"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
            <button
              onClick={() => setShowAdvancedPaths((v) => !v)}
              className="self-start inline-flex items-center gap-1 bg-transparent border-0 p-0 text-[11px] font-medium cursor-pointer"
              style={{ color: "var(--text-muted)" }}
            >
              {showAdvancedPaths ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              更多平台自定义路径（Claude Code / Codex / Cursor / CC Switch）
            </button>

            {showAdvancedPaths && (
              <div className="flex flex-col gap-2 pt-1">
                <input
                  value={customPaths.ccSwitch}
                  onChange={(e) => updateCustomPath("ccSwitch", e.target.value)}
                  placeholder="CC Switch 目录或 cc-switch.db 路径（默认 ~/.cc-switch/cc-switch.db）"
                  className="w-full px-3 py-1.5 text-xs rounded-xl outline-none code-font"
                  style={{
                    background: "var(--bg-subtle)",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }}
                />
                <input
                  value={customPaths.claudeCode}
                  onChange={(e) => updateCustomPath("claudeCode", e.target.value)}
                  placeholder="Claude Code 目录（默认 ~/.claude/projects）"
                  className="w-full px-3 py-1.5 text-xs rounded-xl outline-none code-font"
                  style={{
                    background: "var(--bg-subtle)",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }}
                />
                <input
                  value={customPaths.codex}
                  onChange={(e) => updateCustomPath("codex", e.target.value)}
                  placeholder="OpenAI Codex 目录（默认 ~/.codex/sessions）"
                  className="w-full px-3 py-1.5 text-xs rounded-xl outline-none code-font"
                  style={{
                    background: "var(--bg-subtle)",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }}
                />
                <input
                  value={customPaths.cursor}
                  onChange={(e) => updateCustomPath("cursor", e.target.value)}
                  placeholder="Cursor User 目录或 state.vscdb 路径"
                  className="w-full px-3 py-1.5 text-xs rounded-xl outline-none code-font"
                  style={{
                    background: "var(--bg-subtle)",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }}
                />
              </div>
            )}
          </div>

          {scanResult && (
            <div className="flex flex-col gap-2">
              {scanResult.sources.map((src) => (
                <div key={src.provider} className="card-subtle p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{src.label}</span>
                    <span className="code-font" style={{ color: "var(--accent)" }}>
                      +{src.sessionsImported} / 跳过 {src.sessionsSkipped}
                    </span>
                  </div>
                  <div
                    className="text-[11px] mt-1 break-all code-font"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {src.detectedPaths.length > 0
                      ? src.detectedPaths.join(" | ")
                      : "未检测到默认目录"}
                  </div>
                  {src.errors.length > 0 && (
                    <div className="mt-1.5 text-[11px] text-amber-400 flex items-start gap-1">
                      <AlertCircle size={12} className="shrink-0 mt-0.5" />
                      <span className="break-all">
                        {src.errors.length} 个文件解析异常（首条：{src.errors[0]}）
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upload ChatGPT / Claude Web Export */}
        <div className="card p-5 flex flex-col gap-4">
          <h3 className="text-sm font-bold m-0 flex items-center gap-2">
            <Upload size={16} style={{ color: "var(--accent)" }} />
            导入 ChatGPT / Claude Web 官方导出包
          </h3>
          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            支持直接上传 ChatGPT 官网导出的{" "}
            <code className="code-font">.zip</code> 或{" "}
            <code className="code-font">conversations.json</code>，以及 Claude Web 导出 JSON。
          </p>
          <label
            className="flex-1 min-h-36 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer p-6 text-center transition-colors"
            style={{
              borderColor: "var(--border-strong)",
              background: "var(--bg-subtle)",
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFileUpload(e.dataTransfer.files?.[0] ?? null);
            }}
          >
            <Upload size={24} style={{ color: "var(--accent)" }} />
            <div className="text-xs font-semibold">
              点击选择或拖拽 ZIP / JSON 到这里
            </div>
            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              纯本地解析入库，绝不上传至任何服务器
            </div>
            <input
              type="file"
              accept=".zip,.json"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        {/* Batch Offline Export */}
        <div className="card p-5 flex flex-col gap-4">
          <h3 className="text-sm font-bold m-0 flex items-center gap-2">
            <Download size={16} style={{ color: "var(--accent)" }} />
            批量离线归档导出（当前模式：{mode === "demo" ? "演示" : "本机"}）
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs" style={{ color: "var(--text-muted)" }}>
                导出格式
              </label>
              <select
                value={exportFormat}
                onChange={(e) =>
                  setExportFormat(
                    e.target.value as "html" | "markdown" | "json"
                  )
                }
                className="px-3 py-2 text-xs rounded-xl outline-none"
                style={{
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                }}
              >
                <option value="html">独立离线 HTML（推荐，可搜索 + 代码复制）</option>
                <option value="markdown">Markdown（带 Obsidian Frontmatter）</option>
                <option value="json">结构化 JSON</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs" style={{ color: "var(--text-muted)" }}>
                平台范围
              </label>
              <select
                value={exportProvider}
                onChange={(e) =>
                  setExportProvider(e.target.value as ProviderId | "all")
                }
                className="px-3 py-2 text-xs rounded-xl outline-none"
                style={{
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                }}
              >
                <option value="all">全部平台</option>
                <option value="claude_code">仅 Claude Code</option>
                <option value="codex">仅 OpenAI Codex</option>
                <option value="antigravity">仅 Antigravity</option>
                <option value="cursor">仅 Cursor</option>
                <option value="gemini">仅 Gemini</option>
                <option value="chatgpt">仅 ChatGPT</option>
                <option value="claude_web">仅 Claude Web</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-4 flex-wrap text-xs">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={starredOnly}
                onChange={(e) => setStarredOnly(e.target.checked)}
              />
              仅导出收藏星标会话
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeThinking}
                onChange={(e) => setIncludeThinking(e.target.checked)}
              />
              包含 Thinking 思考过程
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeToolCalls}
                onChange={(e) => setIncludeToolCalls(e.target.checked)}
              />
              包含 Tool Calls 调用记录
            </label>
          </div>

          <button
            className="btn-primary justify-center py-2.5"
            disabled={exporting}
            onClick={handleBatchExport}
          >
            <Download size={15} />
            {exporting ? "正在打包导出…" : "立即生成并下载归档"}
          </button>
        </div>

        {/* MCP Integration */}
        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold m-0 flex items-center gap-2">
              <Plug size={16} style={{ color: "var(--accent)" }} />
              本地 MCP Server 接入配置
            </h3>
            <button className="btn-ghost" onClick={copyMcp}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "已复制" : "复制配置"}
            </button>
          </div>
          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            将下方配置贴入 Claude Desktop、Cursor、Antigravity 或 T3 Code，即可让 Agent 通过{" "}
            <code className="code-font">search_memory</code> /{" "}
            <code className="code-font">list_sessions</code>（支持星标与标签过滤）/{" "}
            <code className="code-font">get_analytics</code> 直接检索你的历史记忆。
          </p>
          <pre
            className="card-subtle p-3.5 text-[11.5px] code-font overflow-x-auto m-0 leading-relaxed"
            style={{ color: "var(--text)" }}
          >
            {mcpJson || "加载 MCP 配置中…"}
          </pre>
        </div>
      </div>
    </div>
  );
}
