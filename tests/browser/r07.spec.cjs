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

async function dotRaster(canvas) {
  return canvas.evaluate((element) => {
    const { width, height } = element;
    const rgba = element
      .getContext("2d")
      .getImageData(0, 0, width, height).data;
    const colors = new Set();
    let offGrid = 0;
    const pitch = Math.round(6 * devicePixelRatio);
    const size = Math.round(2 * devicePixelRatio);
    for (let i = 0; i < rgba.length; i += 4) {
      if (!rgba[i + 3]) continue;
      colors.add(`${rgba[i]},${rgba[i + 1]},${rgba[i + 2]},${rgba[i + 3]}`);
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      if (x % pitch >= size || y % pitch >= size) offGrid++;
    }
    return {
      colors: [...colors].sort(),
      offGrid,
      image: element.toDataURL(),
      width,
    };
  });
}

test("R07 uses solid aligned dots, motion, reduced motion and an undecorated terminal", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  await page.goto("/preview");
  const canvas = page.locator("#dots");
  await expect
    .poll(async () => (await dotRaster(canvas)).colors)
    .toEqual(["0,188,98,255", "0,255,141,255"]);
  const moving = await dotRaster(canvas);
  expect(moving.width).toBe(2880);
  expect(moving.offGrid).toBe(0);
  await expect
    .poll(async () => (await dotRaster(canvas)).image === moving.image)
    .toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(async () => (await dotRaster(canvas)).image === moving.image)
    .toBe(false);
  const still = await dotRaster(canvas);
  await page.waitForTimeout(150);
  expect((await dotRaster(canvas)).image).toBe(still.image);
  await page.locator('[data-view="trade"]').click();
  await expect(canvas).toBeHidden();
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
