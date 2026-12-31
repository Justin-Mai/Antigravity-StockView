# Antigravity-StockView（股票盯盘）

[![CI](https://img.shields.io/badge/CI-typecheck%20%7C%20build%20%7C%20test-brightgreen)](#开发与测试)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Antigravity-StockView**（插件显示名：**股票盯盘**）is a native **Google Antigravity** plugin for real-time **A-share / ETF / Hong Kong / US stock / Crypto** monitoring — modeled after `Antigravity-ChatConnect`'s native MCP App plugin architecture and `dsh-stock-watch`'s 5-market data engine.

内置于 Antigravity 的 **五市场实时行情盯盘插件**，支持侧边栏与全局入口交互式面板、10 秒自动刷新与涨跌闪烁、多分组自选股、分时/K线交互图表、买卖目标价触发监控、三语界面切换（简体中文 / 繁體中文 / English）以及配套 CLI。

---

## 核心特性

- **原生 Antigravity 插件**：完整打包 `plugin.json` + MCP Server + **内嵌 MCP App 可视化盯盘面板** + Skill + Rules + 本地股票池（全 A 股 5549 只、ETF 1650 只、港股 2791 只）。
- **五市场实时行情与搜索**：
  - **A 股 / ETF / 港股**：腾讯财经双域名容错（`proxy.finance.qq.com` / `web.ifzq.gtimg.cn`）+ 本地全量池 + 腾讯 smartbox 搜索。
  - **美股（`usAAPL`、`usNVDA`）**：腾讯 smartbox 搜索 + 东方财富快照 / 当日分时 / 前复权日周月 K 线。
  - **加密货币（`cr:BTC-USDT`）**：OKX 现货公开 REST API（无需 API Key），支持常见币种中文名与全量 USDT 交易对搜索、24h 分时与日周月 K 线。
- **交互式盯盘看板**：
  - 实时涨跌家数胶囊、10 秒自动刷新倒计时、价格变动背景红/绿闪烁（文字层保持 100% 不透明）。
  - 多分组 tab 切换与增删改名、分时迷你折线（Sparkline）、买卖目标价触发标记（`触发买入` / `触发卖出` / `等待`）。
  - 详情页内置 **零 CDN 依赖的交互式 SVG 图表**：分时图（红涨绿跌价格线 + 黄色 VWAP 均价线 + 昨收虚线 + 十字光标）与 K 线图（日/周/月前复权蜡烛图 + 成交量柱 + `MA5/10/20/60` 开关 + `+`/`−`/`重置` 缩放）。
  - 详情页支持点击内联编辑买入/卖出目标价并即时持久化到 `${PLUGIN_DATA}/settings.json`（首次启动自动尝试从 `~/.stocking/settings.json` 迁移）。
  - 支持一键向当前对话发起 **📈 投资研究报告**、**📊 行情分析**、**📅 每日复盘**、**🚀 涨停分析**。
  - 暗色 / 浅色 / 跟随宿主主题切换，简体中文 / 繁體中文 / English 三语切换。

## 安装到 Antigravity

```bash
git clone https://github.com/Justin-Mai/Antigravity-StockView.git
cd Antigravity-StockView
npm install
npm run build
npm run install-plugin
```

插件将被安装到 `~/.gemini/config/plugins/antigravity-stockview`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\antigravity-stockview`）。

## MCP 工具列表

| 工具 | 说明 |
| --- | --- |
| `stock_open_dashboard` | 打开 **股票盯盘** 交互式看板（支持侧边栏与全局入口） |
| `stock_get_quotes` | 获取指定分组或任意代码列表的实时行情与目标价触发状态 |
| `stock_search` | 搜索 A 股 / ETF / 港股 / 美股 / 加密货币 |
| `stock_get_minute` | 获取当日分时数据（加密货币为近 24 小时 5m 序列） |
| `stock_get_kline` | 获取前复权日 K / 周 K / 月 K 数据 |
| `stock_watchlist_get` | 查看所有自选股分组与目标价配置 |
| `stock_watchlist_add` | 添加自选股（支持可选分组与买卖目标价） |
| `stock_watchlist_remove` | 从自选股移除指定标的 |
| `stock_set_target_price` | 设置或清除买入 / 卖出目标提醒价 |
| `stock_group_manage` | 创建、重命名或删除自选股分组 |

## CLI 用法

```bash
node dist/cli.cjs watchlist
node dist/cli.cjs quotes --group 0
node dist/cli.cjs quotes --codes sh600519,hk01810,usAAPL,cr:BTC-USDT
node dist/cli.cjs search 茅台
node dist/cli.cjs minute sh000001
node dist/cli.cjs kline usAAPL --period day
node dist/cli.cjs add sh600519 --name 贵州茅台 --buy 1400 --sell 1800
node dist/cli.cjs target sh600519 --buy 1450 --sell clear
node dist/cli.cjs remove sh600519
```

## 开发与测试

```bash
npm run typecheck   # TypeScript 严格类型检查
npm run build       # 构建 dist/mcp-server.cjs、dist/cli.cjs、dist/ui/app.html
npm test            # 运行 Vitest 单元与 stdio MCP E2E 测试
npm run install-plugin
```

## License

[MIT](LICENSE)
