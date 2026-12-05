const { test, expect } = require("@playwright/test");

const widths = [
  { width: 1440, height: 900, hero: 630, title: "89.28px" },
  { width: 1280, height: 720, hero: 566.765625, title: "79.36px" },
  { width: 390, height: 844, hero: 590.796875, title: "40px" },
];

test("R07 reference geometry, five views and full-width decorative canvases", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error")
      errors.push(`${message.text()} (${message.location().url})`);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/preview");
  for (const { width, height, hero, title } of widths) {
    await page.setViewportSize({ width, height });
    await page.getByRole("link", { name: "Dardo home" }).click();
    await expect(page.locator("#landing h1")).toHaveCSS("font-size", title);
    expect((await page.locator(".r4hero").boundingBox()).height).toBeCloseTo(
      hero,
      1,
    );
    const nav = await page.getByRole("navigation").boundingBox();
    expect(nav.x + nav.width / 2).toBeCloseTo(width / 2, 0);
    for (const view of ["trade", "markets", "vaults", "risk"]) {
      await page.locator(`[data-view=${view}]`).click();
      await expect(page.locator(`#${view}`)).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1);
      if (view !== "trade") {
        const rect = await page
          .locator(`#${view} .page-hero .matrix-field`)
          .boundingBox();
        expect(rect.x).toBeCloseTo(0);
        expect(rect.width).toBeCloseTo(width);
      }
      if (view === "trade" && width === 1280) {
        const review = await page.locator("#submit").boundingBox();
        expect(review.y + review.height).toBeLessThan(height);
      }
    }
  }
  await page.locator("#pShort").click();
  await page.locator("#priceMove").fill("-90");
  await expect(page.locator("#payReason")).toHaveText("CAP");
  await page.locator("#pLong").click();
  await expect(page.locator("#payReason")).toHaveText("KO");
  await page.getByText("Liquidity, oracle and smart contract risk").click();
  await expect(page.getByText(/Dardo is experimental/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("R07 uses solid aligned dots, motion, reduced motion and an undecorated terminal",async({browser})=>{
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2});
 await page.goto("/preview");
 const hero=page.locator("svg#dots"),paths=hero.locator("path[data-phase]");
 await expect(paths).toHaveCount(12);
 const stats=await paths.evaluateAll(nodes=>nodes.map(node=>({color:node.getAttribute("fill"),path:node.getAttribute("d")})));
 for(const group of stats){
  expect(["#00BC62","#00FF8D"]).toContain(group.color);
  const dots=[...group.path.matchAll(/M(\d+) (\d+)h2v2h-2z/g)];
  expect(dots.length).toBeGreaterThan(0);
  expect(dots.every(m=>Number(m[1])%6===0&&Number(m[2])%6===0)).toBe(true);
  expect(dots.map(m=>m[0]).join("")).toBe(group.path);
 }
 const phase=paths.first(),initial=await phase.evaluate(e=>getComputedStyle(e).opacity);
 await expect.poll(()=>phase.evaluate(e=>getComputedStyle(e).opacity)).not.toBe(initial);
 await page.emulateMedia({reducedMotion:"reduce"});
 await expect(phase).toHaveCSS("animation-name","none");
 await page.locator('[data-view="trade"]').click();
 await expect(hero).toBeHidden();
 await expect(page.locator("#trade canvas")).toHaveCount(1);
 await page.close();
});

test("R07 market search, keyboard selection, quote review and offline boundaries", async ({
  page,
}) => {
  await page.goto("/preview#trade");
  const trigger = page.locator("#marketTrigger");
  const search = page.locator("#search");
  await trigger.click();
  await expect(search).toBeFocused();
  await expect(page.locator("#marketMenu kbd")).toHaveCount(0);
  await search.fill("wif");
  await expect(page.locator("#marketlist [data-market]")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Select WIF" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toBeFocused();
  await expect(page.locator("#marketTitle")).toHaveText("WIF / SOL");
  await expect(page.locator("#levSlider")).toHaveAttribute("max", "5");
  await page.locator("#levSlider").fill("5");
  await page.locator("#short").click();
  await expect(page.locator("#qNotional")).toHaveText("2.5 SOL");
  await page.getByRole("button", { name: "Review short" }).click();
  await expect(
    page.getByRole("dialog", { name: "Review short" }),
  ).toContainText("Sample quote");
  await expect(page.getByRole("button", { name: "Got it" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Review short" }),
  ).toBeFocused();
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page.locator("#marketMenu")).toBeHidden();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.locator(".stat.mark").click();
  await expect(page.locator("#marketMenu")).toBeHidden();
  await page.locator("#margin").fill("2");
  await expect(page.locator("#submit")).toBeDisabled();
  await expect(page.locator("#submit")).toHaveText("Insufficient margin");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.locator("#dialogText")).toContainText(
    "does not connect a wallet",
  );
  await page.keyboard.press("Escape");
  await page.locator('[data-view="markets"]').click();
  await page
    .getByRole("textbox", { name: "Search market list" })
    .fill("popcat");
  const rows = page.locator("#marketTable tr");
  await expect(rows).toHaveCount(1);
  await rows.getByRole("button", { name: /Trade/ }).click();
  await expect(page.locator("#marketTitle")).toHaveText("POPCAT / SOL");
  await page.locator('[data-view="vaults"]').click();
  await expect(
    page.getByRole("button", { name: "Deposit liquidity" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Withdraw liquidity" }),
  ).toBeDisabled();
});

test("R07 chart price and time axes scale independently", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const axes = { time: [], price: [] };
    window.chartAxes = axes;
    const fill = CanvasRenderingContext2D.prototype.fillText;
    const rect = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, ...args) {
      if (this.canvas.id === "chart" && x === 0 && y === 0) {
        axes.price = [];
        axes.time = [];
      }
      return rect.call(this, x, y, ...args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (
      text,
      x,
      y,
      ...args
    ) {
      if (this.canvas.id === "chart") {
        if (/^\d{2}:\d{2}$/.test(text)) axes.time.push(text);
        if (/^\d+\.\d{8}$/.test(text) && axes.price.length < 6)
          axes.price.push(text);
      }
      return fill.call(this, text, x, y, ...args);
    };
  });
  await page.goto("/preview#trade");
  const canvas = page.locator("#chart");
  const axes = () => page.evaluate(() => window.chartAxes);
  await expect.poll(async () => (await axes()).time.length).toBe(6);
  const initial = await axes();
  const { x, y, width, height } = await canvas.boundingBox();
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 30, y + height / 2 + 60, { steps: 4 });
  await page.mouse.up();
  const priceScaled = await axes();
  expect(priceScaled.time).toEqual(initial.time);
  expect(priceScaled.price).not.toEqual(initial.price);
  await page.mouse.move(x + width / 2, y + height - 12);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 65, y + height - 12, { steps: 4 });
  await page.mouse.up();
  expect((await axes()).time).not.toEqual(initial.time);
  await page.getByRole("button", { name: "15m" }).click();
  expect(await axes()).toEqual(initial);
  await page.getByRole("button", { name: /Depth/ }).click();
  await expect(page.getByText("Estimated AMM price impact")).toBeVisible();
  await page.getByRole("button", { name: "Hide market depth" }).click();
  await expect(page.getByText("Estimated AMM price impact")).toBeHidden();
});
