import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  MaConfig,
  PersistedSettings,
  ThemePref,
  UiLocale,
  UiPrefs,
  WatchGroup,
  WatchSymbol,
} from "../types.js";

export const DEFAULT_GROUPS: WatchGroup[] = [
  {
    name: "自选1",
    symbols: [
      { code: "sh000001", name: "上证指数" },
      { code: "sz399300", name: "沪深300" },
      { code: "sh601899", name: "紫金矿业" },
    ],
  },
  {
    name: "自选2",
    symbols: [],
  },
];

export const DEFAULT_MA: MaConfig = {
  ma5: true,
  ma10: true,
  ma20: true,
  ma60: false,
};

export const DEFAULT_PREFS: UiPrefs = {
  locale: "zh-CN",
  theme: "auto",
  activeGroupIndex: 0,
  refreshIntervalSec: 10,
  ma: { ...DEFAULT_MA },
};

export function normalizePrice(v: unknown): number | undefined {
  const n = typeof v === "string" ? parseFloat(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return undefined;
  return n;
}

export function normalizeCode(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.startsWith("cr:") || s.startsWith("CR:")) {
    const rest = s.slice(3).trim().toUpperCase();
    return rest ? `cr:${rest}` : "";
  }
  if (/^us/i.test(s)) {
    const rest = s.slice(2).trim().toUpperCase();
    return rest ? `us${rest}` : "";
  }
  if (/^(sh|sz|hk)/i.test(s)) {
    return s.slice(0, 2).toLowerCase() + s.slice(2).trim();
  }
  if (/^(60|68|51|56|58)/.test(s)) return `sh${s}`;
  if (/^(00|30|39|15|16)/.test(s)) return `sz${s}`;
  return `sh${s}`;
}

export function normalizeSymbol(raw: unknown): WatchSymbol | null {
  if (typeof raw === "string") {
    const code = normalizeCode(raw);
    return code ? { code } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.code !== "string" || !o.code.trim()) return null;
  const code = normalizeCode(o.code);
  if (!code) return null;
  const sym: WatchSymbol = { code };
  if (typeof o.name === "string" && o.name.trim()) sym.name = o.name.trim().slice(0, 64);
  const buy = normalizePrice(o.buyPrice);
  if (buy !== undefined) sym.buyPrice = buy;
  const sell = normalizePrice(o.sellPrice);
  if (sell !== undefined) sym.sellPrice = sell;
  return sym;
}

export function normalizeGroups(raw: unknown): WatchGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: WatchGroup[] = [];
  const globalSeen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const name =
      typeof o.name === "string" && o.name.trim()
        ? o.name.trim().slice(0, 32)
        : `分组${out.length + 1}`;
    const symbols: WatchSymbol[] = [];
    if (Array.isArray(o.symbols)) {
      for (const s of o.symbols) {
        const sym = normalizeSymbol(s);
        if (!sym || globalSeen.has(sym.code)) continue;
        globalSeen.add(sym.code);
        symbols.push(sym);
      }
    }
    out.push({ name, symbols });
  }
  return out;
}

function normalizeLocale(v: unknown): UiLocale {
  if (v === "zh-TW" || v === "en" || v === "zh-CN") return v;
  return "zh-CN";
}

function normalizeTheme(v: unknown): ThemePref {
  if (v === "dark" || v === "light" || v === "auto") return v;
  return "auto";
}

function normalizePrefs(raw: unknown, groupCount: number): UiPrefs {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const maRaw = o.ma && typeof o.ma === "object" ? (o.ma as Record<string, unknown>) : {};
  const idx = typeof o.activeGroupIndex === "number" && Number.isInteger(o.activeGroupIndex)
    ? Math.max(0, Math.min(o.activeGroupIndex, Math.max(0, groupCount - 1)))
    : 0;
  const interval = typeof o.refreshIntervalSec === "number" && Number.isFinite(o.refreshIntervalSec)
    ? Math.max(5, Math.min(300, Math.round(o.refreshIntervalSec)))
    : 10;
  return {
    locale: normalizeLocale(o.locale),
    theme: normalizeTheme(o.theme),
    activeGroupIndex: idx,
    refreshIntervalSec: interval,
    ma: {
      ma5: typeof maRaw.ma5 === "boolean" ? maRaw.ma5 : DEFAULT_MA.ma5,
      ma10: typeof maRaw.ma10 === "boolean" ? maRaw.ma10 : DEFAULT_MA.ma10,
      ma20: typeof maRaw.ma20 === "boolean" ? maRaw.ma20 : DEFAULT_MA.ma20,
      ma60: typeof maRaw.ma60 === "boolean" ? maRaw.ma60 : DEFAULT_MA.ma60,
    },
  };
}

