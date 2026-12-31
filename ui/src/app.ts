import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import {
  fmtCompact,
  fmtPrice,
  renderKlineChart,
  renderMinuteChart,
  renderSparklineSvg,
  type KlineCandle,
  type MaConfig,
  type MinutePoint,
} from "./charts.js";
import { LOCALE_OPTIONS, MESSAGES, type UiLocale, type UiMessages } from "./i18n.js";

type ThemePref = "auto" | "dark" | "light";
type MarketType = "a" | "etf" | "hk" | "us" | "crypto";
type TriggerStatus = "buy" | "sell" | "wait" | "none";
type ChartTab = "minute" | "day" | "week" | "month";

interface WatchSymbol {
  code: string;
  name?: string;
  buyPrice?: number;
  sellPrice?: number;
}

interface WatchGroup {
  name: string;
  symbols: WatchSymbol[];
}

interface QuoteRow {
  code: string;
  displayCode: string;
  market: MarketType;
  name: string;
  live: boolean;
  price?: number;
  changeAmount?: number;
  changePercent?: number;
  high?: number;
  low?: number;
  volume?: number;
  amount?: number;
  buyPrice?: number;
  sellPrice?: number;
  trigger: TriggerStatus;
  minutes?: number[];
}

interface GroupQuotesResponse {
  groups: Array<{ name: string; count: number }>;
  groupIndex: number;
  groupName: string;
  rows: QuoteRow[];
  summary: {
    total: number;
    live: number;
    up: number;
    down: number;
    flat: number;
    buyTriggered: number;
    sellTriggered: number;
  };
  updatedAt: number;
  firstError: string | null;
}

interface UiPrefs {
  locale: UiLocale;
  theme: ThemePref;
  activeGroupIndex: number;
  refreshIntervalSec: number;
  ma: MaConfig;
}

interface DashboardState {
  dataDir: string;
  prefs: UiPrefs;
  groups: WatchGroup[];
  quotes: GroupQuotesResponse;
}

interface SearchItem {
  code: string;
  displayCode: string;
  name: string;
  market: MarketType;
}

interface MinuteDetail {
  code: string;
  date: string | null;
  prevClose: number | null;
  points: MinutePoint[];
  error: string | null;
}

interface KlineResult {
  code: string;
  period: "day" | "week" | "month";
  candles: KlineCandle[];
  error: string | null;
}

const ICON_BRAND = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none">
  <rect x="3" y="13" width="3.5" height="6" rx="1" fill="#10b981"/>
  <rect x="10.2" y="9" width="3.5" height="10" rx="1" fill="#f43f5e"/>
  <rect x="17.5" y="5" width="3.5" height="14" rx="1" fill="#f43f5e"/>
  <path d="M4.5 11.5L11.5 6.5L19 3.5" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const ICON_SEARCH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
const ICON_SUN = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>`;
const ICON_MOON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const ICON_REFRESH = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>`;

const app = new App({ name: "Antigravity-StockView", version: "1.0.0" }, {});

let state: DashboardState | null = null;
let hostTheme: "dark" | "light" = "dark";
let canSendMessage = false;
let selectedCode: string | null = null;
let chartTab: ChartTab = "minute";
let chartLoading = false;
let minuteData: MinuteDetail | null = null;
let klineData: KlineResult | null = null;
let klineVisibleCount = 65;

let searchOpen = false;
let searchQuery = "";
let searchLoading = false;
let searchResults: SearchItem[] = [];
let searchDebounce: number | null = null;
let isImeComposing = false;
let searchRequestSeq = 0;

let editingTarget: "buy" | "sell" | null = null;
let toast: { kind: "ok" | "err"; text: string } | null = null;
let toastTimer: number | null = null;
let aiBusy = false;
let refreshing = false;

let countdown = 10;
let tickTimer: number | null = null;
let dragGroupIdx: number | null = null;

const prevPrices = new Map<string, number>();
const flashMap = new Map<string, "up" | "down">();

function t(): UiMessages {
  return MESSAGES[state?.prefs.locale ?? "zh-CN"];
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function applyEffectiveTheme(): void {
  const pref = state?.prefs.theme ?? "auto";
  const effective = pref === "auto" ? hostTheme : pref;
  document.documentElement.dataset.theme = effective;
  document.documentElement.lang = state?.prefs.locale ?? "zh-CN";
  document.title = t().pageTitle;
}

function showToast(kind: "ok" | "err", text: string): void {
  toast = { kind, text };
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast = null;
    render();
  }, 3000);
  render();
}

function isAfterMarketClose(): boolean {
  const h = new Date().getHours();
  return h >= 15 || h < 9;
}

