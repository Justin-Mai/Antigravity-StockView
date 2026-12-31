/**
 * Crypto market data provider with dual-source failover:
 *   1. OKX Spot public REST API (https://www.okx.com/api/v5)
 *   2. Gate.io Spot v4 public REST API (https://api.gateio.ws/api/v4)
 *
 * No API key required. Automatically switches to the reachable source and
 * remembers it during a cooldown window so unreachable hosts add zero delay.
 *
 * Symbol format: `cr:<BASE>-USDT` (e.g. `cr:BTC-USDT`, `cr:ETH-USDT`).
 */
import type { KlineCandle, KlinePeriod, MinutePoint, QuoteFetchResult } from "../types.js";

const OKX = "https://www.okx.com/api/v5";
const GATE = "https://api.gateio.ws/api/v4";
const UA = "antigravity-stockview/1.0 (Google Antigravity plugin)";
const TZ_OFFSET_MS = 8 * 3600 * 1000;
const FAIL_COOLDOWN_MS = 5 * 60 * 1000;

export const CRYPTO_PREFIX = "cr:";

type CryptoSource = "okx" | "gate";

let okxFailedAt = 0;
let gateFailedAt = 0;

function orderedSources(): CryptoSource[] {
  const now = Date.now();
  const okxDown = okxFailedAt > 0 && now - okxFailedAt < FAIL_COOLDOWN_MS;
  const gateDown = gateFailedAt > 0 && now - gateFailedAt < FAIL_COOLDOWN_MS;
  if (okxDown && !gateDown) return ["gate", "okx"];
  if (gateDown && !okxDown) return ["okx", "gate"];
  return ["okx", "gate"];
}

function markFailed(src: CryptoSource): void {
  if (src === "okx") okxFailedAt = Date.now();
  else gateFailedAt = Date.now();
}

function markHealthy(src: CryptoSource): void {
  if (src === "okx") okxFailedAt = 0;
  else gateFailedAt = 0;
}

export function isCryptoCode(code: string): boolean {
  return typeof code === "string" && /^cr:/i.test(code);
}

export function parseCryptoCode(code: string): { instId: string; base: string; quote: string } {
  const instId = String(code ?? "").slice(CRYPTO_PREFIX.length).trim().toUpperCase();
  const [base = "", quote = ""] = instId.split("-");
  return { instId, base, quote };
}

export function cryptoCode(base: string, quote = "USDT"): string {
  return `${CRYPTO_PREFIX}${String(base).toUpperCase()}-${String(quote).toUpperCase()}`;
}

function toGatePair(instId: string): string {
  return instId.replace(/-/g, "_");
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : fallback;
};

interface OkxResponse {
  code?: string;
  msg?: string;
  data?: unknown[];
}

