import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");
const SERVER_PATH = path.join(ROOT, "dist", "mcp-server.cjs");

describe("MCP server stdio E2E", () => {
  it("lists tools, reads UI resource, and manages watchlist end-to-end", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockview-e2e-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_PATH, "--data-dir", dataDir],
      stderr: "pipe",
    });
    const client = new Client({ name: "stockview-test", version: "1.0.0" });

    try {
      await client.connect(transport);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name);
      expect(names).toContain("stock_open_dashboard");
      expect(names).toContain("stock_get_quotes");
      expect(names).toContain("stock_search");
      expect(names).toContain("stock_watchlist_add");
      expect(names).toContain("stock_set_target_price");

      const dashboardTool = tools.tools.find((t) => t.name === "stock_open_dashboard");
      expect((dashboardTool?._meta as Record<string, unknown>)?.ui).toEqual({
        resourceUri: "ui://antigravity-stockview/dashboard.html",
      });

      const resources = await client.listResources();
      expect(resources.resources.some((r) => r.uri === "ui://antigravity-stockview/dashboard.html")).toBe(true);

      const htmlRes = await client.readResource({ uri: "ui://antigravity-stockview/dashboard.html" });
      const firstContent = htmlRes.contents[0] as { text?: string; mimeType?: string };
      expect(firstContent.mimeType).toBe("text/html;profile=mcp-app");
      expect(firstContent.text).toContain("Antigravity-StockView");

      const searchRes = await client.callTool({
        name: "stock_search",
        arguments: { query: "600519", limit: 5 },
      });
      const searchSc = searchRes.structuredContent as { rows?: Array<{ code: string }> };
      expect(searchSc.rows?.some((r) => r.code === "sh600519")).toBe(true);

      const addRes = await client.callTool({
        name: "stock_watchlist_add",
        arguments: { code: "600519", name: "贵州茅台", buyPrice: 1400, sellPrice: 1800 },
      });
      expect((addRes.structuredContent as { added?: boolean })?.added).toBe(true);

      const listRes = await client.callTool({
        name: "stock_watchlist_get",
        arguments: {},
      });
      const listSc = listRes.structuredContent as { groups?: Array<{ symbols: Array<{ code: string }> }> };
      expect(listSc.groups?.[0].symbols.some((s) => s.code === "sh600519")).toBe(true);
    } finally {
      await client.close();
    }
  }, 25000);
});
