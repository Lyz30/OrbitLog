import type {
  ExportRequest,
  ProviderId,
  ScanSummary,
  SearchHit,
  SessionDetail,
  StatsOverview,
  UnifiedSession,
} from "../shared/types";

export interface HealthResponse {
  ok: boolean;
  version: string;
  dbPath: string;
  localSessions: number;
  demoSessions: number;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => reqJson<HealthResponse>("/api/health"),

  stats: (mode: "local" | "demo", startDate?: string, endDate?: string) => {
    const sp = new URLSearchParams({ mode });
    if (startDate) sp.set("startDate", startDate);
    if (endDate) sp.set("endDate", endDate);
    return reqJson<StatsOverview>(`/api/stats?${sp.toString()}`);
  },

  sessions: (params: {
    mode: "local" | "demo";
    provider?: ProviderId | "all";
    search?: string;
    sortBy?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams({ mode: params.mode });
    if (params.provider && params.provider !== "all")
      sp.set("provider", params.provider);
    if (params.search) sp.set("search", params.search);
    if (params.sortBy) sp.set("sortBy", params.sortBy);
    if (params.limit) sp.set("limit", String(params.limit));
    if (params.offset) sp.set("offset", String(params.offset));
    return reqJson<{ total: number; items: UnifiedSession[] }>(
      `/api/sessions?${sp.toString()}`
    );
  },

  sessionDetail: (id: string) =>
    reqJson<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),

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

export function fmtTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function fmtCost(usd: number): string {
  if (usd < 0.01 && usd > 0) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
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
