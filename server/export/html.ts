import type { SessionDetail } from "../../shared/types.js";
import { PROVIDER_LABELS } from "../analytics/pricing.js";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeAccent(color: string | undefined): string {
  if (color && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return "#7c6af7";
}

function renderSimpleMarkdown(md: string): string {
  const escaped = escapeHtml(md);
  const codePlaceholders: string[] = [];

  // 1. Extract fenced code blocks FIRST so newlines inside <pre> are never turned into <br/>
  const withoutBlocks = escaped.replace(
    /```([\w+-]*)\r?\n([\s\S]*?)```/g,
    (_m, lang, code) => {
      const idx = codePlaceholders.length;
      const cleanCode = String(code).replace(/\r?\n$/, "");
      const langLabel = lang || "code";
      codePlaceholders.push(
        `<div class="code-wrap"><div class="code-head"><span class="code-lang">${langLabel}</span><button type="button" class="copy-code-btn">复制代码</button></div><pre class="code-block"><code>${cleanCode}</code></pre></div>`
      );
      return `\u0000CODEBLOCK_${idx}\u0000`;
    }
  );

  // 2. Inline formatting
  const withInline = withoutBlocks
    .replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noreferrer" class="md-link">$1</a>'
    );

  // 3. Block-level line formatting
  const lines = withInline.split(/\r?\n/);
  const renderedLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\u0000CODEBLOCK_\d+\u0000$/.test(line.trim())) {
      renderedLines.push(line.trim());
    } else if (/^### (.+)$/.test(line)) {
      renderedLines.push(`<h4>${line.replace(/^### /, "")}</h4>`);
    } else if (/^## (.+)$/.test(line)) {
      renderedLines.push(`<h3>${line.replace(/^## /, "")}</h3>`);
    } else if (/^# (.+)$/.test(line)) {
      renderedLines.push(`<h2>${line.replace(/^# /, "")}</h2>`);
    } else if (/^&gt;\s?(.*)$/.test(line)) {
      renderedLines.push(
        `<blockquote class="md-quote">${line.replace(/^&gt;\s?/, "")}</blockquote>`
      );
    } else if (/^[-*]\s+\[([ xX])\]\s+(.*)$/.test(line)) {
      const tm = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/)!;
      const checked = tm[1].toLowerCase() === "x" ? "☑" : "☐";
      renderedLines.push(`<div class="md-li">${checked} ${tm[2]}</div>`);
    } else if (/^[-*]\s+(.+)$/.test(line)) {
      renderedLines.push(
        `<div class="md-li">• ${line.replace(/^[-*]\s+/, "")}</div>`
      );
    } else if (line === "") {
      renderedLines.push('<div class="md-spacer"></div>');
    } else {
      renderedLines.push(`${line}<br/>`);
    }
  }

  let html = renderedLines.join("\n");
  // 4. Restore code blocks intact
  html = html.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_m, idxStr) => {
    return codePlaceholders[Number(idxStr)] ?? "";
  });
  return html;
}

/**
 * Builds a completely self-contained, zero-CDN offline HTML archive
 * with full XSS escaping, sidebar search, theme toggle, and code copy.
 */
