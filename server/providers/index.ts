import fs from "node:fs";
import type {
  ScanSourceStatus,
  ScanSummary,
} from "../../shared/types.js";
import { PROVIDER_LABELS } from "../analytics/pricing.js";
import type { OrbitStore } from "../db/store.js";
import {
  listAntigravityFiles,
  parseAntigravityTranscriptFile,
} from "./antigravity.js";
import { listCcSwitchDbs, parseCcSwitchDb } from "./ccSwitch.js";
import { listClaudeCodeFiles, parseClaudeCodeFile } from "./claudeCode.js";
import { listCodexFiles, parseCodexFile } from "./codex.js";
import { listCursorDbs, parseCursorVscdb } from "./cursor.js";
import { generateDemoBundles } from "./demo.js";

export interface ScanOptions {
  force?: boolean;
  customPaths?: {
    antigravity?: string[];
    claudeCode?: string[];
    codex?: string[];
    cursor?: string[];
    ccSwitch?: string[];
  };
}

export function scanLocalSources(
  store: OrbitStore,
  opts: ScanOptions = {}
): ScanSummary {
  const startedAt = Date.now();
  const sources: ScanSourceStatus[] = [];
  let totalImported = 0;
  let totalSkipped = 0;

  // 1. Antigravity (Native + T3 ACP + Custom)
  {
    const discovered = listAntigravityFiles(opts.customPaths?.antigravity ?? []);
    const status: ScanSourceStatus = {
      provider: "antigravity",
      label: PROVIDER_LABELS.antigravity,
      detectedPaths: discovered.roots,
      filesScanned: discovered.files.length,
      sessionsImported: 0,
      sessionsSkipped: 0,
      errors: [],
    };

    for (const item of discovered.files) {
      if (
        !opts.force &&
        store.isFileUnchanged(item.transcriptPath, item.mtimeMs, item.sizeBytes)
      ) {
        status.sessionsSkipped++;
        continue;
      }
      try {
        const bundle = parseAntigravityTranscriptFile(item.transcriptPath, {
          conversationId: item.conversationId,
          channel: item.channel,
          summary: item.summary,
          brainConvDir: item.brainConvDir,
          fileMtimeMs: item.mtimeMs,
        });
        if (bundle) {
          store.upsertBundle(bundle);
          store.recordScannedFile(
            item.transcriptPath,
            "antigravity",
            item.mtimeMs,
            item.sizeBytes,
            bundle.session.id
          );
          status.sessionsImported++;
        } else {
          status.sessionsSkipped++;
        }
      } catch (err) {
        status.errors.push(
          `${item.conversationId}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    totalImported += status.sessionsImported;
    totalSkipped += status.sessionsSkipped;
    sources.push(status);
  }

  // 2. Claude Code
  {
    const discovered = listClaudeCodeFiles(opts.customPaths?.claudeCode ?? []);
    const status: ScanSourceStatus = {
      provider: "claude_code",
      label: PROVIDER_LABELS.claude_code,
      detectedPaths: discovered.roots,
      filesScanned: discovered.files.length,
      sessionsImported: 0,
      sessionsSkipped: 0,
      errors: [],
    };

    for (const file of discovered.files) {
      try {
        const stat = fs.statSync(file);
        if (
          !opts.force &&
          store.isFileUnchanged(file, stat.mtimeMs, stat.size)
        ) {
          status.sessionsSkipped++;
          continue;
        }
        const bundle = parseClaudeCodeFile(file, stat.mtimeMs);
        if (bundle) {
          store.upsertBundle(bundle);
          store.recordScannedFile(
            file,
            "claude_code",
            stat.mtimeMs,
            stat.size,
            bundle.session.id
          );
          status.sessionsImported++;
        } else {
          status.sessionsSkipped++;
        }
      } catch (err) {
        status.errors.push(
          `${file}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    totalImported += status.sessionsImported;
    totalSkipped += status.sessionsSkipped;
    sources.push(status);
  }

  // 3. Codex
  {
    const discovered = listCodexFiles(opts.customPaths?.codex ?? []);
    const status: ScanSourceStatus = {
      provider: "codex",
      label: PROVIDER_LABELS.codex,
      detectedPaths: discovered.roots,
      filesScanned: discovered.files.length,
      sessionsImported: 0,
      sessionsSkipped: 0,
      errors: [],
    };

    for (const file of discovered.files) {
      try {
        const stat = fs.statSync(file);
        if (
          !opts.force &&
          store.isFileUnchanged(file, stat.mtimeMs, stat.size)
        ) {
          status.sessionsSkipped++;
          continue;
        }
        const bundle = parseCodexFile(file, stat.mtimeMs);
        if (bundle) {
          store.upsertBundle(bundle);
          store.recordScannedFile(
            file,
            "codex",
            stat.mtimeMs,
            stat.size,
            bundle.session.id
          );
          status.sessionsImported++;
        } else {
          status.sessionsSkipped++;
        }
      } catch (err) {
        status.errors.push(
          `${file}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    totalImported += status.sessionsImported;
    totalSkipped += status.sessionsSkipped;
    sources.push(status);
  }

  // 4. Cursor
  {
    const discovered = listCursorDbs(opts.customPaths?.cursor ?? []);
    const status: ScanSourceStatus = {
      provider: "cursor",
      label: PROVIDER_LABELS.cursor,
      detectedPaths: discovered.roots,
      filesScanned: discovered.dbs.length,
      sessionsImported: 0,
      sessionsSkipped: 0,
      errors: [],
    };

    for (const item of discovered.dbs) {
      if (
        !opts.force &&
        store.isFileUnchanged(item.dbPath, item.mtimeMs, item.sizeBytes)
      ) {
        status.sessionsSkipped++;
        continue;
      }
      try {
        const bundles = parseCursorVscdb(item.dbPath, {
          scope: item.scope,
          projectHint: item.projectHint,
          fileMtimeMs: item.mtimeMs,
        });
        for (const bundle of bundles) {
          store.upsertBundle(bundle);
          status.sessionsImported++;
        }
        store.recordScannedFile(
          item.dbPath,
          "cursor",
          item.mtimeMs,
          item.sizeBytes,
          bundles[0]?.session.id ?? `cursor:${item.scope}`
        );
      } catch (err) {
        status.errors.push(
          `${item.dbPath}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    totalImported += status.sessionsImported;
    totalSkipped += status.sessionsSkipped;
    sources.push(status);
  }

  // 5. CC Switch Historical Usage Ledger (Read-only SQLite sync for pruned logs & full-year rollups)
  {
    const discovered = listCcSwitchDbs(opts.customPaths?.ccSwitch ?? []);
    const status: ScanSourceStatus = {
      provider: "cc_switch",
      label: "CC Switch 历史用量账本",
      detectedPaths: discovered.roots,
      filesScanned: discovered.dbs.length,
      sessionsImported: 0,
      sessionsSkipped: 0,
      errors: [],
    };

    if (discovered.dbs.length > 0) {
      let anyChanged = Boolean(opts.force);
      for (const item of discovered.dbs) {
        if (
          !store.isFileUnchanged(
            item.dbPath,
            item.fingerprintMtime,
            item.fingerprintSize
          )
        ) {
          anyChanged = true;
          break;
        }
      }

      if (!anyChanged) {
        status.sessionsSkipped = discovered.dbs.length;
      } else {
        const allEntries = [];
        for (const item of discovered.dbs) {
          try {
            const parsed = parseCcSwitchDb(item.dbPath);
            allEntries.push(...parsed);
            store.recordScannedFile(
              item.dbPath,
              "cc_switch",
              item.fingerprintMtime,
              item.fingerprintSize,
              `cc_switch:${parsed.length}`
            );
          } catch (err) {
            status.errors.push(
              `${item.dbPath}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        store.replaceLedgerByPrefix("cc_switch_", allEntries, false);
        status.sessionsImported = allEntries.length;
      }
    }

    totalImported += status.sessionsImported;
    totalSkipped += status.sessionsSkipped;
    sources.push(status);
  }

  const finishedAt = Date.now();
  return {
    startedAt,
    finishedAt,
    durationMs: finishedAt - startedAt,
    totalSessions: store.countSessions(false),
    imported: totalImported,
    skipped: totalSkipped,
    sources,
  };
}

export function ensureDemoSeeded(store: OrbitStore): number {
  const existing = store.countSessions(true);
  const hasLatestDemo = Boolean(
    store.db
      .prepare("SELECT 1 FROM sessions WHERE id = ? AND is_demo = 1")
      .get("cursor:demo-cursor-007")
  );
  if (existing > 0 && hasLatestDemo) return existing;
  if (existing > 0) {
    store.clearDemoData();
  }
  const bundles = generateDemoBundles();
  for (const b of bundles) {
    store.upsertBundle(b);
  }
  return bundles.length;
}
