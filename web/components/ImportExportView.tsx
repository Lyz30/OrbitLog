import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FolderSearch,
  Plug,
  RefreshCw,
  Upload,
} from "lucide-react";
import type { ProviderId, ScanSummary } from "../../shared/types";
import { api, triggerFileDownload } from "../api";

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
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanSummary | null>(null);
  const [customAgyPath, setCustomAgyPath] = useState("");
  const [exportFormat, setExportFormat] = useState<"html" | "markdown" | "json">(
    "html"
  );
  const [exportProvider, setExportProvider] = useState<ProviderId | "all">("all");
  const [includeThinking, setIncludeThinking] = useState(true);
  const [includeToolCalls, setIncludeToolCalls] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [mcpJson, setMcpJson] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .mcpConfig()
      .then((res) => setMcpJson(JSON.stringify(res.config, null, 2)))
      .catch(() => {});
  }, []);

  const handleScan = async (force: boolean) => {
    setScanning(true);
    try {
      const customPaths = customAgyPath.trim()
        ? { antigravity: [customAgyPath.trim()] }
        : undefined;
      const summary = await api.scan(force, customPaths);
      setScanResult(summary);
      onDataChanged();
      onToast(
        `扫描完成：新增/更新 ${summary.imported} 条，当前共 ${summary.totalSessions} 条本地会话`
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
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Local Scanner */}
      <div className="card p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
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
          自动发现并增量解析本机的 <strong>Antigravity（原生 + T3 Code ACP）</strong>、<strong>Claude Code</strong>、<strong>OpenAI Codex</strong> 与 <strong>Cursor</strong>，所有数据仅保存在本地 SQLite。
        </p>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            可选：追加自定义 Antigravity 数据目录（包含 brain 子目录）
          </label>
          <input
            value={customAgyPath}
            onChange={(e) => setCustomAgyPath(e.target.value)}
            placeholder="例如：C:\Users\you\.gemini\antigravity"
            className="w-full px-3 py-2 text-xs rounded-xl outline-none code-font"
            style={{
              background: "var(--bg-subtle)",
              border: "1px solid var(--border)",
              color: "var(--text)",
            }}
          />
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
          支持直接上传 ChatGPT 官网导出的 <code className="code-font">.zip</code> 或 <code className="code-font">conversations.json</code>，以及 Claude Web 导出 JSON。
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
          <div className="text-xs font-semibold">点击选择或拖拽 ZIP / JSON 到这里</div>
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
                setExportFormat(e.target.value as "html" | "markdown" | "json")
              }
              className="px-3 py-2 text-xs rounded-xl outline-none"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="html">独立离线 HTML（推荐，可搜索）</option>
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
              <option value="antigravity">仅 Antigravity (反重力)</option>
              <option value="claude_code">仅 Claude Code</option>
              <option value="codex">仅 OpenAI Codex</option>
              <option value="cursor">仅 Cursor</option>
              <option value="chatgpt">仅 ChatGPT</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-5 text-xs">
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
          将下方配置贴入 Claude Desktop、Cursor、Antigravity 或 T3 Code，即可让 Agent 通过 <code className="code-font">search_memory</code> / <code className="code-font">get_analytics</code> 直接检索历史记忆与反重力统计。
        </p>
        <pre
          className="card-subtle p-3.5 text-[11.5px] code-font overflow-x-auto m-0 leading-relaxed"
          style={{ color: "var(--text)" }}
        >
          {mcpJson || "加载 MCP 配置中…"}
        </pre>
      </div>
    </div>
  );
}
