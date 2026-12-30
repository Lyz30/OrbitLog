import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type {
  ParsedSessionBundle,
  ProviderId,
  SearchHit,
  SessionAnnotation,
  SessionDetail,
  UnifiedArtifact,
  UnifiedMessage,
  UnifiedSession,
  UnifiedToolCall,
  UsageLedgerEntry,
} from "../../shared/types.js";
import { estimateCacheSavedUsd } from "../analytics/pricing.js";

export function parseLocalDateStart(dateStr: string): number | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      0,
      0,
      0,
      0
    ).getTime();
  }
  const ts = Date.parse(dateStr);
  return Number.isNaN(ts) ? null : ts;
}

export function parseLocalDateEnd(dateStr: string): number | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      23,
      59,
      59,
      999
    ).getTime();
  }
  const ts = Date.parse(dateStr);
  return Number.isNaN(ts) ? null : ts + 86_400_000;
}

function containsCjk(text: string): boolean {
  return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(text);
}

export interface SessionListQuery {
  provider?: ProviderId | "all";
  model?: string;
  project?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  starredOnly?: boolean;
  tag?: string;
  isDemo?: boolean;
  sortBy?: "ended_at" | "total_tokens" | "message_count" | "tool_call_count";
  limit?: number;
  offset?: number;
}

