#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { computeStatsOverview } from "./analytics/stats.js";
import { OrbitStore } from "./db/store.js";
import { buildOfflineHtmlArchive } from "./export/html.js";
import { buildMarkdownExport } from "./export/markdown.js";
import { createApp } from "./index.js";
import { ensureDemoSeeded, scanLocalSources } from "./providers/index.js";

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

async function run() {
  const cmd = process.argv[2] || "serve";
  const dbPath = path.join(process.cwd(), "data", "orbitlog.db");

  if (cmd === "scan") {
    const force = process.argv.includes("--force");
    const store = new OrbitStore(dbPath);
    const summary = scanLocalSources(store, { force });
    console.log(`\nOrbitLog 本地扫描完成 (${summary.durationMs}ms)`);
    console.log(`总会话: ${summary.totalSessions} | 新增/更新: ${summary.imported} | 跳过未变: ${summary.skipped}\n`);
    for (const src of summary.sources) {
      console.log(
        `- ${src.label}: 扫描 ${src.filesScanned} 文件, 导入 ${src.sessionsImported}, 跳过 ${src.sessionsSkipped}`
      );
      if (src.detectedPaths.length) {
        console.log(`  目录: ${src.detectedPaths.join(", ")}`);
      }
    }
    store.close();
    return;
  }

  if (cmd === "stats") {
    const demo = process.argv.includes("--demo");
    const store = new OrbitStore(dbPath);
    if (demo) ensureDemoSeeded(store);
    else scanLocalSources(store);

    const stats = computeStatsOverview(store, { mode: demo ? "demo" : "local" });
    console.log(`\n=== OrbitLog 统计总览 (${stats.mode}) ===`);
    console.log(`会话数: ${stats.totals.sessions} | 消息数: ${stats.totals.messages} | 工具调用: ${stats.totals.toolCalls}`);
    console.log(`总 Token: ${formatNumber(stats.totals.totalTokens)} | 缓存命中率: ${(stats.totals.cacheHitRate * 100).toFixed(1)}% | 估算成本: $${stats.totals.estimatedCostUsd.toFixed(2)} (Cache 省下 $${stats.totals.cacheSavedUsd.toFixed(2)})`);
    console.log(`\n--- Antigravity (反重力) 专项 ---`);
    const agy = stats.antigravity;
    console.log(`会话: ${agy.sessions} (根会话 ${agy.rootSessions} / 子代理 ${agy.subagentSessions}) | 工具调用: ${agy.toolCalls} | Artifacts: ${agy.artifacts}`);
    console.log(`Token: ${formatNumber(agy.totalTokens)} | 缓存命中率: ${(agy.cacheHitRate * 100).toFixed(1)}% | 估算成本: $${agy.estimatedCostUsd.toFixed(2)} (Cache 省下 $${agy.cacheSavedUsd.toFixed(2)})`);
    if (agy.models.length) {
      console.log(`主力模型: ${agy.models.slice(0, 3).map((m) => `${m.model} (${formatNumber(m.totalTokens)})`).join(", ")}`);
    }
    store.close();
    return;
  }

  if (cmd === "export") {
    const format = process.argv.includes("--md") ? "markdown" : "html";
    const demo = process.argv.includes("--demo");
    const outArgIdx = process.argv.indexOf("--out");
    const outPath =
      outArgIdx !== -1 && process.argv[outArgIdx + 1]
        ? path.resolve(process.argv[outArgIdx + 1])
        : path.join(process.cwd(), "exports", `orbitlog.${format === "html" ? "html" : "md"}`);

    const store = new OrbitStore(dbPath);
    if (demo) ensureDemoSeeded(store);
    else scanLocalSources(store);

    const list = store.listSessions({ isDemo: demo, limit: 200 });
    const details = list.items
      .map((s) => store.getSessionDetail(s.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const content =
      format === "html"
        ? buildOfflineHtmlArchive(details)
        : buildMarkdownExport(details);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, "utf8");
    console.log(`已导出 ${details.length} 条会话 -> ${outPath}`);
    store.close();
    return;
  }

  // Default: serve
  const port = Number(process.env.PORT || 4789);
  const { app } = createApp({ dbPath });
  app.listen(port, "127.0.0.1", () => {
    console.log(`OrbitLog 已启动: http://127.0.0.1:${port}`);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