export function buildOfflineHtmlArchive(
  details: SessionDetail[],
  opts: {
    title?: string;
    accentColor?: string;
    includeThinking?: boolean;
    includeToolCalls?: boolean;
  } = {}
): string {
  const archiveTitle = opts.title || "OrbitLog 离线归档";
  const accent = sanitizeAccent(opts.accentColor);
  const includeThinking = opts.includeThinking !== false;
  const includeToolCalls = opts.includeToolCalls !== false;
  const generatedAt = new Date().toLocaleString("zh-CN");

  const payload = details.map((d) => ({
    id: d.session.id,
    title: d.session.title,
    provider: d.session.provider,
    providerLabel: PROVIDER_LABELS[d.session.provider] ?? d.session.provider,
    subSource: d.session.subSource,
    project: d.session.project,
    primaryModel: d.session.primaryModel,
    startedAt: new Date(d.session.startedAt).toLocaleString("zh-CN"),
    totalTokens: d.session.totalTokens,
    estimatedCostUsd: d.session.estimatedCostUsd,
    cacheSavedUsd: d.cacheSavedUsd ?? 0,
    toolCallCount: d.session.toolCallCount,
    starred: Boolean(d.session.starred),
    tags: d.session.tags ?? [],
    note: d.session.note ?? "",
    artifacts: d.artifacts.map((a) => ({
      name: a.name,
      relativePath: a.relativePath,
      preview: a.preview,
    })),
    messages: d.messages.map((m) => ({
      role: m.role,
      model: m.model,
      time: new Date(m.timestamp).toLocaleString("zh-CN"),
      html: renderSimpleMarkdown(m.content),
      rawText: m.content,
      thinking: includeThinking ? m.thinking : null,
      tokens: m.inputTokens + m.outputTokens,
      status: m.status,
      errorText: m.errorText,
      toolCalls: includeToolCalls
        ? m.toolCalls.map((t) => ({
            name: t.name,
            category: t.category,
            argsPreview: t.argsPreview,
            status: t.status,
          }))
        : [],
    })),
  }));

  // Safe JSON script injection (prevent </script>, HTML comments, and line separators)
  const serialized = JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(archiveTitle)}</title>
