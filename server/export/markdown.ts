import type { SessionDetail } from "../../shared/types.js";
import { PROVIDER_LABELS } from "../analytics/pricing.js";

function yamlEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
}

export function buildMarkdownExport(
  details: SessionDetail[],
  opts: {
    includeThinking?: boolean;
    includeToolCalls?: boolean;
  } = {}
): string {
  const includeThinking = opts.includeThinking !== false;
  const includeToolCalls = opts.includeToolCalls !== false;

  const chunks: string[] = [];

  for (const d of details) {
    const s = d.session;
    const allTags = [...new Set(["orbitlog", s.provider, ...(s.tags ?? [])])];
    const lines: string[] = [
      "---",
      `id: "${yamlEscape(s.id)}"`,
      `title: "${yamlEscape(s.title)}"`,
      `provider: "${s.provider}"`,
      `provider_label: "${yamlEscape(PROVIDER_LABELS[s.provider] ?? s.provider)}"`,
      `channel: "${yamlEscape(s.subSource)}"`,
      `model: "${yamlEscape(s.primaryModel ?? "")}"`,
      `project: "${yamlEscape(s.project ?? "")}"`,
      `starred: ${Boolean(s.starred)}`,
      `started_at: "${new Date(s.startedAt).toISOString()}"`,
      `ended_at: "${new Date(s.endedAt).toISOString()}"`,
      `total_tokens: ${s.totalTokens}`,
      `estimated_cost_usd: ${s.estimatedCostUsd}`,
      `cache_saved_usd: ${d.cacheSavedUsd ?? 0}`,
      `tool_calls: ${s.toolCallCount}`,
      "tags:",
      ...allTags.map((t) => `  - "${yamlEscape(t)}"`),
      "---",
      "",
      `# ${s.starred ? "★ " : ""}${s.title}`,
      "",
      `> **平台**：${PROVIDER_LABELS[s.provider] ?? s.provider} (${s.subSource}) · **主模型**：\`${s.primaryModel ?? "unknown"}\` · **Token**：${s.totalTokens.toLocaleString()} · **估算成本**：$${s.estimatedCostUsd.toFixed(4)}${d.cacheSavedUsd > 0 ? `（Cache 省 $${d.cacheSavedUsd.toFixed(4)}）` : ""}`,
      "",
    ];

    if (s.note && s.note.trim()) {
      lines.push("## 个人备注", "", s.note.trim(), "");
    }

    if (d.artifacts.length > 0) {
      lines.push("## 关联产物 (Artifacts)", "");
      for (const a of d.artifacts) {
        lines.push(`- **${a.name}** (\`${a.relativePath}\`, ${a.sizeBytes} bytes)`);
      }
      lines.push("");
    }

    lines.push("## 对话记录", "");
    for (const m of d.messages) {
      const roleLabel =
        m.role === "user"
          ? "👤 User"
          : m.role === "assistant"
            ? `🤖 Assistant${m.model ? ` (\`${m.model}\`)` : ""}`
            : `⚙️ ${m.role}`;
      const timeStr = new Date(m.timestamp).toLocaleString("zh-CN");
      lines.push(`### ${roleLabel} · ${timeStr}`, "");

      if (includeThinking && m.thinking) {
        lines.push(
          "<details><summary>Thinking</summary>",
          "",
          m.thinking,
          "",
          "</details>",
          ""
        );
      }

      if (m.content) {
        lines.push(m.content, "");
      }

      if (includeToolCalls && m.toolCalls.length > 0) {
        lines.push(
          `<details><summary>Tool Calls (${m.toolCalls.length})</summary>`,
          ""
        );
        for (const tc of m.toolCalls) {
          lines.push(`- \`${tc.name}\` (${tc.category}): \`${tc.argsPreview}\``);
        }
        lines.push("", "</details>", "");
      }
    }

    chunks.push(lines.join("\n"));
  }

  return chunks.join("\n\n---\n\n");
}
