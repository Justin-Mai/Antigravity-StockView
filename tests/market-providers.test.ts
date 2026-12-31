import { describe, expect, it } from "vitest";
import { computeTrigger, detectMarket, displayCode } from "../src/providers/market.js";
import { parseCryptoCode, isCryptoCode } from "../src/providers/crypto.js";
import { parseUSCode, isUSCode } from "../src/providers/usstock.js";
import { parseTencentMinuteJson } from "../src/providers/tencent.js";

describe("market helpers & parsers", () => {
  it("detects markets and strips display prefixes", () => {
    expect(detectMarket("sh600519")).toBe("a");
    expect(detectMarket("sh510300")).toBe("etf");
    expect(detectMarket("sz159915")).toBe("etf");
    expect(detectMarket("hk01810")).toBe("hk");
    expect(detectMarket("usAAPL")).toBe("us");
    expect(detectMarket("cr:BTC-USDT")).toBe("crypto");

    expect(displayCode("sh600519")).toBe("600519");
    expect(displayCode("hk01810")).toBe("01810");
    expect(displayCode("usAAPL")).toBe("AAPL");
    expect(displayCode("cr:BTC-USDT")).toBe("BTC-USDT");
  });

  it("computes buy/sell/wait/none trigger states", () => {
    expect(computeTrigger(100)).toBe("none");
    expect(computeTrigger(100, 95, 110)).toBe("wait");
    expect(computeTrigger(95, 95, 110)).toBe("buy");
    expect(computeTrigger(112, 95, 110)).toBe("sell");
  });

  it("parses US and Crypto codes cleanly", () => {
    expect(isUSCode("usNVDA")).toBe(true);
    expect(parseUSCode("usAAPL.OQ")).toEqual({ ticker: "AAPL", suffix: "OQ" });
    expect(isCryptoCode("cr:ETH-USDT")).toBe(true);
    expect(parseCryptoCode("cr:eth-usdt")).toEqual({ instId: "ETH-USDT", base: "ETH", quote: "USDT" });
  });

  it("parses Tencent minute/quote JSON payload", () => {
    const qt = new Array<string>(40).fill("0");
    qt[1] = "贵州茅台";
    qt[3] = "1520.50";
    qt[6] = "12345";
    qt[31] = "20.50";
    qt[32] = "1.37";
    qt[33] = "1530.00";
    qt[34] = "1500.00";
    qt[37] = "188000";

    const res = parseTencentMinuteJson(
      "sh600519",
      {
        code: 0,
        data: {
          sh600519: {
            data: { data: ["0930 1505.00 100", "0931 1510.00 200"] },
            qt: { sh600519: qt },
          },
        },
      },
      true,
    );

    expect(res.quote?.name).toBe("贵州茅台");
    expect(res.quote?.price).toBe(1520.5);
    expect(res.quote?.changePercent).toBe(1.37);
    expect(res.prices).toEqual([1505, 1510]);
  });
});