<style>
  :root {
    --accent: ${accent};
    --bg: #0f1117;
    --surface: #171a23;
    --surface-2: #1f2330;
    --border: rgba(255,255,255,0.09);
    --text: #e8eaf2;
    --muted: #939bb4;
    --user-bg: rgba(124,106,247,0.16);
  }
  body.light {
    --bg: #f6f7fb;
    --surface: #ffffff;
    --surface-2: #eef0f7;
    --border: rgba(15,23,42,0.09);
    --text: #181c29;
    --muted: #5c647b;
    --user-bg: rgba(124,106,247,0.1);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: var(--bg);
    color: var(--text);
    display: flex;
    height: 100vh;
    overflow: hidden;
  }
  aside {
    width: 320px;
    min-width: 260px;
    background: var(--surface);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    transition: width 0.2s ease;
  }
  aside.collapsed { width: 0; min-width: 0; overflow: hidden; border-right: none; }
  .aside-header { padding: 16px; border-bottom: 1px solid var(--border); }
  .brand { font-weight: 700; font-size: 16px; display: flex; justify-content: space-between; align-items: center; }
  .meta { font-size: 12px; color: var(--muted); margin-top: 4px; }
  .search-box {
    width: 100%; margin-top: 12px; padding: 8px 10px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text); outline: none;
  }
  .session-list { flex: 1; overflow-y: auto; padding: 8px; }
  .session-item {
    padding: 10px 12px; border-radius: 10px; cursor: pointer; margin-bottom: 6px;
    border: 1px solid transparent; transition: background 0.15s;
  }
  .session-item:hover { background: var(--surface-2); }
  .session-item.active { background: var(--user-bg); border-color: var(--accent); }
  .session-title { font-size: 13px; font-weight: 600; line-height: 1.4; }
  .session-sub { font-size: 11px; color: var(--muted); margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; background: var(--surface-2); font-size: 11px; }
  .tag-pill { display: inline-block; padding: 1px 7px; border-radius: 999px; background: rgba(124,106,247,0.18); color: var(--accent); font-size: 11px; }
  main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .topbar {
    padding: 12px 20px; border-bottom: 1px solid var(--border); background: var(--surface);
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
  }
  .btn {
    padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--text); cursor: pointer; font-size: 12px;
  }
  .messages { flex: 1; overflow-y: auto; padding: 24px max(24px, calc(50% - 420px)); }
  .note-box {
    margin-bottom: 16px; padding: 12px 14px; border-radius: 12px;
    background: var(--surface-2); border-left: 3px solid var(--accent); font-size: 13px;
  }
  .msg {
    margin-bottom: 18px; padding: 16px 18px; border-radius: 14px;
    border: 1px solid var(--border); background: var(--surface);
  }
  .msg.user { background: var(--user-bg); border-color: rgba(124,106,247,0.3); }
  .msg-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-bottom: 10px; }
  .msg-body { font-size: 14px; line-height: 1.7; word-break: break-word; }
  .msg-body h2, .msg-body h3, .msg-body h4 { margin: 12px 0 6px; }
  .md-quote { margin: 6px 0; padding: 4px 12px; border-left: 3px solid var(--accent); color: var(--muted); }
  .md-li { padding-left: 6px; margin: 2px 0; }
  .md-spacer { height: 8px; }
  .md-link { color: var(--accent); }
  details { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--surface-2); font-size: 12px; }
  summary { cursor: pointer; font-weight: 600; color: var(--muted); }
  .code-wrap { margin: 10px 0; border-radius: 10px; overflow: hidden; border: 1px solid rgba(255,255,255,0.1); background: #0b0d12; }
  .code-head { display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; background: rgba(255,255,255,0.04); border-bottom: 1px solid rgba(255,255,255,0.08); }
  .code-lang { font-size: 11px; color: #94a3b8; text-transform: uppercase; font-family: ui-monospace, Consolas, monospace; }
  .copy-code-btn { background: transparent; border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; border-radius: 6px; padding: 2px 8px; font-size: 11px; cursor: pointer; }
  .copy-code-btn:hover { background: rgba(255,255,255,0.08); }
  .code-block {
    margin: 0; color: #e2e8f0; padding: 12px;
    overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; line-height: 1.55;
  }
  .inline-code { background: var(--surface-2); padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; }
  .tool-row { padding: 6px 0; border-bottom: 1px dashed var(--border); font-family: ui-monospace, Consolas, monospace; }
  .tool-row:last-child { border-bottom: none; }
  @media (max-width: 820px) {
    body { flex-direction: column; }
    aside { width: 100%; height: 220px; border-right: none; border-bottom: 1px solid var(--border); }
  }
</style>
</head>
<body>
  <aside id="sidebar">
    <div class="aside-header">
      <div class="brand">
        <span>${escapeHtml(archiveTitle)}</span>
        <span class="badge">${details.length} 会话</span>
      </div>
      <div class="meta">生成时间：${escapeHtml(generatedAt)}</div>
      <input id="search" class="search-box" placeholder="搜索标题、标签、正文或模型…" />
    </div>
    <div id="list" class="session-list"></div>
  </aside>
  <main>
    <div class="topbar">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        <button id="toggleSidebar" class="btn">侧栏</button>
        <div id="activeTitle" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <span id="activeStats" class="meta"></span>
        <button id="toggleTheme" class="btn">切换明暗</button>
      </div>
    </div>
    <div id="messages" class="messages"></div>
  </main>
<script>
  const SESSIONS = ${serialized};
  let activeId = SESSIONS[0] ? SESSIONS[0].id : null;
  let query = "";

  const listEl = document.getElementById("list");
  const msgEl = document.getElementById("messages");
  const titleEl = document.getElementById("activeTitle");
  const statsEl = document.getElementById("activeStats");
  const searchEl = document.getElementById("search");

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(n || 0);
  }

  function renderList() {
    const q = query.trim().toLowerCase();
    const filtered = SESSIONS.filter(s => {
      if (!q) return true;
      if ((s.title || "").toLowerCase().includes(q)) return true;
      if ((s.primaryModel || "").toLowerCase().includes(q)) return true;
      if ((s.tags || []).some(t => t.toLowerCase().includes(q))) return true;
      return s.messages.some(m => (m.rawText || "").toLowerCase().includes(q));
    });
    listEl.innerHTML = filtered.map(s => \`
      <div class="session-item \${s.id === activeId ? "active" : ""}" data-id="\${esc(s.id)}">
        <div class="session-title">\${s.starred ? "★ " : ""}\${esc(s.title)}</div>
        <div class="session-sub">
          <span class="badge">\${esc(s.providerLabel)}</span>
          \${s.primaryModel ? \`<span>\${esc(s.primaryModel)}</span>\` : ""}
          <span>\${fmtNum(s.totalTokens)} tok</span>
        </div>
      </div>
    \`).join("");
    listEl.querySelectorAll(".session-item").forEach(el => {
      el.addEventListener("click", () => {
        activeId = el.getAttribute("data-id");
        renderList();
        renderActive();
      });
    });
  }

  function renderActive() {
    const s = SESSIONS.find(x => x.id === activeId);
    if (!s) {
      msgEl.innerHTML = '<div class="meta">暂无可展示会话</div>';
      return;
    }
    titleEl.textContent = (s.starred ? "★ " : "") + s.title;
    const savedSuffix = s.cacheSavedUsd > 0 ? \` (Cache 省 $\${Number(s.cacheSavedUsd).toFixed(4)})\` : "";
    statsEl.textContent = \`\${s.providerLabel} · \${s.primaryModel || "unknown"} · \${fmtNum(s.totalTokens)} tokens · $\${Number(s.estimatedCostUsd || 0).toFixed(4)}\${savedSuffix}\`;

    let html = "";
    if ((s.tags && s.tags.length) || s.note) {
      html += '<div class="note-box">';
      if (s.tags && s.tags.length) {
        html += '<div style="margin-bottom:6px;display:flex;gap:6px;flex-wrap:wrap;">' +
          s.tags.map(t => \`<span class="tag-pill">#\${esc(t)}</span>\`).join("") +
          '</div>';
      }
      if (s.note) {
        html += \`<div style="white-space:pre-wrap;">\${esc(s.note)}</div>\`;
      }
      html += '</div>';
    }

    if (s.artifacts && s.artifacts.length) {
      html += \`<details style="margin-bottom:16px;"><summary>关联产物 Artifacts (\${s.artifacts.length})</summary>\` +
        s.artifacts.map(a => \`<div class="tool-row"><strong>\${esc(a.name)}</strong><pre style="white-space:pre-wrap;margin:6px 0 0;">\${esc(a.preview)}</pre></div>\`).join("") +
        "</details>";
    }

    html += s.messages.map(m => \`
      <div class="msg \${esc(m.role)}">
        <div class="msg-head">
          <strong>\${m.role === "user" ? "用户" : m.role === "assistant" ? ("AI" + (m.model ? " · " + esc(m.model) : "")) : esc(m.role)}</strong>
          <span>\${esc(m.time)}\${m.tokens ? " · " + fmtNum(m.tokens) + " tok" : ""}</span>
        </div>
        \${m.thinking ? \`<details style="margin-bottom:10px;"><summary>思考过程 Thinking</summary><div style="margin-top:8px;white-space:pre-wrap;">\${esc(m.thinking)}</div></details>\` : ""}
        <div class="msg-body">\${m.html || (m.errorText ? "⚠ " + esc(m.errorText) : "")}</div>
        \${m.toolCalls && m.toolCalls.length ? \`<details><summary>工具调用 (\${m.toolCalls.length})</summary>\${m.toolCalls.map(t => \`<div class="tool-row"><strong>\${esc(t.name)}</strong> [\${esc(t.category)}] — \${esc(t.argsPreview || "")}</div>\`).join("")}</details>\` : ""}
      </div>
    \`).join("");
    msgEl.innerHTML = html;
    msgEl.querySelectorAll(".copy-code-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const codeEl = btn.closest(".code-wrap")?.querySelector("code");
        if (!codeEl) return;
        navigator.clipboard?.writeText(codeEl.textContent || "").then(() => {
          btn.textContent = "已复制";
          setTimeout(() => { btn.textContent = "复制代码"; }, 1400);
        }).catch(() => {});
      });
    });
    msgEl.scrollTop = 0;
  }

  searchEl.addEventListener("input", e => { query = e.target.value; renderList(); });
  document.getElementById("toggleSidebar").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("collapsed");
  });
  document.getElementById("toggleTheme").addEventListener("click", () => {
    document.body.classList.toggle("light");
  });

  renderList();
  renderActive();
</script>
</body>
</html>`;
}
