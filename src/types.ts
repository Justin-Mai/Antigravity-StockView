export type UiLocale = "zh-CN" | "zh-TW" | "en";
export type ThemePref = "auto" | "dark" | "light";
export type MarketType = "a" | "etf" | "hk" | "us" | "crypto";
export type TriggerStatus = "buy" | "sell" | "wait" | "none";
export type KlinePeriod = "day" | "week" | "month";

export interface WatchSymbol {
  code: string;
  name?: string;
  buyPrice?: number;
  sellPrice?: number;
}

export interface WatchGroup {
  name: string;
  symbols: WatchSymbol[];
}

export interface MaConfig {
  ma5: boolean;
  ma10: boolean;
  ma20: boolean;
  ma60: boolean;
}

export interface UiPrefs {
  locale: UiLocale;
  theme: ThemePref;
  activeGroupIndex: number;
  refreshIntervalSec: number;
  ma: MaConfig;
}

export interface PersistedSettings {
  version: 2;
  groups: WatchGroup[];
  prefs: UiPrefs;
  migratedFrom?: string | null;
  updatedAt: number;
}

export interface RawQuote {
  code?: string;
  name?: string;
  price: number;
  changeAmount: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  updatedAt?: number;
}

export interface QuoteFetchResult {
  quote: RawQuote | null;
  prices: number[];
}

export interface QuoteRow {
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

export interface GroupQuotesResponse {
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

export interface MinutePoint {
  t: number;
  p: number;
  v: number;
}

export interface MinuteDetail {
  code: string;
  market: MarketType;
  date: string | null;
  prevClose: number | null;
  points: MinutePoint[];
  error: string | null;
  updatedAt: number;
}

export interface KlineCandle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface KlineResult {
  code: string;
  market: MarketType;
  period: KlinePeriod;
  candles: KlineCandle[];
  error: string | null;
  updatedAt: number;
}

export interface SearchItem {
  code: string;
  displayCode: string;
  name: string;
  market: MarketType;
}

export interface DashboardState {
  dataDir: string;
  prefs: UiPrefs;
  groups: WatchGroup[];
  quotes: GroupQuotesResponse;
}
