import type {
  ParsedSessionBundle,
  UnifiedArtifact,
  UnifiedMessage,
  UnifiedToolCall,
} from "../../shared/types.js";
import { classifyTool } from "../analytics/pricing.js";
import { buildBundle } from "./utils.js";

/**
 * Rich, completely fictional demo dataset so anyone cloning or opening OrbitLog
 * can preview Antigravity + multi-agent analytics, posters, and offline search immediately.
 */
export function generateDemoBundles(): ParsedSessionBundle[] {
  const now = Date.now();
  const day = 86_400_000;
  const hour = 3_600_000;
  const bundles: ParsedSessionBundle[] = [];

  const makeCall = (
    sid: string,
    mid: string,
    idx: number,
    name: string,
    argsPreview: string,
    ts: number,
    status: "ok" | "error" = "ok"
  ): UnifiedToolCall => {
    const { category, mcpServer } = classifyTool(name);
    return {
      id: `${mid}:tc:${idx}`,
      sessionId: sid,
      messageId: mid,
      name,
      category,
      mcpServer,
      argsPreview,
      status,
      timestamp: ts,
    };
  };

  // 1. Flagship Antigravity session (native) with subagent + artifacts + MCP calls
  {
    const extId = "demo-agy-arch-001";
    const sid = `antigravity:${extId}`;
    const t0 = now - 2 * day - 4 * hour;
    const msgs: UnifiedMessage[] = [
      {
        id: `${sid}:m:0`,
        sessionId: sid,
        seq: 0,
        role: "user",
        timestamp: t0,
        model: null,
        content:
          "帮我把网关服务的限流中间件从固定窗口重构为令牌桶，并补齐高并发压测与监控指标。",
        thinking: null,
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        status: "done",
        errorText: null,
        toolCalls: [],
      },
      {
        id: `${sid}:m:1`,
        sessionId: sid,
        seq: 1,
        role: "assistant",
        timestamp: t0 + 35_000,
        model: "gemini-4-neon-high",
        content:
          "已先检查了现有 `rateLimit.ts` 与 Redis Lua 脚本，建议把突发容量和令牌补充速率做成按路由可配。\n\n```ts\nexport interface TokenBucketConfig {\n  capacity: number;\n  refillPerSecond: number;\n  burstWindowMs: number;\n}\n```\n\n我同时派了一个研究子代理去核对上游连接池配置，接下来直接落地核心实现并跑并发单元测试。",
        thinking:
          "先通过 codegraph 定位所有挂载限流中间件的路由，再确认 Redis 原子 Lua 脚本的时钟精度，避免多实例时钟漂移。",
        inputTokens: 38_400,
        cacheReadTokens: 29_100,
        cacheWriteTokens: 0,
        outputTokens: 2_680,
        thinkingTokens: 940,
        status: "done",
        errorText: null,
        toolCalls: [
          makeCall(sid, `${sid}:m:1`, 0, "mcp_codegraph_search", '{"query":"rateLimitMiddleware"}', t0 + 6_000),
          makeCall(sid, `${sid}:m:1`, 1, "read_file", '{"Path":"src/middleware/rateLimit.ts"}', t0 + 11_000),
          makeCall(sid, `${sid}:m:1`, 2, "invoke_subagent", '{"TypeName":"research","Role":"Pool Auditor"}', t0 + 18_000),
          makeCall(sid, `${sid}:m:1`, 3, "edit_file", '{"Path":"src/middleware/rateLimit.ts"}', t0 + 26_000),
          makeCall(sid, `${sid}:m:1`, 4, "run_command", '{"CommandLine":"vitest run test/rateLimit.test.ts"}', t0 + 31_000),
        ],
      },
      {
        id: `${sid}:m:2`,
        sessionId: sid,
        seq: 2,
        role: "user",
        timestamp: t0 + 180_000,
        model: null,
        content: "压测结果怎么样？如果 Redis 偶发超时，降级策略怎么兜底？",
        thinking: null,
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        status: "done",
        errorText: null,
        toolCalls: [],
      },
      {
        id: `${sid}:m:3`,
        sessionId: sid,
        seq: 3,
        role: "assistant",
        timestamp: t0 + 245_000,
        model: "gemini-4-neon-xhigh",
        content:
          "500 并发压测 P99 延迟稳定在 **4.2ms**。针对 Redis 超时增加了双层兜底：\n1. 超时阈值设为 80ms，触发后自动切换至进程内 LRU 令牌桶（保守配额 40%）；\n2. 连续失败 5 次打开半开断路器，30 秒后探活恢复，并输出 Prometheus 指标 `gateway_ratelimit_fallback_total`。",
        thinking:
          "需要区分 fail-open 与本地保守限流，避免 Redis 抖动瞬间把下游数据库打挂。",
        inputTokens: 54_200,
        cacheReadTokens: 46_800,
        cacheWriteTokens: 0,
        outputTokens: 3_420,
        thinkingTokens: 1_210,
        status: "done",
        errorText: null,
        toolCalls: [
          makeCall(sid, `${sid}:m:3`, 0, "edit_file", '{"Path":"src/middleware/fallbackBucket.ts"}', t0 + 205_000),
          makeCall(sid, `${sid}:m:3`, 1, "mcp_redis_read", '{"key":"rl:stats"}', t0 + 220_000),
          makeCall(sid, `${sid}:m:3`, 2, "run_command", '{"CommandLine":"npm run bench:ratelimit"}', t0 + 236_000),
        ],
      },
    ];

    const artifacts: UnifiedArtifact[] = [
      {
        id: `${sid}:art:migration-plan.md`,
        sessionId: sid,
        name: "token-bucket-migration-plan.md",
        relativePath: "token-bucket-migration-plan.md",
        sizeBytes: 4280,
        updatedAt: t0 + 250_000,
        preview:
          "# 令牌桶限流迁移方案\n\n- 原子 Lua 脚本消除竞态\n- Redis 超时自动降级本地保守令牌桶\n- P99 压测延迟 4.2ms",
      },
    ];

    bundles.push(
      buildBundle({
        provider: "antigravity",
        externalId: extId,
        subSource: "native",
        title: "网关限流中间件重构为令牌桶与降级压测",
        project: "nebula-gateway",
        messages: msgs,
        artifacts,
        isDemo: true,
      })
    );

    // Child subagent session linked to the parent Antigravity session
    const childExtId = "demo-agy-sub-002";
    const childSid = `antigravity:${childExtId}`;
    bundles.push(
      buildBundle({
        provider: "antigravity",
        externalId: childExtId,
        subSource: "native",
        title: "子代理：Redis 连接池与超时参数审计",
        project: "nebula-gateway",
        parentSessionId: extId,
        nestingDepth: 1,
        agentName: "Pool Auditor",
        messages: [
          {
            id: `${childSid}:m:0`,
            sessionId: childSid,
            seq: 0,
            role: "user",
            timestamp: t0 + 19_000,
            model: null,
            content: "检查所有 Redis 客户端连接池配置与默认 socketTimeout 设置。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${childSid}:m:1`,
            sessionId: childSid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 29_000,
            model: "gemini-4-hydrogen-medium",
            content: "已核对 3 处 Redis 初始化位置，建议把 `commandTimeout` 显式收紧到 80ms。",
            thinking: "快速检索 ioredis 构造参数。",
            inputTokens: 16_200,
            cacheReadTokens: 11_400,
            cacheWriteTokens: 0,
            outputTokens: 980,
            thinkingTokens: 210,
            status: "done",
            errorText: null,
            toolCalls: [
              makeCall(childSid, `${childSid}:m:1`, 0, "read_file", '{"Path":"src/infra/redis.ts"}', t0 + 23_000),
            ],
          },
        ],
        isDemo: true,
      })
    );
  }

  // 2. Antigravity via T3 ACP channel
  {
    const extId = "demo-agy-t3-003";
    const sid = `antigravity:${extId}`;
    const t0 = now - 1 * day - 2 * hour;
    bundles.push(
      buildBundle({
        provider: "antigravity",
        externalId: extId,
        subSource: "t3_acp",
        title: "SQLite FTS5 中文全文检索与增量索引设计",
        project: "orbitlog-studio",
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content: "设计一套支持中英文混合检索的本地 SQLite FTS5 方案，要求 10 万条消息内毫秒响应。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 48_000,
            model: "gemini-4-neon-high",
            content:
              "采用 `FTS5 unicode61` + 中文短语 `LIKE` 兜底策略，同时维护 `scan_files(source_path, mtime_ms, size_bytes)` 增量水印表，二次刷新跳过未改动文件，耗时可控制在 40ms 以内。",
            thinking: "unicode61 对连续中文不分词，结合 LIKE fallback 可兼顾英文 bm25 排序与中文子串精确命中。",
            inputTokens: 42_900,
            cacheReadTokens: 35_100,
            cacheWriteTokens: 0,
            outputTokens: 3_150,
            thinkingTokens: 860,
            status: "done",
            errorText: null,
            toolCalls: [
              makeCall(sid, `${sid}:m:1`, 0, "search_web", '{"query":"sqlite fts5 cjk bm25"}', t0 + 12_000),
              makeCall(sid, `${sid}:m:1`, 1, "write_file", '{"Path":"server/db/store.ts"}', t0 + 28_000),
              makeCall(sid, `${sid}:m:1`, 2, "mcp_obsidian-vault_obsidian_simple_search", '{"query":"SQLite 调优"}', t0 + 35_000),
              makeCall(sid, `${sid}:m:1`, 3, "run_command", '{"CommandLine":"vitest run"}', t0 + 44_000),
            ],
          },
        ],
        artifacts: [
          {
            id: `${sid}:art:fts5-benchmark.md`,
            sessionId: sid,
            name: "fts5-benchmark.md",
            relativePath: "fts5-benchmark.md",
            sizeBytes: 1940,
            updatedAt: t0 + 50_000,
            preview: "# FTS5 性能基准\n\n10 万条消息导入耗时 1.8s，查询 P95 < 12ms。",
          },
        ],
        isDemo: true,
      })
    );
  }

  // 3. Claude Code session
  {
    const extId = "demo-cc-004";
    const sid = `claude_code:${extId}`;
    const t0 = now - 3 * day - 1 * hour;
    bundles.push(
      buildBundle({
        provider: "claude_code",
        externalId: extId,
        subSource: "local_jsonl",
        title: "修复 React 19 虚拟列表滚动抖动与内存泄漏",
        project: "orbitlog-studio",
        gitBranch: "fix/virtual-list",
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content: "长对话渲染 3000 条消息时滚动掉帧，帮我排查 ResizeObserver 和状态订阅。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 62_000,
            model: "claude-sonnet-4-6",
            content:
              "找到两处根因：\n1. 每条消息组件内重复创建了独立的 `ResizeObserver`，合并为单一共享实例后 FPS 从 24 提升到 60；\n2. 展开代码块时未锁定锚点高度，改为使用 `requestAnimationFrame` 批量测量。",
            thinking: "检查 MessageRow 组件的 useEffect 清理函数以及高度缓存 Map。",
            inputTokens: 61_500,
            cacheReadTokens: 48_200,
            cacheWriteTokens: 4_800,
            outputTokens: 4_120,
            thinkingTokens: 1_450,
            status: "done",
            errorText: null,
            toolCalls: [
              makeCall(sid, `${sid}:m:1`, 0, "Read", '{"file_path":"web/components/MessageList.tsx"}', t0 + 14_000),
              makeCall(sid, `${sid}:m:1`, 1, "Edit", '{"file_path":"web/components/MessageList.tsx"}', t0 + 34_000),
              makeCall(sid, `${sid}:m:1`, 2, "Bash", '{"command":"npm run test"}', t0 + 52_000),
            ],
          },
        ],
        isDemo: true,
      })
    );
  }

  // 4. Codex session
  {
    const extId = "demo-codex-005";
    const sid = `codex:${extId}`;
    const t0 = now - 5 * day - 5 * hour;
    bundles.push(
      buildBundle({
        provider: "codex",
        externalId: extId,
        subSource: "local_jsonl",
        title: "编写 GitHub Actions 跨平台 Release 自动构建流水线",
        project: "nebula-gateway",
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content: "配置一套推送 v* 标签自动测试并打包 Windows / macOS / Linux 产物的 GitHub Actions workflow。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 54_000,
            model: "gpt-5.3-codex",
            content:
              "已新增 `.github/workflows/release.yml`，包含 matrix 构建、SHA256 校验和生成以及 Draft Release 自动上传。",
            thinking: null,
            inputTokens: 34_800,
            cacheReadTokens: 21_000,
            cacheWriteTokens: 0,
            outputTokens: 2_390,
            thinkingTokens: 780,
            status: "done",
            errorText: null,
            toolCalls: [
              makeCall(sid, `${sid}:m:1`, 0, "apply_patch", '{"file":".github/workflows/release.yml"}', t0 + 25_000),
              makeCall(sid, `${sid}:m:1`, 1, "exec", '{"cmd":"actionlint"}', t0 + 43_000),
            ],
          },
        ],
        isDemo: true,
      })
    );
  }

  // 5. ChatGPT Web Export session
  {
    const extId = "demo-gpt-006";
    const sid = `chatgpt:${extId}`;
    const t0 = now - 8 * day;
    bundles.push(
      buildBundle({
        provider: "chatgpt",
        externalId: extId,
        subSource: "export_zip",
        title: "设计独立开源产品的首周发布与冷启动清单",
        project: null,
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content: "我做了一个本地开源的 AI 对话与反重力统计工具，首周在 GitHub 怎么冷启动最有效？",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 18_000,
            model: "gpt-4o",
            content:
              "抓住三个转化杠杆：\n1. README 首屏放一张高颜值主界面图 + 一张年度 AI 报告海报；\n2. 内置「演示模式」，访客不需要配置本地路径就能点进去体验；\n3. 发帖标题突出真实痛点（比如「我把反重力、Claude Code 和 Codex 的对话统一做成了一个离线归档 + 统计看板」）。",
            thinking: null,
            inputTokens: 2_800,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 1_120,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
        ],
        isDemo: true,
      })
    );
  }

  // 6. Cursor Composer session (with GFM table & tool calls)
  {
    const extId = "demo-cursor-007";
    const sid = `cursor:${extId}`;
    const t0 = now - 1 * day - 6 * hour;
    bundles.push(
      buildBundle({
        provider: "cursor",
        externalId: extId,
        subSource: "composer_kv",
        title: "Cursor Composer：为多租户报表接口增加只读缓存与对比表",
        project: "nebula-gateway",
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content:
              "帮我对比一下报表接口用 Redis 缓存与本地 LRU 缓存的权衡，并把查询入口改成可配置的缓存策略。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 42_000,
            model: "claude-sonnet-4-6",
            content:
              "已更新 `src/cache/reportCache.ts`，以下为两种策略的核心对比：\n\n| 维度 | 进程内 LRU | Redis 集群缓存 |\n| --- | --- | --- |\n| P99 延迟 | < 0.3ms | 1.5 ~ 3.2ms |\n| 多实例一致性 | 需依赖短 TTL (30s) | 强一致，支持主动失效 |\n| 内存开销 | 每实例 64MB 上限 | 集中管理，易监控 |\n\n- [x] 新增 `ReportCacheStrategy` 配置开关\n- [x] 补齐缓存穿透防击穿 singleflight 逻辑\n- [ ] 压测环境灰度观察 24 小时",
            thinking:
              "报表接口读多写少，采用本地 15s L1 + Redis 5m L2 二级缓存可以在延迟与一致性间取得最优平衡。",
            inputTokens: 28_400,
            cacheReadTokens: 18_200,
            cacheWriteTokens: 0,
            outputTokens: 1_960,
            thinkingTokens: 480,
            status: "done",
            errorText: null,
            toolCalls: [
              makeCall(sid, `${sid}:m:1`, 0, "read_file", '{"path":"src/cache/reportCache.ts"}', t0 + 10_000),
              makeCall(sid, `${sid}:m:1`, 1, "edit_file", '{"path":"src/cache/reportCache.ts"}', t0 + 28_000),
            ],
          },
        ],
        isDemo: true,
      })
    );
  }

  // 7. Claude Web Export session
  {
    const extId = "demo-claude-web-008";
    const sid = `claude_web:${extId}`;
    const t0 = now - 6 * day - 3 * hour;
    bundles.push(
      buildBundle({
        provider: "claude_web",
        externalId: extId,
        subSource: "export_json",
        title: "架构评审：本地优先 AI 记忆库的数据安全边界",
        project: null,
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: t0,
            model: null,
            content: "如果给本地 AI 归档工具开放只读 MCP Server，有哪些安全边界必须守住？",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: `${sid}:m:1`,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: t0 + 24_000,
            model: "claude-web",
            content:
              "建议重点守住四条底线：\n1. **严格只读工具集**：MCP 不暴露删除、写文件或任意 SQL 工具；\n2. **仅监听回环地址**：HTTP 服务默认绑定 `127.0.0.1`，不对外网暴露；\n3. **输出严格转义**：导出离线 HTML 时对标题、工具参数、正文做完整 HTML 实体转义防止 XSS；\n4. **单条响应截断**：`read_session` 对单条消息和总条数做安全上限，防止超长日志撑爆上下文窗口。",
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
        ],
        isDemo: true,
      })
    );
  }

  // Generate 28 historical sessions across the past 60 days for rich heatmap & trend charts
  const templates: Array<{
    provider: "antigravity" | "claude_code" | "codex" | "chatgpt" | "cursor";
    subSource: string;
    model: string;
    project: string | null;
    title: string;
    tools: string[];
    inTok: number;
    cacheTok: number;
    outTok: number;
  }> = [
    {
      provider: "antigravity",
      subSource: "t3_acp",
      model: "gemini-4-neon-high",
      project: "orbitlog-studio",
      title: "反重力：设计年度报告海报 Canvas 导出管线",
      tools: ["read_file", "edit_file", "run_command", "mcp_codegraph_explore"],
      inTok: 46_000,
      cacheTok: 36_000,
      outTok: 3_100,
    },
    {
      provider: "antigravity",
      subSource: "native",
      model: "gemini-4-carbon-high",
      project: "nebula-gateway",
      title: "反重力：排查 gRPC 长连接偶发 RST_STREAM",
      tools: ["mcp_mysql_explain_query", "read_file", "run_command", "search_web"],
      inTok: 31_200,
      cacheTok: 22_500,
      outTok: 2_450,
    },
    {
      provider: "antigravity",
      subSource: "t3_acp",
      model: "gemini-4-hydrogen-high",
      project: "prompt-lab",
      title: "反重力：批量评估 Prompt 回归集并生成对比报告",
      tools: ["invoke_subagent", "write_file", "run_command", "mcp_t3-code_delegate_task"],
      inTok: 58_400,
      cacheTok: 45_000,
      outTok: 4_200,
    },
    {
      provider: "claude_code",
      subSource: "local_jsonl",
      model: "claude-sonnet-4-6",
      project: "orbitlog-studio",
      title: "重构 MCP stdio Server 参数校验与分页游标",
      tools: ["Read", "Edit", "Bash", "Grep"],
      inTok: 39_000,
      cacheTok: 28_000,
      outTok: 2_900,
    },
    {
      provider: "codex",
      subSource: "local_jsonl",
      model: "gpt-5.3-codex",
      project: "data-pipeline",
      title: "优化 ClickHouse 物化视图冷热分层迁移脚本",
      tools: ["exec", "apply_patch"],
      inTok: 27_500,
      cacheTok: 15_000,
      outTok: 1_950,
    },
    {
      provider: "cursor",
      subSource: "composer_kv",
      model: "claude-sonnet-4-6",
      project: "orbitlog-studio",
      title: "Cursor：重构前端图表交互提示与键盘快捷键",
      tools: ["read_file", "edit_file"],
      inTok: 24_600,
      cacheTok: 14_800,
      outTok: 1_820,
    },
    {
      provider: "chatgpt",
      subSource: "export_zip",
      model: "gpt-4o",
      project: null,
      title: "梳理开源项目 MIT 与 GPL-3.0 许可证边界对比",
      tools: [],
      inTok: 3_400,
      cacheTok: 0,
      outTok: 1_300,
    },
  ];

  const dayOffsets = [
    1, 2, 3, 4, 6, 7, 9, 10, 12, 14, 15, 17, 19, 21, 22, 25, 27, 29, 31, 34, 37,
    40, 42, 46, 49, 53, 56, 59,
  ];
  const hourOffsets = [
    22, 23, 14, 10, 16, 21, 15, 11, 23, 9, 19, 20, 13, 22, 0, 17, 15, 21, 11,
    18, 22, 14, 10, 23, 16, 19, 20, 15,
  ];

  dayOffsets.forEach((dOff, i) => {
    const tpl = templates[i % templates.length];
    const extId = `demo-hist-${String(i + 10).padStart(3, "0")}`;
    const sid = `${tpl.provider}:${extId}`;
    const baseDate = new Date(now - dOff * day);
    baseDate.setHours(hourOffsets[i % hourOffsets.length], (i * 13) % 60, 0, 0);
    const ts = baseDate.getTime();
    const scale = 0.75 + ((i * 17) % 65) / 100;
    const mid = `${sid}:m:1`;

    const toolCalls = tpl.tools.map((toolName, tIdx) =>
      makeCall(
        sid,
        mid,
        tIdx,
        toolName,
        `{"step":${tIdx + 1}}`,
        ts + (tIdx + 1) * 5_000,
        i % 9 === 0 && tIdx === 1 ? "error" : "ok"
      )
    );

    bundles.push(
      buildBundle({
        provider: tpl.provider,
        externalId: extId,
        subSource: tpl.subSource,
        title: `${tpl.title} #${i + 1}`,
        project: tpl.project,
        messages: [
          {
            id: `${sid}:m:0`,
            sessionId: sid,
            seq: 0,
            role: "user",
            timestamp: ts,
            model: null,
            content: `请协助处理：${tpl.title}，给出可执行方案并验证结果。`,
            thinking: null,
            inputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            thinkingTokens: 0,
            status: "done",
            errorText: null,
            toolCalls: [],
          },
          {
            id: mid,
            sessionId: sid,
            seq: 1,
            role: "assistant",
            timestamp: ts + 45_000 + (i % 5) * 15_000,
            model: tpl.model,
            content: `已完成「${tpl.title}」的定位、实现与验证，相关改动已通过自动化检查，关键指标达到预期。`,
            thinking:
              tpl.provider === "antigravity" || tpl.provider === "claude_code"
                ? `先检索上下文依赖，再小步修改并验证边界条件（批次 #${i + 1}）。`
                : null,
            inputTokens: Math.round(tpl.inTok * scale),
            cacheReadTokens: Math.round(tpl.cacheTok * scale),
            cacheWriteTokens: 0,
            outputTokens: Math.round(tpl.outTok * scale),
            thinkingTokens: Math.round(tpl.outTok * 0.25 * scale),
            status: "done",
            errorText: null,
            toolCalls,
          },
        ],
        isDemo: true,
      })
    );
  });

  return bundles;
}
