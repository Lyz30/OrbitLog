# OrbitLog

**把你的 AI 对话与反重力（Antigravity）轨迹留在本地。**  
**Local-first AI Chat & Agent Archive, Analytics (with First-Class Antigravity Stats) & MCP Memory Hub.**

[![License: MIT](https://img.shields.io/badge/License-MIT-7c6af7?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-10b981?style=flat-square)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Fullstack-3b82f6?style=flat-square)](tsconfig.json)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio%20Server-f59e0b?style=flat-square)](server/mcp.ts)

---

## 为什么做 OrbitLog？

我们的开发排障方案、深度思考过程、长对话和算力消耗散落在 **Antigravity（反重力）**、**T3 Code**、**Claude Code**、**OpenAI Codex**、**ChatGPT**、**Claude Web** 等多个工具里：
- 想找「上个月是怎么修的某个 Bug」，根本不知道当时问了哪个 AI；
- 想知道自己在 **Antigravity（反重力）** 上烧了多少 Token、缓存命中率多高、调了哪些 MCP Server、派了多少子代理，缺少统一的本地统计面板；
- 换设备或清缓存后，宝贵的对话和方案产物（Artifacts）直接流失。

**OrbitLog** 是一款 100% 本地运行、零云端上传的开源归档与统计工具：自动扫描本机 Agent 日志，建立 SQLite FTS5 毫秒级全文索引，提供**反重力专项统计面板**、**离线单文件 HTML/Markdown 归档**、**高清 PNG 年度报告海报**，并内置 **本地只读 MCP Server** 让你的下一个 AI 直接检索过去的全部记忆。

---

## 核心特性

| 场景 | OrbitLog 的实现 |
| --- | --- |
| **反重力（Antigravity）专项统计** | 一等公民支持：自动聚合 `~/.gemini/antigravity` 原生目录与 T3 Code `antigravity-acp` 通道，统计模型占比、缓存命中率、工具行动分类、**MCP Server 调用排行**、**子代理（Subagent）协作深度**、深度思考占比与 **Artifacts 产物** |
| **多平台统一收纳** | 自动增量扫描 **Antigravity**、**Claude Code**（`~/.claude/projects/`）、**OpenAI Codex**（`~/.codex/sessions/`），并支持拖拽导入 **ChatGPT / Claude Web 官方导出 ZIP/JSON** |
| **毫秒级全文检索与精读** | 基于本地 SQLite + FTS5（含中文短语兜底），支持按平台/模型/项目/Token 排序，折叠展开 Thinking 思考链、Tool Calls 卡片与关联 Artifacts |
| **独立离线 HTML / Obsidian MD 导出** | 导出零外链 CDN 的单文件离线 HTML（带侧栏搜索、明暗主题、代码高亮、折叠思考链），以及带 YAML Frontmatter 的 Markdown |
| **高清年度 / 阶段报告海报** | 切换「反重力专项」或「全平台汇总」视角 + 4 套视觉皮肤，纯本地 Canvas 一键导出 1080×1480 高清 PNG 晒图 |
| **内置只读 MCP Server** | 暴露 `orbit_status`、`search_memory`、`list_sessions`、`read_session`、`get_analytics`，一键复制配置接入 Antigravity / T3 Code / Claude / Cursor |
| **零门槛演示模式 & 8 种主题色** | 内置虚构跨平台 Demo 数据，无需配置即可预览全部看板与海报；8 种可记忆主题色 + 深浅色模式 |

---

## 快速开始

### 环境要求
- Node.js `>= 20`（推荐 Node 22）

### 安装与启动

```bash
git clone https://github.com/Lyz30/OrbitLog.git
cd OrbitLog
npm install
npm run dev
```

打开浏览器访问 `http://localhost:5173`（或生产构建 `npm run build && npm start` 访问 `http://127.0.0.1:4789`）：
- 点击右上角 **「扫描本机」** 即可自动增量导入本机的 Antigravity / Claude Code / Codex 会话；
- 点击 **「演示体验」** 可随时浏览内置的虚构演示数据。

---

## CLI 命令

```bash
# 增量扫描本机 Antigravity / Claude Code / Codex 日志
npm run cli -- scan

# 在终端打印跨平台 + Antigravity（反重力）专项统计摘要
npm run cli -- stats

# 使用演示数据预览统计
npm run cli -- stats --demo

# 一键导出离线 HTML 或 Markdown 归档
npm run cli -- export --out ./exports/archive.html
npm run cli -- export --md --out ./exports/archive.md
```

---

## 接入 MCP（让 AI 检索你的历史记忆）

先执行一次构建（`npm run build`），然后在支持 `mcpServers` 的客户端（Antigravity、T3 Code、Claude Desktop、Cursor 等）中加入：

```json
{
  "mcpServers": {
    "orbitlog": {
      "command": "node",
      "args": [
        "/absolute/path/to/OrbitLog/dist/server/mcp.js",
        "--data-dir",
        "/absolute/path/to/OrbitLog/data"
      ]
    }
  }
}
```

也可以在 Web 界面的 **「数据与 MCP」** 页面一键复制适配你当前路径的完整 JSON。

提供的 MCP 工具：
- `orbit_status`：查看本地索引状态，支持 `refresh: true` 触发增量扫描
- `search_memory`：跨平台全文检索历史排障记录与方案
- `list_sessions`：按平台、模型、项目或关键词浏览会话
- `read_session`：读取单条会话的对话、工具调用与关联 Artifacts
- `get_analytics`：获取全平台汇总或 `scope: "antigravity"` 反重力专项统计

---

## 支持的数据源与路径

| 平台 | 数据来源 | 统计精度 |
| --- | --- | --- |
| **Antigravity (反重力)** | `~/.gemini/antigravity` + `~/.t3/userdata/providers/antigravity/*/antigravity-acp`（含 `conversation_summaries.db`、`transcript.jsonl` 与 Artifacts） | 精确 Token、缓存命中、模型、Tool Calls、MCP、子代理层级 |
| **Claude Code** | `~/.claude/projects/**/*.jsonl`（自动按 `message.id` 合并流式分块防止重复计费） | 精确 Token、Cache Read/Write、Thinking、Tool Use、分支 |
| **OpenAI Codex** | `~/.codex/sessions/**/*.jsonl` | 精确 Token、推理 Token、任务耗时、Tool Calls |
| **ChatGPT / Claude Web** | 界面拖拽上传官方导出的 `.zip` 或 `conversations.json` | 完整对话树还原 + 本地透明 Token 估算 |

---

## 技术栈与目录结构

全栈 **TypeScript**：`React 19` + `Tailwind CSS v4` + `Vite` + `Express` + `SQLite (better-sqlite3 + FTS5)` + `@modelcontextprotocol/sdk`。

```text
OrbitLog/
├── shared/types.ts             # 前后端共享统一数据模型
├── server/
│   ├── db/store.ts             # SQLite + FTS5 存储与增量水印
│   ├── providers/              # 多平台 Adapter（antigravity / claudeCode / codex / chatgptExport / demo）
│   ├── analytics/              # 模型计费估算表 & 跨平台/反重力专项统计引擎
│   ├── export/                 # 自包含离线 HTML & Markdown 导出器
│   ├── mcp.ts                  # 标准 stdio MCP Server
│   ├── index.ts                # 本地回环 HTTP API (127.0.0.1)
│   └── cli.ts                  # CLI 工具
├── web/                        # React 桌面看板、反重力统计中心、会话精读与海报工坊
└── tests/                      # Vitest 单元测试
```

---

## 隐私与安全承诺

- **100% 本地优先**：所有解析、索引、统计、海报生成和 MCP 查询都在你的电脑本地完成，HTTP 服务默认仅监听 `127.0.0.1`，不向任何远端服务器发送聊天记录。
- **按需扩展**：通过 `server/providers/` 的 Adapter 模式，新增任意 AI 工具只需实现一个独立解析器文件。

## License

[MIT](LICENSE)