function ingestState(next: DashboardState, trackFlash = true): void {
  if (trackFlash) {
    flashMap.clear();
    for (const row of next.quotes.rows) {
      if (row.live && row.price !== undefined) {
        const old = prevPrices.get(row.code);
        if (old !== undefined && old !== row.price) {
          flashMap.set(row.code, row.price > old ? "up" : "down");
        }
        prevPrices.set(row.code, row.price);
      }
    }
  } else {
    for (const row of next.quotes.rows) {
      if (row.live && row.price !== undefined) {
        prevPrices.set(row.code, row.price);
      }
    }
  }
  state = next;
  countdown = next.prefs.refreshIntervalSec || 10;
  applyEffectiveTheme();
  if (searchOpen && document.activeElement?.id === "search-input") {
    renderSearchResultsOnly();
    return;
  }
  render();
}

async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await app.callServerTool({ name, arguments: args });
  return res.structuredContent as T;
}

async function refreshQuotes(groupIndex?: number): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const targetIdx = groupIndex ?? state?.quotes.groupIndex ?? state?.prefs.activeGroupIndex ?? 0;
    const next = await callTool<DashboardState>("stock_app_state", {
      groupIndex: targetIdx,
      includeMinutes: true,
    });
    if (next) ingestState(next, true);
  } catch (err) {
    console.error("refreshQuotes failed", err);
  } finally {
    refreshing = false;
  }
}

async function loadDetailChart(code: string, tab: ChartTab): Promise<void> {
  chartLoading = true;
  render();
  try {
    if (tab === "minute") {
      minuteData = await callTool<MinuteDetail>("stock_app_minute", { code });
    } else {
      const row = state?.quotes.rows.find((r) => r.code === code);
      klineData = await callTool<KlineResult>("stock_app_kline", {
        code,
        period: tab,
        ...(row?.price ? { refPrice: row.price } : {}),
      });
    }
  } catch {
    if (tab === "minute") {
      minuteData = { code, date: null, prevClose: null, points: [], error: t().failed };
    } else {
      klineData = { code, period: tab, candles: [], error: t().failed };
    }
  } finally {
    chartLoading = false;
    render();
  }
}

async function saveGroups(groups: WatchGroup[], activeGroupIndex?: number): Promise<void> {
  const next = await callTool<DashboardState>("stock_app_save_groups", {
    groups,
    ...(activeGroupIndex !== undefined ? { activeGroupIndex } : {}),
  });
  if (next) ingestState(next, false);
}

async function updatePrefs(patch: Record<string, unknown>): Promise<void> {
  const res = await callTool<{ prefs: UiPrefs }>("stock_app_set_prefs", patch);
  if (state && res?.prefs) {
    state = { ...state, prefs: res.prefs };
    applyEffectiveTheme();
    render();
  }
}

async function sendAiPrompt(promptText: string): Promise<void> {
  if (!canSendMessage || aiBusy) return;
  aiBusy = true;
  render();
  try {
    await app.sendMessage({
      role: "user",
      content: [{ type: "text", text: promptText }],
    });
    showToast("ok", t().sentToChat);
  } catch {
    showToast("err", t().failed);
  } finally {
    window.setTimeout(() => {
      aiBusy = false;
      render();
    }, 1500);
  }
}

function marketLabel(m: MarketType): string {
  if (m === "crypto") return "CRYPTO";
  return m.toUpperCase();
}

function formatTriggerBadge(row: QuoteRow): string {
  const msg = t();
  if (row.trigger === "buy") return `<span class="trig-badge trig-buy">${msg.trigBuy}</span>`;
  if (row.trigger === "sell") return `<span class="trig-badge trig-sell">${msg.trigSell}</span>`;
  if (row.trigger === "wait") return `<span class="trig-badge trig-wait">${msg.trigWait}</span>`;
  return `<span class="trig-none">—</span>`;
}

function formatTargetHint(row: QuoteRow): string {
  const parts: string[] = [];
  if (row.buyPrice !== undefined) parts.push(`买${fmtPrice(row.buyPrice)}`);
  if (row.sellPrice !== undefined) parts.push(`卖${fmtPrice(row.sellPrice)}`);
  return parts.length ? `<span class="trig-hint num">${parts.join(" / ")}</span>` : "";
}

function allWatchedCodes(): Set<string> {
  const set = new Set<string>();
  for (const g of state?.groups ?? []) {
    for (const s of g.symbols) set.add(s.code);
  }
  return set;
}

