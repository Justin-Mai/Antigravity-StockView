import os from "node:os";
import path from "node:path";
import {
  fetchGroupQuotes,
  fetchKline,
  fetchMinute,
  fetchSingleQuote,
  searchStocks,
} from "./providers/market.js";
import { StateStore, normalizeCode } from "./store/state-store.js";
import type { KlinePeriod } from "./types.js";

function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq > 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (argv[i + 1] && !argv[i + 1].startsWith("--")) {
        flags[arg.slice(2)] = argv[i + 1];
        i += 1;
      } else {
        flags[arg.slice(2)] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function usage(): void {
  console.log(`Antigravity-StockView CLI

Usage:
  node dist/cli.cjs quotes [--group 0] [--codes sh600519,usAAPL,cr:BTC-USDT] [--json]
  node dist/cli.cjs search <keyword> [--limit 20] [--json]
  node dist/cli.cjs minute <code> [--json]
  node dist/cli.cjs kline <code> [--period day|week|month] [--json]
  node dist/cli.cjs watchlist [--json]
  node dist/cli.cjs add <code> [--name 名称] [--group 0] [--buy 100] [--sell 150]
  node dist/cli.cjs remove <code>
  node dist/cli.cjs target <code> [--buy 100|clear] [--sell 150|clear]

Global options:
  --data-dir <path>   Override data directory (default ~/.antigravity-stockview)
`);
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  if (!cmd || cmd === "help" || flags.help) {
    usage();
    return;
  }

  const dataDir =
    typeof flags["data-dir"] === "string"
      ? flags["data-dir"]
      : process.env.ANTIGRAVITY_STOCKVIEW_DATA_DIR || path.join(os.homedir(), ".antigravity-stockview");
  const store = new StateStore(dataDir);
  const asJson = Boolean(flags.json);

  if (cmd === "watchlist") {
    const groups = store.getGroups();
    if (asJson) {
      console.log(JSON.stringify({ groups, prefs: store.getPrefs() }, null, 2));
      return;
    }
    groups.forEach((g, idx) => {
      console.log(`[${idx}] ${g.name} (${g.symbols.length})`);
      for (const s of g.symbols) {
        const targets = [
          s.buyPrice !== undefined ? `买≤${s.buyPrice}` : "",
          s.sellPrice !== undefined ? `卖≥${s.sellPrice}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        console.log(`  - ${s.code.padEnd(14)} ${(s.name ?? "").padEnd(12)} ${targets}`);
      }
    });
    return;
  }

  if (cmd === "quotes") {
    if (typeof flags.codes === "string" && flags.codes.trim()) {
      const codes = flags.codes.split(",").map((c) => normalizeCode(c)).filter(Boolean);
      const rows = await Promise.all(codes.map((c) => fetchSingleQuote({ code: c }, false)));
      if (asJson) {
        console.log(JSON.stringify(rows, null, 2));
        return;
      }
      for (const r of rows) {
        const pct = r.changePercent !== undefined ? `${r.changePercent > 0 ? "+" : ""}${r.changePercent.toFixed(2)}%` : "--";
        console.log(`${r.code.padEnd(14)} ${r.name.padEnd(14)} ${String(r.price ?? "--").padStart(10)}  ${pct.padStart(8)}`);
      }
      return;
    }
    const groupIdx = typeof flags.group === "string" ? parseInt(flags.group, 10) || 0 : store.getPrefs().activeGroupIndex;
    const resp = await fetchGroupQuotes(store.getGroups(), groupIdx, false);
    if (asJson) {
      console.log(JSON.stringify(resp, null, 2));
      return;
    }
    console.log(`Group: ${resp.groupName} (${resp.summary.up}↑ ${resp.summary.down}↓ ${resp.summary.flat}平)`);
    for (const r of resp.rows) {
      const pct = r.changePercent !== undefined ? `${r.changePercent > 0 ? "+" : ""}${r.changePercent.toFixed(2)}%` : "--";
      console.log(`${r.code.padEnd(14)} ${r.name.padEnd(14)} ${String(r.price ?? "--").padStart(10)}  ${pct.padStart(8)}  ${r.trigger}`);
    }
    return;
  }

  if (cmd === "search") {
    const keyword = positional.slice(1).join(" ").trim();
    if (!keyword) {
      console.error("Missing search keyword.");
      process.exit(1);
    }
    const limit = typeof flags.limit === "string" ? parseInt(flags.limit, 10) || 20 : 20;
    const rows = await searchStocks(keyword, limit);
    if (asJson) {
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    for (const r of rows) {
      console.log(`${r.code.padEnd(14)} [${r.market.toUpperCase().padEnd(6)}] ${r.name}`);
    }
    return;
  }

  if (cmd === "minute") {
    const code = positional[1];
    if (!code) {
      console.error("Missing symbol code.");
      process.exit(1);
    }
    const res = await fetchMinute(code);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    if (res.error) {
      console.error(`Error: ${res.error}`);
      process.exit(1);
    }
    const last = res.points[res.points.length - 1];
    console.log(`${res.code} (${res.date ?? "--"}) prevClose=${res.prevClose} points=${res.points.length} last=${last?.p}`);
    return;
  }

  if (cmd === "kline") {
    const code = positional[1];
    if (!code) {
      console.error("Missing symbol code.");
      process.exit(1);
    }
    const period: KlinePeriod =
      flags.period === "week" || flags.period === "month" ? flags.period : "day";
    const res = await fetchKline(code, period);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    if (res.error) {
      console.error(`Error: ${res.error}`);
      process.exit(1);
    }
    for (const c of res.candles.slice(-10)) {
      console.log(`${c.time}  O:${c.open}  H:${c.high}  L:${c.low}  C:${c.close}  V:${c.volume}`);
    }
    return;
  }

  if (cmd === "add") {
    const code = positional[1];
    if (!code) {
      console.error("Missing symbol code.");
      process.exit(1);
    }
    const res = store.addSymbol(code, {
      name: typeof flags.name === "string" ? flags.name : undefined,
      groupIndex: typeof flags.group === "string" ? parseInt(flags.group, 10) : undefined,
      buyPrice: typeof flags.buy === "string" ? parseFloat(flags.buy) : undefined,
      sellPrice: typeof flags.sell === "string" ? parseFloat(flags.sell) : undefined,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "remove") {
    const code = positional[1];
    if (!code) {
      console.error("Missing symbol code.");
      process.exit(1);
    }
    console.log(JSON.stringify(store.removeSymbol(code), null, 2));
    return;
  }

  if (cmd === "target") {
    const code = positional[1];
    if (!code) {
      console.error("Missing symbol code.");
      process.exit(1);
    }
    const parseTarget = (v: string | boolean | undefined): number | null | undefined => {
      if (typeof v !== "string") return undefined;
      if (v === "clear" || v === "null" || v === "") return null;
      const n = parseFloat(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const res = store.setTargetPrice(code, {
      buyPrice: parseTarget(flags.buy),
      sellPrice: parseTarget(flags.sell),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  usage();
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
