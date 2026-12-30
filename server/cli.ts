#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { ORBITLOG_VERSION, type ProviderId } from "../shared/types.js";
import { computeStatsOverview } from "./analytics/stats.js";
import { OrbitStore } from "./db/store.js";
import { buildOfflineHtmlArchive } from "./export/html.js";
import { buildMarkdownExport } from "./export/markdown.js";
import { createApp } from "./index.js";
import { ensureDemoSeeded, scanLocalSources } from "./providers/index.js";

function formatNumber(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

async function run() {
  const cmd = process.argv[2] || "serve";
  const dbPath = path.join(process.cwd(), "data", "orbitlog.db");

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    console.log(`
OrbitLog v${ORBITLOG_VERSION} — 本地 AI 对话与反重力轨迹归档 CLI

用法:
  orbitlog serve                          启动本地 Web 服务 (默认 http://127.0.0.1:4789)
  orbitlog scan [--force]                 增量/全量扫描本机 Antigravity / Claude Code / Codex / Cursor
  orbitlog stats [--demo]                 打印跨平台与反重力专项统计摘要
  orbitlog search <关键词> [--demo]       在本地归档中全文检索匹配片段
  orbitlog export [--md] [--demo] [--out <path>]   导出离线 HTML 或 Markdown 归档
`);
    return;
  }

  if (cmd === "search") {
    const query = process.argv[3];
    if (!query || query.startsWith("--")) {
      console.error("请提供搜索关键词，例如：npm run cli -- search 令牌桶");
      process.exit(1);
    }
    const demo = process.argv.includes("--demo");
    const provIdx = process.argv.indexOf("--provider");
    const provider =
      provIdx !== -1 && process.argv[provIdx + 1]
        ? (process.argv[provIdx + 1] as ProviderId | "all")
        : "all";
    const store = new OrbitStore(dbPath);
    if (demo) ensureDemoSeeded(store);
    const hits = store.searchMessages({ query, provider, isDemo: demo, limit: 15 });
    console.log(`\n搜索 "${query}" (${demo ? "demo" : "local"})：命中 ${hits.length} 条\n`);
    for (const h of hits) {
      console.log(`- [${h.provider}] ${h.sessionTitle} (${new Date(h.timestamp).toLocaleString("zh-CN")})`);
      console.log(`  ${h.snippet}\n`);
    }
    store.close();
    return;
  }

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
    console.log(
      `总请求数: ${stats.totals.requests.toLocaleString()} | 归档会话: ${stats.totals.sessions} | 工具调用: ${stats.totals.toolCalls.toLocaleString()}`
    );
    console.log(
      `真实消耗 Token: ${formatNumber(stats.totals.totalTokens)} | 缓存命中率: ${(stats.totals.cacheHitRate * 100).toFixed(1)}% | 总成本: $${stats.totals.estimatedCostUsd.toFixed(2)} (约 ¥${(stats.totals.estimatedCostUsd * 6.8).toFixed(2)}, Cache 省 $${stats.totals.cacheSavedUsd.toFixed(2)})`
    );
    if (stats.totals.ledgerSources.length) {
      console.log(`已合并历史账本: ${stats.totals.ledgerSources.join(", ")}`);
    }
    console.log(`\n--- 各平台分布 ---`);
    for (const p of stats.providers) {
      console.log(
        `- ${p.label}: ${formatNumber(p.totalTokens)} tok | ${p.requests.toLocaleString()} 请求 | ${p.sessions} 归档会话 | $${p.estimatedCostUsd.toFixed(2)}`
      );
    }
    if (stats.models.length) {
      console.log(
        `\n主力模型 Top 5: ${stats.models
          .slice(0, 5)
          .map((m) => `${m.model} (${formatNumber(m.totalTokens)})`)
          .join(", ")}`
      );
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