function renderSearchResultsHtml(): string {
  const msg = t();
  const watched = allWatchedCodes();
  if (searchLoading) {
    return `<div class="empty" style="padding:14px">${esc(msg.searching)}</div>`;
  }
  if (searchQuery.trim() && searchResults.length === 0) {
    return `<div class="empty" style="padding:14px">${esc(msg.noSearchResults)}</div>`;
  }
  return searchResults
    .map((item) => {
      const exists = watched.has(item.code);
      return `
        <div class="search-item">
          <div class="search-item-info">
            <span class="mkt-badge ${item.market}">${marketLabel(item.market)}</span>
            <span class="sym-name">${esc(item.name)}</span>
            <span class="sym-sub num">${esc(item.displayCode)}</span>
          </div>
          <button class="btn btn-sm ${exists ? "" : "btn-primary"}" data-action="add-symbol" data-code="${esc(item.code)}" data-name="${esc(item.name)}" ${exists ? "disabled" : ""}>
            ${exists ? `✓ ${esc(msg.added)}` : `+ ${esc(msg.add)}`}
          </button>
        </div>
      `;
    })
    .join("");
}

function renderSearchResultsOnly(): void {
  const box = document.getElementById("search-results");
  if (!box) return;
  box.innerHTML = renderSearchResultsHtml();
  box.querySelectorAll<HTMLElement>('[data-action="add-symbol"]').forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!state) return;
      const code = btn.dataset.code;
      const name = btn.dataset.name;
      if (!code) return;
      const idx = state.quotes.groupIndex;
      const next = state.groups.map((g, i) =>
        i === idx ? { ...g, symbols: [...g.symbols, { code, name }] } : g,
      );
      await saveGroups(next, idx);
      renderSearchResultsOnly();
    });
  });
}

function renderListView(st: DashboardState): string {
  const msg = t();
  const { quotes, groups } = st;
  const { summary } = quotes;
  const liveTotal = Math.max(summary.up + summary.down + summary.flat, 1);
  const upPct = (summary.up / liveTotal) * 100;
  const flatPct = (summary.flat / liveTotal) * 100;
  const downPct = (summary.down / liveTotal) * 100;
  const triggeredTotal = summary.buyTriggered + summary.sellTriggered;

  const closed = isAfterMarketClose();
  const aiBarHtml = canSendMessage
    ? `
      <div class="ai-bar">
        <button class="ai-chip" data-action="ai-prompt" data-kind="market" ${aiBusy ? "disabled" : ""}>${esc(msg.aiMarket)}</button>
        <button class="ai-chip" data-action="ai-prompt" data-kind="review" ${aiBusy || !closed ? "disabled" : ""} title="${closed ? "" : esc(msg.aiNotClosed)}">${esc(msg.aiDailyReview)}</button>
        <button class="ai-chip" data-action="ai-prompt" data-kind="limitup" ${aiBusy ? "disabled" : ""}>${esc(msg.aiLimitUp)}</button>
      </div>
    `
    : "";

  const pulseStripHtml = `
    <div class="pulse-strip">
      <div class="breadth-box">
        <div class="breadth-bar" title="涨 ${summary.up} / 平 ${summary.flat} / 跌 ${summary.down}">
          <div class="breadth-up" style="width:${upPct.toFixed(1)}%"></div>
          <div class="breadth-flat" style="width:${flatPct.toFixed(1)}%"></div>
          <div class="breadth-down" style="width:${downPct.toFixed(1)}%"></div>
        </div>
        <div class="breadth-stats num">
          <span class="up">${summary.up}↑</span>
          <span class="down">${summary.down}↓</span>
          <span class="flat">${summary.flat}平</span>
        </div>
        ${triggeredTotal > 0 ? `<span class="alert-pill">🔔 ${triggeredTotal} 触发</span>` : ""}
      </div>
      ${aiBarHtml}
    </div>
  `;

  const groupTabsHtml = groups
    .map(
      (g, i) => `
      <button class="group-tab ${i === quotes.groupIndex ? "active" : ""}" draggable="true" data-action="select-group" data-idx="${i}" title="拖动可调整分组顺序">
        <span class="group-grip">⋮⋮</span>
        <span>${esc(g.name)}</span>
        <span class="group-count num">${g.symbols.length}</span>
      </button>
    `,
    )
    .join("");

  const searchDrawerHtml = searchOpen
    ? `
      <div class="search-panel">
        <div class="search-input-wrap">
          <span class="search-icon">${ICON_SEARCH}</span>
          <input id="search-input" type="text" value="${esc(searchQuery)}" placeholder="${esc(msg.searchPlaceholder)}" autocomplete="off" />
          <button class="btn btn-sm" data-action="close-search">${esc(msg.close)}</button>
        </div>
        <div id="search-results" class="search-results">
          ${renderSearchResultsHtml()}
        </div>
      </div>
    `
    : "";

  const rowsHtml =
    quotes.rows.length === 0
      ? `<div class="empty">${esc(msg.emptyGroup)}</div>`
      : quotes.rows
          .map((row) => {
            const pct = row.changePercent ?? 0;
            const cls = !row.live ? "flat" : pct > 0 ? "up" : pct < 0 ? "down" : "flat";
            const pctStr =
              row.live && row.changePercent !== undefined
                ? `${row.changePercent > 0 ? "+" : ""}${row.changePercent.toFixed(2)}%`
                : "--";
            const flash = flashMap.get(row.code);
            const flashCls = flash === "up" ? "flash-up" : flash === "down" ? "flash-down" : "";
            return `
              <div class="stock-row ${flashCls}" data-action="open-detail" data-code="${esc(row.code)}">
                <div class="sym-cell">
                  <div class="sym-name">${esc(row.name)}</div>
                  <div class="sym-sub">
                    <span class="mkt-badge ${row.market}">${marketLabel(row.market)}</span>
                    <span class="num">${esc(row.displayCode)}</span>
                  </div>
                </div>
                <div>${renderSparklineSvg(row.minutes, row.changePercent)}</div>
                <div class="price-col">
                  <div class="price-main num ${cls}">${row.live ? fmtPrice(row.price) : "--"}</div>
                  <span class="pct-pill num ${cls}">${pctStr}</span>
                </div>
                <div class="trigger-col">
                  ${formatTriggerBadge(row)}
                  ${formatTargetHint(row)}
                </div>
                <button class="btn btn-ghost btn-sm row-remove" title="Remove" data-action="remove-symbol" data-code="${esc(row.code)}" style="padding:2px 5px">×</button>
              </div>
            `;
          })
          .join("");

  return `
    ${pulseStripHtml}
    <div class="group-bar">
      <div class="group-tabs">
        ${groupTabsHtml}
        <button class="btn btn-sm" data-action="new-group">${esc(msg.newGroup)}</button>
      </div>
      <div class="header-actions">
        <button class="btn btn-ghost btn-sm" data-action="rename-group">${esc(msg.renameGroup)}</button>
        ${groups.length > 1 ? `<button class="btn btn-ghost btn-sm btn-danger" data-action="delete-group">${esc(msg.deleteGroup)}</button>` : ""}
      </div>
    </div>
    ${searchDrawerHtml}
    <div class="list-card">
      <div class="list-head">
        <div>${esc(msg.colName)}</div>
        <div>${esc(msg.colTrend)}</div>
        <div class="right">${esc(msg.colPrice)}</div>
        <div class="right">${esc(msg.colTarget)}</div>
        <div></div>
      </div>
      ${rowsHtml}
    </div>
  `;
}

