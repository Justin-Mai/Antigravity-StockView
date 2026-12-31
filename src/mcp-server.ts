// MUST run before any imports so no library can corrupt MCP JSON-RPC stdout.
console.log = (...args: unknown[]) => console.error(...args);
console.info = (...args: unknown[]) => console.error(...args);

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import {
  fetchGroupQuotes,
  fetchKline,
  fetchMinute,
  fetchSingleQuote,
  searchStocks,
} from "./providers/market.js";
import { StateStore, normalizeCode } from "./store/state-store.js";
import type { DashboardState, GroupQuotesResponse, QuoteRow, UiLocale } from "./types.js";

const APP_URI = "ui://antigravity-stockview/dashboard.html";
const MIME_MCP_APP = "text/html;profile=mcp-app";

const ENTRYPOINT_TITLES: Record<UiLocale, { entrypoint: string; openToolTitle: string }> = {
  "zh-CN": {
    entrypoint: "股票盯盘",
    openToolTitle: "打开股票盯盘面板",
  },
  "zh-TW": {
    entrypoint: "股票盯盤",
    openToolTitle: "開啟股票盯盤面板",
  },
  en: {
    entrypoint: "StockView",
    openToolTitle: "Open StockView Dashboard",
  },
};

function buildDashboardMeta(locale: UiLocale): Record<string, unknown> {
  const label = ENTRYPOINT_TITLES[locale].entrypoint;
  return {
    ui: { resourceUri: APP_URI },
    "com.google.antigravity/ui": {
      entrypoints: [
        { type: "aux_pane", title: label },
        { type: "global", title: label },
      ],
    },
  };
}

function parseDataDirArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--data-dir" && argv[i + 1]) {
      return argv[i + 1];
    }
    if (argv[i].startsWith("--data-dir=")) {
      return argv[i].slice("--data-dir=".length);
    }
  }
  return (
    process.env.ANTIGRAVITY_STOCKVIEW_DATA_DIR ||
    path.join(os.homedir(), ".antigravity-stockview")
  );
}

function loadAppHtml(): string {
  const candidates = [
    process.env.ANTIGRAVITY_STOCKVIEW_APP_HTML,
    path.join(__dirname, "ui", "app.html"),
    path.join(__dirname, "..", "dist", "ui", "app.html"),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf-8");
    }
  }
  return "<!doctype html><html><body><p>Antigravity-StockView UI bundle not found. Run npm run build.</p></body></html>";
}

function formatPrice(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return "--";
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(2);
  if (n >= 0.01) return n.toFixed(4);
  return n.toFixed(6);
}

