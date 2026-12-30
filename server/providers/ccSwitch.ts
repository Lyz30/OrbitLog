import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProviderId, UsageLedgerEntry } from "../../shared/types.js";
import { estimateCacheSavedUsd } from "../analytics/pricing.js";

export interface DiscoveredCcSwitchDb {
  dbPath: string;
  fingerprintMtime: number;
  fingerprintSize: number;
}

function mapCcSwitchAppToProvider(appType: string): ProviderId {
  const lower = appType.trim().toLowerCase();
  if (lower === "agy" || lower === "antigravity") return "antigravity";
  if (lower === "claude" || lower === "claude-code" || lower === "claude_code")
    return "claude_code";
  if (lower === "claude-desktop" || lower === "claude_web")
    return "claude_web";
  if (lower === "codex" || lower === "openai") return "codex";
  if (lower === "cursor") return "cursor";
  if (lower === "gemini") return "gemini";
  if (lower === "chatgpt") return "chatgpt";
  return "claude_code";
}

function tableExists(db: Database.Database, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
  return Boolean(row);
}

/**
 * Discovers local CC Switch SQLite databases (`~/.cc-switch/cc-switch.db` or custom paths).
 * Combines main db + WAL file stats so incremental sync catches live WAL writes.
 */
export function listCcSwitchDbs(customPaths: string[] = []): {
  roots: string[];
  dbs: DiscoveredCcSwitchDb[];
} {
  const home = os.homedir();
  const candidates = [
    path.join(home, ".cc-switch", "cc-switch.db"),
    ...customPaths,
  ];
  const roots: string[] = [];
  const dbs: DiscoveredCcSwitchDb[] = [];
  const seen = new Set<string>();

  for (const raw of candidates) {
    const resolved = path.resolve(raw);
    const dbPath =
      fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
        ? path.join(resolved, "cc-switch.db")
        : resolved;
    if (seen.has(dbPath) || !fs.existsSync(dbPath)) continue;
    seen.add(dbPath);
    roots.push(path.dirname(dbPath));
    try {
      const st = fs.statSync(dbPath);
      const walPath = `${dbPath}-wal`;
      const walSt = fs.existsSync(walPath) ? fs.statSync(walPath) : null;
      dbs.push({
        dbPath,
        fingerprintMtime: Math.max(
          Math.trunc(st.mtimeMs),
          walSt ? Math.trunc(walSt.mtimeMs) : 0
        ),
        fingerprintSize: st.size + (walSt ? walSt.size : 0),
      });
    } catch {
      // ignore unreadable file
    }
  }

  return { roots, dbs };
}

/**
 * Reads CC Switch's historical `usage_daily_rollups` and granular `proxy_request_logs`
 * strictly in read-only mode, normalizing `input_token_semantics` to inclusive input tokens.
 */
