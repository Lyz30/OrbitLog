import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeStatsOverview } from "../server/analytics/stats.js";
import { OrbitStore } from "../server/db/store.js";
import { buildOfflineHtmlArchive } from "../server/export/html.js";
import { buildMarkdownExport } from "../server/export/markdown.js";
import { parseAntigravityTranscriptFile } from "../server/providers/antigravity.js";
import { parseExportBuffer } from "../server/providers/chatgptExport.js";
import { parseClaudeCodeFile } from "../server/providers/claudeCode.js";
import { parseCodexFile } from "../server/providers/codex.js";
import { parseCursorVscdb } from "../server/providers/cursor.js";
import { ensureDemoSeeded } from "../server/providers/index.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbitlog-test-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("OrbitLog Parsers & Storage", () => {
  it("parses Antigravity transcript with tokens, MCP calls, thinking, and artifacts", () => {
    const dir = makeTmpDir();
    const convDir = path.join(dir, "brain", "agy-test-1");
    const logDir = path.join(convDir, ".system_generated", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(
      path.join(convDir, "plan.md"),
      "# Implementation Plan\n\nStep 1: Build parser.",
      "utf8"
    );

    const transcriptPath = path.join(logDir, "transcript.jsonl");
    const lines = [
      JSON.stringify({
        step_index: 0,
        type: "USER_INPUT",
        status: "DONE",
        created_at: "2026-12-28T10:00:00Z",
        content: "<USER_REQUEST><user_request>优化 SQLite 索引速度</user_request></USER_REQUEST>",
      }),
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-28T10:00:15Z",
        model: "gemini-4-neon-high",
        input_tokens: 12000,
        cache_read_tokens: 9000,
        output_tokens: 850,
        thinking: "先用 codegraph 定位查询语句，再检查 WAL 模式。",
        content: "已将索引改为复合索引并开启 WAL。",
        tool_calls: [
          { name: "mcp_codegraph_search", args: { query: "CREATE INDEX" } },
          { name: "edit_file", args: { Path: "store.ts" } },
        ],
      }),
    ];
    fs.writeFileSync(transcriptPath, lines.join("\n"), "utf8");

    const bundle = parseAntigravityTranscriptFile(transcriptPath, {
      conversationId: "agy-test-1",
      channel: "t3_acp",
      brainConvDir: convDir,
    });

    expect(bundle).not.toBeNull();
    expect(bundle!.session.provider).toBe("antigravity");
    expect(bundle!.session.subSource).toBe("t3_acp");
    expect(bundle!.session.title).toBe("优化 SQLite 索引速度");
    // Normalized inclusive input = uncached (12000) + cache_read (9000)
    expect(bundle!.session.inputTokens).toBe(21000);
    expect(bundle!.session.cacheReadTokens).toBe(9000);
    expect(bundle!.session.outputTokens).toBe(850);
    expect(bundle!.session.toolCallCount).toBe(2);
    expect(bundle!.artifacts.length).toBe(1);
    expect(bundle!.artifacts[0].name).toBe("plan.md");

    const store = new OrbitStore(":memory:");
    store.upsertBundle(bundle!);
    const stats = computeStatsOverview(store, { mode: "local" });
    expect(stats.antigravity.sessions).toBe(1);
    expect(stats.antigravity.artifacts).toBe(1);
    expect(stats.antigravity.mcpServers[0]).toEqual({
      server: "codegraph",
      calls: 1,
      tools: 1,
    });
    expect(stats.antigravity.cacheHitRate).toBeCloseTo(9000 / 21000, 2);
    expect(stats.antigravity.cacheSavedUsd).toBeGreaterThan(0);
    expect(stats.totals.cacheSavedUsd).toBeGreaterThan(0);

    const hits = store.searchMessages({ query: "SQLite", isDemo: false });
    expect(hits.length).toBeGreaterThan(0);
    store.close();
  });

  it("parses Claude Code JSONL and merges duplicate assistant message chunks", () => {
    const dir = makeTmpDir();
    const fp = path.join(dir, "cc-session.jsonl");
    const lines = [
      JSON.stringify({
        type: "custom-title",
        customTitle: "Fix Memory Leak",
        sessionId: "cc-123",
      }),
      JSON.stringify({
        type: "user",
        uuid: "u1",
        sessionId: "cc-123",
        cwd: "/work/demo-repo",
        gitBranch: "main",
        timestamp: "2026-12-28T11:00:00Z",
        message: { role: "user", content: "Check why worker leaks memory" },
      }),
      JSON.stringify({
        type: "assistant",
        uuid: "a1",
        sessionId: "cc-123",
        timestamp: "2026-12-28T11:00:05Z",
        message: {
          id: "msg_01",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [{ type: "thinking", thinking: "Inspect event listeners." }],
          usage: { input_tokens: 5000, cache_read_input_tokens: 3000, output_tokens: 100 },
        },
      }),
      JSON.stringify({
        type: "assistant",
        uuid: "a2",
        sessionId: "cc-123",
        timestamp: "2026-12-28T11:00:10Z",
        message: {
          id: "msg_01",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [
            { type: "tool_use", id: "tu_1", name: "Read", input: { file: "worker.ts" } },
            { type: "text", text: "Found an unclosed interval handle." },
          ],
          usage: { input_tokens: 5000, cache_read_input_tokens: 3000, output_tokens: 420 },
        },
      }),
    ];
    fs.writeFileSync(fp, lines.join("\n"), "utf8");

    const bundle = parseClaudeCodeFile(fp);
    expect(bundle).not.toBeNull();
    expect(bundle!.session.title).toBe("Fix Memory Leak");
    expect(bundle!.session.project).toBe("demo-repo");
    // Merged by msg_01 -> must NOT double-count; inclusive input = 5000 + 3000 cacheRead
    expect(bundle!.session.inputTokens).toBe(8000);
    expect(bundle!.session.outputTokens).toBe(420);
    expect(bundle!.session.toolCallCount).toBe(1);
    expect(bundle!.messages.length).toBe(2);
  });

  it("parses Codex session JSONL with token_count and duration", () => {
    const dir = makeTmpDir();
    const fp = path.join(dir, "rollout-codex.jsonl");
    const lines = [
      JSON.stringify({
        timestamp: "2026-12-28T12:00:00Z",
        type: "session_meta",
        payload: { session_id: "cx-9", cwd: "/repo/api", cli_version: "0.9.0" },
      }),
      JSON.stringify({
        timestamp: "2026-12-28T12:00:01Z",
        type: "turn_context",
        payload: { model: "gpt-5.3-codex" },
      }),
      JSON.stringify({
        timestamp: "2026-12-28T12:00:02Z",
        type: "event_msg",
        payload: {
          type: "item_completed",
          item: { type: "UserMessage", content: [{ type: "input_text", text: "Add health check endpoint" }] },
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-28T12:00:10Z",
        type: "response_item",
        payload: { type: "function_call", call_id: "c1", name: "exec", arguments: "{\"cmd\":\"npm test\"}" },
      }),
      JSON.stringify({
        timestamp: "2026-12-28T12:00:20Z",
        type: "event_msg",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: {
              input_tokens: 9000,
              cached_input_tokens: 4500,
              cache_write_input_tokens: 0,
              output_tokens: 600,
              reasoning_output_tokens: 200,
            },
          },
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-28T12:00:21Z",
        type: "event_msg",
        payload: {
          type: "task_complete",
          duration_ms: 19000,
          last_agent_message: "Added GET /healthz with tests.",
        },
      }),
    ];
    fs.writeFileSync(fp, lines.join("\n"), "utf8");

    const bundle = parseCodexFile(fp);
    expect(bundle).not.toBeNull();
    expect(bundle!.session.provider).toBe("codex");
    expect(bundle!.session.inputTokens).toBe(9000);
    expect(bundle!.session.outputTokens).toBe(600);
    expect(bundle!.session.durationMs).toBe(19000);
    expect(bundle!.session.toolCallCount).toBe(1);
  });

  it("parses ChatGPT export JSON and exports offline HTML & Markdown", () => {
    const sample = [
      {
        id: "gpt-conv-1",
        title: "Offline Export Check",
        create_time: 1735300000,
        current_node: "n2",
        mapping: {
          n1: {
            parent: null,
            message: {
              id: "m1",
              author: { role: "user" },
              create_time: 1735300000,
              content: { parts: ["How does FTS5 work?"] },
            },
          },
          n2: {
            parent: "n1",
            message: {
              id: "m2",
              author: { role: "assistant" },
              create_time: 1735300010,
              metadata: { model_slug: "gpt-4o" },
              content: { parts: ["FTS5 builds an inverted index inside SQLite."] },
            },
          },
        },
      },
    ];

    const bundles = parseExportBuffer(
      Buffer.from(JSON.stringify(sample), "utf8"),
      "conversations.json"
    );
    expect(bundles.length).toBe(1);
    expect(bundles[0].session.provider).toBe("chatgpt");
    expect(bundles[0].session.primaryModel).toBe("gpt-4o");

    const store = new OrbitStore(":memory:");
    ensureDemoSeeded(store);
    const list = store.listSessions({ isDemo: true, limit: 5 });
    const details = list.items
      .map((s) => store.getSessionDetail(s.id)!)
      .filter(Boolean);

    const html = buildOfflineHtmlArchive(details, { title: "Demo Archive" });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Demo Archive");

    const md = buildMarkdownExport(details);
    expect(md).toContain("---");
    expect(md).toContain("provider:");
    store.close();
  });

  it("parses Cursor state.vscdb (cursorDiskKV composerData + bubbleId)", () => {
    const dir = makeTmpDir();
    const vscdbPath = path.join(dir, "state.vscdb");
    const db = new Database(vscdbPath);
    db.exec("CREATE TABLE cursorDiskKV (key TEXT PRIMARY KEY, value BLOB);");
    db.prepare("INSERT INTO cursorDiskKV VALUES (?, ?)").run(
      "composerData:cmp-42",
      JSON.stringify({
        name: "Refactor Auth Middleware",
        createdAt: 1735400000000,
        lastUpdatedAt: 1735400100000,
        fullConversationHeadersOnly: [{ bubbleId: "b1" }, { bubbleId: "b2" }],
      })
    );
    db.prepare("INSERT INTO cursorDiskKV VALUES (?, ?)").run(
      "bubbleId:cmp-42:b1",
      JSON.stringify({
        bubbleId: "b1",
        type: 1,
        text: "Switch JWT verification to EdDSA",
        createdAt: 1735400010000,
      })
    );
    db.prepare("INSERT INTO cursorDiskKV VALUES (?, ?)").run(
      "bubbleId:cmp-42:b2",
      JSON.stringify({
        bubbleId: "b2",
        type: 2,
        text: "Updated `auth.ts` to verify Ed25519 keys.",
        modelInfo: { modelName: "claude-sonnet-4-6" },
        tokenCount: { inputTokens: 3200, outputTokens: 480 },
        toolFormerData: {
          name: "edit_file",
          rawArgs: "{\"path\":\"src/auth.ts\"}",
          status: "completed",
        },
        createdAt: 1735400050000,
      })
    );
    db.close();

    const bundles = parseCursorVscdb(vscdbPath, {
      scope: "global",
      projectHint: "file:///D:/work/auth-service",
    });
    expect(bundles.length).toBe(1);
    expect(bundles[0].session.provider).toBe("cursor");
    expect(bundles[0].session.title).toBe("Refactor Auth Middleware");
    expect(bundles[0].session.project).toBe("auth-service");
    expect(bundles[0].session.toolCallCount).toBe(1);
    expect(bundles[0].session.inputTokens).toBe(3200);
    expect(bundles[0].session.outputTokens).toBe(480);
  });
});
