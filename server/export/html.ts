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

function renderSimpleMarkdown(md: string): string {
  const escaped = escapeHtml(md);
  // Fenced code blocks
  const withBlocks = escaped.replace(
    /```([\w-]*)\n([\s\S]*?)```/g,
    (_m, lang, code) =>
      `<pre class="code-block"><div class="code-lang">${lang || "code"}</div><code>${code}</code></pre>`
  );
  // Inline code
  const withInline = withBlocks.replace(
    /`([^`\n]+)`/g,
    '<code class="inline-code">$1</code>'
  );
  // Bold
  const withBold = withInline.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  // Headings & line breaks
  return withBold
    .replace(/^### (.+)$/gm, "<h4>$1</h4>")
    .replace(/^## (.+)$/gm, "<h3>$1</h3>")
    .replace(/^# (.+)$/gm, "<h2>$1</h2>")
    .replace(/\n/g, "<br/>");
}

/**
 * Builds a completely self-contained, zero-CDN offline HTML archive
 * inspired by Moect's widescreen sidebar reading experience.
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
  const accent = opts.accentColor || "#7c6af7";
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
    toolCallCount: d.session.toolCallCount,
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

  // Safe JSON script injection
  const serialized = JSON.stringify(payload).replace(/<\/script/gi, "<\\/script");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(archiveTitle)}</title>
<style>
  :root {
    --accent: ${escapeHtml(accent)};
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
  .session-sub { font-size: 11px; color: var(--muted); margin-top: 4px; display: flex; gap: 8px; flex-wrap: wrap; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; background: var(--surface-2); font-size: 11px; }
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
  .msg {
    margin-bottom: 18px; padding: 16px 18px; border-radius: 14px;
    border: 1px solid var(--border); background: var(--surface);
  }
  .msg.user { background: var(--user-bg); border-color: rgba(124,106,247,0.3); }
  .msg-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-bottom: 10px; }
  .msg-body { font-size: 14px; line-height: 1.7; word-break: break-word; }
  details { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--surface-2); font-size: 12px; }
  summary { cursor: pointer; font-weight: 600; color: var(--muted); }
  .code-block {
    background: #0b0d12; color: #e2e8f0; padding: 12px; border-radius: 10px;
    overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px;
  }
  .code-lang { font-size: 11px; color: #94a3b8; margin-bottom: 6px; text-transform: uppercase; }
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
        <span>OrbitLog 离线归档</span>
        <span class="badge">${details.length} 会话</span>
      </div>
      <div class="meta">生成时间：${escapeHtml(generatedAt)}</div>
      <input id="search" class="search-box" placeholder="搜索标题、正文或模型…" />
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
      return s.messages.some(m => (m.rawText || "").toLowerCase().includes(q));
    });
    listEl.innerHTML = filtered.map(s => \`
      <div class="session-item \${s.id === activeId ? "active" : ""}" data-id="\${s.id}">
        <div class="session-title">\${s.title}</div>
        <div class="session-sub">
          <span class="badge">\${s.providerLabel}</span>
          \${s.primaryModel ? \`<span>\${s.primaryModel}</span>\` : ""}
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
    titleEl.textContent = s.title;
    statsEl.textContent = \`\${s.providerLabel} · \${s.primaryModel || "unknown"} · \${fmtNum(s.totalTokens)} tokens · $\${Number(s.estimatedCostUsd || 0).toFixed(4)}\`;

    let html = "";
    if (s.artifacts && s.artifacts.length) {
      html += \`<details style="margin-bottom:16px;"><summary>关联产物 Artifacts (\${s.artifacts.length})</summary>\` +
        s.artifacts.map(a => \`<div class="tool-row"><strong>\${a.name}</strong><pre style="white-space:pre-wrap;margin:6px 0 0;">\${a.preview.replace(/</g,"&lt;")}</pre></div>\`).join("") +
        "</details>";
    }

    html += s.messages.map(m => \`
      <div class="msg \${m.role}">
        <div class="msg-head">
          <strong>\${m.role === "user" ? "用户" : m.role === "assistant" ? ("AI" + (m.model ? " · " + m.model : "")) : m.role}</strong>
          <span>\${m.time}\${m.tokens ? " · " + fmtNum(m.tokens) + " tok" : ""}</span>
        </div>
        \${m.thinking ? \`<details style="margin-bottom:10px;"><summary>思考过程 Thinking</summary><div style="margin-top:8px;white-space:pre-wrap;">\${m.thinking.replace(/</g,"&lt;")}</div></details>\` : ""}
        <div class="msg-body">\${m.html || (m.errorText ? "⚠ " + m.errorText : "")}</div>
        \${m.toolCalls && m.toolCalls.length ? \`<details><summary>工具调用 (\${m.toolCalls.length})</summary>\${m.toolCalls.map(t => \`<div class="tool-row"><strong>\${t.name}</strong> [\${t.category}] — \${(t.argsPreview || "").replace(/</g,"&lt;")}</div>\`).join("")}</details>\` : ""}
      </div>
    \`).join("");
    msgEl.innerHTML = html;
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
