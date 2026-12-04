const { test, expect } = require("@playwright/test");
const { Keypair } = require("@solana/web3.js");
const { join } = require("node:path");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

const troll = "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const intervalSeconds = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1D": 86400 };
const now = 1796400000;

for (const [width, height, wallet] of [[1440, 900, "Phantom"], [390, 844, "Solflare"]]) {
  test(`${wallet} verifies watch-only mint isolation, chart and responsive layout at ${width}px`, async ({ page }) => {
    const fixture = await createTerminalFixture();
    const watch = Keypair.generate().publicKey.toBase58();
    const list = [
      { mint: troll, symbol: "TROLL", name: "Troll" },
      { mint: watch, symbol: "TROLL", name: "Second mint fixture" },
    ];
    const external = [], errors = [], intervals = [];
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    page.on("pageerror", error => errors.push(error.message));
    await page.route(url => url.origin !== "http://127.0.0.1:3100" && !["data:", "blob:"].includes(url.protocol), route => {
      external.push(new URL(route.request().url()).hostname);
      return route.abort();
    });
    await attachTerminal(page, fixture);
    await page.route("**/api/market-data?**", async route => {
      const query = new URL(route.request().url()).searchParams;
      if (query.has("status")) return route.fulfill({ json: { required: true, open: true } });
      if (query.has("q")) return route.fulfill({ json: { markets: list, state: "live" } });
      const mint = query.get("mint"), timeframe = query.get("interval");
      const item = list.find(token => token.mint === mint);
      expect(item).toBeTruthy();
      const seconds = intervalSeconds[timeframe];
      expect(seconds).toBeTruthy();
      intervals.push(`${mint}:${timeframe}`);
      const candles = Array.from({ length: 38 }, (_, index) => {
        const open = (mint === troll ? 15200000000000n : 68000000000000n) + BigInt(index * 57 + (index % 7) * 46) * 1000000000n;
        const close = open + (index % 4 === 0 || index % 7 === 0 ? -1n : 1n) * BigInt((index % 6 + 2) * 17000000000);
        return { time: Math.floor(now / seconds) * seconds - (38 - index) * seconds,
          open: String(open), high: String((open > close ? open : close) + 36000000000n),
          low: String((open < close ? open : close) - 43000000000n), close: String(close), quote: String(120000000 + (index * 97 % 100) * 6700000), trades: index % 7 + 1 };
      });
      const snapshot = { mint, timeframe, market: item, state: "live", candles,
        spot: { time: candles.at(-1).time, price: candles.at(-1).close },
        coverage: { since: candles[0].time, through: now, gap: false }, metrics: null };
      return query.has("stream") ? route.fulfill({ contentType: "text/event-stream", body: `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n` }) :
        route.fulfill({ json: snapshot });
    });
    await page.goto("/#trade");
    const chart = page.getByRole("region", { name: "Spot chart" });
    const surface = chart.locator(".native-chart-surface");
    await expect(surface).toHaveAttribute("data-interval", "5m");
    await expect(surface.locator("canvas").first()).toBeVisible();
    const firstSpot = await chart.getByText(/^Spot 0/).textContent();
    await expect(page.getByText("Oracle mark · SOL", { exact: true })).toBeVisible();
    await page.locator("#connect").click();
    await page.getByRole("button", { name: wallet, exact: true }).click();
    await page.getByLabel("Margin in SOL", { exact: true }).fill("0.5");
    await page.getByRole("button", { name: "Review long", exact: true }).click();
    await page.getByRole("button", { name: `Sign with ${wallet}` }).click();
    await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible({ timeout: 10_000 });
    expect(fixture.signed).toBe(1);
    expect(fixture.walletWire).toBe(fixture.sentWire);
    await expect(chart.getByText("Position levels · SOL", { exact: true })).toBeVisible();
    const capture = process.env.DARDO_GATE6_CAPTURE_DIR;
    if (capture) {
      await page.getByRole("button", { name: "Dismiss notification" }).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.addStyleTag({ content: 'body::after { content:"LOCAL TEST FIXTURE"; position:fixed; left:8px; bottom:8px; z-index:1000; color:#a5aca8; background:#060607; padding:3px 5px; font:10px monospace; }' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(capture, `terminal-${width}.png`), animations: "disabled" });
    }
    await page.locator("#marketTrigger").click();
    await page.getByRole("textbox", { name: "Search markets", exact: true }).fill(watch);
    await page.getByRole("button", { name: `Observe TROLL ${watch}`, exact: true }).click();
    await expect(page.getByText("Second mint fixture · Watch only")).toBeVisible();
    await expect(chart.getByText(/^Spot 0/)).not.toHaveText(firstSpot);
    await expect(page.getByLabel("Margin in SOL", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("cell", { name: "LONG", exact: true })).toHaveCount(0);
    await expect(page.getByText("Oracle mark · SOL", { exact: true })).toHaveCount(0);
    await expect(chart.getByText("Position levels · SOL", { exact: true })).toHaveCount(0);
    for (const interval of Object.keys(intervalSeconds)) {
      await chart.getByRole("button", { name: interval, exact: true }).click();
      await expect(surface).toHaveAttribute("data-interval", interval);
      expect(intervals).toContain(`${watch}:${interval}`);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    expect(fixture.signed).toBe(1);
    await page.locator("#marketTrigger").click();
    await page.getByRole("textbox", { name: "Search markets", exact: true }).fill(troll);
    await page.getByRole("button", { name: "Select TROLL", exact: true }).click();
    await expect(page.getByRole("cell", { name: "LONG", exact: true })).toBeVisible();
  });
}