function cloneDefaultGroups(): WatchGroup[] {
  return DEFAULT_GROUPS.map((g) => ({
    name: g.name,
    symbols: g.symbols.map((s) => ({ ...s })),
  }));
}

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export class StateStore {
  public readonly dataDir: string;
  private readonly settingsPath: string;
  private state: PersistedSettings;

  constructor(dataDir: string, options?: { legacySettingsPath?: string }) {
    this.dataDir = path.resolve(dataDir);
    this.settingsPath = path.join(this.dataDir, "settings.json");
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.state = this.loadOrInit(options?.legacySettingsPath);
  }

  private loadOrInit(legacySettingsPath?: string): PersistedSettings {
    if (fs.existsSync(this.settingsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, "utf-8")) as Record<string, unknown>;
        const groups = normalizeGroups(parsed.groups);
        const safeGroups = groups.length > 0 ? groups : cloneDefaultGroups();
        return {
          version: 2,
          groups: safeGroups,
          prefs: normalizePrefs(parsed.prefs, safeGroups.length),
          migratedFrom: typeof parsed.migratedFrom === "string" ? parsed.migratedFrom : null,
          updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
        };
      } catch {
        // Fall through to default init if corrupted
      }
    }

    // Attempt one-time migration from ~/.stocking/settings.json (same as dsh-stock-watch)
    const legacyPath = legacySettingsPath ?? path.join(os.homedir(), ".stocking", "settings.json");
    if (fs.existsSync(legacyPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyPath, "utf-8")) as Record<string, unknown>;
        let groups: WatchGroup[] = [];
        if (Array.isArray(parsed.groups)) {
          groups = normalizeGroups(parsed.groups);
        } else if (Array.isArray(parsed.symbols)) {
          groups = normalizeGroups([{ name: "自选1", symbols: parsed.symbols }]);
        }
        if (groups.length > 0) {
          const initial: PersistedSettings = {
            version: 2,
            groups,
            prefs: normalizePrefs(undefined, groups.length),
            migratedFrom: legacyPath,
            updatedAt: Date.now(),
          };
          atomicWriteJson(this.settingsPath, initial);
          return initial;
        }
      } catch {
        // Ignore legacy read error
      }
    }

    const fallbackGroups = cloneDefaultGroups();
    const initial: PersistedSettings = {
      version: 2,
      groups: fallbackGroups,
      prefs: normalizePrefs(undefined, fallbackGroups.length),
      migratedFrom: null,
      updatedAt: Date.now(),
    };
    atomicWriteJson(this.settingsPath, initial);
    return initial;
  }

  private save(): void {
    this.state.updatedAt = Date.now();
    atomicWriteJson(this.settingsPath, this.state);
  }

  public getGroups(): WatchGroup[] {
    return this.state.groups.map((g) => ({
      name: g.name,
      symbols: g.symbols.map((s) => ({ ...s })),
    }));
  }

  public getPrefs(): UiPrefs {
    return {
      ...this.state.prefs,
      ma: { ...this.state.prefs.ma },
    };
  }

  public getLocale(): UiLocale {
    return this.state.prefs.locale;
  }

  public setGroups(rawGroups: unknown): WatchGroup[] {
    const normalized = normalizeGroups(rawGroups);
    this.state.groups = normalized.length > 0 ? normalized : cloneDefaultGroups();
    if (this.state.prefs.activeGroupIndex >= this.state.groups.length) {
      this.state.prefs.activeGroupIndex = Math.max(0, this.state.groups.length - 1);
    }
    this.save();
    return this.getGroups();
  }

  public updatePrefs(patch: Partial<Omit<UiPrefs, "ma">> & { ma?: Partial<MaConfig> }): UiPrefs {
    const nextRaw = {
      ...this.state.prefs,
      ...patch,
      ma: {
        ...this.state.prefs.ma,
        ...(patch.ma ?? {}),
      },
    };
    this.state.prefs = normalizePrefs(nextRaw, this.state.groups.length);
    this.save();
    return this.getPrefs();
  }

  public addSymbol(
    rawCode: string,
    options?: { name?: string; groupIndex?: number; buyPrice?: number; sellPrice?: number },
  ): { added: boolean; symbol: WatchSymbol; groupIndex: number; alreadyInGroup?: number } {
    const code = normalizeCode(rawCode);
    if (!code) throw new Error("Invalid symbol code");

    // Check if already exists in any group
    for (let gi = 0; gi < this.state.groups.length; gi += 1) {
      const existing = this.state.groups[gi].symbols.find((s) => s.code === code);
      if (existing) {
        if (options?.name && !existing.name) existing.name = options.name.trim();
        if (options?.buyPrice !== undefined) existing.buyPrice = normalizePrice(options.buyPrice);
        if (options?.sellPrice !== undefined) existing.sellPrice = normalizePrice(options.sellPrice);
        this.save();
        return { added: false, symbol: { ...existing }, groupIndex: gi, alreadyInGroup: gi };
      }
    }

    const idx = Math.max(
      0,
      Math.min(
        options?.groupIndex ?? this.state.prefs.activeGroupIndex,
        this.state.groups.length - 1,
      ),
    );
    const sym: WatchSymbol = { code };
    if (options?.name?.trim()) sym.name = options.name.trim().slice(0, 64);
    const buy = normalizePrice(options?.buyPrice);
    if (buy !== undefined) sym.buyPrice = buy;
    const sell = normalizePrice(options?.sellPrice);
    if (sell !== undefined) sym.sellPrice = sell;

    this.state.groups[idx].symbols.push(sym);
    this.save();
    return { added: true, symbol: { ...sym }, groupIndex: idx };
  }

  public removeSymbol(rawCode: string): { removed: boolean; code: string; groupIndex?: number } {
    const code = normalizeCode(rawCode);
    for (let gi = 0; gi < this.state.groups.length; gi += 1) {
      const g = this.state.groups[gi];
      const before = g.symbols.length;
      g.symbols = g.symbols.filter((s) => s.code !== code);
      if (g.symbols.length < before) {
        this.save();
        return { removed: true, code, groupIndex: gi };
      }
    }
    return { removed: false, code };
  }

  public setTargetPrice(
    rawCode: string,
    targets: { buyPrice?: number | null; sellPrice?: number | null },
  ): { updated: boolean; symbol: WatchSymbol | null } {
    const code = normalizeCode(rawCode);
    for (const g of this.state.groups) {
      const sym = g.symbols.find((s) => s.code === code);
      if (sym) {
        if (targets.buyPrice === null) {
          delete sym.buyPrice;
        } else if (targets.buyPrice !== undefined) {
          const buy = normalizePrice(targets.buyPrice);
          if (buy === undefined) delete sym.buyPrice;
          else sym.buyPrice = buy;
        }
        if (targets.sellPrice === null) {
          delete sym.sellPrice;
        } else if (targets.sellPrice !== undefined) {
          const sell = normalizePrice(targets.sellPrice);
          if (sell === undefined) delete sym.sellPrice;
          else sym.sellPrice = sell;
        }
        this.save();
        return { updated: true, symbol: { ...sym } };
      }
    }
    return { updated: false, symbol: null };
  }

  public createGroup(name: string): { groupIndex: number; groups: WatchGroup[] } {
    const trimmed = name.trim().slice(0, 32) || `分组${this.state.groups.length + 1}`;
    this.state.groups.push({ name: trimmed, symbols: [] });
    const groupIndex = this.state.groups.length - 1;
    this.save();
    return { groupIndex, groups: this.getGroups() };
  }

  public renameGroup(groupIndex: number, name: string): { renamed: boolean; groups: WatchGroup[] } {
    if (groupIndex < 0 || groupIndex >= this.state.groups.length) {
      return { renamed: false, groups: this.getGroups() };
    }
    const trimmed = name.trim().slice(0, 32);
    if (!trimmed) return { renamed: false, groups: this.getGroups() };
    this.state.groups[groupIndex].name = trimmed;
    this.save();
    return { renamed: true, groups: this.getGroups() };
  }

  public deleteGroup(groupIndex: number): { deleted: boolean; groups: WatchGroup[] } {
    if (this.state.groups.length <= 1 || groupIndex < 0 || groupIndex >= this.state.groups.length) {
      return { deleted: false, groups: this.getGroups() };
    }
    this.state.groups.splice(groupIndex, 1);
    if (this.state.prefs.activeGroupIndex >= this.state.groups.length) {
      this.state.prefs.activeGroupIndex = this.state.groups.length - 1;
    }
    this.save();
    return { deleted: true, groups: this.getGroups() };
  }

  public reorderGroup(
    fromIndex: number,
    toIndex: number,
  ): { reordered: boolean; activeGroupIndex: number; groups: WatchGroup[] } {
    const len = this.state.groups.length;
    if (
      fromIndex < 0 ||
      fromIndex >= len ||
      toIndex < 0 ||
      toIndex >= len ||
      fromIndex === toIndex
    ) {
      return {
        reordered: false,
        activeGroupIndex: this.state.prefs.activeGroupIndex,
        groups: this.getGroups(),
      };
    }
    const [moved] = this.state.groups.splice(fromIndex, 1);
    this.state.groups.splice(toIndex, 0, moved);

    const active = this.state.prefs.activeGroupIndex;
    if (active === fromIndex) {
      this.state.prefs.activeGroupIndex = toIndex;
    } else if (fromIndex < active && toIndex >= active) {
      this.state.prefs.activeGroupIndex = active - 1;
    } else if (fromIndex > active && toIndex <= active) {
      this.state.prefs.activeGroupIndex = active + 1;
    }
    this.save();
    return {
      reordered: true,
      activeGroupIndex: this.state.prefs.activeGroupIndex,
      groups: this.getGroups(),
    };
  }
}
