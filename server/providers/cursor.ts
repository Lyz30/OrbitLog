import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  ParsedSessionBundle,
  UnifiedMessage,
  UnifiedToolCall,
} from "../../shared/types.js";
import { classifyTool } from "../analytics/pricing.js";
import { buildBundle, parseTimestamp, safeJsonPreview } from "./utils.js";

function defaultCursorUserDirs(): string[] {
  const home = os.homedir();
  const platform = process.platform;
  const dirs: string[] = [];
  if (platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    dirs.push(path.join(appData, "Cursor", "User"));
  } else if (platform === "darwin") {
    dirs.push(path.join(home, "Library", "Application Support", "Cursor", "User"));
  } else {
    dirs.push(path.join(home, ".config", "Cursor", "User"));
  }
  return dirs;
}

export interface DiscoveredCursorDb {
  dbPath: string;
  scope: "global" | "workspace";
  projectHint: string | null;
  mtimeMs: number;
  sizeBytes: number;
}

export function listCursorDbs(customPaths: string[] = []): {
  roots: string[];
  dbs: DiscoveredCursorDb[];
} {
  const roots: string[] = [];
  const dbs: DiscoveredCursorDb[] = [];
  const seenRoots = new Set<string>();
  const seenDbs = new Set<string>();

  const candidates = [...defaultCursorUserDirs(), ...customPaths];

  for (const rawDir of candidates) {
    const resolved = path.resolve(rawDir);
    if (seenRoots.has(resolved) || !fs.existsSync(resolved)) continue;
    seenRoots.add(resolved);
    roots.push(resolved);

    // Direct state.vscdb file passed
    if (fs.statSync(resolved).isFile() && resolved.endsWith(".vscdb")) {
      const stat = fs.statSync(resolved);
      dbs.push({
        dbPath: resolved,
        scope: "global",
        projectHint: null,
        mtimeMs: stat.mtimeMs,
        sizeBytes: stat.size,
      });
      seenDbs.add(resolved);
      continue;
    }

    // 1. globalStorage/state.vscdb
    const globalDb = path.join(resolved, "globalStorage", "state.vscdb");
    if (fs.existsSync(globalDb) && !seenDbs.has(globalDb)) {
      const stat = fs.statSync(globalDb);
      dbs.push({
        dbPath: globalDb,
        scope: "global",
        projectHint: null,
        mtimeMs: stat.mtimeMs,
        sizeBytes: stat.size,
      });
      seenDbs.add(globalDb);
    }

    // 2. workspaceStorage/*/state.vscdb
    const wsRoot = path.join(resolved, "workspaceStorage");
    if (fs.existsSync(wsRoot)) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(wsRoot, { withFileTypes: true });
      } catch {
        entries = [];
      }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const subDir = path.join(wsRoot, e.name);
        const wsDb = path.join(subDir, "state.vscdb");
        if (!fs.existsSync(wsDb) || seenDbs.has(wsDb)) continue;
        let projectHint: string | null = null;
        const wsJson = path.join(subDir, "workspace.json");
        if (fs.existsSync(wsJson)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(wsJson, "utf8")) as {
              folder?: string;
              workspace?: string;
            };
            projectHint = parsed.folder || parsed.workspace || null;
          } catch {
            // ignore
          }
        }
        try {
          const stat = fs.statSync(wsDb);
          dbs.push({
            dbPath: wsDb,
            scope: "workspace",
            projectHint,
            mtimeMs: stat.mtimeMs,
            sizeBytes: stat.size,
          });
          seenDbs.add(wsDb);
        } catch {
          // skip
        }
      }
    }
  }

  return { roots, dbs };
}

function tableExists(db: Database.Database, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
  return Boolean(row);
}

/**
 * Parses a Cursor state.vscdb SQLite database in read-only mode.
 * Supports both modern `cursorDiskKV` (composerData/bubbleId) and legacy `ItemTable` formats.
 */
