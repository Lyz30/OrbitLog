#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import path from "node:path";
import { z } from "zod";
import { ORBITLOG_VERSION, type ProviderId } from "../shared/types.js";
import { computeStatsOverview } from "./analytics/stats.js";
import { OrbitStore } from "./db/store.js";
import { ensureDemoSeeded, scanLocalSources } from "./providers/index.js";

function resolveDbPath(): string {
  const idx = process.argv.indexOf("--data-dir");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.join(path.resolve(process.argv[idx + 1]), "orbitlog.db");
  }
  return path.join(process.cwd(), "data", "orbitlog.db");
}

async function main() {
  const store = new OrbitStore(resolveDbPath());
  ensureDemoSeeded(store);

  const server = new McpServer({
    name: "orbitlog",
    version: ORBITLOG_VERSION,
  });

  server.tool(
    "orbit_status",
    "Check OrbitLog local archive status, session counts, and optional refresh.",
    {
      refresh: z
        .boolean()
        .optional()
        .describe(
          "If true, incrementally scan local Antigravity / Claude Code / Codex / Cursor logs first."
        ),
    },
    async ({ refresh }) => {
      const scan = refresh ? scanLocalSources(store) : null;
      const localCount = store.countSessions(false);
      const demoCount = store.countSessions(true);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                dbPath: store.dbPath,
                localSessions: localCount,
                demoSessions: demoCount,
                activeDefaultMode: localCount > 0 ? "local" : "demo",
                scan,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "search_memory",
    "Full-text search across your archived AI conversations (Antigravity, Claude Code, Codex, ChatGPT, Claude Web).",
    {
      query: z.string().min(1).describe("Keywords or phrase to search."),
      provider: z
        .enum(["all", "antigravity", "claude_code", "codex", "cursor", "gemini", "chatgpt", "claude_web"])
        .optional()
        .default("all"),
      mode: z.enum(["auto", "local", "demo"]).optional().default("auto"),
      limit: z.number().int().min(1).max(50).optional().default(15),
    },
    async ({ query, provider, mode, limit }) => {
      const useDemo =
        mode === "demo" || (mode === "auto" && store.countSessions(false) === 0);
      const hits = store.searchMessages({
        query,
        provider: provider as ProviderId | "all",
        isDemo: useDemo,
        limit,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ mode: useDemo ? "demo" : "local", count: hits.length, hits }, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "list_sessions",
    "List archived AI sessions with filtering by provider, model, project, tag, starred status, or date.",
    {
      provider: z
        .enum(["all", "antigravity", "claude_code", "codex", "cursor", "gemini", "chatgpt", "claude_web"])
        .optional()
        .default("all"),
      model: z.string().optional(),
      project: z.string().optional(),
      search: z.string().optional(),
      tag: z.string().optional(),
      starredOnly: z.boolean().optional().default(false),
      startDate: z.string().optional().describe("YYYY-MM-DD"),
      endDate: z.string().optional().describe("YYYY-MM-DD"),
      mode: z.enum(["auto", "local", "demo"]).optional().default("auto"),
      limit: z.number().int().min(1).max(100).optional().default(20),
      offset: z.number().int().min(0).optional().default(0),
    },
    async ({
      provider,
      model,
      project,
      search,
      tag,
      starredOnly,
      startDate,
      endDate,
      mode,
      limit,
      offset,
    }) => {
      const useDemo =
        mode === "demo" || (mode === "auto" && store.countSessions(false) === 0);
      const res = store.listSessions({
        provider: provider as ProviderId | "all",
        model,
        project,
        search,
        tag,
        starredOnly,
        startDate,
        endDate,
        isDemo: useDemo,
        limit,
        offset,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                mode: useDemo ? "demo" : "local",
                total: res.total,
                items: res.items.map((s) => ({
                  id: s.id,
                  provider: s.provider,
                  subSource: s.subSource,
                  title: s.title,
                  project: s.project,
                  primaryModel: s.primaryModel,
                  starred: Boolean(s.starred),
                  tags: s.tags ?? [],
                  endedAt: new Date(s.endedAt).toISOString(),
                  messages: s.messageCount,
                  toolCalls: s.toolCallCount,
                  totalTokens: s.totalTokens,
                  estimatedCostUsd: s.estimatedCostUsd,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "read_session",
    "Read messages, tool calls, and artifacts from a specific archived session.",
    {
      sessionId: z.string().min(1),
      includeThinking: z.boolean().optional().default(false),
      maxMessages: z.number().int().min(1).max(100).optional().default(40),
    },
    async ({ sessionId, includeThinking, maxMessages }) => {
      const detail = store.getSessionDetail(sessionId);
      if (!detail) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "Session not found" }) }],
          isError: true,
        };
      }
      const trimmed = {
        session: detail.session,
        cacheSavedUsd: detail.cacheSavedUsd,
        parentSession: detail.parentSession
          ? {
              id: detail.parentSession.id,
              title: detail.parentSession.title,
              provider: detail.parentSession.provider,
            }
          : null,
        artifacts: detail.artifacts,
        childSessions: detail.childSessions.map((c) => ({
          id: c.id,
          title: c.title,
          agentName: c.agentName,
          totalTokens: c.totalTokens,
        })),
        messages: detail.messages.slice(0, maxMessages).map((m) => ({
          seq: m.seq,
          role: m.role,
          model: m.model,
          timestamp: new Date(m.timestamp).toISOString(),
          content: m.content.slice(0, 4000),
          thinking: includeThinking ? m.thinking?.slice(0, 2000) ?? null : undefined,
          toolCalls: m.toolCalls.map((t) => ({
            name: t.name,
            category: t.category,
            status: t.status,
          })),
        })),
        truncated: detail.messages.length > maxMessages,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(trimmed, null, 2) }],
      };
    }
  );

  server.tool(
    "get_analytics",
    "Get aggregated analytics across all AI providers or filtered to a specific provider.",
    {
      provider: z
        .enum(["all", "antigravity", "claude_code", "codex", "cursor", "gemini", "chatgpt", "claude_web"])
        .optional()
        .default("all"),
      scope: z.enum(["all", "antigravity"]).optional().default("all"),
      mode: z.enum(["auto", "local", "demo"]).optional().default("auto"),
      startDate: z.string().optional().describe("YYYY-MM-DD"),
      endDate: z.string().optional().describe("YYYY-MM-DD"),
    },
    async ({ provider, scope, mode, startDate, endDate }) => {
      const useDemo =
        mode === "demo" || (mode === "auto" && store.countSessions(false) === 0);
      const effectiveProvider =
        provider !== "all"
          ? (provider as ProviderId)
          : scope === "antigravity"
            ? "antigravity"
            : "all";
      const stats = computeStatsOverview(store, {
        mode: useDemo ? "demo" : "local",
        provider: effectiveProvider,
        startDate,
        endDate,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(stats, null, 2) }],
      };
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[orbitlog-mcp] fatal:", err);
  process.exit(1);
});