async function okxJson(apiPath: string, timeout = 8000): Promise<OkxResponse> {
  const res = await fetch(`${OKX}${apiPath}`, {
    headers: { accept: "application/json", "user-agent": UA },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as OkxResponse;
  if (json && typeof json.code === "string" && json.code !== "0") {
    throw new Error(`OKX ${json.code}: ${json.msg ?? ""}`);
  }
  return json;
}

async function gateJson<T>(apiPath: string, timeout = 10000): Promise<T> {
  const res = await fetch(`${GATE}${apiPath}`, {
    headers: { accept: "application/json", "user-agent": UA },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`Gate HTTP ${res.status}`);
  return (await res.json()) as T;
}

/* ------------------------------------------------------------------ Quote */

async function fetchOkxQuote(instId: string, withSeries: boolean): Promise<QuoteFetchResult> {
  const json = await okxJson(`/market/ticker?instId=${encodeURIComponent(instId)}`);
  const t = json.data?.[0] as Record<string, unknown> | undefined;
  if (!t || t.last === undefined) throw new Error("empty okx ticker");
  const price = num(t.last, NaN);
  if (!Number.isFinite(price)) throw new Error("invalid okx price");
  const open24h = num(t.open24h, NaN);
  const changeAmount = Number.isFinite(open24h) ? price - open24h : 0;
  const changePercent = Number.isFinite(open24h) && open24h > 0 ? (changeAmount / open24h) * 100 : 0;

  let prices: number[] = [];
  if (withSeries) {
    try {
      const cj = await okxJson(`/market/candles?instId=${encodeURIComponent(instId)}&bar=5m&limit=48`);
      prices = ((cj.data ?? []) as unknown[][])
        .map((r) => num(r[4], NaN))
        .filter((p) => Number.isFinite(p) && p > 0)
        .reverse();
    } catch {
      // Mini sparkline failure does not block quote
    }
  }

  return {
    quote: {
      price,
      changeAmount,
      changePercent,
      high: num(t.high24h),
      low: num(t.low24h),
      volume: num(t.vol24h),
      amount: num(t.volCcy24h),
      updatedAt: num(t.ts, Date.now()),
    },
    prices,
  };
}

async function fetchGateQuote(instId: string, withSeries: boolean): Promise<QuoteFetchResult> {
  const pair = toGatePair(instId);
  const list = await gateJson<Array<Record<string, unknown>>>(
    `/spot/tickers?currency_pair=${encodeURIComponent(pair)}`,
  );
  const t = Array.isArray(list) ? list[0] : undefined;
  if (!t || t.last === undefined) throw new Error("empty gate ticker");
  const price = num(t.last, NaN);
  if (!Number.isFinite(price)) throw new Error("invalid gate price");
  const changePercent = num(t.change_percentage, 0);
  const prevPrice = changePercent !== -100 ? price / (1 + changePercent / 100) : price;
  const changeAmount = price - prevPrice;

  let prices: number[] = [];
  if (withSeries) {
    try {
      const rows = await gateJson<unknown[][]>(
        `/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=5m&limit=48`,
      );
      // Gate candlesticks: [ts_sec, quote_vol, close, high, low, open, base_vol, is_closed]
      prices = (Array.isArray(rows) ? rows : [])
        .map((r) => num(r[2], NaN))
        .filter((p) => Number.isFinite(p) && p > 0);
    } catch {
      // Mini sparkline failure does not block quote
    }
  }

  return {
    quote: {
      price,
      changeAmount,
      changePercent,
      high: num(t.high_24h),
      low: num(t.low_24h),
      volume: num(t.base_volume),
      amount: num(t.quote_volume),
      updatedAt: Date.now(),
    },
    prices,
  };
}

export async function fetchCryptoQuote(code: string, withSeries = false): Promise<QuoteFetchResult> {
  const { instId } = parseCryptoCode(code);
  if (!instId) return { quote: null, prices: [] };

  for (const src of orderedSources()) {
    try {
      const res = src === "okx"
        ? await fetchOkxQuote(instId, withSeries)
        : await fetchGateQuote(instId, withSeries);
      markHealthy(src);
      return res;
    } catch {
      markFailed(src);
    }
  }
  return { quote: null, prices: [] };
}

/* ------------------------------------------------------------------ K-line */

const OKX_BAR: Record<KlinePeriod, string> = { day: "1D", week: "1W", month: "1M" };
const GATE_BAR: Record<KlinePeriod, string> = { day: "1d", week: "7d", month: "30d" };
const LIMIT_OF_PERIOD: Record<KlinePeriod, number> = { day: 160, week: 120, month: 60 };

async function fetchOkxKline(instId: string, period: KlinePeriod): Promise<KlineCandle[]> {
  const bar = OKX_BAR[period] ?? "1D";
  const limit = LIMIT_OF_PERIOD[period] ?? 160;
  const json = await okxJson(`/market/candles?instId=${encodeURIComponent(instId)}&bar=${bar}&limit=${limit}`);
  const rows = (json.data ?? []) as unknown[][];
  return rows
    .map((r) => ({
      time: new Date(num(r[0]) + TZ_OFFSET_MS).toISOString().slice(0, 10),
      open: num(r[1], NaN),
      high: num(r[2], NaN),
      low: num(r[3], NaN),
      close: num(r[4], NaN),
      volume: num(r[5]),
    }))
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.time) && Number.isFinite(c.open) && Number.isFinite(c.close))
    .sort((a, b) => a.time.localeCompare(b.time));
}

async function fetchGateKline(instId: string, period: KlinePeriod): Promise<KlineCandle[]> {
  const pair = toGatePair(instId);
  const interval = GATE_BAR[period] ?? "1d";
  const limit = LIMIT_OF_PERIOD[period] ?? 160;
  const rows = await gateJson<unknown[][]>(
    `/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=${interval}&limit=${limit}`,
  );
  // Gate candlesticks: [ts_sec, quote_vol, close, high, low, open, base_vol, is_closed]
  return (Array.isArray(rows) ? rows : [])
    .map((r) => ({
      time: new Date(num(r[0]) * 1000 + TZ_OFFSET_MS).toISOString().slice(0, 10),
      open: num(r[5], NaN),
      high: num(r[3], NaN),
      low: num(r[4], NaN),
      close: num(r[2], NaN),
      volume: num(r[6]),
    }))
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.time) && Number.isFinite(c.open) && Number.isFinite(c.close))
    .sort((a, b) => a.time.localeCompare(b.time));
}