export function parseCursorVscdb(
  dbPath: string,
  opts: { scope?: "global" | "workspace"; projectHint?: string | null; fileMtimeMs?: number } = {}
): ParsedSessionBundle[] {
  const bundles: ParsedSessionBundle[] = [];
  let db: Database.Database | null = null;

  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });

    // Format A: cursorDiskKV (Cursor 0.45+ global composer storage)
    if (tableExists(db, "cursorDiskKV")) {
      const composerRows = db
        .prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'composerData:%'")
        .all() as Array<{ key: string; value: string | Buffer }>;

      const getBubbleStmt = db.prepare(
        "SELECT value FROM cursorDiskKV WHERE key = ?"
      );

      for (const row of composerRows) {
        const composerId = row.key.replace(/^composerData:/, "");
        if (!composerId || !row.value) continue;
        let data: Record<string, unknown>;
        try {
          const rawStr = Buffer.isBuffer(row.value)
            ? row.value.toString("utf8")
            : String(row.value);
          data = JSON.parse(rawStr);
        } catch {
          continue;
        }

        const title =
          typeof data.name === "string" && data.name.trim()
            ? data.name.trim()
            : typeof data.title === "string"
              ? data.title.trim()
              : null;

        const rawConvo: Record<string, unknown>[] = [];
        if (Array.isArray(data.conversation)) {
          for (const item of data.conversation) {
            if (item && typeof item === "object") {
              rawConvo.push(item as Record<string, unknown>);
            }
          }
        } else if (Array.isArray(data.fullConversationHeadersOnly)) {
          for (const h of data.fullConversationHeadersOnly) {
            if (!h || typeof h !== "object") continue;
            const bubbleId = String((h as Record<string, unknown>).bubbleId ?? "");
            if (!bubbleId) continue;
            const bRow = getBubbleStmt.get(
              `bubbleId:${composerId}:${bubbleId}`
            ) as { value?: string | Buffer } | undefined;
            if (!bRow?.value) continue;
            try {
              const bStr = Buffer.isBuffer(bRow.value)
                ? bRow.value.toString("utf8")
                : String(bRow.value);
              rawConvo.push(JSON.parse(bStr));
            } catch {
              // ignore malformed bubble
            }
          }
        }

        const sessionId = `cursor:${composerId}`;
        const messages: UnifiedMessage[] = [];
        let seq = 0;

        for (const b of rawConvo) {
          const bType = b.type;
          const role =
            bType === 1 || bType === "user" || b.role === "user"
              ? "user"
              : bType === 2 || bType === "assistant" || b.role === "assistant"
                ? "assistant"
                : null;
          if (!role) continue;

          const text = String(b.text ?? b.rawText ?? b.content ?? "").trim();
          const thinking =
            typeof b.thinking === "string"
              ? b.thinking
              : b.thinking && typeof b.thinking === "object"
                ? String((b.thinking as Record<string, unknown>).text ?? "")
                : null;

          const ts = parseTimestamp(
            b.createdAt ?? b.timestamp ?? data.lastUpdatedAt ?? data.createdAt,
            opts.fileMtimeMs ?? Date.now()
          );

          const modelInfo = (b.modelInfo ?? {}) as Record<string, unknown>;
          const model =
            role === "assistant"
              ? String(modelInfo.modelName ?? b.model ?? data.modelName ?? "") || null
              : null;

          const tokenCount = (b.tokenCount ?? {}) as Record<string, unknown>;
          const rawInputTokens = Number(tokenCount.inputTokens ?? 0) || 0;
          const cacheReadTokens = Number(tokenCount.cacheReadTokens ?? 0) || 0;
          const inputTokens = Math.max(rawInputTokens, cacheReadTokens);
          const outputTokens = Number(tokenCount.outputTokens ?? 0) || 0;

          const msgId = `${sessionId}:m:${String(b.bubbleId ?? seq)}`;
          const toolCalls: UnifiedToolCall[] = [];
          const toolFormer = b.toolFormerData as Record<string, unknown> | undefined;
          if (toolFormer && typeof toolFormer.name === "string") {
            const { category, mcpServer } = classifyTool(toolFormer.name);
            toolCalls.push({
              id: `${msgId}:tc:0`,
              sessionId,
              messageId: msgId,
              name: toolFormer.name,
              category,
              mcpServer,
              argsPreview: safeJsonPreview(toolFormer.rawArgs ?? toolFormer.params ?? ""),
              status: toolFormer.status === "error" ? "error" : "ok",
              timestamp: ts,
            });
          }

          if (!text && !thinking && toolCalls.length === 0) continue;

          messages.push({
            id: msgId,
            sessionId,
            seq: seq++,
            role,
            timestamp: ts,
            model,
            content: text,
            thinking: thinking && thinking.trim() ? thinking.trim() : null,
            inputTokens,
            cacheReadTokens,
            cacheWriteTokens: 0,
            outputTokens,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls,
          });
        }

        if (messages.length > 0) {
          bundles.push(
            buildBundle({
              provider: "cursor",
              externalId: composerId,
              subSource: opts.scope === "workspace" ? "workspace_db" : "composer_kv",
              title,
              project: opts.projectHint ?? null,
              messages,
              sourcePath: dbPath,
              fallbackTimestamp: parseTimestamp(
                data.lastUpdatedAt ?? data.createdAt,
                opts.fileMtimeMs ?? Date.now()
              ),
            })
          );
        }
      }
    }

    // Format B: ItemTable legacy AI chat tabs
    if (tableExists(db, "ItemTable")) {
      const chatRow = db
        .prepare(
          "SELECT value FROM ItemTable WHERE key = 'workbench.panel.aichat.view.aichat.chatdata'"
        )
        .get() as { value?: string | Buffer } | undefined;

      if (chatRow?.value) {
        try {
          const parsed = JSON.parse(
            Buffer.isBuffer(chatRow.value)
              ? chatRow.value.toString("utf8")
              : String(chatRow.value)
          ) as { tabs?: Array<Record<string, unknown>> };

          for (const tab of parsed.tabs ?? []) {
            const tabId = String(tab.tabId ?? tab.id ?? "");
            if (!tabId) continue;
            const sessionId = `cursor:tab_${tabId}`;
            const rawBubbles = Array.isArray(tab.bubbles) ? tab.bubbles : [];
            const messages: UnifiedMessage[] = [];
            let seq = 0;

            for (const bObj of rawBubbles) {
              if (!bObj || typeof bObj !== "object") continue;
              const b = bObj as Record<string, unknown>;
              const role = b.type === "user" ? "user" : b.type === "ai" ? "assistant" : null;
              if (!role) continue;
              const text = String(b.text ?? b.rawText ?? "").trim();
              if (!text) continue;
              messages.push({
                id: `${sessionId}:m:${seq}`,
                sessionId,
                seq: seq++,
                role,
                timestamp: parseTimestamp(
                  b.timestamp ?? tab.lastSendTime,
                  opts.fileMtimeMs ?? Date.now()
                ),
                model:
                  role === "assistant" && typeof b.modelType === "string"
                    ? b.modelType
                    : null,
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

            if (messages.length > 0) {
              bundles.push(
                buildBundle({
                  provider: "cursor",
                  externalId: `tab_${tabId}`,
                  subSource: "legacy_aichat",
                  title: typeof tab.chatTitle === "string" ? tab.chatTitle : null,
                  project: opts.projectHint ?? null,
                  messages,
                  sourcePath: dbPath,
                  fallbackTimestamp: parseTimestamp(
                    tab.lastSendTime,
                    opts.fileMtimeMs ?? Date.now()
                  ),
                })
              );
            }
          }
        } catch {
          // ignore unparseable legacy payload
        }
      }
    }
  } catch {
    // ignore locked or non-Cursor sqlite files
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }

  return bundles;
}
