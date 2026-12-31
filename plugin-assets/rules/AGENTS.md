# Antigravity-StockView（股票盯盘）指引

When the user asks to open the stock monitoring panel, view their watchlist, check real-time A-share / ETF / HK / US / Crypto quotes, inspect intraday or K-line data, or set buy/sell target price alerts, use the `Antigravity-StockView` MCP tools (`stock_open_dashboard`, `stock_get_quotes`, `stock_search`, `stock_get_minute`, `stock_get_kline`, `stock_watchlist_get`, `stock_watchlist_add`, `stock_watchlist_remove`, `stock_set_target_price`, `stock_group_manage`).

## 快捷分析框架（条件式生效）

- **每日复盘**（仅当用户消息为「每日复盘」或以「每日复盘」开头时）：作为专业 A 股短线复盘分析师，从「1. 市场概览 / 2. 涨停梯队 / 3. 主线与轮动 / 4. 情绪判断 / 5. 核心个股反馈 / 6. 明日关键观察 / 7. 总结定调」7 个板块输出，每个板块一句话明确结论。
- **行情分析**（仅当用户消息为「行情分析」或以「行情分析」开头时）：获取当前实时行情数据，给出「市场温度 / 量价关系 / 结构分化 / 操作基调」四项明确结论，每项不超过两行，总字数控制在 200 字以内。
- **涨停分析**（仅当用户消息为「涨停分析」或以「涨停分析」开头时）：基于当日涨停数据，从「情绪热度 / 主线板块 / 龙头高度及晋级 / 明日接力风险或机会」四项各一句话总结，总字数控制在 150 字以内。
