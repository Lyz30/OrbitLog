import AdmZip from "adm-zip";
import type {
  ParsedSessionBundle,
  UnifiedMessage,
} from "../../shared/types.js";
import { buildBundle, parseTimestamp } from "./utils.js";

/**
 * Parses official ChatGPT export (conversations.json or .zip containing it)
 * as well as official Claude Web export JSON.
 */
export function parseExportBuffer(
  buffer: Buffer,
  fileName: string
): ParsedSessionBundle[] {
  const lower = fileName.toLowerCase();
  let jsonText: string | null = null;

  if (lower.endsWith(".zip")) {
    const zip = new AdmZip(buffer);
    const entry = zip
      .getEntries()
      .find((e) => /(^|\/)conversations\.json$/i.test(e.entryName));
    if (!entry) {
      throw new Error("ZIP 文件中未找到 conversations.json");
    }
    jsonText = entry.getData().toString("utf8");
  } else {
    jsonText = buffer.toString("utf8");
  }

  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed)) {
    throw new Error("导出的 JSON 根节点应为会话数组");
  }

  const bundles: ParsedSessionBundle[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (obj.mapping && typeof obj.mapping === "object") {
      const b = parseChatGptConversation(obj, fileName);
      if (b) bundles.push(b);
    } else if (Array.isArray(obj.chat_messages)) {
      const b = parseClaudeWebConversation(obj, fileName);
      if (b) bundles.push(b);
    }
  }

  return bundles;
}

function parseChatGptConversation(
  conv: Record<string, unknown>,
  sourceName: string
): ParsedSessionBundle | null {
  const externalId = String(conv.id ?? conv.conversation_id ?? Math.random().toString(36).slice(2));
  const title = typeof conv.title === "string" ? conv.title : null;
  const mapping = conv.mapping as Record<string, Record<string, unknown>>;

  // Walk backwards from current_node to root to reconstruct active branch
  const chain: Record<string, unknown>[] = [];
  const visited = new Set<string>();
  let curId =
    typeof conv.current_node === "string" ? conv.current_node : undefined;

  if (curId && mapping[curId]) {
    while (curId && mapping[curId] && !visited.has(curId)) {
      visited.add(curId);
      const node: Record<string, unknown> = mapping[curId];
      chain.push(node);
      curId = typeof node.parent === "string" ? node.parent : undefined;
    }
    chain.reverse();
  } else {
    for (const node of Object.values(mapping)) {
      chain.push(node);
    }
  }

  const sessionId = `chatgpt:${externalId}`;
  const messages: UnifiedMessage[] = [];
  let seq = 0;

  for (const node of chain) {
    const msg = node.message as Record<string, unknown> | null | undefined;
    if (!msg) continue;
    const author = (msg.author ?? {}) as Record<string, unknown>;
    const rawRole = String(author.role ?? "");
    if (rawRole !== "user" && rawRole !== "assistant") continue;

    const contentObj = (msg.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(contentObj.parts) ? contentObj.parts : [];
    const text = parts
      .map((p) => {
        if (typeof p === "string") return p;
        if (p && typeof p === "object" && "text" in p) {
          return String((p as Record<string, unknown>).text ?? "");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n")
      .trim();

    if (!text) continue;
    const metadata = (msg.metadata ?? {}) as Record<string, unknown>;
    const model =
      rawRole === "assistant" && typeof metadata.model_slug === "string"
        ? metadata.model_slug
        : null;

    messages.push({
      id: `${sessionId}:m:${String(msg.id ?? seq)}`,
      sessionId,
      seq: seq++,
      role: rawRole,
      timestamp: parseTimestamp(msg.create_time ?? conv.create_time),
      model,
      content: text,
      thinking: null,
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      status: "done",
      errorText: null,
      toolCalls: [],
    });
  }

  if (messages.length === 0) return null;

  return buildBundle({
    provider: "chatgpt",
    externalId,
    subSource: "export_zip",
    title,
    messages,
    sourcePath: sourceName,
    fallbackTimestamp: parseTimestamp(conv.update_time ?? conv.create_time),
  });
}

function parseClaudeWebConversation(
  conv: Record<string, unknown>,
  sourceName: string
): ParsedSessionBundle | null {
  const externalId = String(conv.uuid ?? conv.id ?? Math.random().toString(36).slice(2));
  const title = typeof conv.name === "string" ? conv.name : null;
  const rawMsgs = Array.isArray(conv.chat_messages) ? conv.chat_messages : [];
  const sessionId = `claude_web:${externalId}`;
  const messages: UnifiedMessage[] = [];
  let seq = 0;

  for (const raw of rawMsgs) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    const sender = String(m.sender ?? "");
    const role = sender === "human" ? "user" : "assistant";
    let text = typeof m.text === "string" ? m.text : "";
    if (!text && Array.isArray(m.content)) {
      text = m.content
        .map((c) =>
          c && typeof c === "object" && typeof (c as Record<string, unknown>).text === "string"
            ? String((c as Record<string, unknown>).text)
            : ""
        )
        .filter(Boolean)
        .join("\n");
    }
    if (!text.trim()) continue;

    messages.push({
      id: `${sessionId}:m:${String(m.uuid ?? seq)}`,
      sessionId,
      seq: seq++,
      role,
      timestamp: parseTimestamp(m.created_at ?? conv.created_at),
      model: role === "assistant" ? "claude-web" : null,
      content: text.trim(),
      thinking: null,
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      status: "done",
      errorText: null,
      toolCalls: [],
    });
  }

  if (messages.length === 0) return null;

  return buildBundle({
    provider: "claude_web",
    externalId,
    subSource: "export_json",
    title,
    messages,
    sourcePath: sourceName,
    fallbackTimestamp: parseTimestamp(conv.updated_at ?? conv.created_at),
  });
}
