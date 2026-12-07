// Synthetic, isolated browser verification; never a live wallet or RPC test.
const {test,expect}=require("@playwright/test");
const alpha=process.env.DARDO_STORY_VARIANT==="alpha";
const A="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",C="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
const image="https://coin-images.coingecko.com/test.png";
const now=Date.now(),fixture={mint:C,pool:C,symbol:"CLAUDIA",name:"CLAUDIA",dex:"pumpswap",mark:"185087159047210",marketCapUsd:123456,volumeUsd:50000,liquidityUsd:9000,changePct:1,poolCreatedAt:new Date(now-86400000).toISOString(),imageUrl:image};
const native={mint:A,pool:A,symbol:"TROLL",name:"Troll",time:Math.floor(now/1000)-86400,decimals:6,reference:{price:"1000000000000",depth:"10000000000",base:"1000000000000",quote:"10000000000",observedAt:now,slot:1},usdCap:{marketCapUsd:123456,usdPerSolPrice:150,solUsd:150,publishTime:Math.floor(now/1000),supply:"1000000000",supplyDecimals:6,supplySlot:1,basis:"current-total-supply-and-sol-usd",executionAuthorized:false},indexedVolume24h:{lamports:"1000000000",complete:true}};
test("product story, Pool flow, evidence and scoped trading metadata",async({page},info)=>{
 const errors=[],writes=[],selected=[];
 page.on("pageerror",e=>errors.push(e.message));
 if(alpha){
  // Exercise actual middleware/route with a rejected mint, not the live provider.
  expect((await page.request.get("/api/alpha/reference?mint=unknown")).status()).toBe(400);
  expect((await page.request.post("/api/alpha/reference?mint="+C)).status()).toBe(404);
 }
 await page.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.url()===image)return route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64")});
  if(u.origin!=="http://127.0.0.1:3198")return route.abort();
  if(!u.pathname.startsWith("/api/"))return route.continue();
  if(req.method()!=="GET"){writes.push(u.pathname);return route.fulfill({status:403,json:{error:"offline"}});}
  if(u.pathname==="/api/alpha/catalog")return route.fulfill({json:{source:"GeckoTerminal",markets:[],pages:1,requestedPages:3,retrievedAt:new Date().toISOString(),executionAuthorized:false}});
  if(u.pathname==="/api/alpha/reference"){selected.push(u.searchParams.get("mint"));return route.fulfill({json:{source:"GeckoTerminal",mint:C,market:fixture,retrievedAt:new Date().toISOString(),executionAuthorized:false}});}
  if(u.pathname==="/api/terminal"&&u.searchParams.has("markets"))return route.fulfill({json:{mints:[A]}});
  if(u.pathname==="/api/market-data"){
   if(u.searchParams.has("q")){const q=u.searchParams.get("q");if(q)selected.push(q);return route.fulfill({json:{markets:q===A?[native]:[]}});}
   if(u.searchParams.has("status"))return route.fulfill({json:{open:false}});
   if(u.searchParams.has("stream"))return route.fulfill({status:204});
   return route.fulfill({json:{mint:u.searchParams.get("mint")||A,timeframe:u.searchParams.get("interval")||"5m",state:"partial",market:native,candles:[],spot:null,coverage:null,metrics:null}});
  }
  return route.fulfill({status:503,json:{error:"offline"}});
 });
 await page.goto("/");
 const landing=page.locator("#landing");
 await expect(landing).toBeVisible();
 await expect(landing.locator("h1")).toContainText("Trade the");
 await expect(landing.getByText("1 signature",{exact:true})).toBeVisible();
 const tabs=landing.getByRole("group",{name:"Explore Dardo"});
 await tabs.getByRole("button",{name:"Risk",exact:true}).click();
 await expect(landing.locator(".story-feature-body")).toContainText("Leverage with limits.");
 await tabs.getByRole("button",{name:"Data",exact:true}).click();
 await expect(landing.locator(".story-feature-body")).toContainText("Our own data layer.");
 await expect(landing.locator(".story-graphic svg")).toBeVisible();
 if(alpha){await expect(page.locator(".alpha-notice")).toHaveCount(0);await expect(page.locator("header .network-state")).toHaveText("Alpha");await expect(page.locator("header .network-state")).toHaveClass(/devnet-state/);}
 const nav=page.getByRole("navigation",{name:"Main navigation"});
 await page.screenshot({path:info.outputPath("landing.png"),fullPage:true});
 await nav.getByRole("button",{name:"Pool",exact:true}).click();
 await expect(page).toHaveURL(/#pool$/);
 const pool=page.locator("#vaults");await expect(pool).toBeVisible();
 await expect(pool.locator("h1")).toContainText("Master Pool.");
 await pool.getByRole("button",{name:/Reserve/}).click();
 await expect(pool.locator(".story-pool-core strong")).toHaveText("70%");
 await pool.getByRole("slider",{name:"Illustrative allocation"}).fill("45");
 await expect(pool.locator(".story-pool-core strong")).toHaveText("55%");
 await expect(pool.locator(".story-range b")).toHaveText("45% reserved");
 await pool.getByRole("button",{name:/Settle/}).click();
 await expect(pool.locator(".story-flow-description")).toContainText("Release and reconcile.");
 await expect(pool.locator(".story-pool-core strong")).toHaveText("100%");
 await expect(pool.locator(".story-range b")).toHaveText("0% reserved");
 await page.screenshot({path:info.outputPath("pool.png"),fullPage:true});
 await nav.getByRole("button",{name:"How it works",exact:true}).click();
 const risk=page.locator("#risk");await expect(risk).toBeVisible();
 const steps=risk.getByRole("group",{name:"Protocol architecture"});
 await expect(steps.getByRole("button")).toHaveCount(7);
 await steps.getByRole("button",{name:/02 Price/}).click();
 await expect(risk.locator(".story-layer")).toContainText("Authenticate the price.");
 await expect(risk.locator(".story-layer details")).not.toHaveAttribute("open","");
 await risk.locator(".story-layer summary").click();
 await expect(risk.locator(".story-layer details")).toHaveAttribute("open","");
 await steps.getByRole("button",{name:/06 Protect/}).click();
 await expect(risk.locator(".story-layer")).toContainText("Protect the lifecycle.");
 await expect(risk.locator(".story-layer details")).not.toHaveAttribute("open","");
 await expect(risk.locator(".story-receipts a")).toHaveCount(4);
 await page.screenshot({path:info.outputPath("protocol.png"),fullPage:true});
 await nav.getByRole("button",{name:"Trade",exact:true}).click();
 await expect(page.locator("#trade")).toBeVisible();
 await expect(page.locator("#markPrice")).toHaveText("$123.46K");
 expect(selected).toContain(alpha?C:A);
 if(alpha){
  await expect(page.locator("#mainToken img")).toBeVisible();
  await page.getByRole("button",{name:"Demo account",exact:true}).click();
  await page.getByRole("textbox",{name:"Starting virtual SOL"}).fill("250");
  await page.getByRole("button",{name:"Reset with this virtual balance"}).click();
  await page.locator("#margin").fill("100");
  await page.locator("#levSlider").fill("37");
  await expect(page.locator("#qNotional")).toHaveText("3700 SOL");
  await page.locator("#submit").click();
  await page.getByRole("button",{name:"Open demo position"}).click();
  await expect(page.locator("#trade")).toContainText("3700 SOL");
  await page.locator("#trade").getByRole("button",{name:"Close",exact:true}).click();
  await page.getByRole("button",{name:"Close demo position"}).click();
  await expect(page.locator("#trade")).toContainText("No demo positions.");
 }
 await page.screenshot({path:info.outputPath("trade.png"),fullPage:true});
 expect(writes).toEqual([]);expect(errors).toEqual([]);
});