export async function fetchCryptoKline(
  code: string,
  period: KlinePeriod = "day",
): Promise<{ candles: KlineCandle[]; error: string | null }> {
  const { instId } = parseCryptoCode(code);
  if (!instId) return { candles: [], error: "无效的币种代码" };

  for (const src of orderedSources()) {
    try {
      const candles = src === "okx"
        ? await fetchOkxKline(instId, period)
        : await fetchGateKline(instId, period);
      markHealthy(src);
      if (candles.length > 0) return { candles, error: null };
    } catch {
      markFailed(src);
    }
  }
  return { candles: [], error: "行情获取失败" };
}

/* ------------------------------------------------------------------ Minute */

async function fetchOkxMinute(
  instId: string,
): Promise<{ date: string | null; prevClose: number | null; points: MinutePoint[] }> {
  const json = await okxJson(`/market/candles?instId=${encodeURIComponent(instId)}&bar=5m&limit=288`);
  const rows = (json.data ?? []) as unknown[][];
  const asc = [...rows].sort((a, b) => num(a[0]) - num(b[0]));
  const points: MinutePoint[] = asc
    .map((r) => ({ t: Math.round(num(r[0]) / 1000), p: num(r[4], NaN), v: num(r[5]) }))
    .filter((p) => Number.isFinite(p.t) && p.t > 0 && Number.isFinite(p.p) && p.p > 0);
  if (!points.length) throw new Error("empty okx minute");
  const prevClose = num(asc[0][1], NaN);
  return {
    date: new Date(points[points.length - 1].t * 1000 + TZ_OFFSET_MS).toISOString().slice(0, 10),
    prevClose: Number.isFinite(prevClose) ? prevClose : points[0].p,
    points,
  };
}

async function fetchGateMinute(
  instId: string,
): Promise<{ date: string | null; prevClose: number | null; points: MinutePoint[] }> {
  const pair = toGatePair(instId);
  const rows = await gateJson<unknown[][]>(
    `/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=5m&limit=288`,
  );
  const asc = [...(Array.isArray(rows) ? rows : [])].sort((a, b) => num(a[0]) - num(b[0]));
  const points: MinutePoint[] = asc
    .map((r) => ({ t: Math.round(num(r[0])), p: num(r[2], NaN), v: num(r[6]) }))
    .filter((p) => Number.isFinite(p.t) && p.t > 0 && Number.isFinite(p.p) && p.p > 0);
  if (!points.length) throw new Error("empty gate minute");
  const prevClose = num(asc[0][5], NaN);
  return {
    date: new Date(points[points.length - 1].t * 1000 + TZ_OFFSET_MS).toISOString().slice(0, 10),
    prevClose: Number.isFinite(prevClose) ? prevClose : points[0].p,
    points,
  };
}

export async function fetchCryptoMinute(
  code: string,
): Promise<{ date: string | null; prevClose: number | null; points: MinutePoint[]; error: string | null }> {
  const { instId } = parseCryptoCode(code);
  const empty = { date: null, prevClose: null, points: [] as MinutePoint[], error: null as string | null };
  if (!instId) return { ...empty, error: "无效的币种代码" };

  for (const src of orderedSources()) {
    try {
      const res = src === "okx" ? await fetchOkxMinute(instId) : await fetchGateMinute(instId);
      markHealthy(src);
      return { ...res, error: null };
    } catch {
      markFailed(src);
    }
  }
  return { ...empty, error: "行情获取失败" };
}

/* ------------------------------------------------------------------ Search */

