import type {
  ExportRequest,
  ProviderId,
  ScanSummary,
  SearchHit,
  SessionAnnotation,
  SessionDetail,
  StatsOverview,
  UnifiedSession,
} from "../shared/types";

export type CurrencyMode = "CNY" | "USD";
export const USD_TO_CNY = 6.8;

export interface HealthResponse {
  ok: boolean;
  version: string;
  dbPath: string;
  dbSizeBytes: number;
  localSessions: number;
  demoSessions: number;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errText = await res.text();
    try {
      const parsed = JSON.parse(errText) as { error?: string };
      if (parsed.error) throw new Error(parsed.error);
    } catch (e) {
      if (e instanceof Error && e.message && !errText.startsWith("{")) {
        throw e;
      }
    }
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => reqJson<HealthResponse>("/api/health"),

  stats: (
    mode: "local" | "demo",
    opts: {
      provider?: ProviderId | "all";
      startDate?: string;
      endDate?: string;
    } = {}
  ) => {
    const sp = new URLSearchParams({ mode });
    if (opts.provider && opts.provider !== "all")
      sp.set("provider", opts.provider);
    if (opts.startDate) sp.set("startDate", opts.startDate);
    if (opts.endDate) sp.set("endDate", opts.endDate);
    return reqJson<StatsOverview>(`/api/stats?${sp.toString()}`);
  },

  tags: (mode: "local" | "demo") =>
    reqJson<{ tags: Array<{ tag: string; count: number }> }>(
      `/api/tags?mode=${mode}`
    ),

  sessions: (params: {
    mode: "local" | "demo";
    provider?: ProviderId | "all";
    model?: string;
    project?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    tag?: string;
    starred?: boolean;
    sortBy?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams({ mode: params.mode });
    if (params.provider && params.provider !== "all")
      sp.set("provider", params.provider);
    if (params.model) sp.set("model", params.model);
    if (params.project) sp.set("project", params.project);
    if (params.search) sp.set("search", params.search);
    if (params.startDate) sp.set("startDate", params.startDate);
    if (params.endDate) sp.set("endDate", params.endDate);
    if (params.tag) sp.set("tag", params.tag);
    if (params.starred) sp.set("starred", "1");
    if (params.sortBy) sp.set("sortBy", params.sortBy);
    if (params.limit) sp.set("limit", String(params.limit));
    if (params.offset) sp.set("offset", String(params.offset));
    return reqJson<{ total: number; items: UnifiedSession[] }>(
      `/api/sessions?${sp.toString()}`
    );
  },

  sessionDetail: (id: string) =>
    reqJson<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),

  updateAnnotation: (
    id: string,
    patch: { starred?: boolean; tags?: string[]; note?: string }
  ) =>
    reqJson<SessionAnnotation>(
      `/api/sessions/${encodeURIComponent(id)}/annotation`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    ),

  search: (q: string, mode: "local" | "demo", provider?: ProviderId | "all") => {
    const sp = new URLSearchParams({ q, mode });
    if (provider && provider !== "all") sp.set("provider", provider);
    return reqJson<{ query: string; count: number; hits: SearchHit[] }>(
      `/api/search?${sp.toString()}`
    );
  },

  scan: (force = false, customPaths?: Record<string, string[]>) =>
    reqJson<ScanSummary>("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force, customPaths }),
    }),

  uploadImport: (fileName: string, contentBase64: string) =>
    reqJson<{ ok: boolean; imported: number; providers: ProviderId[] }>(
      "/api/import/upload",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName, contentBase64 }),
      }
    ),

  exportArchive: (
    payload: ExportRequest & { mode: "local" | "demo"; saveToDisk?: boolean }
  ) =>
    reqJson<{
      ok: boolean;
      fileName: string;
      mime: string;
      count: number;
      savedPath: string | null;
      content: string;
    }>("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  mcpConfig: () =>
    reqJson<{ dbPath: string; config: Record<string, unknown> }>(
      "/api/mcp-config"
    ),
};

export function toLocalDateString(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function fmtTokensCn(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(2)} 亿 Token`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)} 万 Token`;
  return `${Math.round(n).toLocaleString()} Token`;
}

export function fmtRequestsCn(n: number): string {
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)} 万次请求`;
  return `${Math.round(n).toLocaleString()} 次请求`;
}

export function fmtCost(usd: number, currency: CurrencyMode = "CNY"): string {
  if (currency === "CNY") {
    const cny = usd * USD_TO_CNY;
    if (cny < 0.01 && cny > 0) return `¥${cny.toFixed(4)}`;
    return `¥${cny.toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (usd < 0.01 && usd > 0) return `$${usd.toFixed(4)}`;
  return `$${usd.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtDuration(ms: number): string {
  if (!ms || ms < 1000) return "<1s";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return `${hr}h ${remMin}m`;
}

export function fmtDateTime(ts: number): string {
  if (!ts) return "-";
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function triggerFileDownload(
  content: string,
  fileName: string,
  mime: string
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