function formatPct(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return "--";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function formatTrigger(row: QuoteRow): string {
  if (row.trigger === "buy") return `[触发买入 ≤${formatPrice(row.buyPrice)}]`;
  if (row.trigger === "sell") return `[触发卖出 ≥${formatPrice(row.sellPrice)}]`;
  if (row.trigger === "wait") {
    const parts: string[] = [];
    if (row.buyPrice !== undefined) parts.push(`买${formatPrice(row.buyPrice)}`);
    if (row.sellPrice !== undefined) parts.push(`卖${formatPrice(row.sellPrice)}`);
    return `[等待 ${parts.join("/")}]`;
  }
  return "";
}

function formatQuotesText(resp: GroupQuotesResponse): string {
  const header = `分组「${resp.groupName}」(${resp.summary.live}/${resp.summary.total} 有效 · ${resp.summary.up}↑ ${resp.summary.down}↓ ${resp.summary.flat}平)`;
  if (resp.rows.length === 0) return `${header}\n(当前分组暂无自选股)`;
  const lines = resp.rows.map((r) => {
    const trig = formatTrigger(r);
    if (!r.live) return `- ${r.name} (${r.code}): 获取失败 ${trig}`.trim();
    return `- ${r.name} (${r.code}): ${formatPrice(r.price)}  ${formatPct(r.changePercent)}  高:${formatPrice(r.high)} 低:${formatPrice(r.low)} ${trig}`.trim();
  });
  return [header, ...lines].join("\n");
}

async function buildDashboardState(
  store: StateStore,
  groupIndex?: number,
  includeMinutes = true,
): Promise<DashboardState> {
  const groups = store.getGroups();
  const prefs = store.getPrefs();
  const targetGroup = groupIndex !== undefined ? groupIndex : prefs.activeGroupIndex;
  const quotes = await fetchGroupQuotes(groups, targetGroup, includeMinutes);
  return {
    dataDir: store.dataDir,
    prefs,
    groups,
    quotes,
  };
}

async function main(): Promise<void> {
  const dataDir = parseDataDirArg(process.argv.slice(2));
  const store = new StateStore(dataDir);

  const server = new McpServer({
    name: "Antigravity-StockView",
    version: "1.0.0",
  });

  server.registerResource(
    "Antigravity-StockView Dashboard",
    APP_URI,
    {
      mimeType: MIME_MCP_APP,
      description:
        "Interactive real-time stock & crypto watchlist dashboard with intraday minute chart, K-line chart (MA5/10/20/60), target price alerts, and multi-group management.",
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: MIME_MCP_APP,
          text: loadAppHtml(),
        },
      ],
    }),
  );

  const APP_ONLY_META = {
    ui: { visibility: ["app"] },
  };

  const initialLocale = store.getLocale();

  const dashboardTool = server.registerTool(
    "stock_open_dashboard",
    {
      title: ENTRYPOINT_TITLES[initialLocale].openToolTitle,
      description:
        "Open the interactive Antigravity-StockView dashboard (股票盯盘) for real-time A-share, ETF, HK, US stock, and Crypto monitoring, intraday/K-line charts, and target price alerts.",
      inputSchema: {
        groupIndex: z.number().int().min(0).optional().describe("Optional watchlist group index (0-based)."),
      },
      _meta: buildDashboardMeta(initialLocale),
    },
    async ({ groupIndex }) => {
      if (groupIndex !== undefined) {
        store.updatePrefs({ activeGroupIndex: groupIndex });
      }
      const state = await buildDashboardState(store, groupIndex, true);
      return {
        content: [{ type: "text", text: formatQuotesText(state.quotes) }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    },
  );

  // ---------------- App-only tools ----------------

  server.registerTool(
    "stock_app_state",
    {
      title: "Refresh StockView dashboard state (app-only)",
      description: "Internal app-only tool used by the StockView UI to refresh watchlist quotes.",
      inputSchema: {
        groupIndex: z.number().int().min(0).optional(),
        includeMinutes: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ groupIndex, includeMinutes }) => {
      const state = await buildDashboardState(store, groupIndex, includeMinutes ?? true);
      return {
        content: [{ type: "text", text: "ok" }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_app_search",
    {
      title: "Search stocks across 5 markets (app-only)",
      description: "Internal app-only tool for searching A-share, ETF, HK, US, and Crypto symbols.",
      inputSchema: {
        query: z.string(),
        limit: z.number().int().min(1).max(80).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ query, limit }) => {
      const rows = await searchStocks(query, limit ?? 40);
      return {
        content: [{ type: "text", text: `found ${rows.length}` }],
        structuredContent: { rows },
      };
    },
  );

  server.registerTool(
    "stock_app_minute",
    {
      title: "Fetch intraday minute data (app-only)",
      description: "Internal app-only tool to fetch intraday minute series for a symbol.",
      inputSchema: {
        code: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ code }) => {
      const detail = await fetchMinute(code);
      return {
        content: [{ type: "text", text: detail.error ?? `points=${detail.points.length}` }],
        structuredContent: detail as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_app_kline",
    {
      title: "Fetch K-line data (app-only)",
      description: "Internal app-only tool to fetch day/week/month K-line candles.",
      inputSchema: {
        code: z.string(),
        period: z.enum(["day", "week", "month"]).optional(),
        refPrice: z.number().positive().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ code, period, refPrice }) => {
      const result = await fetchKline(code, period ?? "day", refPrice ?? null);
      return {
        content: [{ type: "text", text: result.error ?? `candles=${result.candles.length}` }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_app_save_groups",
    {
      title: "Save watchlist groups (app-only)",
      description: "Internal app-only tool to persist updated watchlist groups and target prices.",
      inputSchema: {
        groups: z.array(
          z.object({
            name: z.string(),
            symbols: z.array(
              z.object({
                code: z.string(),
                name: z.string().optional(),
                buyPrice: z.number().positive().optional(),
                sellPrice: z.number().positive().optional(),
              }),
            ),
          }),
        ),
        activeGroupIndex: z.number().int().min(0).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ groups, activeGroupIndex }) => {
      store.setGroups(groups);
      if (activeGroupIndex !== undefined) {
        store.updatePrefs({ activeGroupIndex });
      }
      const state = await buildDashboardState(store, activeGroupIndex, true);
      return {
        content: [{ type: "text", text: "saved" }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_app_set_prefs",
    {
      title: "Update StockView preferences (app-only)",
      description: "Internal app-only tool to persist locale, theme, active group, refresh interval, and MA settings.",
      inputSchema: {
        locale: z.enum(["zh-CN", "zh-TW", "en"]).optional(),
        theme: z.enum(["auto", "dark", "light"]).optional(),
        activeGroupIndex: z.number().int().min(0).optional(),
        refreshIntervalSec: z.number().int().min(5).max(300).optional(),
        ma: z
          .object({
            ma5: z.boolean().optional(),
            ma10: z.boolean().optional(),
            ma20: z.boolean().optional(),
            ma60: z.boolean().optional(),
          })
          .optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ locale, theme, activeGroupIndex, refreshIntervalSec, ma }) => {
      const prevLocale = store.getLocale();
      const prefs = store.updatePrefs({ locale, theme, activeGroupIndex, refreshIntervalSec, ma });
      if (locale && locale !== prevLocale) {
        dashboardTool.update({
          title: ENTRYPOINT_TITLES[prefs.locale].openToolTitle,
          _meta: buildDashboardMeta(prefs.locale),
        });
      }
      return {
        content: [{ type: "text", text: "ok" }],
        structuredContent: { prefs },
      };
    },
  );

  // ---------------- Model-visible tools ----------------

  server.registerTool(
    "stock_get_quotes",
    {
      title: "获取实时行情与目标价监控",
      description:
        "Fetch real-time quotes for a watchlist group or explicit symbol codes across A-shares (sh/sz), ETFs, HK (hk), US (us), and Crypto (cr:BTC-USDT), including buy/sell target trigger status.",
      inputSchema: {
        codes: z
          .array(z.string())
          .optional()
          .describe("Optional list of symbol codes (e.g. ['sh600519', 'hk01810', 'usAAPL', 'cr:BTC-USDT']). If omitted, fetches the watchlist group."),
        groupIndex: z.number().int().min(0).optional().describe("Watchlist group index when codes is omitted."),
        includeMinutes: z.boolean().optional().describe("Include intraday sparkline prices (default false for compact output)."),
      },
    },
    async ({ codes, groupIndex, includeMinutes }) => {
      if (codes && codes.length > 0) {
        const rows = await Promise.all(
          codes.map((c) => fetchSingleQuote({ code: normalizeCode(c) }, includeMinutes ?? false)),
        );
        const resp: GroupQuotesResponse = {
          groups: store.getGroups().map((g) => ({ name: g.name, count: g.symbols.length })),
          groupIndex: -1,
          groupName: "自定义查询",
          rows,
          summary: {
            total: rows.length,
            live: rows.filter((r) => r.live).length,
            up: rows.filter((r) => r.live && (r.changePercent ?? 0) > 0).length,
            down: rows.filter((r) => r.live && (r.changePercent ?? 0) < 0).length,
            flat: rows.filter((r) => r.live && (r.changePercent ?? 0) === 0).length,
            buyTriggered: rows.filter((r) => r.trigger === "buy").length,
            sellTriggered: rows.filter((r) => r.trigger === "sell").length,
          },
          updatedAt: Date.now(),
          firstError: rows.some((r) => !r.live) ? "部分行情拉取失败" : null,
        };
        return {
          content: [{ type: "text", text: formatQuotesText(resp) }],
          structuredContent: resp as unknown as Record<string, unknown>,
        };
      }

      const idx = groupIndex ?? store.getPrefs().activeGroupIndex;
      const resp = await fetchGroupQuotes(store.getGroups(), idx, includeMinutes ?? false);
      return {
        content: [{ type: "text", text: formatQuotesText(resp) }],
        structuredContent: resp as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_search",
    {
      title: "搜索股票 / ETF / 港美股 / 加密货币",
      description:
        "Search stocks, ETFs, Hong Kong stocks, US stocks, and OKX spot cryptocurrencies by code, ticker, or Chinese/English name.",
      inputSchema: {
        query: z.string().min(1).describe("Search keyword, e.g. '茅台', '510300', '小米', 'AAPL', 'btc'."),
        limit: z.number().int().min(1).max(50).optional().describe("Max results to return (default 20)."),
      },
    },
    async ({ query, limit }) => {
      const rows = await searchStocks(query, limit ?? 20);
      const text =
        rows.length === 0
          ? `未找到匹配「${query}」的标的。`
          : rows.map((r) => `- ${r.name} (${r.code}) [${r.market.toUpperCase()}]`).join("\n");
      return {
        content: [{ type: "text", text }],
        structuredContent: { query, rows },
      };
    },
  );

  server.registerTool(
    "stock_get_minute",
    {
      title: "获取分时行情数据",
      description:
        "Fetch intraday minute-level price series and previous close for A-share, ETF, HK, US stock, or last 24h (5m) for Crypto.",
      inputSchema: {
        code: z.string().min(1).describe("Symbol code, e.g. 'sh600519', 'hk00700', 'usNVDA', 'cr:BTC-USDT'."),
      },
    },
    async ({ code }) => {
      const detail = await fetchMinute(code);
      if (detail.error) {
        return {
          content: [{ type: "text", text: `获取 ${detail.code} 分时失败: ${detail.error}` }],
          structuredContent: detail as unknown as Record<string, unknown>,
        };
      }
      const first = detail.points[0];
      const last = detail.points[detail.points.length - 1];
      const high = Math.max(...detail.points.map((p) => p.p));
      const low = Math.min(...detail.points.map((p) => p.p));
      const summary = `${detail.code} 分时 (${detail.date ?? "--"}, ${detail.points.length}点): 昨收=${formatPrice(detail.prevClose ?? undefined)}, 开=${formatPrice(first?.p)}, 现=${formatPrice(last?.p)}, 高=${formatPrice(high)}, 低=${formatPrice(low)}`;
      return {
        content: [{ type: "text", text: summary }],
        structuredContent: detail as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_get_kline",
    {
      title: "获取 K 线数据（日/周/月）",
      description:
        "Fetch forward-adjusted K-line candles (day, week, or month) for A-share, ETF, HK, US stock, or Crypto.",
      inputSchema: {
        code: z.string().min(1).describe("Symbol code, e.g. 'sh600519', 'usAAPL', 'cr:ETH-USDT'."),
        period: z.enum(["day", "week", "month"]).optional().describe("K-line period: day (default), week, or month."),
      },
    },
    async ({ code, period }) => {
      const result = await fetchKline(code, period ?? "day");
      if (result.error) {
        return {
          content: [{ type: "text", text: `获取 ${result.code} K线失败: ${result.error}` }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      }
      const recent = result.candles.slice(-5);
      const lines = recent.map(
        (c) => `  ${c.time} O:${formatPrice(c.open)} H:${formatPrice(c.high)} L:${formatPrice(c.low)} C:${formatPrice(c.close)} V:${c.volume}`,
      );
      const text = `${result.code} ${result.period} K线 (共 ${result.candles.length} 根，最近 ${recent.length} 根):\n${lines.join("\n")}`;
      return {
        content: [{ type: "text", text }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_watchlist_get",
    {
      title: "查看自选股分组与目标价",
      description: "List all saved watchlist groups, watched symbols, and configured buy/sell target alert prices.",
      inputSchema: {},
    },
    async () => {
      const groups = store.getGroups();
      const prefs = store.getPrefs();
      const lines = groups.map((g, i) => {
        const mark = i === prefs.activeGroupIndex ? " (当前)" : "";
        const items =
          g.symbols.length === 0
            ? "  (空)"
            : g.symbols
                .map((s) => {
                  const t: string[] = [];
                  if (s.buyPrice !== undefined) t.push(`买入≤${s.buyPrice}`);
                  if (s.sellPrice !== undefined) t.push(`卖出≥${s.sellPrice}`);
                  return `  - ${s.name ?? s.code} (${s.code})${t.length ? ` [${t.join(", ")}]` : ""}`;
                })
                .join("\n");
        return `[${i}] ${g.name}${mark} (${g.symbols.length}只):\n${items}`;
      });
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { groups, activeGroupIndex: prefs.activeGroupIndex, dataDir: store.dataDir },
      };
    },
  );

  server.registerTool(
    "stock_watchlist_add",
    {
      title: "添加自选股",
      description:
        "Add a stock, ETF, HK/US stock, or Crypto symbol to a watchlist group, with optional buy/sell target prices.",
      inputSchema: {
        code: z.string().min(1).describe("Symbol code, e.g. 'sh600519', '600519', 'hk01810', 'usAAPL', 'cr:BTC-USDT'."),
        name: z.string().optional().describe("Optional display name."),
        groupIndex: z.number().int().min(0).optional().describe("Target group index (default current active group)."),
        buyPrice: z.number().positive().optional().describe("Optional buy target alert price."),
        sellPrice: z.number().positive().optional().describe("Optional sell target alert price."),
      },
    },
    async ({ code, name, groupIndex, buyPrice, sellPrice }) => {
      const res = store.addSymbol(code, { name, groupIndex, buyPrice, sellPrice });
      const groupName = store.getGroups()[res.groupIndex]?.name ?? `#${res.groupIndex}`;
      const msg = res.added
        ? `已将 ${res.symbol.name ?? res.symbol.code} (${res.symbol.code}) 添加到分组「${groupName}」。`
        : `${res.symbol.code} 已存在于分组「${groupName}」，已更新配置。`;
      return {
        content: [{ type: "text", text: msg }],
        structuredContent: res as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_watchlist_remove",
    {
      title: "移除自选股",
      description: "Remove a symbol from the watchlist.",
      inputSchema: {
        code: z.string().min(1).describe("Symbol code to remove."),
      },
    },
    async ({ code }) => {
      const res = store.removeSymbol(code);
      const msg = res.removed ? `已从自选股移除 ${res.code}。` : `自选股中未找到 ${res.code}。`;
      return {
        content: [{ type: "text", text: msg }],
        structuredContent: res as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_set_target_price",
    {
      title: "设置买卖目标价提醒",
      description:
        "Set or clear buy/sell target alert prices for a symbol in the watchlist. Pass null to clear a target.",
      inputSchema: {
        code: z.string().min(1).describe("Symbol code in watchlist."),
        buyPrice: z.number().positive().nullable().optional().describe("Buy target price (triggers when price <= buyPrice), or null to clear."),
        sellPrice: z.number().positive().nullable().optional().describe("Sell target price (triggers when price >= sellPrice), or null to clear."),
      },
    },
    async ({ code, buyPrice, sellPrice }) => {
      const res = store.setTargetPrice(code, { buyPrice, sellPrice });
      const msg = res.updated && res.symbol
        ? `已更新 ${res.symbol.code} 目标价：买入=${res.symbol.buyPrice ?? "未设"}，卖出=${res.symbol.sellPrice ?? "未设"}。`
        : `自选股中未找到 ${normalizeCode(code)}，请先添加到自选股。`;
      return {
        content: [{ type: "text", text: msg }],
        structuredContent: res as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "stock_group_manage",
    {
      title: "管理自选股分组",
      description: "Create, rename, reorder, or delete a watchlist group.",
      inputSchema: {
        action: z.enum(["create", "rename", "reorder", "delete"]).describe("Group management action."),
        name: z.string().optional().describe("Group name (required for create/rename)."),
        groupIndex: z.number().int().min(0).optional().describe("Group index (required for rename/delete/reorder source)."),
        targetIndex: z.number().int().min(0).optional().describe("Destination index (required for reorder)."),
      },
    },
    async ({ action, name, groupIndex, targetIndex }) => {
      if (action === "create") {
        const res = store.createGroup(name ?? "新分组");
        return {
          content: [{ type: "text", text: `已创建分组「${res.groups[res.groupIndex].name}」(索引 ${res.groupIndex})。` }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      }
      if (action === "rename") {
        if (groupIndex === undefined || !name?.trim()) {
          return {
            content: [{ type: "text", text: "重命名分组需要提供 groupIndex 和 name。" }],
            isError: true,
          };
        }
        const res = store.renameGroup(groupIndex, name);
        return {
          content: [{ type: "text", text: res.renamed ? `已将分组 ${groupIndex} 重命名为「${name.trim()}」。` : "分组索引无效。" }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      }
      if (action === "reorder") {
        if (groupIndex === undefined || targetIndex === undefined) {
          return {
            content: [{ type: "text", text: "调整分组顺序需要提供 groupIndex 和 targetIndex。" }],
            isError: true,
          };
        }
        const res = store.reorderGroup(groupIndex, targetIndex);
        return {
          content: [{ type: "text", text: res.reordered ? `已将分组从 ${groupIndex} 移动到 ${targetIndex}。` : "分组顺序未变化或索引无效。" }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      }
      if (groupIndex === undefined) {
        return {
          content: [{ type: "text", text: "删除分组需要提供 groupIndex。" }],
          isError: true,
        };
      }
      const res = store.deleteGroup(groupIndex);
      return {
        content: [{ type: "text", text: res.deleted ? `已删除分组 ${groupIndex}。` : "删除失败（至少保留 1 个分组或索引无效）。" }],
        structuredContent: res as unknown as Record<string, unknown>,
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[antigravity-stockview] Fatal error:", err);
  process.exit(1);
});
