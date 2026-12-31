/**
 * A-share, ETF, and Hong Kong stock market data provider via Tencent Finance API.
 * Includes dual-host fallback and smartbox search (HK/US/ETF).
 */
import type { KlineCandle, KlinePeriod, MinutePoint, QuoteFetchResult } from "../types.js";
import { seedUSSecid } from "./usstock.js";

const MINUTE_API_HOSTS = ["https://proxy.finance.qq.com/ifzqgtimg", "https://web.ifzq.gtimg.cn"];
const MINUTE_API_PATH = "/appstock/app/minute/query?code={code}&r=0.1";
const KLINE_API = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={code},{period},,,{count},qfq";
const SMARTBOX_API = "https://smartbox.gtimg.cn/s3/?v=2&q={q}&t=all";

export function normalizeTencentCode(code: string): string {
  if (/^(sh|sz|hk|us)/i.test(code)) return code.slice(0, 2).toLowerCase() + code.slice(2);
  if (/^(60|68|51|56|58)/.test(code)) return `sh${code}`;
  if (/^(00|30|39|15|16)/.test(code)) return `sz${code}`;
  return `sh${code}`;
}

async function fetchJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

async function fetchMinuteJson(apiCode: string): Promise<Record<string, unknown>> {
  let lastError: unknown = null;
  for (const host of MINUTE_API_HOSTS) {
    try {
      return await fetchJson(host + MINUTE_API_PATH.replace("{code}", encodeURIComponent(apiCode)));
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("分时接口不可用");
}

export function parseTencentMinuteJson(
  code: string,
  json: Record<string, unknown>,
  includeMinutes: boolean,
): QuoteFetchResult {
  if (!json || json.code !== 0) return { quote: null, prices: [] };
  const apiCode = normalizeTencentCode(code);
  const dataMap = json.data as Record<string, Record<string, unknown>> | undefined;
  const sd = dataMap?.[apiCode];
  if (!sd) return { quote: null, prices: [] };

  const prices: number[] = [];
  if (includeMinutes) {
    const raw = (sd.data as Record<string, unknown> | undefined)?.data;
    if (Array.isArray(raw)) {
      for (const line of raw) {
        const parts = String(line).split(" ");
        if (parts.length >= 2) {
          const p = parseFloat(parts[1]);
          if (!Number.isNaN(p)) prices.push(p);
        }
      }
    }
  }

  const qtMap = sd.qt as Record<string, unknown[]> | undefined;
  const qt = qtMap?.[apiCode];
  if (Array.isArray(qt) && qt.length >= 35) {
    return {
      quote: {
        code,
        name: String(qt[1] ?? ""),
        price: parseFloat(String(qt[3] ?? "0")),
        changeAmount: parseFloat(String(qt[31] ?? "0")),
        changePercent: parseFloat(String(qt[32] ?? "0")),
        high: parseFloat(String(qt[33] ?? "0")),
        low: parseFloat(String(qt[34] ?? "0")),
        volume: parseInt(String(qt[6] ?? "0"), 10),
        amount: parseFloat(String(qt[37] ?? "0")) * 10000,
        updatedAt: Date.now(),
      },
      prices,
    };
  }
  return { quote: null, prices };
}

export async function fetchTencentQuote(code: string, includeMinutes: boolean): Promise<QuoteFetchResult> {
  try {
    const json = await fetchMinuteJson(normalizeTencentCode(code));
    return parseTencentMinuteJson(code, json, includeMinutes);
  } catch {
    return { quote: null, prices: [] };
  }
}

export async function fetchTencentKline(
  code: string,
  period: KlinePeriod,
  refPrice?: number | null,
): Promise<{ candles: KlineCandle[]; error: string | null }> {
  const apiCode = normalizeTencentCode(code);
  const count = period === "day" ? "160" : "120";
  const url = KLINE_API.replace("{code}", encodeURIComponent(apiCode))
    .replace("{period}", period)
    .replace("{count}", count);

  try {
    const json = await fetchJson(url);
    if (!json || json.code !== 0) return { candles: [], error: "接口返回异常" };
    const dataMap = json.data as Record<string, Record<string, unknown>> | undefined;
    const sd = dataMap?.[apiCode];
    if (!sd) return { candles: [], error: "无K线数据" };

    const keys =
      period === "day"
        ? ["qfqday", "day", "hfqday"]
        : period === "week"
          ? ["qfqweek", "week", "hfqweek"]
          : ["qfqmonth", "month", "hfqmonth"];

    let rows: unknown[] | null = null;
    for (const k of keys) {
      if (Array.isArray(sd[k])) {
        rows = sd[k] as unknown[];
        break;
      }
    }
    if (!rows) return { candles: [], error: "无K线数据" };

    const candles: KlineCandle[] = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const time = String(row[0]);
      const open = parseFloat(String(row[1]));
      const close = parseFloat(String(row[2]));
      const high = parseFloat(String(row[3]));
      const low = parseFloat(String(row[4]));
      if (!time || Number.isNaN(open) || Number.isNaN(close) || Number.isNaN(high) || Number.isNaN(low)) {
        continue;
      }
      candles.push({ time, open, high, low, close, volume: parseFloat(String(row[5] ?? "0")) || 0 });
    }
    if (candles.length === 0) return { candles: [], error: "无K线数据" };

    // Self-correction safeguard if column order differs
    if (typeof refPrice === "number" && Number.isFinite(refPrice) && refPrice > 0) {
      const last = candles[candles.length - 1];
      if (last && Math.abs(last.low - refPrice) < Math.abs(last.close - refPrice)) {
        for (const c of candles) {
          const close = c.low;
          const high = c.close;
          const low = c.high;
          c.close = close;
          c.high = high;
          c.low = low;
        }
      }
    }

    return { candles, error: null };
  } catch {
    return { candles: [], error: "行情获取失败" };
  }
}

export async function fetchTencentMinute(
  code: string,
): Promise<{ date: string | null; prevClose: number | null; points: MinutePoint[]; error: string | null }> {
  const apiCode = normalizeTencentCode(code);
  try {
    const json = await fetchMinuteJson(apiCode);
    if (!json || json.code !== 0) return { date: null, prevClose: null, points: [], error: "接口返回异常" };
    const dataMap = json.data as Record<string, Record<string, unknown>> | undefined;
    const sd = dataMap?.[apiCode];
    const dataObj = sd?.data as Record<string, unknown> | undefined;
    if (!sd || !dataObj) return { date: null, prevClose: null, points: [], error: "无分时数据" };

    const raw = dataObj.data;
    const date = typeof dataObj.date === "string" ? dataObj.date : "";
    const isoDate = date.length === 8 ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : "";
    const points: MinutePoint[] = [];

    if (Array.isArray(raw)) {
      for (const line of raw) {
        const parts = String(line).split(" ");
        if (parts.length < 3) continue;
        const hm = parts[0];
        const p = parseFloat(parts[1]);
        const v = parseFloat(parts[2]) || 0;
        if (!/^\d{4}$/.test(hm) || Number.isNaN(p)) continue;
        let t = 0;
        if (isoDate) {
          const ms = Date.parse(`${isoDate}T${hm.slice(0, 2)}:${hm.slice(2, 4)}:00+08:00`);
          if (!Number.isNaN(ms)) t = Math.round(ms / 1000);
        }
        if (t <= 0) continue;
        points.push({ t, p, v });
      }
    }

    let prevClose: number | null = null;
    const qt = (sd.qt as Record<string, unknown[]> | undefined)?.[apiCode];
    if (Array.isArray(qt) && qt.length >= 35) {
      const price = parseFloat(String(qt[3] ?? "0"));
      const chg = parseFloat(String(qt[32] ?? "0"));
      if (price > 0 && Number.isFinite(chg)) prevClose = price / (1 + chg / 100);
    }

    if (points.length === 0) return { date: date || null, prevClose, points: [], error: "无分时数据" };
    return { date: date || null, prevClose, points, error: null };
  } catch {
    return { date: null, prevClose: null, points: [], error: "行情获取失败" };
  }
}

export async function fetchSmartbox(needle: string): Promise<Array<{ code: string; name: string }>> {
  try {
    const res = await fetch(SMARTBOX_API.replace("{q}", encodeURIComponent(needle)), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const buf = new Uint8Array(await res.arrayBuffer());
    let text: string;
    try {
      text = new TextDecoder("gbk").decode(buf);
    } catch {
      text = new TextDecoder("utf-8").decode(buf);
    }
    const unescaped = text.replace(/\\u([0-9a-fA-F]{4})/g, (_m, h: string) =>
      String.fromCharCode(parseInt(h, 16)),
    );
    const m = unescaped.match(/v_hint="([^"]*)"/);
    if (!m) return [];
    const rows: Array<{ code: string; name: string }> = [];
    for (const part of m[1].split("^")) {
      const f = part.split("~");
      if (f.length < 5) continue;
      const market = f[0].toLowerCase();
      const code = f[1];
      const name = f[2];
      const type = f[4];
      if (!code) continue;
      if ((market === "sh" || market === "sz") && (type === "GP" || type.startsWith("GP-") || type === "ETF" || type === "ZS")) {
        rows.push({ code: market + code, name });
      } else if (market === "hk" && (type === "GP" || type === "ETF")) {
        rows.push({ code: market + code, name });
      } else if (market === "us" && (type === "GP" || type === "ETF")) {
        const dot = code.lastIndexOf(".");
        const maybeSuffix = dot > 0 ? code.slice(dot + 1).toUpperCase() : "";
        if (maybeSuffix === "PS") continue; // Skip OTC pink sheets unsupported by Eastmoney
        const hasExSuffix = maybeSuffix === "OQ" || maybeSuffix === "N" || maybeSuffix === "AM";
        const ticker = (hasExSuffix ? code.slice(0, dot) : code).toUpperCase();
        if (hasExSuffix) seedUSSecid(ticker, maybeSuffix);
        rows.push({ code: `us${ticker}`, name });
      }
    }
    return rows;
  } catch {
    return [];
  }
}
