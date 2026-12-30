import type { ProviderId, ToolCategory } from "../../shared/types.js";

export interface ModelPricing {
  inputPerMillion: number;
  cacheReadPerMillion: number;
  cacheWritePerMillion: number;
  outputPerMillion: number;
}

const DEFAULT_PRICING: ModelPricing = {
  inputPerMillion: 1.5,
  cacheReadPerMillion: 0.25,
  cacheWritePerMillion: 1.8,
  outputPerMillion: 6.0,
};

// Best-effort transparent cost estimation table (USD per 1M tokens)
const PRICING_RULES: Array<{ match: RegExp; pricing: ModelPricing }> = [
  // Gemini / Antigravity model families
  {
    match: /gemini.*(neon|pro|ultra|2\.5-pro|3-pro|4-)/i,
    pricing: {
      inputPerMillion: 1.25,
      cacheReadPerMillion: 0.31,
      cacheWritePerMillion: 1.25,
      outputPerMillion: 10.0,
    },
  },
  {
    match: /gemini.*(flash|helium|hydrogen|carbon|lite)/i,
    pricing: {
      inputPerMillion: 0.3,
      cacheReadPerMillion: 0.075,
      cacheWritePerMillion: 0.3,
      outputPerMillion: 2.5,
    },
  },
  // Claude family
  {
    match: /claude.*opus/i,
    pricing: {
      inputPerMillion: 15.0,
      cacheReadPerMillion: 1.5,
      cacheWritePerMillion: 18.75,
      outputPerMillion: 75.0,
    },
  },
  {
    match: /claude.*sonnet/i,
    pricing: {
      inputPerMillion: 3.0,
      cacheReadPerMillion: 0.3,
      cacheWritePerMillion: 3.75,
      outputPerMillion: 15.0,
    },
  },
  {
    match: /claude.*haiku/i,
    pricing: {
      inputPerMillion: 0.8,
      cacheReadPerMillion: 0.08,
      cacheWritePerMillion: 1.0,
      outputPerMillion: 4.0,
    },
  },
  // DeepSeek family
  {
    match: /deepseek/i,
    pricing: {
      inputPerMillion: 0.28,
      cacheReadPerMillion: 0.028,
      cacheWritePerMillion: 0.28,
      outputPerMillion: 0.42,
    },
  },
  // Qwen family
  {
    match: /qwen.*(max|coder-max)/i,
    pricing: {
      inputPerMillion: 1.6,
      cacheReadPerMillion: 0.32,
      cacheWritePerMillion: 1.6,
      outputPerMillion: 6.4,
    },
  },
  {
    match: /qwen/i,
    pricing: {
      inputPerMillion: 0.4,
      cacheReadPerMillion: 0.08,
      cacheWritePerMillion: 0.4,
      outputPerMillion: 1.2,
    },
  },
  // GLM & MiniMax families
  {
    match: /(glm|minimax)/i,
    pricing: {
      inputPerMillion: 0.5,
      cacheReadPerMillion: 0.1,
      cacheWritePerMillion: 0.5,
      outputPerMillion: 2.0,
    },
  },
  // OpenAI / Codex / GPT family
  {
    match: /gpt-?(4o-mini|5-mini|4\.1-mini|nano|6-luna)/i,
    pricing: {
      inputPerMillion: 0.25,
      cacheReadPerMillion: 0.025,
      cacheWritePerMillion: 0.25,
      outputPerMillion: 1.0,
    },
  },
  {
    match: /(gpt-|o1|o3|o4|codex|astra|terra|sol)/i,
    pricing: {
      inputPerMillion: 2.5,
      cacheReadPerMillion: 0.25,
      cacheWritePerMillion: 2.5,
      outputPerMillion: 10.0,
    },
  },
];

export function getModelPricing(model: string | null | undefined): ModelPricing {
  if (!model) return DEFAULT_PRICING;
  for (const rule of PRICING_RULES) {
    if (rule.match.test(model)) return rule.pricing;
  }
  return DEFAULT_PRICING;
}