export function parseCcSwitchDb(dbPath: string): UsageLedgerEntry[] {
  const entries: UsageLedgerEntry[] = [];
  let db: Database.Database | null = null;

  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });

    // Optional model_pricing map from cc-switch.db for exact cache savings calculation
    const pricingMap = new Map<
      string,
      { inputPerM: number; cacheReadPerM: number }
    >();
    if (tableExists(db, "model_pricing")) {
      try {
        const pRows = db
          .prepare(
            "SELECT model_id, input_cost_per_million, cache_read_cost_per_million FROM model_pricing"
          )
          .all() as Array<Record<string, unknown>>;
        for (const pr of pRows) {
          const mid = String(pr.model_id ?? "").trim();
          const inC = Number(pr.input_cost_per_million ?? 0);
          const crC = Number(pr.cache_read_cost_per_million ?? 0);
          if (mid && Number.isFinite(inC) && inC > 0) {
            pricingMap.set(mid.toLowerCase(), {
              inputPerM: inC,
              cacheReadPerM: Number.isFinite(crC) ? crC : 0,
            });
          }
        }
      } catch {
        // ignore pricing schema mismatch
      }
    }

    const calcSaved = (model: string, cacheReadTokens: number): number => {
      if (!cacheReadTokens || cacheReadTokens <= 0) return 0;
      const p = pricingMap.get(model.toLowerCase());
      if (p) {
        const diff = Math.max(0, p.inputPerM - p.cacheReadPerM);
        return Math.round(((cacheReadTokens / 1_000_000) * diff) * 10000) / 10000;
      }
      return estimateCacheSavedUsd(model, cacheReadTokens);
    };

    // 1. Historical daily rollups
    if (tableExists(db, "usage_daily_rollups")) {
      const rollupRows = db
        .prepare(
          `SELECT
             date,
             app_type,
             COALESCE(NULLIF(model, ''), NULLIF(request_model, ''), 'unknown') AS model_name,
             COALESCE(input_token_semantics, 0) AS sem,
             SUM(request_count) AS reqs,
             SUM(input_tokens) AS in_tok,
             SUM(cache_read_tokens) AS cr_tok,
             SUM(cache_creation_tokens) AS cw_tok,
             SUM(output_tokens) AS out_tok,
             SUM(CAST(total_cost_usd AS REAL)) AS cost_usd
           FROM usage_daily_rollups
           GROUP BY date, app_type, model_name, sem`
        )
        .all() as Array<Record<string, unknown>>;

      for (let i = 0; i < rollupRows.length; i++) {
        const r = rollupRows[i];
        const date = String(r.date ?? "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const provider = mapCcSwitchAppToProvider(String(r.app_type ?? ""));
        const model = String(r.model_name ?? "unknown");
        const sem = Number(r.sem ?? 0);
        const rawIn = Number(r.in_tok ?? 0) || 0;
        const cr = Number(r.cr_tok ?? 0) || 0;
        const cw = Number(r.cw_tok ?? 0) || 0;
        const out = Number(r.out_tok ?? 0) || 0;
        const reqs = Number(r.reqs ?? 0) || 0;
        const costUsd = Math.round((Number(r.cost_usd ?? 0) || 0) * 10000) / 10000;

        // input_token_semantics === 1 means input_tokens already includes cache_read_tokens (OpenAI/Codex);
        // 0 or 2 means uncached input is separate from cache_read_tokens.
        const inputTokens = sem === 1 ? Math.max(rawIn, cr) : rawIn + cr;
        const totalTokens = inputTokens + cw + out;
        if (totalTokens <= 0 && reqs <= 0) continue;

        entries.push({
          id: `ccs:rollup:${date}:${provider}:${model}:${sem}:${i}`,
          source: "cc_switch_rollup",
          provider,
          sessionId: null,
          date,
          hour: null,
          model,
          requestCount: reqs,
          inputTokens,
          cacheReadTokens: cr,
          cacheWriteTokens: cw,
          outputTokens: out,
          totalTokens,
          costUsd,
          cacheSavedUsd: calcSaved(model, cr),
          isDemo: false,
        });
      }
    }

    // 2. Granular proxy_request_logs (aggregated by session + local date + hour + model)
    if (tableExists(db, "proxy_request_logs")) {
      const logRows = db
        .prepare(
          `SELECT
             app_type,
             COALESCE(session_id, '') AS sid,
             date(created_at, 'unixepoch', 'localtime') AS local_date,
             CAST(strftime('%H', created_at, 'unixepoch', 'localtime') AS INTEGER) AS local_hour,
             COALESCE(NULLIF(model, ''), NULLIF(request_model, ''), 'unknown') AS model_name,
             COALESCE(input_token_semantics, 0) AS sem,
             COUNT(*) AS reqs,
             SUM(input_tokens) AS in_tok,
             SUM(cache_read_tokens) AS cr_tok,
             SUM(cache_creation_tokens) AS cw_tok,
             SUM(output_tokens) AS out_tok,
             SUM(CAST(total_cost_usd AS REAL)) AS cost_usd
           FROM proxy_request_logs
           WHERE created_at IS NOT NULL
           GROUP BY app_type, sid, local_date, local_hour, model_name, sem`
        )
        .all() as Array<Record<string, unknown>>;

      for (let i = 0; i < logRows.length; i++) {
        const r = logRows[i];
        const date = String(r.local_date ?? "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const provider = mapCcSwitchAppToProvider(String(r.app_type ?? ""));
        const model = String(r.model_name ?? "unknown");
        const sid = String(r.sid ?? "").trim() || null;
        const hour = Number(r.local_hour);
        const sem = Number(r.sem ?? 0);
        const rawIn = Number(r.in_tok ?? 0) || 0;
        const cr = Number(r.cr_tok ?? 0) || 0;
        const cw = Number(r.cw_tok ?? 0) || 0;
        const out = Number(r.out_tok ?? 0) || 0;
        const reqs = Number(r.reqs ?? 0) || 0;
        const costUsd = Math.round((Number(r.cost_usd ?? 0) || 0) * 10000) / 10000;

        const inputTokens = sem === 1 ? Math.max(rawIn, cr) : rawIn + cr;
        const totalTokens = inputTokens + cw + out;
        if (totalTokens <= 0 && reqs <= 0) continue;

        entries.push({
          id: `ccs:log:${date}:${hour}:${provider}:${sid ?? "none"}:${model}:${sem}:${i}`,
          source: "cc_switch_log",
          provider,
          sessionId: sid,
          date,
          hour: Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : null,
          model,
          requestCount: reqs,
          inputTokens,
          cacheReadTokens: cr,
          cacheWriteTokens: cw,
          outputTokens: out,
          totalTokens,
          costUsd,
          cacheSavedUsd: calcSaved(model, cr),
          isDemo: false,
        });
      }
    }
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }

  return entries;
}