function renderDetailView(st: DashboardState, code: string): string {
  const msg = t();
  const row = st.quotes.rows.find((r) => r.code === code);
  if (!row) {
    selectedCode = null;
    return renderListView(st);
  }
  const pct = row.changePercent ?? 0;
  const cls = !row.live ? "flat" : pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  const chgAmt =
    row.live && row.changeAmount !== undefined
      ? `${row.changeAmount > 0 ? "+" : ""}${fmtPrice(row.changeAmount)}`
      : "--";
  const chgPct =
    row.live && row.changePercent !== undefined
      ? `${row.changePercent > 0 ? "+" : ""}${row.changePercent.toFixed(2)}%`
      : "--";

  const hasRange =
    row.live &&
    row.high !== undefined &&
    row.low !== undefined &&
    row.price !== undefined &&
    row.high > row.low;
  const rangePos = hasRange
    ? Math.max(0, Math.min(100, ((row.price! - row.low!) / (row.high! - row.low!)) * 100))
    : 50;

  const ma = st.prefs.ma;
  const isKline = chartTab !== "minute";

  return `
    <div class="detail-head">
      <button class="btn btn-sm" data-action="back-list">${esc(msg.back)}</button>
      <div class="header-actions">
        ${
          canSendMessage
            ? `<button class="btn btn-primary btn-sm" data-action="ai-research" data-code="${esc(row.code)}" data-name="${esc(row.name)}" ${aiBusy ? "disabled" : ""}>${esc(msg.aiResearch)}</button>`
            : ""
        }
      </div>
    </div>

    <div class="detail-quote-card">
      <div class="detail-top">
        <div class="detail-title">
          <div class="detail-name-row">
            <span class="detail-name">${esc(row.name)}</span>
            <span class="mkt-badge ${row.market}">${marketLabel(row.market)}</span>
            ${formatTriggerBadge(row)}
          </div>
          <div class="sym-sub num">${esc(row.code)}</div>
        </div>
        <div class="detail-price-box">
          <div class="detail-price num ${cls}">${row.live ? fmtPrice(row.price) : "--"}</div>
          <div class="detail-delta-row">
            <span class="num ${cls}">${chgAmt}</span>
            <span class="pct-pill num ${cls}">${chgPct}</span>
          </div>
        </div>
      </div>

      ${
        hasRange
          ? `
          <div class="range-wrap">
            <span class="num down">${fmtPrice(row.low)}</span>
            <div class="range-track">
              <div class="range-fill" style="width:${rangePos.toFixed(1)}%"></div>
              <div class="range-thumb" style="left:${rangePos.toFixed(1)}%"></div>
            </div>
            <span class="num up">${fmtPrice(row.high)}</span>
          </div>
        `
          : ""
      }

      <div class="detail-stats">
        <div class="stat-item"><span class="stat-label">${esc(msg.high)}</span><span class="stat-val num up">${fmtPrice(row.high)}</span></div>
        <div class="stat-item"><span class="stat-label">${esc(msg.low)}</span><span class="stat-val num down">${fmtPrice(row.low)}</span></div>
        <div class="stat-item"><span class="stat-label">${esc(msg.volume)}</span><span class="stat-val num">${fmtCompact(row.volume)}</span></div>
        <div class="stat-item"><span class="stat-label">${esc(msg.amount)}</span><span class="stat-val num">${fmtCompact(row.amount)}</span></div>
      </div>

      <div class="target-row">
        <div class="target-box ${row.trigger === "buy" ? "hit-buy" : ""}" data-action="edit-target" data-side="buy">
          <div class="target-label">
            <strong class="down">${esc(msg.buyTarget)}</strong>
            <span>价格 ≤ 目标价触发</span>
          </div>
          ${
            editingTarget === "buy"
              ? `<input id="target-input" class="num" type="number" step="0.01" value="${row.buyPrice ?? ""}" placeholder="0.00" />`
              : `<span class="num" style="font-weight:700;font-size:13.5px">${row.buyPrice !== undefined ? fmtPrice(row.buyPrice) : esc(msg.unset)}</span>`
          }
        </div>
        <div class="target-box ${row.trigger === "sell" ? "hit-sell" : ""}" data-action="edit-target" data-side="sell">
          <div class="target-label">
            <strong class="up">${esc(msg.sellTarget)}</strong>
            <span>价格 ≥ 目标价触发</span>
          </div>
          ${
            editingTarget === "sell"
              ? `<input id="target-input" class="num" type="number" step="0.01" value="${row.sellPrice ?? ""}" placeholder="0.00" />`
              : `<span class="num" style="font-weight:700;font-size:13.5px">${row.sellPrice !== undefined ? fmtPrice(row.sellPrice) : esc(msg.unset)}</span>`
          }
        </div>
      </div>
    </div>

    <div class="chart-card">
      <div class="chart-toolbar">
        <div class="seg-tabs">
          <button class="seg-tab ${chartTab === "minute" ? "active" : ""}" data-action="chart-tab" data-tab="minute">${esc(msg.tabMinute)}</button>
          <button class="seg-tab ${chartTab === "day" ? "active" : ""}" data-action="chart-tab" data-tab="day">${esc(msg.tabDay)}</button>
          <button class="seg-tab ${chartTab === "week" ? "active" : ""}" data-action="chart-tab" data-tab="week">${esc(msg.tabWeek)}</button>
          <button class="seg-tab ${chartTab === "month" ? "active" : ""}" data-action="chart-tab" data-tab="month">${esc(msg.tabMonth)}</button>
        </div>
        ${
          isKline
            ? `
            <div class="ma-controls">
              <div class="zoom-group">
                <button data-action="zoom-in" title="Zoom in">+</button>
                <button data-action="zoom-out" title="Zoom out">−</button>
                <button data-action="zoom-reset">${esc(msg.resetZoom)}</button>
              </div>
              <button class="ma-pill num ${ma.ma5 ? "on" : ""}" style="color:var(--ma5)" data-action="toggle-ma" data-ma="ma5">MA5</button>
              <button class="ma-pill num ${ma.ma10 ? "on" : ""}" style="color:var(--ma10)" data-action="toggle-ma" data-ma="ma10">MA10</button>
              <button class="ma-pill num ${ma.ma20 ? "on" : ""}" style="color:var(--ma20)" data-action="toggle-ma" data-ma="ma20">MA20</button>
              <button class="ma-pill num ${ma.ma60 ? "on" : ""}" style="color:var(--ma60)" data-action="toggle-ma" data-ma="ma60">MA60</button>
            </div>
          `
            : ""
        }
      </div>
      <div id="chart-tooltip" class="chart-tooltip"></div>
      <div id="chart-stage" class="chart-stage">
        ${chartLoading ? `<div class="empty">${esc(msg.loadingChart)}</div>` : ""}
      </div>
    </div>
  `;
}