export class OrbitStore {
  public readonly db: Database.Database;
  public readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("busy_timeout = 5000");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS scan_files (
        source_path TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        mtime_ms INTEGER NOT NULL,
        size_bytes INTEGER NOT NULL,
        session_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        external_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        sub_source TEXT NOT NULL DEFAULT 'default',
        title TEXT NOT NULL,
        project TEXT,
        git_branch TEXT,
        primary_model TEXT,
        models_json TEXT NOT NULL DEFAULT '[]',
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        user_message_count INTEGER NOT NULL DEFAULT 0,
        assistant_message_count INTEGER NOT NULL DEFAULT 0,
        tool_call_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        thinking_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        tokens_estimated INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        parent_session_id TEXT,
        nesting_depth INTEGER NOT NULL DEFAULT 0,
        agent_name TEXT,
        source_path TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_provider_ended ON sessions(is_demo, provider, ended_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_ended ON sessions(is_demo, ended_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_parent ON sessions(parent_session_id);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        role TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        model TEXT,
        content TEXT NOT NULL DEFAULT '',
        thinking TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        thinking_tokens INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'done',
        error_text TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_messages_session_seq ON messages(session_id, seq);
      CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp);

      CREATE TABLE IF NOT EXISTS tool_calls (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        mcp_server TEXT,
        args_preview TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'ok',
        timestamp INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tool_calls_session ON tool_calls(session_id);
      CREATE INDEX IF NOT EXISTS idx_tool_calls_message ON tool_calls(message_id);
      CREATE INDEX IF NOT EXISTS idx_tool_calls_name ON tool_calls(name);

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        preview TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_artifacts_session ON artifacts(session_id);

      CREATE TABLE IF NOT EXISTS session_annotations (
        session_id TEXT PRIMARY KEY,
        starred INTEGER NOT NULL DEFAULT 0,
        tags_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_annotations_starred ON session_annotations(starred);

      CREATE TABLE IF NOT EXISTS usage_ledger (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        provider TEXT NOT NULL,
        session_id TEXT,
        date TEXT NOT NULL,
        hour INTEGER,
        model TEXT NOT NULL,
        request_count INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        cache_saved_usd REAL NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_ledger_demo_prov_date ON usage_ledger(is_demo, provider, date);
      CREATE INDEX IF NOT EXISTS idx_ledger_source ON usage_ledger(source);

      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        message_id UNINDEXED,
        session_id UNINDEXED,
        provider UNINDEXED,
        is_demo UNINDEXED,
        title,
        content,
        thinking,
        tokenize = 'unicode61 remove_diacritics 2'
      );

      CREATE TABLE IF NOT EXISTS message_fts_map (
        session_id TEXT NOT NULL,
        fts_rowid INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fts_map_session ON message_fts_map(session_id);
    `);

    // One-time backfill of fts rowid index for existing databases (eliminates O(N) FTS5 scans on upsert)
    const mapRow = this.db
      .prepare("SELECT COUNT(*) as c FROM message_fts_map")
      .get() as { c: number };
    if (mapRow.c === 0) {
      const ftsRow = this.db
        .prepare("SELECT COUNT(*) as c FROM messages_fts")
        .get() as { c: number };
      if (ftsRow.c > 0) {
        this.db.exec(
          "INSERT INTO message_fts_map (session_id, fts_rowid) SELECT session_id, rowid FROM messages_fts"
        );
      }
    }
  }

  public isFileUnchanged(sourcePath: string, mtimeMs: number, sizeBytes: number): boolean {
    const row = this.db
      .prepare(
        "SELECT mtime_ms, size_bytes FROM scan_files WHERE source_path = ?"
      )
      .get(sourcePath) as { mtime_ms: number; size_bytes: number } | undefined;
    if (!row) return false;
    return row.mtime_ms === Math.trunc(mtimeMs) && row.size_bytes === sizeBytes;
  }

  public recordScannedFile(
    sourcePath: string,
    provider: ProviderId | "cc_switch",
    mtimeMs: number,
    sizeBytes: number,
    sessionId: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO scan_files (source_path, provider, mtime_ms, size_bytes, session_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_path) DO UPDATE SET
           mtime_ms = excluded.mtime_ms,
           size_bytes = excluded.size_bytes,
           session_id = excluded.session_id,
           updated_at = excluded.updated_at`
      )
      .run(sourcePath, provider, Math.trunc(mtimeMs), sizeBytes, sessionId, Date.now());
  }

  public upsertBundle(bundle: ParsedSessionBundle): void {
    const tx = this.db.transaction((b: ParsedSessionBundle) => {
      const s = b.session;

      // Clear old FTS + child rows for this session via indexed rowid lookup (O(log N))
      const oldFtsRows = this.db
        .prepare("SELECT fts_rowid FROM message_fts_map WHERE session_id = ?")
        .all(s.id) as Array<{ fts_rowid: number }>;
      if (oldFtsRows.length > 0) {
        const delFts = this.db.prepare("DELETE FROM messages_fts WHERE rowid = ?");
        for (const r of oldFtsRows) delFts.run(r.fts_rowid);
        this.db
          .prepare("DELETE FROM message_fts_map WHERE session_id = ?")
          .run(s.id);
      }
      this.db.prepare("DELETE FROM tool_calls WHERE session_id = ?").run(s.id);
      this.db.prepare("DELETE FROM messages WHERE session_id = ?").run(s.id);
      this.db.prepare("DELETE FROM artifacts WHERE session_id = ?").run(s.id);
      this.db.prepare("DELETE FROM sessions WHERE id = ?").run(s.id);

      this.db
        .prepare(
          `INSERT INTO sessions (
            id, external_id, provider, sub_source, title, project, git_branch,
            primary_model, models_json, started_at, ended_at, duration_ms,
            message_count, user_message_count, assistant_message_count,
            tool_call_count, error_count,
            input_tokens, cache_read_tokens, cache_write_tokens,
            output_tokens, thinking_tokens, total_tokens,
            tokens_estimated, estimated_cost_usd,
            parent_session_id, nesting_depth, agent_name,
            source_path, is_demo, metadata_json
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?,
            ?, ?, ?,
            ?, ?, ?
          )`
        )
        .run(
          s.id,
          s.externalId,
          s.provider,
          s.subSource,
          s.title,
          s.project,
          s.gitBranch,
          s.primaryModel,
          JSON.stringify(s.models),
          s.startedAt,
          s.endedAt,
          s.durationMs,
          s.messageCount,
          s.userMessageCount,
          s.assistantMessageCount,
          s.toolCallCount,
          s.errorCount,
          s.inputTokens,
          s.cacheReadTokens,
          s.cacheWriteTokens,
          s.outputTokens,
          s.thinkingTokens,
          s.totalTokens,
          s.tokensEstimated ? 1 : 0,
          s.estimatedCostUsd,
          s.parentSessionId,
          s.nestingDepth,
          s.agentName,
          s.sourcePath,
          s.isDemo ? 1 : 0,
          JSON.stringify(s.metadata ?? {})
        );

      const insertMsg = this.db.prepare(
        `INSERT INTO messages (
          id, session_id, seq, role, timestamp, model, content, thinking,
          input_tokens, cache_read_tokens, cache_write_tokens,
          output_tokens, thinking_tokens, status, error_text
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const insertTool = this.db.prepare(
        `INSERT INTO tool_calls (
          id, session_id, message_id, name, category, mcp_server,
          args_preview, status, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const insertFts = this.db.prepare(
        `INSERT INTO messages_fts (
          message_id, session_id, provider, is_demo, title, content, thinking
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      const insertFtsMap = this.db.prepare(
        `INSERT INTO message_fts_map (session_id, fts_rowid) VALUES (?, ?)`
      );

      for (const m of b.messages) {
        insertMsg.run(
          m.id,
          s.id,
          m.seq,
          m.role,
          m.timestamp,
          m.model,
          m.content,
          m.thinking,
          m.inputTokens,
          m.cacheReadTokens,
          m.cacheWriteTokens,
          m.outputTokens,
          m.thinkingTokens,
          m.status,
          m.errorText
        );

        if (m.content || m.thinking || m.seq === 0) {
          const info = insertFts.run(
            m.id,
            s.id,
            s.provider,
            s.isDemo ? 1 : 0,
            m.seq === 0 ? s.title : "",
            m.content.slice(0, 20000),
            (m.thinking ?? "").slice(0, 10000)
          );
          insertFtsMap.run(s.id, Number(info.lastInsertRowid));
        }

        for (const tc of m.toolCalls) {
          insertTool.run(
            tc.id,
            s.id,
            m.id,
            tc.name,
            tc.category,
            tc.mcpServer,
            tc.argsPreview.slice(0, 1000),
            tc.status,
            tc.timestamp
          );
        }
      }

      const insertArt = this.db.prepare(
        `INSERT INTO artifacts (
          id, session_id, name, relative_path, size_bytes, updated_at, preview
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const art of b.artifacts) {
        insertArt.run(
          art.id,
          s.id,
          art.name,
          art.relativePath,
          art.sizeBytes,
          art.updatedAt,
          art.preview.slice(0, 4000)
        );
      }
    });

    tx(bundle);
  }

  public replaceLedgerByPrefix(
    sourcePrefix: string,
    entries: UsageLedgerEntry[],
    isDemo = false
  ): void {
    const tx = this.db.transaction(() => {
      this.db
        .prepare("DELETE FROM usage_ledger WHERE source LIKE ? AND is_demo = ?")
        .run(`${sourcePrefix}%`, isDemo ? 1 : 0);

      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO usage_ledger (
          id, source, provider, session_id, date, hour, model,
          request_count, input_tokens, cache_read_tokens, cache_write_tokens,
          output_tokens, total_tokens, cost_usd, cache_saved_usd, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const e of entries) {
        stmt.run(
          e.id,
          e.source,
          e.provider,
          e.sessionId,
          e.date,
          e.hour,
          e.model,
          e.requestCount,
          e.inputTokens,
          e.cacheReadTokens,
          e.cacheWriteTokens,
          e.outputTokens,
          e.totalTokens,
          e.costUsd,
          e.cacheSavedUsd,
          isDemo ? 1 : 0
        );
      }
    });
    tx();
  }

  public clearDemoData(): void {
    const tx = this.db.transaction(() => {
      const ftsRows = this.db
        .prepare(
          `SELECT m.fts_rowid FROM message_fts_map m
           JOIN sessions s ON s.id = m.session_id
           WHERE s.is_demo = 1`
        )
        .all() as Array<{ fts_rowid: number }>;
      const del = this.db.prepare("DELETE FROM messages_fts WHERE rowid = ?");
      for (const r of ftsRows) del.run(r.fts_rowid);
      this.db
        .prepare(
          "DELETE FROM message_fts_map WHERE session_id IN (SELECT id FROM sessions WHERE is_demo = 1)"
        )
        .run();
      this.db.prepare("DELETE FROM sessions WHERE is_demo = 1").run();
      this.db.prepare("DELETE FROM usage_ledger WHERE is_demo = 1").run();
    });
    tx();
  }

  public clearLocalData(): void {
    const tx = this.db.transaction(() => {
      const ftsRows = this.db
        .prepare(
          `SELECT m.fts_rowid FROM message_fts_map m
           JOIN sessions s ON s.id = m.session_id
           WHERE s.is_demo = 0`
        )
        .all() as Array<{ fts_rowid: number }>;
      const del = this.db.prepare("DELETE FROM messages_fts WHERE rowid = ?");
      for (const r of ftsRows) del.run(r.fts_rowid);
      this.db
        .prepare(
          "DELETE FROM message_fts_map WHERE session_id IN (SELECT id FROM sessions WHERE is_demo = 0)"
        )
        .run();
      this.db.prepare("DELETE FROM sessions WHERE is_demo = 0").run();
      this.db.prepare("DELETE FROM usage_ledger WHERE is_demo = 0").run();
      this.db.prepare("DELETE FROM scan_files").run();
    });
    tx();
  }

  public countSessions(isDemo: boolean): number {
    const row = this.db
      .prepare("SELECT COUNT(*) as c FROM sessions WHERE is_demo = ?")
      .get(isDemo ? 1 : 0) as { c: number };
    return row.c;
  }

  public getAnnotation(sessionId: string): SessionAnnotation {
    const row = this.db
      .prepare(
        "SELECT session_id, starred, tags_json, note, updated_at FROM session_annotations WHERE session_id = ?"
      )
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!row) {
      return {
        sessionId,
        starred: false,
        tags: [],
        note: "",
        updatedAt: 0,
      };
    }
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(row.tags_json ?? "[]"));
      if (Array.isArray(parsed)) {
        tags = parsed.map((t) => String(t).trim()).filter(Boolean);
      }
    } catch {
      tags = [];
    }
    return {
      sessionId: String(row.session_id),
      starred: Number(row.starred ?? 0) === 1,
      tags,
      note: String(row.note ?? ""),
      updatedAt: Number(row.updated_at ?? 0),
    };
  }

  public setAnnotation(
    sessionId: string,
    patch: { starred?: boolean; tags?: string[]; note?: string }
  ): SessionAnnotation {
    const current = this.getAnnotation(sessionId);
    const nextStarred =
      typeof patch.starred === "boolean" ? patch.starred : current.starred;
    const nextTags = Array.isArray(patch.tags)
      ? [
          ...new Set(
            patch.tags
              .map((t) => String(t).trim().slice(0, 32))
              .filter(Boolean)
          ),
        ].slice(0, 12)
      : current.tags;
    const nextNote =
      typeof patch.note === "string" ? patch.note.slice(0, 2000) : current.note;
    const updatedAt = Date.now();

    this.db
      .prepare(
        `INSERT INTO session_annotations (session_id, starred, tags_json, note, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           starred = excluded.starred,
           tags_json = excluded.tags_json,
           note = excluded.note,
           updated_at = excluded.updated_at`
      )
      .run(
        sessionId,
        nextStarred ? 1 : 0,
        JSON.stringify(nextTags),
        nextNote,
        updatedAt
      );

    return {
      sessionId,
      starred: nextStarred,
      tags: nextTags,
      note: nextNote,
      updatedAt,
    };
  }

  public listTags(isDemo: boolean): Array<{ tag: string; count: number }> {
    const rows = this.db
      .prepare(
        `SELECT a.tags_json
         FROM session_annotations a
         JOIN sessions s ON s.id = a.session_id
         WHERE s.is_demo = ? AND a.tags_json != '[]'`
      )
      .all(isDemo ? 1 : 0) as Array<{ tags_json: string }>;

    const counts = new Map<string, number>();
    for (const r of rows) {
      try {
        const arr = JSON.parse(r.tags_json);
        if (Array.isArray(arr)) {
          for (const raw of arr) {
            const t = String(raw).trim();
            if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
          }
        }
      } catch {
        // ignore malformed
      }
    }
    return [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  public listSessions(query: SessionListQuery = {}): {
    total: number;
    items: UnifiedSession[];
  } {
    const conditions: string[] = ["s.is_demo = ?"];
    const params: unknown[] = [query.isDemo ? 1 : 0];

    if (query.provider && query.provider !== "all") {
      conditions.push("s.provider = ?");
      params.push(query.provider);
    }
    if (query.model) {
      conditions.push("(s.primary_model = ? OR s.models_json LIKE ?)");
      params.push(query.model, `%${query.model}%`);
    }
    if (query.project) {
      conditions.push("s.project LIKE ?");
      params.push(`%${query.project}%`);
    }
    if (query.starredOnly) {
      conditions.push("COALESCE(a.starred, 0) = 1");
    }
    if (query.tag && query.tag.trim()) {
      conditions.push("COALESCE(a.tags_json, '[]') LIKE ?");
      params.push(`%"${query.tag.trim()}"%`);
    }
    if (query.startDate) {
      const ts = parseLocalDateStart(query.startDate);
      if (ts !== null) {
        conditions.push("s.ended_at >= ?");
        params.push(ts);
      }
    }
    if (query.endDate) {
      const ts = parseLocalDateEnd(query.endDate);
      if (ts !== null) {
        conditions.push("s.started_at <= ?");
        params.push(ts);
      }
    }
    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      const likeTerm = `%${term}%`;
      const ftsSafe = containsCjk(term) ? null : buildFtsQuery(term);
      if (ftsSafe) {
        conditions.push(
          `(s.title LIKE ? OR s.project LIKE ? OR COALESCE(a.tags_json, '') LIKE ? OR COALESCE(a.note, '') LIKE ? OR s.id IN (SELECT DISTINCT session_id FROM messages_fts WHERE messages_fts MATCH ? AND is_demo = ?))`
        );
        params.push(
          likeTerm,
          likeTerm,
          likeTerm,
          likeTerm,
          ftsSafe,
          query.isDemo ? 1 : 0
        );
      } else {
        conditions.push(
          `(s.title LIKE ? OR s.project LIKE ? OR COALESCE(a.tags_json, '') LIKE ? OR COALESCE(a.note, '') LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id AND (m.content LIKE ? OR m.thinking LIKE ?)))`
        );
        params.push(
          likeTerm,
          likeTerm,
          likeTerm,
          likeTerm,
          likeTerm,
          likeTerm
        );
      }
    }

    const where = conditions.join(" AND ");
    const baseFrom = `FROM sessions s LEFT JOIN session_annotations a ON a.session_id = s.id`;

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) as c ${baseFrom} WHERE ${where}`)
      .get(...params) as { c: number };

    const sortCol =
      query.sortBy === "total_tokens"
        ? "s.total_tokens DESC"
        : query.sortBy === "message_count"
          ? "s.message_count DESC"
          : query.sortBy === "tool_call_count"
            ? "s.tool_call_count DESC"
            : "s.ended_at DESC";

    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);

    const rows = this.db
      .prepare(
        `SELECT s.*, COALESCE(a.starred, 0) AS starred, COALESCE(a.tags_json, '[]') AS tags_json, COALESCE(a.note, '') AS note
         ${baseFrom}
         WHERE ${where}
         ORDER BY ${sortCol}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Record<string, unknown>[];

    return {
      total: totalRow.c,
      items: rows.map(rowToSession),
    };
  }

  public getSessionDetail(sessionId: string): SessionDetail | null {
    const row = this.db
      .prepare(
        `SELECT s.*, COALESCE(a.starred, 0) AS starred, COALESCE(a.tags_json, '[]') AS tags_json, COALESCE(a.note, '') AS note
         FROM sessions s
         LEFT JOIN session_annotations a ON a.session_id = s.id
         WHERE s.id = ?`
      )
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const session = rowToSession(row);
    const msgRows = this.db
      .prepare("SELECT * FROM messages WHERE session_id = ? ORDER BY seq ASC")
      .all(sessionId) as Record<string, unknown>[];

    const toolRows = this.db
      .prepare(
        "SELECT * FROM tool_calls WHERE session_id = ? ORDER BY timestamp ASC"
      )
      .all(sessionId) as Record<string, unknown>[];

    const toolsByMsg = new Map<string, UnifiedToolCall[]>();
    for (const tr of toolRows) {
      const tc: UnifiedToolCall = {
        id: String(tr.id),
        sessionId: String(tr.session_id),
        messageId: String(tr.message_id),
        name: String(tr.name),
        category: String(tr.category) as UnifiedToolCall["category"],
        mcpServer: tr.mcp_server ? String(tr.mcp_server) : null,
        argsPreview: String(tr.args_preview ?? ""),
        status: tr.status === "error" ? "error" : "ok",
        timestamp: Number(tr.timestamp ?? 0),
      };
      const arr = toolsByMsg.get(tc.messageId) ?? [];
      arr.push(tc);
      toolsByMsg.set(tc.messageId, arr);
    }

    const messages: UnifiedMessage[] = msgRows.map((m) => ({
      id: String(m.id),
      sessionId: String(m.session_id),
      seq: Number(m.seq),
      role: String(m.role) as UnifiedMessage["role"],
      timestamp: Number(m.timestamp),
      model: m.model ? String(m.model) : null,
      content: String(m.content ?? ""),
      thinking: m.thinking ? String(m.thinking) : null,
      inputTokens: Number(m.input_tokens ?? 0),
      cacheReadTokens: Number(m.cache_read_tokens ?? 0),
      cacheWriteTokens: Number(m.cache_write_tokens ?? 0),
      outputTokens: Number(m.output_tokens ?? 0),
      thinkingTokens: Number(m.thinking_tokens ?? 0),
      status: m.status === "error" ? "error" : "done",
      errorText: m.error_text ? String(m.error_text) : null,
      toolCalls: toolsByMsg.get(String(m.id)) ?? [],
    }));

    let msgSaved = 0;
    for (const m of messages) {
      if (m.cacheReadTokens > 0) {
        msgSaved += estimateCacheSavedUsd(
          m.model ?? session.primaryModel,
          m.cacheReadTokens
        );
      }
    }
    const cacheSavedUsd =
      msgSaved > 0
        ? Math.round(msgSaved * 10000) / 10000
        : estimateCacheSavedUsd(session.primaryModel, session.cacheReadTokens);

    const artRows = this.db
      .prepare(
        "SELECT * FROM artifacts WHERE session_id = ? ORDER BY updated_at DESC"
      )
      .all(sessionId) as Record<string, unknown>[];
    const artifacts: UnifiedArtifact[] = artRows.map((a) => ({
      id: String(a.id),
      sessionId: String(a.session_id),
      name: String(a.name),
      relativePath: String(a.relative_path),
      sizeBytes: Number(a.size_bytes ?? 0),
      updatedAt: Number(a.updated_at ?? 0),
      preview: String(a.preview ?? ""),
    }));

    const childRows = this.db
      .prepare(
        `SELECT s.*, COALESCE(a.starred, 0) AS starred, COALESCE(a.tags_json, '[]') AS tags_json, COALESCE(a.note, '') AS note
         FROM sessions s
         LEFT JOIN session_annotations a ON a.session_id = s.id
         WHERE (s.parent_session_id = ? OR s.parent_session_id = ?) AND s.is_demo = ?
         ORDER BY s.started_at ASC`
      )
      .all(session.externalId, session.id, session.isDemo ? 1 : 0) as Record<
      string,
      unknown
    >[];

    let parentSession: UnifiedSession | null = null;
    if (session.parentSessionId) {
      const parentRow = this.db
        .prepare(
          `SELECT s.*, COALESCE(a.starred, 0) AS starred, COALESCE(a.tags_json, '[]') AS tags_json, COALESCE(a.note, '') AS note
           FROM sessions s
           LEFT JOIN session_annotations a ON a.session_id = s.id
           WHERE (s.external_id = ? OR s.id = ?) AND s.is_demo = ?
           LIMIT 1`
        )
        .get(
          session.parentSessionId,
          session.parentSessionId,
          session.isDemo ? 1 : 0
        ) as Record<string, unknown> | undefined;
      if (parentRow) parentSession = rowToSession(parentRow);
    }

    return {
      session,
      messages,
      artifacts,
      childSessions: childRows.map(rowToSession),
      parentSession,
      cacheSavedUsd,
    };
  }

  public searchMessages(opts: {
    query: string;
    provider?: ProviderId | "all";
    isDemo?: boolean;
    limit?: number;
  }): SearchHit[] {
    const q = opts.query.trim();
    if (!q) return [];
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    const ftsQuery = containsCjk(q) ? null : buildFtsQuery(q);

    if (ftsQuery) {
      try {
        const providerClause =
          opts.provider && opts.provider !== "all" ? "AND s.provider = ?" : "";
        const params: unknown[] = [ftsQuery, opts.isDemo ? 1 : 0];
        if (opts.provider && opts.provider !== "all") params.push(opts.provider);
        params.push(limit);

        const rows = this.db
          .prepare(
            `SELECT
               f.message_id,
               f.session_id,
               s.title as session_title,
               s.provider,
               m.model,
               m.role,
               m.timestamp,
               snippet(messages_fts, 5, '【', '】', '…', 24) as snippet_body,
               snippet(messages_fts, 6, '【', '】', '…', 24) as snippet_thinking
             FROM messages_fts f
             JOIN messages m ON m.id = f.message_id
             JOIN sessions s ON s.id = f.session_id
             WHERE messages_fts MATCH ? AND f.is_demo = ? ${providerClause}
             ORDER BY bm25(messages_fts), m.timestamp DESC
             LIMIT ?`
          )
          .all(...params) as Record<string, unknown>[];

        if (rows.length > 0) {
          return rows.map((r) => {
            const bodySnip = String(r.snippet_body ?? "");
            const thinkSnip = String(r.snippet_thinking ?? "");
            const snippet = bodySnip.includes("【")
              ? bodySnip
              : thinkSnip.includes("【")
                ? `[思考] ${thinkSnip}`
                : bodySnip || thinkSnip;
            return {
              messageId: String(r.message_id),
              sessionId: String(r.session_id),
              sessionTitle: String(r.session_title),
              provider: String(r.provider) as ProviderId,
              model: r.model ? String(r.model) : null,
              role: String(r.role) as SearchHit["role"],
              timestamp: Number(r.timestamp),
              snippet,
            };
          });
        }
      } catch {
        // Fallback to LIKE below for CJK substrings or special chars
      }
    }

    // Substring fallback (crucial for CJK phrases like "反重力" / "令牌桶" & thinking matches)
    const providerClause =
      opts.provider && opts.provider !== "all" ? "AND s.provider = ?" : "";
    const likeQ = `%${q}%`;
    const params: unknown[] = [likeQ, likeQ, likeQ, opts.isDemo ? 1 : 0];
    if (opts.provider && opts.provider !== "all") params.push(opts.provider);
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT
           m.id as message_id,
           m.session_id,
           s.title as session_title,
           s.provider,
           m.model,
           m.role,
           m.timestamp,
           m.content,
           m.thinking
         FROM messages m
         JOIN sessions s ON s.id = m.session_id
         WHERE (m.content LIKE ? OR m.thinking LIKE ? OR (m.seq = 0 AND s.title LIKE ?)) AND s.is_demo = ? ${providerClause}
         ORDER BY m.timestamp DESC
         LIMIT ?`
      )
      .all(...params) as Record<string, unknown>[];

    return rows.map((r) => {
      const content = String(r.content ?? "");
      const thinking = String(r.thinking ?? "");
      const inContent = content.toLowerCase().includes(q.toLowerCase());
      const inThinking =
        !inContent && thinking.toLowerCase().includes(q.toLowerCase());
      const snippet = inContent
        ? makeSnippet(content, q)
        : inThinking
          ? `[思考] ${makeSnippet(thinking, q)}`
          : `[标题命中] ${makeSnippet(content || thinking, q)}`;
      return {
        messageId: String(r.message_id),
        sessionId: String(r.session_id),
        sessionTitle: String(r.session_title),
        provider: String(r.provider) as ProviderId,
        model: r.model ? String(r.model) : null,
        role: String(r.role) as SearchHit["role"],
        timestamp: Number(r.timestamp),
        snippet,
      };
    });
  }

  public close(): void {
    this.db.close();
  }
}

export function rowToSession(row: Record<string, unknown>): UnifiedSession {
  let models: string[] = [];
  try {
    models = JSON.parse(String(row.models_json ?? "[]"));
  } catch {
    models = [];
  }
  let metadata: Record<string, unknown> = {};
  try {
    metadata = JSON.parse(String(row.metadata_json ?? "{}"));
  } catch {
    metadata = {};
  }
  let tags: string[] = [];
  try {
    const parsedTags = JSON.parse(String(row.tags_json ?? "[]"));
    if (Array.isArray(parsedTags)) {
      tags = parsedTags.map((t) => String(t).trim()).filter(Boolean);
    }
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    externalId: String(row.external_id),
    provider: String(row.provider) as ProviderId,
    subSource: String(row.sub_source ?? "default"),
    title: String(row.title ?? "Untitled"),
    project: row.project ? String(row.project) : null,
    gitBranch: row.git_branch ? String(row.git_branch) : null,
    primaryModel: row.primary_model ? String(row.primary_model) : null,
    models,
    startedAt: Number(row.started_at ?? 0),
    endedAt: Number(row.ended_at ?? 0),
    durationMs: Number(row.duration_ms ?? 0),
    messageCount: Number(row.message_count ?? 0),
    userMessageCount: Number(row.user_message_count ?? 0),
    assistantMessageCount: Number(row.assistant_message_count ?? 0),
    toolCallCount: Number(row.tool_call_count ?? 0),
    errorCount: Number(row.error_count ?? 0),
    inputTokens: Number(row.input_tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    thinkingTokens: Number(row.thinking_tokens ?? 0),
    totalTokens: Number(row.total_tokens ?? 0),
    tokensEstimated: Number(row.tokens_estimated ?? 0) === 1,
    estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
    parentSessionId: row.parent_session_id ? String(row.parent_session_id) : null,
    nestingDepth: Number(row.nesting_depth ?? 0),
    agentName: row.agent_name ? String(row.agent_name) : null,
    sourcePath: row.source_path ? String(row.source_path) : null,
    isDemo: Number(row.is_demo ?? 0) === 1,
    starred: Number(row.starred ?? 0) === 1,
    tags,
    note: row.note ? String(row.note) : "",
    metadata,
  };
}

function buildFtsQuery(raw: string): string | null {
  // Split whitespace, quote each token to avoid FTS syntax errors on hyphens/dots
  const parts = raw
    .trim()
    .split(/\s+/)
    .map((p) => p.replace(/["'*^:()]/g, ""))
    .filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  // If contains CJK chars, FTS5 unicode61 tokenizes runs without word segmentation;
  // still quote terms and let LIKE fallback catch partial substrings.
  return parts.map((p) => `"${p}"`).join(" AND ");
}

function makeSnippet(text: string, query: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return clean.slice(0, 140);
  const start = Math.max(0, idx - 45);
  const end = Math.min(clean.length, idx + query.length + 75);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  const hit = clean.slice(idx, idx + query.length);
  return `${prefix}${clean.slice(start, idx)}【${hit}】${clean.slice(idx + query.length, end)}${suffix}`;
}
