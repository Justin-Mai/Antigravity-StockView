/**
 * US stock market data provider via Eastmoney API.
 * Symbol format: `us<TICKER>` (e.g. `usAAPL`, `usNVDA`).
 * Exchange secid prefixes: 105=NASDAQ, 106=NYSE, 107=AMEX.
 */
import type { KlineCandle, KlinePeriod, MinutePoint, QuoteFetchResult } from "../types.js";

const EM_PUSH = "https://push2.eastmoney.com";
const EM_HIS = "https://push2his.eastmoney.com";
const HEADERS = {
  accept: "application/json, text/plain, */*",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  referer: "https://quote.eastmoney.com/",
};

const US_EXCHANGES = ["105", "106", "107"] as const;
const SUFFIX_TO_EXCHANGE: Record<string, string> = { OQ: "105", N: "106", AM: "107" };

export function isUSCode(code: string): boolean {
  return typeof code === "string" && /^us/i.test(code);
}

export function parseUSCode(code: string): { ticker: string; suffix: string } {
  const raw = String(code ?? "").replace(/^us/i, "").trim().toUpperCase();
  const dot = raw.lastIndexOf(".");
  const maybeSuffix = dot > 0 ? raw.slice(dot + 1) : "";
  if (maybeSuffix && SUFFIX_TO_EXCHANGE[maybeSuffix]) {
    return { ticker: raw.slice(0, dot), suffix: maybeSuffix };
  }
  return { ticker: raw, suffix: "" };
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : fallback;
};

async function emJson(url: string, timeout = 12000): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

const SECID_CACHE = new Map<string, string | null>();

export function seedUSSecid(ticker: string, suffix: string): void {
  const t = String(ticker ?? "").toUpperCase();
  const ex = SUFFIX_TO_EXCHANGE[String(suffix ?? "").toUpperCase()];
  if (t && ex) SECID_CACHE.set(t, `${ex}.${t}`);
}

export async function resolveUSSecid(code: string): Promise<string | null> {
  const { ticker, suffix } = parseUSCode(code);
  if (!ticker) return null;
  if (SECID_CACHE.has(ticker)) return SECID_CACHE.get(ticker) ?? null;
  if (suffix) seedUSSecid(ticker, suffix);
  if (SECID_CACHE.has(ticker)) return SECID_CACHE.get(ticker) ?? null;
  for (const ex of US_EXCHANGES) {
    const secid = `${ex}.${ticker}`;
    try {
      const j = await emJson(`${EM_PUSH}/api/qt/stock/get?secid=${secid}&fields=f57,f58&invt=2&fltt=2`, 8000);
      const data = j.data as Record<string, unknown> | undefined;
      if (data?.f57) {
        SECID_CACHE.set(ticker, secid);
        return secid;
      }
    } catch {
      // Try next exchange
    }
  }
  SECID_CACHE.set(ticker, null);
  return null;
}

const SNAP_FIELDS = "f43,f44,f45,f46,f47,f48,f57,f58,f59,f60,f169,f170,f171";

export async function fetchUSQuote(code: string, withSeries = false): Promise<QuoteFetchResult> {
  const secid = await resolveUSSecid(code);
  if (!secid) return { quote: null, prices: [] };
  try {
    const j = await emJson(`${EM_PUSH}/api/qt/stock/get?secid=${secid}&fields=${SNAP_FIELDS}&invt=2&fltt=2`);
    const d = j.data as Record<string, unknown> | undefined;
    if (!d || d.f43 === undefined || d.f43 === null) return { quote: null, prices: [] };
    const price = num(d.f43, NaN);
    if (!Number.isFinite(price)) return { quote: null, prices: [] };

    const quote = {
      name: typeof d.f58 === "string" ? d.f58 : "",
      price,
      changeAmount: num(d.f169),
      changePercent: num(d.f170),
      high: num(d.f44),
      low: num(d.f45),
      volume: num(d.f47),
      amount: num(d.f48),
      updatedAt: Date.now(),
    };

    let prices: number[] = [];
    if (withSeries) {
      try {
        const tr = await emJson(
          `${EM_HIS}/api/qt/stock/trends2/get?secid=${secid}` +
            "&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f53&iscr=0&ndays=1",
        );
        const trends = ((tr.data as Record<string, unknown> | undefined)?.trends ?? []) as unknown[];
        prices = trends
          .map((row) => num(String(row).split(",")[1], NaN))
          .filter((p) => Number.isFinite(p) && p > 0);
      } catch {
        // Mini sparkline failure does not block quote
      }
    }
    return { quote, prices };
  } catch {
    return { quote: null, prices: [] };
  }
}

