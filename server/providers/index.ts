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
  if (existing > 0) return existing;
  const bundles = generateDemoBundles();
  for (const b of bundles) {
    store.upsertBundle(b);
  }
  return bundles.length;
}
