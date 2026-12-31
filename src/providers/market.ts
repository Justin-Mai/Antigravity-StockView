import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  GroupQuotesResponse,
  KlinePeriod,
  KlineResult,
  MarketType,
  MinuteDetail,
  QuoteRow,
  SearchItem,
  TriggerStatus,
  WatchGroup,
  WatchSymbol,
} from "../types.js";
import { normalizeCode } from "../store/state-store.js";
import {
  fetchCryptoKline,
  fetchCryptoMinute,
  fetchCryptoQuote,
  isCryptoCode,
  searchCrypto,
} from "./crypto.js";
import {
  fetchSmartbox,
  fetchTencentKline,
  fetchTencentMinute,
  fetchTencentQuote,
} from "./tencent.js";
import { fetchUSKline, fetchUSMinute, fetchUSQuote, isUSCode } from "./usstock.js";

interface PoolEntry {
  code: string;
  name: string;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

function resolveDataFile(filename: string): string | null {
  const candidates = [
    process.env.ANTIGRAVITY_STOCKVIEW_DATA_POOL_DIR
      ? path.join(process.env.ANTIGRAVITY_STOCKVIEW_DATA_POOL_DIR, filename)
      : "",
    path.join(MODULE_DIR, "data", filename),
    path.join(MODULE_DIR, "..", "data", filename),
    path.join(MODULE_DIR, "..", "..", "data", filename),
    path.join(process.cwd(), "data", filename),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const poolCache = new Map<string, PoolEntry[]>();

function loadPool(filename: string): PoolEntry[] {
  const cached = poolCache.get(filename);
  if (cached) return cached;
  const filePath = resolveDataFile(filename);
  if (!filePath) {
    poolCache.set(filename, []);
    return [];
  }
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    const parsed = JSON.parse(clean);
    const list: PoolEntry[] = Array.isArray(parsed)
      ? parsed.filter((x): x is PoolEntry => Boolean(x && typeof x.code === "string"))
      : [];
    poolCache.set(filename, list);
    return list;
  } catch {
    poolCache.set(filename, []);
    return [];
  }
}

export function detectMarket(code: string): MarketType {
  if (isCryptoCode(code)) return "crypto";
  if (isUSCode(code)) return "us";
  if (/^hk/i.test(code)) return "hk";
  if (/^(sh5[168]|sz1[56])/i.test(code)) return "etf";
  return "a";
}

export function displayCode(code: string): string {
  if (isCryptoCode(code)) return code.slice(3).toUpperCase();
  if (isUSCode(code)) return code.slice(2).toUpperCase();
  if (/^(sh|sz|hk)/i.test(code)) return code.slice(2);
  return code;
}

export function computeTrigger(price: number, buyPrice?: number, sellPrice?: number): TriggerStatus {
  if (buyPrice === undefined && sellPrice === undefined) return "none";
  if (sellPrice !== undefined && price >= sellPrice) return "sell";
  if (buyPrice !== undefined && price <= buyPrice) return "buy";
  return "wait";
}

export async function searchStocks(needle: string, limit = 40): Promise<SearchItem[]> {
  const q = needle.trim();
  if (!q) return [];
  const lower = q.toLowerCase();
  const maxItems = Math.max(1, Math.min(limit, 80));
  const rows: SearchItem[] = [];
  const seen = new Set<string>();

  const push = (rawCode: string, name: string, forcedMarket?: MarketType) => {
    const code = normalizeCode(rawCode);
    if (!code || seen.has(code)) return;
    seen.add(code);
    rows.push({
      code,
      displayCode: displayCode(code),
      name: name || displayCode(code),
      market: forcedMarket ?? detectMarket(code),
    });
  };

  const matchLocal = (entry: PoolEntry, market: MarketType) => {
    if (entry.code.toLowerCase().includes(lower) || (entry.name && entry.name.toLowerCase().includes(lower))) {
      push(entry.code, entry.name, market);
    }
  };

  for (const s of loadPool("a_stocks.json")) {
    matchLocal(s, "a");
    if (rows.length >= maxItems) break;
  }
  if (rows.length < maxItems) {
    for (const s of loadPool("etf_stocks.json")) {
      matchLocal(s, "etf");
      if (rows.length >= maxItems) break;
    }
  }
  if (rows.length < maxItems) {
    for (const s of loadPool("hk_stocks.json")) {
      matchLocal(s, "hk");
      if (rows.length >= maxItems) break;
    }
  }

  if (rows.length < maxItems) {
    const [smart, coins] = await Promise.all([
      fetchSmartbox(q).catch(() => []),
      searchCrypto(q, maxItems).catch(() => []),
    ]);
    for (const s of [...smart, ...coins]) {
      push(s.code, s.name);
      if (rows.length >= maxItems) break;
    }
  }

  return rows;
}

export async function fetchSingleQuote(sym: WatchSymbol, includeMinutes = false): Promise<QuoteRow> {
  const code = normalizeCode(sym.code);
  const market = detectMarket(code);
  const parsed = isCryptoCode(code)
    ? await fetchCryptoQuote(code, includeMinutes)
    : isUSCode(code)
      ? await fetchUSQuote(code, includeMinutes)
      : await fetchTencentQuote(code, includeMinutes);

  const q = parsed.quote;
  const row: QuoteRow = {
    code,
    displayCode: displayCode(code),
    market,
    name: q?.name ? q.name : sym.name || displayCode(code),
    live: false,
    trigger: "none",
  };
  if (sym.buyPrice !== undefined) row.buyPrice = sym.buyPrice;
  if (sym.sellPrice !== undefined) row.sellPrice = sym.sellPrice;

  if (q) {
    row.live = true;
    row.price = q.price;
    row.changeAmount = q.changeAmount;
    row.changePercent = q.changePercent;
    row.high = q.high;
    row.low = q.low;
    row.volume = q.volume;
    row.amount = q.amount;
    row.trigger = computeTrigger(q.price, sym.buyPrice, sym.sellPrice);
    if (includeMinutes && parsed.prices.length > 0) {
      row.minutes = parsed.prices;
    }
  }
  return row;
}

export async function fetchGroupQuotes(
  groups: WatchGroup[],
  groupIndex = 0,
  includeMinutes = true,
): Promise<GroupQuotesResponse> {
  const safeIdx = groups.length > 0 ? Math.max(0, Math.min(groupIndex, groups.length - 1)) : 0;
  const group = groups[safeIdx] ?? { name: "自选1", symbols: [] };
  const rows = await Promise.all(group.symbols.map((s) => fetchSingleQuote(s, includeMinutes)));

  let live = 0;
  let up = 0;
  let down = 0;
  let flat = 0;
  let buyTriggered = 0;
  let sellTriggered = 0;
  let firstError: string | null = null;

  for (const r of rows) {
    if (r.live) {
      live += 1;
      const pct = r.changePercent ?? 0;
      if (pct > 0) up += 1;
      else if (pct < 0) down += 1;
      else flat += 1;
      if (r.trigger === "buy") buyTriggered += 1;
      if (r.trigger === "sell") sellTriggered += 1;
    } else if (!firstError) {
      firstError = `部分行情拉取失败 (${r.code})`;
    }
  }

  return {
    groups: groups.map((g) => ({ name: g.name, count: g.symbols.length })),
    groupIndex: safeIdx,
    groupName: group.name,
    rows,
    summary: {
      total: rows.length,
      live,
      up,
      down,
      flat,
      buyTriggered,
      sellTriggered,
    },
    updatedAt: Date.now(),
    firstError,
  };
}

export async function fetchMinute(rawCode: string): Promise<MinuteDetail> {
  const code = normalizeCode(rawCode);
  const market = detectMarket(code);
  if (!code) {
    return { code: "", market, date: null, prevClose: null, points: [], error: "缺少股票代码", updatedAt: Date.now() };
  }
  const result = isCryptoCode(code)
    ? await fetchCryptoMinute(code)
    : isUSCode(code)
      ? await fetchUSMinute(code)
      : await fetchTencentMinute(code);

  return {
    code,
    market,
    date: result.date,
    prevClose: result.prevClose,
    points: result.points,
    error: result.error,
    updatedAt: Date.now(),
  };
}

export async function fetchKline(
  rawCode: string,
  period: KlinePeriod = "day",
  refPrice?: number | null,
): Promise<KlineResult> {
  const code = normalizeCode(rawCode);
  const market = detectMarket(code);
  if (!code) {
    return { code: "", market, period, candles: [], error: "缺少股票代码", updatedAt: Date.now() };
  }
  const result = isCryptoCode(code)
    ? await fetchCryptoKline(code, period)
    : isUSCode(code)
      ? await fetchUSKline(code, period)
      : await fetchTencentKline(code, period, refPrice);

  return {
    code,
    market,
    period,
    candles: result.candles,
    error: result.error,
    updatedAt: Date.now(),
  };
}