const KLT_OF_PERIOD: Record<KlinePeriod, string> = { day: "101", week: "102", month: "103" };
const LIMIT_OF_PERIOD: Record<KlinePeriod, number> = { day: 160, week: 120, month: 60 };

export async function fetchUSKline(
  code: string,
  period: KlinePeriod = "day",
): Promise<{ candles: KlineCandle[]; error: string | null }> {
  const secid = await resolveUSSecid(code);
  if (!secid) return { candles: [], error: "未找到该美股代码" };
  const klt = KLT_OF_PERIOD[period] ?? "101";
  const lmt = LIMIT_OF_PERIOD[period] ?? 160;
  try {
    const j = await emJson(
      `${EM_HIS}/api/qt/stock/kline/get?secid=${secid}&klt=${klt}&fqt=1&lmt=${lmt}&end=20500101` +
        "&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    );
    const rows = ((j.data as Record<string, unknown> | undefined)?.klines ?? []) as unknown[];
    if (!rows.length) return { candles: [], error: "无K线数据" };
    const candles: KlineCandle[] = rows
      .map((line) => {
        const c = String(line).split(",");
        return {
          time: c[0] ?? "",
          open: num(c[1], NaN),
          close: num(c[2], NaN),
          high: num(c[3], NaN),
          low: num(c[4], NaN),
          volume: num(c[5]),
        };
      })
      .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.time) && Number.isFinite(c.open) && Number.isFinite(c.close))
      .sort((a, b) => a.time.localeCompare(b.time));
    if (!candles.length) return { candles: [], error: "无K线数据" };
    return { candles, error: null };
  } catch {
    return { candles: [], error: "行情获取失败" };
  }
}

export async function fetchUSMinute(
  code: string,
): Promise<{ date: string | null; prevClose: number | null; points: MinutePoint[]; error: string | null }> {
  const secid = await resolveUSSecid(code);
  const empty = { date: null, prevClose: null, points: [] as MinutePoint[], error: null as string | null };
  if (!secid) return { ...empty, error: "未找到该美股代码" };
  try {
    const j = await emJson(
      `${EM_HIS}/api/qt/stock/trends2/get?secid=${secid}` +
        "&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f53,f54,f55,f56,f57,f58&iscr=0&ndays=1",
    );
    const d = j.data as Record<string, unknown> | undefined;
    if (!d || !Array.isArray(d.trends) || !d.trends.length) return { ...empty, error: "无分时数据" };
    const points: MinutePoint[] = [];
    for (const line of d.trends) {
      const c = String(line).split(",");
      if (c.length < 2) continue;
      const hm = String(c[0]).trim();
      const p = num(c[1], NaN);
      const v = num(c[4]);
      if (!Number.isFinite(p) || p <= 0) continue;
      const t = Math.round(Date.parse(`${hm.replace(" ", "T")}:00+08:00`) / 1000);
      if (!Number.isFinite(t) || t <= 0) continue;
      points.push({ t, p, v });
    }
    if (!points.length) return { ...empty, error: "无分时数据" };
    const prevClose = num(d.preClose, NaN);
    return {
      date: String(d.trends[0]).slice(0, 10),
      prevClose: Number.isFinite(prevClose) && prevClose > 0 ? prevClose : points[0].p,
      points,
      error: null,
    };
  } catch {
    return { ...empty, error: "行情获取失败" };
  }
}
