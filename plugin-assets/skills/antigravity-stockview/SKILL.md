---
name: antigravity-stockview
description: Built-in real-time A-share, ETF, Hong Kong, US stock, and Crypto watchlist & monitoring plugin (股票盯盘) for Antigravity. Use when the user wants to open the interactive stock dashboard, monitor real-time quotes across A/ETF/HK/US/Crypto markets, view intraday minute or day/week/month K-line charts, manage multi-group watchlists, or configure buy/sell target price alerts.
---

# Antigravity-StockView（股票盯盘）

Antigravity-StockView provides real-time 5-market monitoring directly inside Google Antigravity with an interactive MCP App dashboard (`aux_pane` + `global` sidebar entry):

- **A-shares / ETFs / Hong Kong stocks**: Tencent Finance (`proxy.finance.qq.com` + `web.ifzq.gtimg.cn` fallback) with local pools of 5,549 A-shares, 1,650 ETFs, and 2,791 HK stocks + Tencent smartbox search.
- **US stocks**: Eastmoney (`push2.eastmoney.com` / `push2his.eastmoney.com`) with NASDAQ/NYSE/AMEX secid resolution and Tencent smartbox search.
- **Cryptocurrencies**: OKX Spot public REST API (`www.okx.com/api/v5`, no API key required) for USDT spot pairs + Chinese coin name search.

## Symbol Code Conventions

- **A-share / Index**: `sh600519`, `sh000001`, `sz000001`, `sz399300` (bare 6-digit codes are auto-prefixed)
- **ETF**: `sh510300`, `sz159915`
- **Hong Kong stock**: `hk01810`, `hk00700`
- **US stock**: `usAAPL`, `usNVDA`, `usTSLA`
- **Crypto (OKX Spot)**: `cr:BTC-USDT`, `cr:ETH-USDT`, `cr:SOL-USDT`

## Workflow

1. **Open interactive dashboard**: Call `stock_open_dashboard` (optional `groupIndex`) to launch the **股票盯盘** panel with 10s auto-refresh, price-change flash, sparklines, intraday/K-line charts, and inline target price editing.
2. **Query live quotes**: Call `stock_get_quotes` with either `codes: [...]` for ad-hoc symbols or `groupIndex` for a saved watchlist group.
3. **Search symbols**: Call `stock_search({ query })` to resolve Chinese/English company names, ETF names, or crypto names to standard symbol codes.
4. **Intraday & K-line data**: Call `stock_get_minute({ code })` or `stock_get_kline({ code, period: "day" | "week" | "month" })`.
5. **Manage watchlist & alerts**:
   - View groups: `stock_watchlist_get`
   - Add symbol: `stock_watchlist_add({ code, name?, groupIndex?, buyPrice?, sellPrice? })`
   - Remove symbol: `stock_watchlist_remove({ code })`
   - Set/clear target prices: `stock_set_target_price({ code, buyPrice?, sellPrice? })` (pass `null` to clear)
   - Manage groups: `stock_group_manage({ action: "create" | "rename" | "delete", name?, groupIndex? })`
