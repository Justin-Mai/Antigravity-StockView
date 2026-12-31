export type UiLocale = "zh-CN" | "zh-TW" | "en";

export const LOCALE_OPTIONS: Array<{ value: UiLocale; label: string }> = [
  { value: "zh-CN", label: "简体中文" },
  { value: "zh-TW", label: "繁體中文" },
  { value: "en", label: "English" },
];

export interface UiMessages {
  pageTitle: string;
  brandTitle: string;
  addStock: string;
  refresh: string;
  newGroup: string;
  renameGroup: string;
  deleteGroup: string;
  colName: string;
  colTrend: string;
  colPrice: string;
  colTarget: string;
  emptyGroup: string;
  back: string;
  tabMinute: string;
  tabDay: string;
  tabWeek: string;
  tabMonth: string;
  buyTarget: string;
  sellTarget: string;
  unset: string;
  trigBuy: string;
  trigSell: string;
  trigWait: string;
  high: string;
  low: string;
  volume: string;
  amount: string;
  searchPlaceholder: string;
  searching: string;
  noSearchResults: string;
  added: string;
  add: string;
  close: string;
  aiResearch: string;
  aiMarket: string;
  aiDailyReview: string;
  aiLimitUp: string;
  aiNotClosed: string;
  loadingChart: string;
  resetZoom: string;
  updatedAt: string;
  nextRefresh: string;
  groupPromptNew: string;
  groupPromptRename: string;
  confirmDeleteGroup: string;
  sentToChat: string;
  failed: string;
}

export const MESSAGES: Record<UiLocale, UiMessages> = {
  "zh-CN": {
    pageTitle: "股票盯盘 — Antigravity-StockView",
    brandTitle: "股票盯盘",
    addStock: "+ 添加自选",
    refresh: "刷新",
    newGroup: "+ 分组",
    renameGroup: "重命名",
    deleteGroup: "删组",
    colName: "名称 / 代码",
    colTrend: "分时走势",
    colPrice: "现价 / 涨跌",
    colTarget: "目标价",
    emptyGroup: "当前分组暂无自选股，点击「+ 添加自选」搜索 A股 / ETF / 港股 / 美股 / 加密货币",
    back: "← 返回列表",
    tabMinute: "分时",
    tabDay: "日K",
    tabWeek: "周K",
    tabMonth: "月K",
    buyTarget: "买入目标",
    sellTarget: "卖出目标",
    unset: "点击设置",
    trigBuy: "触发买入",
    trigSell: "触发卖出",
    trigWait: "等待",
    high: "最高",
    low: "最低",
    volume: "成交量",
    amount: "成交额",
    searchPlaceholder: "搜索代码或名称：茅台 / 510300 / 小米 / AAPL / BTC...",
    searching: "正在搜索五市场...",
    noSearchResults: "未找到匹配标的",
    added: "已添加",
    add: "添加",
    close: "关闭",
    aiResearch: "📈 投资研究报告",
    aiMarket: "📊 行情分析",
    aiDailyReview: "📅 每日复盘",
    aiLimitUp: "🚀 涨停分析",
    aiNotClosed: "盘中交易时段（9:00–15:00）暂未收盘",
    loadingChart: "正在加载图表数据...",
    resetZoom: "重置",
    updatedAt: "更新于",
    nextRefresh: "下次刷新",
    groupPromptNew: "请输入新分组名称：",
    groupPromptRename: "请输入新的分组名称：",
    confirmDeleteGroup: "确定删除当前分组及其自选股吗？",
    sentToChat: "已发送分析请求到对话",
    failed: "操作失败",
  },
  "zh-TW": {
    pageTitle: "股票盯盤 — Antigravity-StockView",
    brandTitle: "股票盯盤",
    addStock: "+ 新增自選",
    refresh: "重新整理",
    newGroup: "+ 分組",
    renameGroup: "重新命名",
    deleteGroup: "刪組",
    colName: "名稱 / 代碼",
    colTrend: "分時走勢",
    colPrice: "現價 / 漲跌",
    colTarget: "目標價",
    emptyGroup: "目前分組尚無自選股，點擊「+ 新增自選」搜尋 A股 / ETF / 港股 / 美股 / 加密貨幣",
    back: "← 返回列表",
    tabMinute: "分時",
    tabDay: "日K",
    tabWeek: "週K",
    tabMonth: "月K",
    buyTarget: "買入目標",
    sellTarget: "賣出目標",
    unset: "點擊設定",
    trigBuy: "觸發買入",
    trigSell: "觸發賣出",
    trigWait: "等待",
    high: "最高",
    low: "最低",
    volume: "成交量",
    amount: "成交額",
    searchPlaceholder: "搜尋代碼或名稱：茅台 / 510300 / 小米 / AAPL / BTC...",
    searching: "正在搜尋五市場...",
    noSearchResults: "找不到符合標的",
    added: "已新增",
    add: "新增",
    close: "關閉",
    aiResearch: "📈 投資研究報告",
    aiMarket: "📊 行情分析",
    aiDailyReview: "📅 每日復盤",
    aiLimitUp: "🚀 漲停分析",
    aiNotClosed: "盤中交易時段（9:00–15:00）尚未收盤",
    loadingChart: "正在載入圖表資料...",
    resetZoom: "重設",
    updatedAt: "更新於",
    nextRefresh: "下次更新",
    groupPromptNew: "請輸入新分組名稱：",
    groupPromptRename: "請輸入新的分組名稱：",
    confirmDeleteGroup: "確定刪除目前分組及其自選股嗎？",
    sentToChat: "已發送分析請求至對話",
    failed: "操作失敗",
  },
  en: {
    pageTitle: "StockView — Antigravity-StockView",
    brandTitle: "StockView",
    addStock: "+ Add",
    refresh: "Refresh",
    newGroup: "+ Group",
    renameGroup: "Rename",
    deleteGroup: "Delete",
    colName: "Symbol",
    colTrend: "Intraday",
    colPrice: "Price / Chg%",
    colTarget: "Target",
    emptyGroup: "No symbols in this group yet. Click '+ Add' to search A-share / ETF / HK / US / Crypto.",
    back: "← Back",
    tabMinute: "Intraday",
    tabDay: "Day",
    tabWeek: "Week",
    tabMonth: "Month",
    buyTarget: "Buy Target",
    sellTarget: "Sell Target",
    unset: "Set",
    trigBuy: "BUY HIT",
    trigSell: "SELL HIT",
    trigWait: "WAIT",
    high: "High",
    low: "Low",
    volume: "Volume",
    amount: "Turnover",
    searchPlaceholder: "Search ticker or name: 600519 / 510300 / 01810 / AAPL / BTC...",
    searching: "Searching 5 markets...",
    noSearchResults: "No matching symbols",
    added: "Added",
    add: "Add",
    close: "Close",
    aiResearch: "📈 Research Report",
    aiMarket: "📊 Market Analysis",
    aiDailyReview: "📅 Daily Review",
    aiLimitUp: "🚀 Limit-Up Analysis",
    aiNotClosed: "Market open (09:00–15:00 CST)",
    loadingChart: "Loading chart data...",
    resetZoom: "Reset",
    updatedAt: "Updated",
    nextRefresh: "Refresh in",
    groupPromptNew: "Enter new group name:",
    groupPromptRename: "Enter new name for this group:",
    confirmDeleteGroup: "Delete this group and its symbols?",
    sentToChat: "Sent analysis prompt to chat",
    failed: "Action failed",
  },
};
