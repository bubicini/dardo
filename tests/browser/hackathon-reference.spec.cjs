const {test,expect}=require("@playwright/test");
const mint="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM",pool="zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX";
test("Reference discovery and chart remain separate from scenario execution",async({page})=>{
 const reference={mint,pool,symbol:"CLAUDIA",name:"Claudia",dex:"pumpswap",mark:"185087159047210",liquidityUsd:30000,volumeUsd:80000,changePct:5,marketCapUsd:300000};
 await page.route("**/api/alpha/catalog",r=>r.fulfill({json:{source:"GeckoTerminal",markets:[reference],retrievedAt:"2026-12-06T13:00:00Z",pages:1,requestedPages:3,executionAuthorized:false}}));
 await page.route("**/api/alpha/candles?*",r=>r.fulfill({json:{source:"GeckoTerminal",mint,pool,interval:new URL(r.request().url()).searchParams.get("interval"),rows:[{time:1765000000,open:0.00018,high:0.00019,low:0.00017,close:0.000185},{time:1765000300,open:0.000185,high:0.00019,low:0.00018,close:0.000186}],retrievedAt:"2026-12-06T13:00:00Z",executionAuthorized:false}}));
 await page.goto("/#markets");
 await expect(page.getByText("Trending SOL pools")).toBeVisible();
 await page.getByRole("button",{name:"Simulate →",exact:true}).click();
 await expect(page.getByText("Execution mark remains simulated")).toBeVisible();
 await expect(page.getByRole("region",{name:"Historical reference chart"})).toBeVisible();
 await page.getByRole("button",{name:"Scenario",exact:true}).click();
 await page.locator("#submit").click();
 await page.getByRole("button",{name:"Open demo position"}).click();
 await page.getByRole("button",{name:"+0.4%",exact:true}).click();
 const mark=await page.locator("#markPrice").textContent();
 await page.locator('[data-view="markets"]').click();
 await page.getByRole("button",{name:"Simulate →",exact:true}).click();
 await expect(page.locator("#markPrice")).toHaveText(mark);
 await expect(page.getByRole("status").filter({hasText:"Existing simulated mark preserved"})).toBeVisible();
});
test("Provider unavailable never disables original simulation",async({page})=>{
 await page.route("**/api/alpha/catalog",r=>r.fulfill({status:503,json:{error:"unavailable"}}));
 await page.goto("/#markets");
 await expect(page.getByText("Market references unavailable. Scenario markets remain available below.")).toBeVisible();
 await page.locator('[data-view="trade"]').click();
 await expect(page.locator("#submit")).toBeEnabled();
});