export const COMMON_COINS = [
  { id: "btc", symbol: "BTC", name: "比特币" },
  { id: "eth", symbol: "ETH", name: "以太坊" },
  { id: "usdt", symbol: "USDT", name: "泰达币" },
  { id: "bnb", symbol: "BNB", name: "币安币" },
  { id: "sol", symbol: "SOL", name: "Solana" },
  { id: "xrp", symbol: "XRP", name: "瑞波币" },
  { id: "doge", symbol: "DOGE", name: "狗狗币" },
  { id: "ada", symbol: "ADA", name: "艾达币" },
  { id: "trx", symbol: "TRX", name: "波场" },
  { id: "avax", symbol: "AVAX", name: "雪崩" },
  { id: "link", symbol: "LINK", name: "Chainlink" },
  { id: "dot", symbol: "DOT", name: "波卡" },
  { id: "ltc", symbol: "LTC", name: "莱特币" },
  { id: "bch", symbol: "BCH", name: "比特币现金" },
  { id: "etc", symbol: "ETC", name: "以太经典" },
  { id: "uni", symbol: "UNI", name: "Uniswap" },
  { id: "ton", symbol: "TON", name: "Toncoin" },
  { id: "shib", symbol: "SHIB", name: "柴犬币" },
  { id: "pepe", symbol: "PEPE", name: "Pepe" },
  { id: "sui", symbol: "SUI", name: "Sui" },
  { id: "apt", symbol: "APT", name: "Aptos" },
  { id: "arb", symbol: "ARB", name: "Arbitrum" },
  { id: "op", symbol: "OP", name: "Optimism" },
  { id: "hbar", symbol: "HBAR", name: "Hedera" },
  { id: "okb", symbol: "OKB", name: "OKB" },
];

let instrumentsCache: { at: number; list: Array<{ instId: string; base: string; source: string }> } | null = null;
const INSTRUMENTS_TTL_MS = 30 * 60 * 1000;

async function loadInstruments(): Promise<Array<{ instId: string; base: string; source: string }>> {
  if (instrumentsCache && Date.now() - instrumentsCache.at < INSTRUMENTS_TTL_MS) {
    return instrumentsCache.list;
  }

  for (const src of orderedSources()) {
    try {
      if (src === "okx") {
        const json = await okxJson("/public/instruments?instType=SPOT", 15000);
        const list = ((json.data ?? []) as Array<Record<string, unknown>>)
          .filter(
            (i) =>
              i.state === "live" &&
              i.quoteCcy === "USDT" &&
              typeof i.baseCcy === "string" &&
              typeof i.instId === "string",
          )
          .map((i) => ({ instId: i.instId as string, base: i.baseCcy as string, source: "OKX" }));
        if (list.length > 0) {
          markHealthy("okx");
          instrumentsCache = { at: Date.now(), list };
          return list;
        }
      } else {
        const pairs = await gateJson<Array<Record<string, unknown>>>("/spot/currency_pairs", 15000);
        const list = (Array.isArray(pairs) ? pairs : [])
          .filter(
            (i) =>
              i.trade_status === "tradable" &&
              i.quote === "USDT" &&
              typeof i.base === "string",
          )
          .map((i) => ({
            instId: `${String(i.base).toUpperCase()}-USDT`,
            base: String(i.base).toUpperCase(),
            source: "Gate",
          }));
        if (list.length > 0) {
          markHealthy("gate");
          instrumentsCache = { at: Date.now(), list };
          return list;
        }
      }
    } catch {
      markFailed(src);
    }
  }
  return [];
}

export async function searchCrypto(needle: string, limit = 30): Promise<Array<{ code: string; name: string }>> {
  const raw = String(needle ?? "").trim();
  if (!raw) return [];
  const q = raw.toUpperCase();
  const out: Array<{ code: string; name: string; rank: number }> = [];
  const seen = new Set<string>();
  const push = (code: string, name: string, rank: number) => {
    if (seen.has(code)) return;
    seen.add(code);
    out.push({ code, name, rank });
  };

  for (const c of COMMON_COINS) {
    if (c.symbol.includes(q) || c.id.toUpperCase().includes(q) || c.name.includes(raw)) {
      push(cryptoCode(c.symbol), `${c.name} ${c.symbol}`, c.symbol === q ? 0 : 1);
    }
  }

  try {
    const list = await loadInstruments();
    for (const i of list) {
      if (!i.instId.includes(q)) continue;
      push(cryptoCode(i.base), `${i.base} · ${i.source} 现货`, i.base === q ? 0 : 2);
      if (out.length >= limit * 3) break;
    }
  } catch {
    // Fallback to local coin table
  }

  return out
    .sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code))
    .slice(0, limit)
    .map(({ code, name }) => ({ code, name }));
}
