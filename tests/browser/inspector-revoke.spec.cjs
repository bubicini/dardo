const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");

for (const name of ["Phantom", "Solflare"]) test(`localhost inspector broadcasts an owner-signed revoke with ${name}`, async ({ page }) => {
  const fixture = await createTerminalFixture();
  await fixture.initializeMargin();
  await fixture.authorizeSession();
  await attachTerminal(page, fixture, { local: true });
  fixture.conditionalFee = true;

  const rpc = createServer(async (request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "content-type, solana-client");
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (request.method === "OPTIONS") {
      response.writeHead(204).end();
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const command = JSON.parse(Buffer.concat(chunks).toString());
      const result = command.method === "getGenesisHash"
        ? { jsonrpc: "2.0", id: command.id, result: "local-fixture-genesis" }
        : fixture.handle(command);
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  rpc.listen(3899, "127.0.0.1");
  await once(rpc, "listening");

  const port = 3119;
  const url = `http://127.0.0.1:${port}`;
  const next = spawn(process.execPath, [
    "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "--hostname", "127.0.0.1", "--port", String(port),
  ], { env: { ...process.env, DARDO_LOCAL_READS: "1", NODE_USE_ENV_PROXY: "0" }, stdio: "ignore" });
  try {
    await expect.poll(async () => fetch(`${url}/inspect`).then(response => response.status).catch(() => 0)).toBe(200);
    const query = new URLSearchParams({ market: fixture.market.toBase58(), owner: fixture.owner.publicKey.toBase58() });
    await page.goto(`${url}/inspect?${query}`);
    await expect(page.getByText("Authorized", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Connect wallet" }).click();
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
    for (const [mutate, error] of [["data", "reviewed instruction"], ["physical-price", "compute budget changed"]]) {
      await page.getByRole("button", { name: "Revoke session" }).click();
      await page.evaluate(value => { window.terminalTest.mutate = value; }, mutate);
      await page.getByRole("button", { name: `Sign with ${name}` }).click();
      await expect(page.getByRole("status")).toContainText(error);
      expect(fixture.sent).toBe(0);
    }
    await page.evaluate(() => { window.terminalTest.mutate = false; });
    await page.getByRole("button", { name: "Revoke session" }).click();
    await page.getByRole("button", { name: `Sign with ${name}` }).click();
    await expect(page.getByText("Revoked", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke session" })).toHaveCount(0);
    expect((await fixture.state()).session.generation).toBe(2n);
    expect(fixture.sent).toBe(1);
    expect(fixture.feeInjected).toBe(0);
    expect(fixture.simulations.some(run => run.signed && run.units < 180_000)).toBe(true);
  } finally {
    if (next.exitCode === null && next.signalCode === null) {
      const exited = once(next, "exit");
      next.kill();
      await exited;
    }
    rpc.closeAllConnections();
    await new Promise(resolve => rpc.close(resolve));
  }
});