function render(): void {
  const root = document.getElementById("root");
  if (!root) return;
  const msg = t();

  if (!state) {
    root.innerHTML = `<div class="app"><div class="empty">${esc(msg.loadingChart)}</div></div>`;
    return;
  }

  const { updatedAt } = state.quotes;
  const effectiveTheme = state.prefs.theme === "auto" ? hostTheme : state.prefs.theme;
  const themeIcon = effectiveTheme === "dark" ? ICON_SUN : ICON_MOON;
  const timeStr = new Date(updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  root.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand">
          <div class="brand-mark">${ICON_BRAND}</div>
          <div class="brand-text">
            <div class="brand-title-row">
              <h1>${esc(msg.brandTitle)}</h1>
              <span class="live-dot" title="实时监控中"></span>
            </div>
          </div>
        </div>
        <div class="header-actions">
          ${!selectedCode ? `<button class="btn btn-primary btn-sm" data-action="open-search">${esc(msg.addStock)}</button>` : ""}
          <button class="btn btn-sm num" data-action="refresh" ${refreshing ? "disabled" : ""}>${ICON_REFRESH}<span id="refresh-cd">${countdown}s</span></button>
          <button class="btn btn-icon" data-action="toggle-theme" title="Theme">${themeIcon}</button>
          <select id="locale-select" class="lang-select">
            ${LOCALE_OPTIONS.map(
              (o) => `<option value="${o.value}" ${o.value === state?.prefs.locale ? "selected" : ""}>${o.label}</option>`,
            ).join("")}
          </select>
        </div>
      </header>

      ${toast ? `<div class="toast ${toast.kind}">${esc(toast.text)}</div>` : ""}

      ${selectedCode ? renderDetailView(state, selectedCode) : renderListView(state)}

      <footer class="footer-meta">
        <span class="num">${esc(msg.updatedAt)} ${timeStr}</span>
        <span>A股/ETF/港股: 腾讯财经 · 美股: 东方财富 · 加密: OKX/Gate</span>
      </footer>
    </div>
  `;

  bindEvents();

  if (selectedCode && !chartLoading) {
    const stage = document.getElementById("chart-stage");
    const tip = document.getElementById("chart-tooltip");
    if (stage && tip) {
      if (chartTab === "minute") {
        if (minuteData?.error) {
          stage.innerHTML = `<div class="empty">${esc(minuteData.error)}</div>`;
        } else if (minuteData) {
          renderMinuteChart(stage, tip, minuteData.points, minuteData.prevClose);
        }
      } else {
        if (klineData?.error) {
          stage.innerHTML = `<div class="empty">${esc(klineData.error)}</div>`;
        } else if (klineData) {
          renderKlineChart(stage, tip, klineData.candles, state.prefs.ma, klineVisibleCount);
        }
      }
    }
  }
}

function bindEvents(): void {
  const root = document.getElementById("root");
  if (!root || !state) return;

  const localeSel = document.getElementById("locale-select") as HTMLSelectElement | null;
  localeSel?.addEventListener("change", () => {
    void updatePrefs({ locale: localeSel.value });
  });

  const searchInput = document.getElementById("search-input") as HTMLInputElement | null;
  if (searchInput) {
    searchInput.focus();
    searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);

    const scheduleSearch = () => {
      searchQuery = searchInput.value;
      if (searchDebounce !== null) window.clearTimeout(searchDebounce);
      const q = searchQuery.trim();
      if (!q) {
        searchRequestSeq += 1;
        searchResults = [];
        searchLoading = false;
        renderSearchResultsOnly();
        return;
      }
      searchLoading = true;
      renderSearchResultsOnly();
      const seq = ++searchRequestSeq;
      searchDebounce = window.setTimeout(async () => {
        try {
          const res = await callTool<{ rows: SearchItem[] }>("stock_app_search", {
            query: q,
            limit: 40,
          });
          if (seq !== searchRequestSeq) return;
          searchResults = res?.rows ?? [];
        } catch {
          if (seq !== searchRequestSeq) return;
          searchResults = [];
        } finally {
          if (seq === searchRequestSeq) {
            searchLoading = false;
            renderSearchResultsOnly();
          }
        }
      }, 240);
    };

    searchInput.addEventListener("compositionstart", () => {
      isImeComposing = true;
    });
    searchInput.addEventListener("compositionend", () => {
      isImeComposing = false;
      scheduleSearch();
    });
    searchInput.addEventListener("input", () => {
      if (isImeComposing) return;
      scheduleSearch();
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        searchOpen = false;
        searchQuery = "";
        searchResults = [];
        render();
      }
    });
  }

  const targetInput = document.getElementById("target-input") as HTMLInputElement | null;
  if (targetInput && selectedCode && editingTarget) {
    targetInput.focus();
    targetInput.select();
    const commit = async () => {
      if (!state || !selectedCode || !editingTarget) return;
      const raw = targetInput.value.trim();
      const val = raw === "" ? undefined : parseFloat(raw);
      const nextGroups = state.groups.map((g) => ({
        name: g.name,
        symbols: g.symbols.map((s) => {
          if (s.code !== selectedCode) return { ...s };
          const copy = { ...s };
          if (editingTarget === "buy") {
            if (val !== undefined && Number.isFinite(val) && val > 0) copy.buyPrice = val;
            else delete copy.buyPrice;
          } else {
            if (val !== undefined && Number.isFinite(val) && val > 0) copy.sellPrice = val;
            else delete copy.sellPrice;
          }
          return copy;
        }),
      }));
      editingTarget = null;
      await saveGroups(nextGroups, state.quotes.groupIndex);
    };
    targetInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape") {
        editingTarget = null;
        render();
      }
    });
    targetInput.addEventListener("blur", () => {
      void commit();
    });
  }

  // Drag-and-drop group tab reordering
  root.querySelectorAll<HTMLElement>(".group-tab[draggable='true']").forEach((tab) => {
    tab.addEventListener("dragstart", (ev) => {
      const idx = parseInt(tab.dataset.idx ?? "-1", 10);
      if (idx < 0) return;
      dragGroupIdx = idx;
      tab.classList.add("dragging");
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", String(idx));
      }
    });

    tab.addEventListener("dragover", (ev) => {
      if (dragGroupIdx === null) return;
      const targetIdx = parseInt(tab.dataset.idx ?? "-1", 10);
      if (targetIdx < 0 || targetIdx === dragGroupIdx) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
      const rect = tab.getBoundingClientRect();
      const before = (ev as DragEvent).clientX < rect.left + rect.width / 2;
      tab.classList.toggle("drag-over-left", before);
      tab.classList.toggle("drag-over-right", !before);
    });

    tab.addEventListener("dragleave", () => {
      tab.classList.remove("drag-over-left", "drag-over-right");
    });

    tab.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      tab.classList.remove("drag-over-left", "drag-over-right");
      if (!state || dragGroupIdx === null) return;
      const fromIdx = dragGroupIdx;
      dragGroupIdx = null;
      const targetIdx = parseInt(tab.dataset.idx ?? "-1", 10);
      if (targetIdx < 0 || fromIdx === targetIdx) return;

      const rect = tab.getBoundingClientRect();
      const before = (ev as DragEvent).clientX < rect.left + rect.width / 2;
      let toIdx = before ? targetIdx : targetIdx + 1;
      if (fromIdx < toIdx) toIdx -= 1;
      if (toIdx === fromIdx || toIdx < 0 || toIdx >= state.groups.length) return;

      const nextGroups = state.groups.map((g) => ({
        name: g.name,
        symbols: g.symbols.map((s) => ({ ...s })),
      }));
      const [moved] = nextGroups.splice(fromIdx, 1);
      nextGroups.splice(toIdx, 0, moved);

      const curActive = state.quotes.groupIndex;
      let nextActive = curActive;
      if (curActive === fromIdx) nextActive = toIdx;
      else if (fromIdx < curActive && toIdx >= curActive) nextActive = curActive - 1;
      else if (fromIdx > curActive && toIdx <= curActive) nextActive = curActive + 1;

      await saveGroups(nextGroups, nextActive);
    });

    tab.addEventListener("dragend", () => {
      dragGroupIdx = null;
      root.querySelectorAll(".group-tab").forEach((el) => {
        el.classList.remove("dragging", "drag-over-left", "drag-over-right");
      });
    });
  });

  root.querySelectorAll<HTMLElement>("[data-action]").forEach((el) => {
    el.addEventListener("click", async (ev) => {
      if (!state) return;
      const action = el.dataset.action;
      if (action === "remove-symbol" || action === "edit-target") {
        ev.stopPropagation();
      }

      if (action === "refresh") {
        await refreshQuotes();
      } else if (action === "toggle-theme") {
        const cur = state.prefs.theme === "auto" ? hostTheme : state.prefs.theme;
        await updatePrefs({ theme: cur === "dark" ? "light" : "dark" });
      } else if (action === "open-search") {
        searchOpen = !searchOpen;
        render();
      } else if (action === "close-search") {
        searchOpen = false;
        searchQuery = "";
        searchResults = [];
        render();
      } else if (action === "select-group") {
        const idx = parseInt(el.dataset.idx ?? "0", 10) || 0;
        await updatePrefs({ activeGroupIndex: idx });
        await refreshQuotes(idx);
      } else if (action === "new-group") {
        const name = window.prompt(t().groupPromptNew, `自选${state.groups.length + 1}`);
        if (!name?.trim()) return;
        const next = [...state.groups, { name: name.trim(), symbols: [] }];
        await saveGroups(next, next.length - 1);
      } else if (action === "rename-group") {
        const idx = state.quotes.groupIndex;
        const cur = state.groups[idx]?.name ?? "";
        const name = window.prompt(t().groupPromptRename, cur);
        if (!name?.trim()) return;
        const next = state.groups.map((g, i) => (i === idx ? { ...g, name: name.trim() } : g));
        await saveGroups(next, idx);
      } else if (action === "delete-group") {
        if (state.groups.length <= 1) return;
        if (!window.confirm(t().confirmDeleteGroup)) return;
        const idx = state.quotes.groupIndex;
        const next = state.groups.filter((_, i) => i !== idx);
        await saveGroups(next, Math.max(0, idx - 1));
      } else if (action === "add-symbol") {
        const code = el.dataset.code;
        const name = el.dataset.name;
        if (!code) return;
        const idx = state.quotes.groupIndex;
        const next = state.groups.map((g, i) =>
          i === idx ? { ...g, symbols: [...g.symbols, { code, name }] } : g,
        );
        await saveGroups(next, idx);
      } else if (action === "remove-symbol") {
        const code = el.dataset.code;
        if (!code) return;
        const idx = state.quotes.groupIndex;
        const next = state.groups.map((g) => ({
          ...g,
          symbols: g.symbols.filter((s) => s.code !== code),
        }));
        await saveGroups(next, idx);
      } else if (action === "open-detail") {
        const code = el.dataset.code;
        if (!code) return;
        selectedCode = code;
        chartTab = "minute";
        editingTarget = null;
        minuteData = null;
        klineData = null;
        klineVisibleCount = 65;
        await loadDetailChart(code, "minute");
      } else if (action === "back-list") {
        selectedCode = null;
        editingTarget = null;
        render();
      } else if (action === "chart-tab") {
        const tab = el.dataset.tab as ChartTab;
        if (!selectedCode || !tab || tab === chartTab) return;
        chartTab = tab;
        await loadDetailChart(selectedCode, tab);
      } else if (action === "zoom-in") {
        klineVisibleCount = Math.max(15, Math.round(klineVisibleCount * 0.72));
        render();
      } else if (action === "zoom-out") {
        klineVisibleCount = Math.min(160, Math.round(klineVisibleCount * 1.38));
        render();
      } else if (action === "zoom-reset") {
        klineVisibleCount = 65;
        render();
      } else if (action === "toggle-ma") {
        const key = el.dataset.ma as keyof MaConfig;
        if (!key) return;
        await updatePrefs({ ma: { [key]: !state.prefs.ma[key] } });
      } else if (action === "edit-target") {
        if (editingTarget) return;
        editingTarget = el.dataset.side === "sell" ? "sell" : "buy";
        render();
      } else if (action === "ai-research") {
        const code = el.dataset.code ?? "";
        const name = el.dataset.name ?? code;
        await sendAiPrompt(`分析${name}（${code}）`);
      } else if (action === "ai-prompt") {
        const kind = el.dataset.kind;
        if (kind === "market") await sendAiPrompt("行情分析");
        else if (kind === "review") await sendAiPrompt("每日复盘");
        else if (kind === "limitup") await sendAiPrompt("涨停分析");
      }
    });
  });
}

function startPolling(): void {
  if (tickTimer !== null) window.clearInterval(tickTimer);
  tickTimer = window.setInterval(() => {
    if (!state) return;
    countdown -= 1;
    if (countdown <= 0) {
      countdown = state.prefs.refreshIntervalSec || 10;
      void refreshQuotes();
    } else if (!editingTarget && !searchOpen) {
      const cd = document.getElementById("refresh-cd");
      if (cd) cd.textContent = `${countdown}s`;
    }
  }, 1000);
}

async function init(): Promise<void> {
  app.ontoolresult = (result) => {
    const sc = result.structuredContent as DashboardState | undefined;
    if (sc && sc.quotes) {
      ingestState(sc, false);
    }
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) {
      hostTheme = ctx.theme === "light" ? "light" : "dark";
      applyDocumentTheme(ctx.theme);
      applyEffectiveTheme();
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
  };

  await app.connect();

  const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
  canSendMessage = Boolean(caps?.message);

  const ctx = app.getHostContext();
  if (ctx?.theme) {
    hostTheme = ctx.theme === "light" ? "light" : "dark";
    applyDocumentTheme(ctx.theme);
  }
  if (ctx?.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }

  startPolling();

  if (!state) {
    await refreshQuotes();
  }
}

void init();
