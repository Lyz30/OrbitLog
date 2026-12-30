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
import { parseCcSwitchDb } from "../server/providers/ccSwitch.js";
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

    // Verify Codex explicitTotals are attributed to its model in model leaderboard
    const store = new OrbitStore(":memory:");
    store.upsertBundle(bundle!);
    const stats = computeStatsOverview(store, { mode: "local" });
    const codexModel = stats.models.find((m) => m.model === "gpt-5.3-codex");
    expect(codexModel).toBeDefined();
    expect(codexModel!.totalTokens).toBe(9600);
    expect(codexModel!.estimatedCostUsd).toBeGreaterThan(0);
    store.close();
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

    // Verify SQLite FK integrity when storing Cursor sessions with bubbleId + toolFormerData
    const store = new OrbitStore(":memory:");
    store.upsertBundle(bundles[0]);
    const detail = store.getSessionDetail(bundles[0].session.id);
    expect(detail).not.toBeNull();
    expect(detail!.messages[1].toolCalls.length).toBe(1);
    expect(detail!.messages[1].toolCalls[0].name).toBe("edit_file");
    store.close();
  });

  it("supports persistent stars/tags/notes surviving re-scan, CJK search, and parent-child navigation", () => {
    const store = new OrbitStore(":memory:");
    ensureDemoSeeded(store);

    // CJK phrase search in both searchMessages and listSessions
    const hits = store.searchMessages({ query: "令牌桶", isDemo: true });
    expect(hits.length).toBeGreaterThan(0);
    const matchedSessions = store.listSessions({ search: "令牌桶", isDemo: true });
    expect(matchedSessions.total).toBeGreaterThan(0);

    // Parent <-> child subagent navigation
    const parentId = "antigravity:demo-agy-arch-001";
    const childId = "antigravity:demo-agy-sub-002";
    const parentDetail = store.getSessionDetail(parentId);
    expect(parentDetail?.childSessions.some((c) => c.id === childId)).toBe(true);
    const childDetail = store.getSessionDetail(childId);
    expect(childDetail?.parentSession?.id).toBe(parentId);

    // Persistent annotations survive upsertBundle re-scan
    store.setAnnotation(parentId, {
      starred: true,
      tags: ["架构", "限流"],
      note: "令牌桶双层降级方案值得复用",
    });
    const starredList = store.listSessions({
      isDemo: true,
      starredOnly: true,
      tag: "限流",
    });
    expect(starredList.total).toBe(1);
    expect(starredList.items[0].starred).toBe(true);
    expect(starredList.items[0].tags).toContain("架构");
    expect(store.listTags(true).find((t) => t.tag === "限流")?.count).toBe(1);

    // Re-upsert same session bundle and verify annotation survives
    store.upsertBundle({
      session: parentDetail!.session,
      messages: parentDetail!.messages,
      artifacts: parentDetail!.artifacts,
    });
    const afterRescan = store.getSessionDetail(parentId);
    expect(afterRescan?.session.starred).toBe(true);
    expect(afterRescan?.session.tags).toEqual(["架构", "限流"]);
    expect(afterRescan?.session.note).toBe("令牌桶双层降级方案值得复用");
    store.close();
  });

  it("escapes XSS payloads in offline HTML archive and preserves code block newlines", () => {
    const store = new OrbitStore(":memory:");
    ensureDemoSeeded(store);
    const detail = store.getSessionDetail("antigravity:demo-agy-arch-001")!;
    detail.session.title = 'Dangerous <img src=x onerror="alert(1)"> Title';
    detail.session.starred = true;
    detail.session.tags = ["sec"];
    detail.session.note = "Check <script>xss</script>";
    detail.messages[0].content =
      "Hello <script>bad()</script>\n\n```ts\nconst a = 1;\nconst b = 2;\n```";

    const html = buildOfflineHtmlArchive([detail], {
      title: 'Archive "Test" <tag>',
      accentColor: "javascript:alert(1)",
    });

    // Invalid accent rejected back to default hex
    expect(html).toContain("--accent: #7c6af7;");
    // Raw script tags must not leak into serialized JSON or static HTML
    expect(html).not.toContain("<script>bad()</script>");
    expect(html).not.toContain("<script>xss</script>");
    // Escaper helper + copy code button present
    expect(html).toContain("function esc(str)");
    expect(html).toContain("copy-code-btn");
    // Code block keeps raw newline without injected <br/> inside <pre><code>
    expect(html).toContain("const a = 1;\\nconst b = 2;");
    expect(html).not.toContain("const a = 1;<br/>const b = 2;");

    const md = buildMarkdownExport([detail]);
    expect(md).toContain("starred: true");
    expect(md).toContain("cache_saved_usd:");
    expect(md).toContain("## 个人备注");
    store.close();
  });

  it("parses CC Switch db (rollups + proxy_request_logs) and deduplicates against live sessions", () => {
    const dir = makeTmpDir();
    const ccsPath = path.join(dir, "cc-switch.db");
    const db = new Database(ccsPath);
    db.exec(`
      CREATE TABLE usage_daily_rollups (
        date TEXT, app_type TEXT, provider_id TEXT, model TEXT, request_model TEXT,
        pricing_model TEXT, request_count INTEGER, success_count INTEGER,
        input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER,
        cache_creation_tokens INTEGER, total_cost_usd TEXT, avg_latency_ms REAL,
        input_token_semantics INTEGER
      );
      CREATE TABLE proxy_request_logs (
        request_id TEXT, provider_id TEXT, app_type TEXT, model TEXT, request_model TEXT,
        input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER,
        cache_creation_tokens INTEGER, total_cost_usd TEXT, session_id TEXT,
        created_at INTEGER, input_token_semantics INTEGER
      );
    `);

    // Historical rollup from 2026-06-15 (sem=2 -> input_tokens excludes cache_read)
    db.prepare(
      `INSERT INTO usage_daily_rollups VALUES (?, ?, 'p1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, ?)`
    ).run(
      "2026-06-15",
      "codex",
      "gpt-6.2-sol",
      "gpt-6.2-sol",
      "gpt-6.2-sol",
      50,
      50,
      100_000,
      20_000,
      900_000,
      0,
      "2.50",
      2
    );

    // Granular log for a deleted Codex session (sem=1 -> input_tokens ALREADY includes cache_read)
    const ts = Math.floor(Date.parse("2026-12-20T10:00:00Z") / 1000);
    db.prepare(
      `INSERT INTO proxy_request_logs VALUES ('r1', 'p1', 'codex', 'gpt-6.3-astra', 'gpt-6.3-astra', 50000, 1000, 40000, 0, '0.15', 'deleted-sess-1', ?, 1)`
    ).run(ts);

    // Granular log for a LIVE Antigravity session that ALSO exists in OrbitLog sessions (must be skipped!)
    db.prepare(
      `INSERT INTO proxy_request_logs VALUES ('r2', 'p2', 'agy', 'gemini-4-neon-high', 'gemini-4-neon-high', 12000, 850, 9000, 0, '0.05', 'agy-live-1', ?, 2)`
    ).run(ts);
    db.close();

    const ledgerEntries = parseCcSwitchDb(ccsPath);
    expect(ledgerEntries.length).toBe(3);

    const store = new OrbitStore(":memory:");
    // Insert live Antigravity session with externalId 'agy-live-1'
    const convDir = path.join(dir, "brain", "agy-live-1");
    const logDir = path.join(convDir, ".system_generated", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const tp = path.join(logDir, "transcript.jsonl");
    fs.writeFileSync(
      tp,
      [
        JSON.stringify({
          step_index: 0,
          type: "USER_INPUT",
          status: "DONE",
          created_at: "2026-12-20T10:00:00Z",
          content: "Test live session",
        }),
        JSON.stringify({
          step_index: 1,
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-20T10:00:05Z",
          model: "gemini-4-neon-high",
          input_tokens: 12000,
          cache_read_tokens: 9000,
          output_tokens: 850,
          content: "Done.",
        }),
      ].join("\n"),
      "utf8"
    );
    const liveBundle = parseAntigravityTranscriptFile(tp, {
      conversationId: "agy-live-1",
      channel: "t3_acp",
    })!;
    store.upsertBundle(liveBundle);
    store.replaceLedgerByPrefix("cc_switch_", ledgerEntries, false);

    // Overall stats: live agy (21,850) + rollup codex (1,020,000) + deleted codex log (51,000) = 1,092,850
    // Live agy log from cc-switch must NOT be double counted!
    const allStats = computeStatsOverview(store, { mode: "local" });
    expect(allStats.totals.totalTokens).toBe(21_850 + 1_020_000 + 51_000);
    expect(allStats.totals.requests).toBe(1 + 50 + 1);
    expect(allStats.totals.ledgerSources).toContain("CC Switch");

    // Provider-filtered stats: codex only still keeps full provider list for switcher bar
    const codexStats = computeStatsOverview(store, {
      mode: "local",
      provider: "codex",
    });
    expect(codexStats.activeProvider).toBe("codex");
    expect(codexStats.totals.totalTokens).toBe(1_020_000 + 51_000);
    expect(codexStats.providers.length).toBe(2);
    store.close();
  });
});