export function estimateCostUsd(
  model: string | null | undefined,
  usage: {
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    outputTokens: number;
  }
): number {
  const p = getModelPricing(model);
  const nonCachedInput = Math.max(0, usage.inputTokens - usage.cacheReadTokens);
  const cost =
    (nonCachedInput / 1_000_000) * p.inputPerMillion +
    (usage.cacheReadTokens / 1_000_000) * p.cacheReadPerMillion +
    (usage.cacheWriteTokens / 1_000_000) * p.cacheWritePerMillion +
    (usage.outputTokens / 1_000_000) * p.outputPerMillion;
  return Math.round(cost * 10000) / 10000;
}

export function estimateCacheSavedUsd(
  model: string | null | undefined,
  cacheReadTokens: number
): number {
  if (!cacheReadTokens || cacheReadTokens <= 0) return 0;
  const p = getModelPricing(model);
  const diff = Math.max(0, p.inputPerMillion - p.cacheReadPerMillion);
  const saved = (cacheReadTokens / 1_000_000) * diff;
  return Math.round(saved * 10000) / 10000;
}

export function estimateTextTokens(text: string | null | undefined): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk++;
  }
  const other = text.length - cjk;
  return Math.ceil(cjk * 1.5 + other / 4);
}

export function classifyTool(toolName: string): {
  category: ToolCategory;
  mcpServer: string | null;
} {
  const lower = toolName.toLowerCase();

  // MCP tools: mcp_<server>_<tool> or mcp__<server>__<tool>
  if (lower.startsWith("mcp_") || lower === "call_mcp_tool") {
    let server: string | null = null;
    const doubleUnder = toolName.match(/^mcp__([^_]+(?:-[^_]+)*)__/i);
    if (doubleUnder) {
      server = doubleUnder[1];
    } else {
      const singleUnder = toolName.match(/^mcp_([^_]+(?:-[^_]+)*)_/i);
      if (singleUnder) {
        server = singleUnder[1];
      }
    }
    return { category: "mcp", mcpServer: server };
  }

  if (
    /subagent|spawn_agent|delegate_task|task_status|swarm|send_message|agent|workflow/i.test(
      lower
    )
  ) {
    return { category: "subagent", mcpServer: null };
  }

  if (
    /browser|preview_|playwright|puppeteer|web_fetch|fetch_url|open_url/i.test(
      lower
    )
  ) {
    return { category: "browser", mcpServer: null };
  }

  if (
    /search_web|web_search|grep|glob|find_by_name|codebase_search|ripgrep|list_dir/i.test(
      lower
    )
  ) {
    return { category: "search", mcpServer: null };
  }

  if (
    /run_command|bash|exec|shell|terminal|powershell|cmd|command_status/i.test(
      lower
    )
  ) {
    return { category: "command", mcpServer: null };
  }

  if (
    /write_file|edit_file|replace|multi_replace|apply_patch|patch|create_file|notebook_edit|write_to_file/i.test(
      lower
    )
  ) {
    return { category: "file_write", mcpServer: null };
  }

  if (
    /read_file|view_file|view_code|cat|head|outline|read_resource/i.test(lower)
  ) {
    return { category: "file_read", mcpServer: null };
  }

  return { category: "other", mcpServer: null };
}

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  antigravity: "Antigravity",
  claude_code: "Claude Code",
  codex: "OpenAI Codex",
  cursor: "Cursor",
  gemini: "Gemini",
  chatgpt: "ChatGPT",
  claude_web: "Claude Web",
};

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  file_read: "读取代码/文件",
  file_write: "编辑/写入文件",
  command: "终端命令执行",
  search: "代码/网页检索",
  mcp: "MCP 扩展调用",
  subagent: "子代理/多智能体",
  browser: "浏览器交互",
  other: "其他工具",
};
