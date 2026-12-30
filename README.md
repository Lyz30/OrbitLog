![OrbitLog Banner](docs/banner.svg)

# OrbitLog

**把你的 AI 对话与反重力（Antigravity）轨迹留在本地。**  
**Local-first AI Chat & Agent Archive, Analytics (with First-Class Antigravity Stats) & MCP Memory Hub.**

[![Version](https://img.shields.io/badge/version-v0.4.0-7c6af7?style=flat-square)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-3b82f6?style=flat-square)](package.json)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio%20Server-f59e0b?style=flat-square)](server/mcp.ts)

---

## 为什么做 OrbitLog？

我们的排障方案、深度思考过程、长对话与 Token 消耗散落在 **Antigravity（反重力）**、**T3 Code**、**Claude Code**、**OpenAI Codex**、**Cursor**、**ChatGPT** 与 **Claude Web** 里：
- 想找「上个月是怎么修的某个 Bug」，根本不记得当时问了哪个工具；
- 想知道自己在 **Antigravity（反重力）** 上烧了多少 Token、Prompt Cache 省下多少钱、调了哪些 MCP Server、派了多少子代理，缺少统一的本地统计中心；
- 换设备或清缓存后，宝贵的对话与方案产物（Artifacts）直接流失。

**OrbitLog** 100% 本地运行、零云端上传：自动增量扫描本机主流 Agent 日志，建立 SQLite FTS5 毫秒级全文索引，提供**反重力专项统计中心**、**富文本 Markdown 精读**、**单文件离线 HTML/Markdown 归档**、**高清 PNG 年度报告海报**、**无地址栏独立桌面窗口启动**，并内置 **本地只读 MCP Server**。

---

## v0.4.0 新增亮点

- **CC Switch 全年历史账本只读同步**：自动发现本机 `~/.cc-switch/cc-switch.db`（兼容 SQLite WAL 实时写入与 `input_token_semantics` 语义归一化），按 `session_id` 与实时日志文件精确去重，完整补齐被清理的历史 Token、请求数与费用。
- **全平台统一用量看板 + 53 周年度热力图**：所有平台（Claude Code、OpenAI Codex / GPT、Antigravity、Cursor、Gemini、ChatGPT、Claude Web）平级并列在顶部平台切换栏，一屏查看总成本、总请求数、真实消耗 Tokens、缓存命中率、53 周年度热力图及 Agent 工具 / MCP 排行。
- **`¥ CNY / $ USD` 一键切换**：顶栏与海报支持人民币/美元实时切换；海报支持按「全部平台」或任意单一平台生成高清长图。

---

## v0.3.0 亮点

- **`Ctrl+K / ⌘K` 全局命令面板 & 搜索定位直达**：任意页面一键唤起全局记忆检索，选择命中片段直接定位到对应会话的**原消息并高亮关键词**。
- **收藏星标、自定义标签与个人备注**：在独立 SQLite 表中持久保存收藏、标签与复盘备注（重新全量扫描不丢失），支持按星标/标签筛选、仅导出星标会话及 MCP 过滤。
- **交互式可视化与点击钻取**：趋势折线支持 **Token / 费用 / 会话**三指标切换与实时悬停明细；点击看板中的平台、模型或项目条形图一键钻取对应会话。
- **Markdown 精读增强与离线 HTML 安全加固**：新增 **GFM 表格、任务清单、超长代码块自动折叠**；离线 HTML 归档完整修复 XSS 转义、代码块换行并支持代码块一键复制。
- **数据准确性与稳定性修复**：修复 Cursor `tool_calls` 外键一致性、Claude Code `sessionId` 对齐、Codex / Web 估算模型榜单 Token 归因、中文短语会话检索，以及桌面启动器端口复用防冲突；海报支持**一键复制图片到剪贴板**。

---

## v0.2.0 亮点

- **Cursor 本地解析器**：只读扫描本机 Cursor `state.vscdb`（兼容新版 `cursorDiskKV` 与旧版 `ItemTable`），补齐四大主力 Coding Agent 大一统。
- **Prompt Cache 省钱统计**：精确规范各平台 `input_tokens` 与 `cache_read_tokens` 语义，透明计算缓存命中率与 **Prompt Cache 累计节省金额**（同步展示在看板、反重力中心与年报海报）。
- **富文本 Markdown 精读**：支持代码块语言头部 + **一键复制代码**、单条回复一键复制、标题/引用/列表排版与 Thinking/Tool Calls 折叠。
- **时间范围快速切换**：顶栏一键切换「全部 / 7天 / 30天 / 90天」统计窗口。
- **独立桌面窗口模式**：新增 `npm run desktop` 与 Windows 双击脚本 `Start-OrbitLog.bat`，调用系统 Edge/Chrome `--app` 模式呈现无地址栏原生窗口，零 Electron 臃肿包体。

---

## 核心特性

| 场景 | OrbitLog 的实现 |
| --- | --- |
| **反重力（Antigravity）专项统计** | 自动聚合 `~/.gemini/antigravity` 原生目录与 T3 Code `antigravity-acp` 通道，统计模型占比、缓存命中率与省钱金额、工具行动分类、**MCP Server 调用排行**、**子代理（Subagent）协作深度**、深度思考与 **Artifacts 产物** |
| **四大本机 Agent + Web 导出全覆盖** | 自动增量扫描 **Antigravity**、**Claude Code**、**OpenAI Codex**、**Cursor**，并支持拖拽导入 **ChatGPT / Claude Web 官方导出 ZIP/JSON** |
| **毫秒级全文检索与代码精读** | 本地 SQLite + FTS5（含中文短语兜底），支持代码块一键复制、折叠 Thinking 思考链、Tool Calls 卡片与关联 Artifacts |
| **独立离线 HTML / Obsidian MD 导出** | 导出零外链 CDN 的单文件离线 HTML（带侧栏搜索、明暗主题、折叠思考链），以及带 YAML Frontmatter 的 Markdown |
| **高清年度 / 阶段报告海报** | 切换「反重力专项」或「全平台汇总」视角 + 4 套皮肤，纯本地 Canvas 一键保存 1080×1480 高清 PNG |
| **内置只读 MCP Server** | 暴露 `orbit_status`、`search_memory`、`list_sessions`、`read_session`、`get_analytics`，一键复制配置接入任意 MCP 客户端 |
| **零门槛演示模式 & 8 种主题色** | 内置虚构跨平台 Demo 数据，打开即可体验全部看板与海报；8 种可记忆主题色 + 深浅色模式 |

---

## 快速开始

### 环境要求
- Node.js `>= 20`（推荐 Node 22）

### 安装与运行

```bash
git clone https://github.com/Lyz30/OrbitLog.git
cd OrbitLog
npm install
npm run build

# 方式 A：以独立桌面应用窗口启动（推荐，Windows 也可直接双击 Start-OrbitLog.bat）
npm run desktop

# 方式 B：启动本地 Web 服务 (http://127.0.0.1:4789)
npm start

# 方式 C：开发热重载模式 (http://localhost:5173)
npm run dev
```

---

## CLI 命令

```bash
# 增量扫描本机 Antigravity / Claude Code / Codex / Cursor 日志
npm run cli -- scan

# 打印跨平台 + Antigravity（反重力）专项统计摘要（含 Cache 节省金额）
npm run cli -- stats

# 使用演示数据预览统计
npm run cli -- stats --demo

# 在本地归档中全文检索关键词
npm run cli -- search 令牌桶
npm run cli -- search 令牌桶 --demo

# 导出离线 HTML 或 Markdown 归档
npm run cli -- export --out ./exports/archive.html
npm run cli -- export --md --out ./exports/archive.md
```

---

## 接入 MCP（让 AI 检索你的历史记忆）

执行 `npm run build` 后，在支持 `mcpServers` 的客户端（Antigravity、T3 Code、Claude Desktop、Cursor 等）中加入：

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

也可在界面的 **「数据与 MCP」** 页面一键复制已填好本机绝对路径的配置 JSON。

---

## 支持的数据源

| 平台 | 数据来源 | 统计精度 |
| --- | --- | --- |
| **Antigravity (反重力)** | `~/.gemini/antigravity` + `~/.t3/userdata/providers/antigravity/*/antigravity-acp` | 精确 Token、Cache 命中与省钱、模型、Tool Calls、MCP、子代理层级、Artifacts |
| **Claude Code** | `~/.claude/projects/**/*.jsonl`（按 `message.id` 自动合并流式分块） | 精确 Token、Cache Read/Write、Thinking、Tool Use、分支 |
| **OpenAI Codex** | `~/.codex/sessions/**/*.jsonl` | 精确 Token、推理 Token、任务耗时、Tool Calls |
| **Cursor** | `Cursor/User/{globalStorage,workspaceStorage}/state.vscdb`（只读） | Composer / Chat 完整对话、模型、Token、Tool 调用、工作区 |
| **ChatGPT / Claude Web** | 界面拖拽上传官方导出的 `.zip` 或 `conversations.json` | 完整对话树还原 + 本地透明 Token 估算 |

---

## 隐私与安全

- **100% 本地优先**：所有解析、SQLite 索引、统计、海报 Canvas 渲染与 MCP 查询均在本地完成，HTTP 服务默认仅监听 `127.0.0.1`，不向任何远端服务器发送聊天记录。

## License

[MIT](LICENSE)
