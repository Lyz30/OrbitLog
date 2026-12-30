import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExportRequest, ProviderId, SessionDetail } from "../shared/types.js";
import { computeStatsOverview } from "./analytics/stats.js";
import { OrbitStore } from "./db/store.js";
import { buildOfflineHtmlArchive } from "./export/html.js";
import { buildMarkdownExport } from "./export/markdown.js";
import { parseExportBuffer } from "./providers/chatgptExport.js";
import { ensureDemoSeeded, scanLocalSources } from "./providers/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..", __dirname.includes("dist") ? ".." : ".");

export function createApp(opts: { dbPath?: string; autoScan?: boolean } = {}) {
  const dataDir = process.env.ORBITLOG_DATA_DIR || path.join(PROJECT_ROOT, "data");
  const dbPath = opts.dbPath ?? path.join(dataDir, "orbitlog.db");
  const exportsDir = path.join(PROJECT_ROOT, "exports");

  const store = new OrbitStore(dbPath);
  ensureDemoSeeded(store);

  if (opts.autoScan !== false && dbPath !== ":memory:") {
    try {
      scanLocalSources(store);
    } catch (err) {
      console.warn("[OrbitLog] initial scan warning:", err);
    }
  }

  const app = express();
  app.use(express.json({ limit: "80mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      version: "0.1.0",
      dbPath: store.dbPath,
      localSessions: store.countSessions(false),
      demoSessions: store.countSessions(true),
    });
  });

  app.get("/api/stats", (req, res) => {
    const mode = req.query.mode === "demo" ? "demo" : "local";
    const startDate =
      typeof req.query.startDate === "string" ? req.query.startDate : undefined;
    const endDate =
      typeof req.query.endDate === "string" ? req.query.endDate : undefined;
    const stats = computeStatsOverview(store, { mode, startDate, endDate });
    res.json(stats);
  });

  app.get("/api/sessions", (req, res) => {
    const mode = req.query.mode === "demo";
    const provider =
      typeof req.query.provider === "string"
        ? (req.query.provider as ProviderId | "all")
        : "all";
    const model =
      typeof req.query.model === "string" && req.query.model
        ? req.query.model
        : undefined;
    const project =
      typeof req.query.project === "string" && req.query.project
        ? req.query.project
        : undefined;
    const search =
      typeof req.query.search === "string" && req.query.search
        ? req.query.search
        : undefined;
    const sortBy =
      req.query.sortBy === "total_tokens" ||
      req.query.sortBy === "message_count" ||
      req.query.sortBy === "tool_call_count"
        ? req.query.sortBy
        : "ended_at";
    const limit = Number(req.query.limit ?? 50) || 50;
    const offset = Number(req.query.offset ?? 0) || 0;

    res.json(
      store.listSessions({
        isDemo: mode,
        provider,
        model,
        project,
        search,
        sortBy,
        limit,
        offset,
      })
    );
  });

  app.get("/api/sessions/:id", (req, res) => {
    const detail = store.getSessionDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    res.json(detail);
  });

  app.get("/api/search", (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const isDemo = req.query.mode === "demo";
    const provider =
      typeof req.query.provider === "string"
        ? (req.query.provider as ProviderId | "all")
        : "all";
    const limit = Number(req.query.limit ?? 30) || 30;
    const hits = store.searchMessages({ query: q, provider, isDemo, limit });
    res.json({ query: q, count: hits.length, hits });
  });

  app.post("/api/scan", (req, res) => {
    const force = Boolean(req.body?.force);
    const customPaths = req.body?.customPaths;
    const summary = scanLocalSources(store, { force, customPaths });
    res.json(summary);
  });

  app.post("/api/import/upload", (req, res) => {
    try {
      const fileName = String(req.body?.fileName ?? "conversations.json");
      const contentBase64 = String(req.body?.contentBase64 ?? "");
      if (!contentBase64) {
        res.status(400).json({ error: "Missing file contentBase64" });
        return;
      }
      const buffer = Buffer.from(contentBase64, "base64");
      const bundles = parseExportBuffer(buffer, fileName);
      for (const b of bundles) {
        store.upsertBundle(b);
      }
      res.json({
        ok: true,
        imported: bundles.length,
        providers: [...new Set(bundles.map((b) => b.session.provider))],
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post("/api/export", (req, res) => {
    try {
      const body = (req.body ?? {}) as ExportRequest & { mode?: "local" | "demo"; saveToDisk?: boolean };
      const isDemo = body.mode === "demo";
      let sessionIds = body.sessionIds;
      if (!sessionIds || sessionIds.length === 0) {
        const list = store.listSessions({
          isDemo,
          provider: body.provider ?? "all",
          limit: 200,
        });
        sessionIds = list.items.map((i) => i.id);
      }

      const details: SessionDetail[] = [];
      for (const id of sessionIds) {
        const d = store.getSessionDetail(id);
        if (d) details.push(d);
      }

      if (details.length === 0) {
        res.status(400).json({ error: "没有可导出的会话" });
        return;
      }

      const format = body.format || "html";
      let content = "";
      let ext = "html";
      let mime = "text/html; charset=utf-8";

      if (format === "html") {
        content = buildOfflineHtmlArchive(details, {
          title: body.title || "OrbitLog 离线归档",
          accentColor: body.theme || "#7c6af7",
          includeThinking: body.includeThinking !== false,
          includeToolCalls: body.includeToolCalls !== false,
        });
      } else if (format === "markdown") {
        ext = "md";
        mime = "text/markdown; charset=utf-8";
        content = buildMarkdownExport(details, {
          includeThinking: body.includeThinking !== false,
          includeToolCalls: body.includeToolCalls !== false,
        });
      } else {
        ext = "json";
        mime = "application/json; charset=utf-8";
        content = JSON.stringify(details, null, 2);
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const fileName = `orbitlog-export-${stamp}.${ext}`;
      let savedPath: string | null = null;

      if (body.saveToDisk) {
        fs.mkdirSync(exportsDir, { recursive: true });
        savedPath = path.join(exportsDir, fileName);
        fs.writeFileSync(savedPath, content, "utf8");
      }

      res.json({
        ok: true,
        fileName,
        mime,
        count: details.length,
        savedPath,
        content,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get("/api/mcp-config", (_req, res) => {
    const distMcp = path.join(PROJECT_ROOT, "dist", "server", "mcp.js");
    const srcMcp = path.join(PROJECT_ROOT, "server", "mcp.ts");
    const built = fs.existsSync(distMcp);
    res.json({
      dbPath: store.dbPath,
      config: {
        mcpServers: {
          orbitlog: built
            ? {
                command: "node",
                args: [distMcp, "--data-dir", path.dirname(store.dbPath)],
              }
            : {
                command: "npx",
                args: ["tsx", srcMcp, "--data-dir", path.dirname(store.dbPath)],
              },
        },
      },
    });
  });

  // Serve built web app in production
  const webDist = path.join(PROJECT_ROOT, "dist", "web");
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(webDist, "index.html"));
    });
  }

  return { app, store };
}

// Direct server launch
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const port = Number(process.env.PORT || 4789);
  const { app } = createApp();
  app.listen(port, "127.0.0.1", () => {
    console.log(`[OrbitLog] Local server running at http://127.0.0.1:${port}`);
  });
}
