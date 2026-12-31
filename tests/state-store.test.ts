import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { StateStore, normalizeCode } from "../src/store/state-store.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "stockview-store-"));
}

describe("StateStore", () => {
  it("normalizes codes across A-share, ETF, HK, US, and Crypto", () => {
    expect(normalizeCode("600519")).toBe("sh600519");
    expect(normalizeCode("000001")).toBe("sz000001");
    expect(normalizeCode("510300")).toBe("sh510300");
    expect(normalizeCode("159915")).toBe("sz159915");
    expect(normalizeCode("HK01810")).toBe("hk01810");
    expect(normalizeCode("usaapl")).toBe("usAAPL");
    expect(normalizeCode("cr:btc-usdt")).toBe("cr:BTC-USDT");
  });

  it("initializes default groups and persists add/target/remove/group operations", () => {
    const dir = tmpDir();
    const store = new StateStore(dir, { legacySettingsPath: path.join(dir, "missing.json") });
    expect(store.getGroups().length).toBe(2);
    expect(store.getGroups()[0].symbols.length).toBe(3);

    const added = store.addSymbol("600519", { name: "贵州茅台", buyPrice: 1400, sellPrice: 1800 });
    expect(added.added).toBe(true);
    expect(added.symbol.code).toBe("sh600519");
    expect(added.symbol.buyPrice).toBe(1400);

    const dup = store.addSymbol("sh600519", { buyPrice: 1450 });
    expect(dup.added).toBe(false);
    expect(dup.symbol.buyPrice).toBe(1450);

    const updated = store.setTargetPrice("sh600519", { sellPrice: null });
    expect(updated.updated).toBe(true);
    expect(updated.symbol?.sellPrice).toBeUndefined();
    expect(updated.symbol?.buyPrice).toBe(1450);

    const created = store.createGroup("美股观察");
    expect(created.groups.length).toBe(3);
    expect(store.renameGroup(2, "美股与加密").renamed).toBe(true);
    expect(store.getGroups()[2].name).toBe("美股与加密");

    // Reorder group 2 -> index 0 and ensure activeGroupIndex shifts properly
    store.updatePrefs({ activeGroupIndex: 0 });
    const reordered = store.reorderGroup(2, 0);
    expect(reordered.reordered).toBe(true);
    expect(reordered.groups[0].name).toBe("美股与加密");
    expect(reordered.activeGroupIndex).toBe(1);

    expect(store.deleteGroup(0).deleted).toBe(true);
    expect(store.getGroups().length).toBe(2);

    expect(store.removeSymbol("600519").removed).toBe(true);

    // Reload from disk
    const reloaded = new StateStore(dir, { legacySettingsPath: path.join(dir, "missing.json") });
    expect(reloaded.getGroups()[0].symbols.some((s) => s.code === "sh600519")).toBe(false);
  });

  it("migrates legacy ~/.stocking/settings.json on first init", () => {
    const dir = tmpDir();
    const legacy = path.join(dir, "legacy.json");
    fs.writeFileSync(
      legacy,
      JSON.stringify({
        groups: [{ name: "我的核心", symbols: [{ code: "sh600519", buyPrice: 1300 }] }],
      }),
      "utf-8",
    );
    const dataDir = path.join(dir, "data");
    const store = new StateStore(dataDir, { legacySettingsPath: legacy });
    expect(store.getGroups().length).toBe(1);
    expect(store.getGroups()[0].name).toBe("我的核心");
    expect(store.getGroups()[0].symbols[0].code).toBe("sh600519");
    expect(store.getGroups()[0].symbols[0].buyPrice).toBe(1300);
  });
});
