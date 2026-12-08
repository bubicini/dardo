// Synthetic, isolated browser verification; never a live wallet or RPC test.
const {test,expect}=require("@playwright/test");
const alpha=process.env.DARDO_STORY_VARIANT==="alpha";
const A="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",C="2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
const image="https://coin-images.coingecko.com/test.png";
const now=Date.now(),fixture={mint:C,pool:C,symbol:"CLAUDIA",name:"CLAUDIA",dex:"pumpswap",mark:"185087159047210",marketCapUsd:123456,volumeUsd:50000,liquidityUsd:9000,changePct:1,poolCreatedAt:new Date(now-86400000).toISOString(),imageUrl:image};
const native={mint:A,pool:A,symbol:"TROLL",name:"Troll",time:Math.floor(now/1000)-86400,decimals:6,reference:{price:"1000000000000",depth:"10000000000",base:"1000000000000",quote:"10000000000",observedAt:now,slot:1},usdCap:{marketCapUsd:123456,usdPerSolPrice:150,solUsd:150,publishTime:Math.floor(now/1000),supply:"1000000000",supplyDecimals:6,supplySlot:1,basis:"current-total-supply-and-sol-usd",executionAuthorized:false},indexedVolume24h:{lamports:"1000000000",complete:true}};
test("product story, Pool flow, evidence and scoped trading metadata",async({page},info)=>{
 test.setTimeout(120000);
 const errors=[],writes=[],selected=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("console",m=>{if(m.type()==="error"&&/hydrat|did not match|didn.t match|minified react error #(?:418|423|425)/i.test(m.text()))errors.push(m.text());});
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
  if(u.pathname==="/api/waitlist"&&req.method()==="POST"){expect(req.postDataJSON().consent).toBe(true);return route.fulfill({json:{ok:true}});}
  if(req.method()!=="GET"){writes.push(u.pathname);return route.fulfill({status:403,json:{error:"offline"}});}
  if(u.pathname==="/api/alpha/catalog")return route.fulfill({json:{source:"GeckoTerminal",markets:[fixture,{...fixture,mint:A,pool:A,symbol:"NO_CAP",marketCapUsd:null,imageUrl:undefined}],pages:1,requestedPages:5,retrievedAt:new Date().toISOString(),executionAuthorized:false}});
  if(u.pathname==="/api/alpha/reference"){const mint=u.searchParams.get("mint");selected.push(mint);if(mint!==C)return route.fulfill({status:404,json:{error:"fixture_not_found"}});return route.fulfill({json:{source:"GeckoTerminal",mint:C,market:fixture,retrievedAt:new Date().toISOString(),executionAuthorized:false}});}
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
 await expect(landing.locator(".d10-huge")).toHaveText("100×");
 await expect(landing.locator(".d10-light-story h2")).toContainText("One signature.");
 if(alpha){await expect(landing.locator(".r17-discover-story")).toBeVisible();const wait=landing.locator(".r17-waitlist");await wait.getByRole("textbox",{name:"Email address"}).fill("alpha@example.test");await wait.getByRole("button",{name:"Join waitlist"}).click();await expect(wait.getByRole("status")).toContainText("You're on the list.");await expect(wait.getByRole("textbox",{name:"Email address"})).toHaveCount(0);await expect(wait.locator(".r21-join-button")).toBeDisabled();}
 if(alpha){await expect(page.locator(".alpha-notice")).toHaveCount(0);await expect(page.locator("header .network-state")).toHaveText("Alpha");await expect(page.locator("header .network-state")).toHaveClass(/devnet-state/);}
 const nav=page.getByRole("navigation",{name:"Main navigation"});
 const noOverflow=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 const revealAll=async(root)=>{
  for(const part of await root.locator("[data-story-reveal]").all()){
   await part.scrollIntoViewIfNeeded();
   await expect(part).not.toHaveAttribute("data-story-reveal","pending");
  }
 };
 await landing.locator(".d10-leverage-story").scrollIntoViewIfNeeded();
 await expect(landing.locator(".d12-leverage-reveal")).not.toHaveAttribute("data-story-reveal","pending");
 await expect(landing.locator(".d12-leverage-reveal")).toHaveAttribute("data-story-reveal",/^(visible|up|shown)$/);
 await landing.getByRole("slider",{name:"Leverage"}).fill("37");
 await expect(landing.locator(".d11-exposure strong")).toHaveText("37 SOL");
 await expect(landing.locator(".d11-equation b").last()).toHaveText("37×");
 await expect(landing.locator(".hero-copy > .d9-eyebrow")).toHaveCount(0);
 if(alpha)await expect(landing.locator(".hero-copy small")).toHaveCount(0);
 const animation=landing.locator(".d11-wallet");
 await animation.scrollIntoViewIfNeeded();
 await expect(animation).toHaveAttribute("data-frame","4",{timeout:12000});
 if(!alpha)await animation.getByRole("button",{name:"Pause trade animation"}).click();
 if(alpha)await expect(animation.getByRole("button",{name:"Pause trade animation"})).toHaveCount(0);
 if(!alpha)await expect(animation.getByRole("button",{name:"Play trade animation"})).toBeVisible();
 await page.emulateMedia({reducedMotion:"reduce"});
 await expect(animation.getByRole("button",{name:"Next example step"})).toBeVisible();
 await expect(animation).toHaveAttribute("data-frame","4");
 await animation.getByRole("button",{name:"Next example step"}).click();
 await expect(animation).toHaveAttribute("data-frame","0");
 for(let i=1;i<=4;i++){await animation.getByRole("button",{name:"Next example step"}).click();await expect(animation).toHaveAttribute("data-frame",String(i));}
 await revealAll(landing);
 await noOverflow();
 await page.screenshot({path:info.outputPath("landing.png"),fullPage:true,animations:"disabled"});
 await nav.getByRole("button",{name:"Markets",exact:true}).click();
 const markets=page.locator("#markets");
 await expect(markets.locator("h1")).toContainText("Find your");
 await expect(markets.locator(".page-hero > .eyebrow")).toHaveCount(0);
 const headerStyle=async(root)=>root.locator(".page-hero").evaluate(el=>{const s=getComputedStyle(el),h=getComputedStyle(el.querySelector("h1"));return [s.minHeight,s.paddingTop,s.paddingBottom,h.fontSize,h.lineHeight];});
 const marketsHeader=await headerStyle(markets);
 await expect(markets.getByRole("button",{name:"Refresh",exact:true})).toHaveCount(0);
 await expect(markets.locator(".market-data-note")).toHaveCount(0);
 await expect(markets.locator(".section-line .market-count")).toHaveCount(0);
 await expect(markets.locator(".page-hero .matrix-field canvas")).toBeVisible();
 if(alpha){await expect(markets.locator("#marketTable tr")).toHaveCount(1);await expect(markets.locator("#marketTable")).toContainText("CLAUDIA");await expect(markets.locator("#marketTable")).not.toContainText("NIO");await expect(markets.locator("#marketTable")).not.toContainText("NO_CAP");await expect(markets.getByRole("columnheader",{name:"Market cap · USD"})).toBeVisible();}
 await noOverflow();
 await page.screenshot({path:info.outputPath("markets.png"),fullPage:true,animations:"disabled"});
 await nav.getByRole("button",{name:"Pool",exact:true}).click();
 await expect(page).toHaveURL(/#pool$/);
 const pool=page.locator("#vaults");await expect(pool).toBeVisible();
 await expect(pool.locator("h1")).toContainText("More markets.");
 await expect(pool.locator(".page-hero .matrix-field")).toHaveCount(0);
 await expect(pool.locator(".page-hero > .d9-eyebrow")).toHaveCount(0);
 const commonHeader=await headerStyle(pool);
 if(alpha)expect(marketsHeader).toEqual(commonHeader);
 await expect(pool.locator(".d12-pool-info")).not.toContainText("Virtual capital · No deposits");
 await expect(pool.locator(".d11-engine h3")).toHaveText("Hybrid Liquidity Engine.");
 if(alpha){const community=pool.locator("#r17-community-pools");await expect(community).toBeVisible();await expect(community.locator(".r20-pool-tile")).toHaveCount(4);await expect(community.locator(".r20-pool-tile").filter({hasText:"NIO"})).toHaveCount(0);const starting=await page.evaluate(()=>JSON.parse(localStorage.getItem("dardo.alpha.community.records.v2")||"{}"));await community.getByRole("textbox",{name:"Community token amount"}).fill("100");await community.getByRole("button",{name:/Preview contribution/}).click();await expect(community.getByRole("status")).toContainText("No tokens transferred");await expect(community.getByRole("button",{name:"Contribution added"})).toBeDisabled();await expect(community.getByRole("button",{name:/Preview contribution/})).toBeVisible();await expect(community.locator(".r17-community-value").last()).toContainText("1300 CLAUDIA");await expect(community.locator(".r21-pool-meter small").first()).toContainText("1 block = 1,000");const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("dardo.alpha.community.records.v2")||"{}"));expect(BigInt(saved[C].units)-BigInt(starting[C].units)).toBe(100000000n);expect(Object.keys(saved)).toHaveLength(4);await page.evaluate(()=>{const key="dardo.alpha.community.records.v2",rows=JSON.parse(localStorage.getItem(key)||"{}");rows["Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk"]={units:"42000000",symbol:"USELESS",name:"USELESS COIN"};localStorage.setItem(key,JSON.stringify(rows));window.dispatchEvent(new StorageEvent("storage",{key,newValue:JSON.stringify(rows)}));});const oldPool=community.locator(".r20-pool-tile").filter({hasText:"USELESS"});await expect(oldPool).toBeEnabled();await oldPool.click();await expect(community.getByRole("button",{name:"Community token"})).toContainText("USELESS");await expect(community.locator(".r17-community-value").last()).toContainText("42 USELESS");await community.getByRole("textbox",{name:"Community token amount"}).fill("8");await expect(community.locator(".r17-community-value").first()).toContainText("—");await community.getByRole("button",{name:"Preview contribution USELESS"}).click();await expect(community.locator(".r17-community-value").last()).toContainText("50 USELESS");}
 if(alpha){
  await expect(pool.getByRole("group",{name:"Pool visualization"}).getByRole("button",{name:"Model"})).toHaveAttribute("aria-pressed","true");
  await pool.getByRole("group",{name:"Pool visualization"}).getByRole("button",{name:"Pool",exact:true}).click();
  await expect(pool.locator(".r16-pool-note")).toContainText("No open trades, no reserved capital.");
  await pool.getByRole("textbox",{name:"Liquidity amount"}).fill("1");
  await pool.getByRole("button",{name:"Deposit liquidity",exact:true}).click();
  await expect(pool.locator(".alpha-lp-equity strong")).toHaveText("1 SOL");
  await expect(page.locator(".alpha-toasts")).toContainText("Liquidity added");
  await pool.getByRole("button",{name:"Withdraw",exact:true}).click();
  await pool.getByRole("button",{name:"Withdraw liquidity",exact:true}).click();
  await expect(pool.locator(".alpha-lp-equity strong")).toHaveText("0 SOL");
  await pool.getByRole("button",{name:"Model",exact:true}).click();
 }
 await pool.getByRole("button",{name:"Reserve",exact:true}).click();
 await expect(pool.locator(".d9-pixels")).toHaveAttribute("aria-label","30 of 100 model units reserved");
 await pool.getByRole("slider",{name:"Model allocation"}).fill("45");
 await expect(pool.locator(".d9-pixels [data-reserved=true]")).toHaveCount(45);
 await expect(pool.locator(".d9-pool-numbers strong").first()).toHaveText("55%");
 await pool.getByRole("button",{name:"Settle",exact:true}).click();
 await expect(pool.locator(".d9-stage")).toContainText("Release the reserve.");
 await expect(pool.locator(".d9-pixels [data-reserved=true]")).toHaveCount(0);
 await noOverflow();
 await page.screenshot({path:info.outputPath("pool.png"),fullPage:true});
 await nav.getByRole("button",{name:"How it works",exact:true}).click();
 const risk=page.locator("#risk");await expect(risk).toBeVisible();
 await expect(risk.locator(".r13-hero-feature")).toBeVisible();
 await expect(risk.locator(".r13-feature-carousel")).toHaveCount(0);
 await expect(risk.locator(".r14-feature")).toHaveCount(alpha?18:9);
 await expect(risk.locator(".r13-duo article")).toHaveCount(alpha?8:6);
 await expect(risk.locator(".page-hero .matrix-field")).toHaveCount(0);
 expect(await headerStyle(risk)).toEqual(commonHeader);
 const price=risk.locator("#oracle");
 await price.scrollIntoViewIfNeeded();
 await expect(price.locator("h3")).toContainText("Price with context.");
 await expect(price.locator(".r13-movie svg")).toBeVisible();
 if(alpha){
  await expect(risk.getByText("Under the hood",{exact:true})).toHaveCount(0);
  await expect(price.locator(".r13-card-copy .r15-static-detail")).toBeVisible();
  await expect(risk.locator("#execution .r13-feature-copy .r15-static-detail")).toBeVisible();
  await expect(risk.locator(".r29-evolution .r14-feature")).toHaveCount(4);await expect(risk.locator(".r29-evolution .r29-liquidity-cut")).toHaveCount(4);await expect(risk.locator("#internal-netting")).toContainText("$30,000 residual");await expect(risk.locator(".r29-proof")).toContainText("One integrated protocol.");await expect(risk.locator(".r29-proof .r30-proof-facts")).toHaveCount(0);await expect(risk.locator(".r29-proof .r31-proof-accent")).toHaveText("protocol.");await expect.poll(async()=>risk.locator(".r29-proof h3").evaluate(h=>{const a=getComputedStyle(h),b=getComputedStyle(h.querySelector(".r31-proof-accent"));return a.fontSize===b.fontSize&&a.fontWeight===b.fontWeight&&a.lineHeight===b.lineHeight&&b.color==="rgb(0, 255, 141)";})).toBe(true);await expect(risk.locator("#master-pool-layer .r32-capital-tile")).toHaveCount(60);await expect(risk.locator("#spot-liquidity-router .r32-stream")).toHaveCount(2);await expect(risk.locator("#lp-incentives")).toContainText("fee-sharing model");await expect(risk.locator("#makers")).toBeVisible();await expect(risk.locator("#dardo-token")).toContainText("no token is required to trade");await expect(risk.locator("#community-pools")).toBeVisible();await expect(risk.locator("#dardo-token .r17-float-coin")).toHaveCount(0);
  expect(await price.locator(".r15-static-detail p").first().evaluate(el=>getComputedStyle(el).fontSize)).toBe("13px");
  expect(await risk.locator("#discover").evaluate(el=>getComputedStyle(el).backgroundColor)).toBe("rgb(245, 245, 245)");
  expect(await risk.locator("#leverage").evaluate(el=>!!(el.compareDocumentPosition(document.querySelector("#execution")) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
 }else{await expect(price.locator("details")).not.toHaveAttribute("open","");
 await price.locator("summary").click();
 await expect(price.locator("details")).toHaveAttribute("open","");
 expect(await price.locator("details p").first().evaluate(el=>getComputedStyle(el).fontSize)).toBe("13px");
 await price.locator("summary").click();}
 await price.scrollIntoViewIfNeeded();
 const movie=price.locator(".r13-movie");
 await expect(movie).toHaveAttribute("data-frame","3");
 await movie.getByRole("button",{name:"Next illustration step"}).click();
 await expect(movie).toHaveAttribute("data-frame","0");
 await revealAll(risk);
 await expect(risk.locator("#settlement h3")).toContainText("Every position has an exit.");
 await risk.locator("#disclosures > summary").click();
 await risk.locator("#payoff > summary").click();
 await expect(risk.locator(".d9-receipts a")).toHaveCount(4);if(alpha){await expect(risk.locator(".r24-evidence-metrics")).toContainText("Verified trading transactions");await expect(risk.locator(".r24-evidence-metrics")).toContainText("6,484+");}
 await expect(risk.locator(".d9-receipts a").first()).toBeVisible();
 await risk.locator("#payoff > summary").click();
 await risk.locator("#disclosures > summary").click();
 await noOverflow();
 await page.screenshot({path:info.outputPath("protocol.png"),fullPage:true,animations:"disabled"});
 await nav.getByRole("button",{name:"Trade",exact:true}).click();
 await expect(page.locator("#trade")).toBeVisible();
 if(alpha){await expect.poll(async()=>page.locator("#markPrice").textContent()).not.toBe("—");await expect.poll(async()=>page.evaluate(()=>document.querySelector("#markPrice")?.textContent===document.querySelector("#trade .native-chart-surface")?.getAttribute("data-estimated-cap"))).toBe(true);}else await expect(page.locator("#markPrice")).toHaveText("$123.46K");
 if(!alpha)await expect.poll(()=>selected).toContain(A);
 if(alpha){
  // Complete catalog references deliberately bypass the per-mint fallback.
  await expect(page.locator("#marketTitle")).toHaveText("CLAUDIA / SOL");
  await expect.poll(()=>page.evaluate(()=>{const s=JSON.parse(localStorage.getItem("dardo.alpha.session.v1")||"{}");return s.external?.[s.symbol]?.mint;})).toBe(C);
  await expect(page.locator("#mainToken img")).toHaveAttribute("src",image);
  await expect(page.locator("#mainToken img")).toBeVisible();
  await page.locator("#marketTrigger").click();await expect(page.locator("#marketMenu")).toBeVisible();await expect.poll(async()=>page.evaluate(()=>{const menu=document.querySelector("#marketMenu"),tf=document.querySelector(".r30-timeframe>button");if(!menu||!tf)return false;const a=menu.getBoundingClientRect(),b=tf.getBoundingClientRect();const x=Math.max(a.left,b.left)+3,y=Math.max(a.top,b.top)+3;if(x>=Math.min(a.right,b.right)||y>=Math.min(a.bottom,b.bottom))return true;return menu.contains(document.elementFromPoint(x,y));})).toBe(true);
  await page.locator("#marketMenu").getByRole("button",{name:"Add CLAUDIA to watchlist"}).click();
  await page.locator("#marketMenu").getByRole("button",{name:"Watchlist",exact:true}).click();
  await expect(page.locator("#marketMenu").getByRole("button",{name:"Remove CLAUDIA from watchlist"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Market history",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Scenario",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Test price",exact:true})).toHaveCount(0);
  const surface=page.locator("#trade .native-chart-surface");
  await expect.poll(async()=>Number(await surface.getAttribute("data-replay-tick"))).toBeGreaterThan(0);
  await expect(page.locator("#trade").getByRole("button",{name:"Pause",exact:true})).toHaveCount(0);
  await expect(page.locator("#trade").getByRole("button",{name:"Resume",exact:true})).toHaveCount(0);
  const initialTick=Number(await surface.getAttribute("data-replay-tick"));
  await expect.poll(async()=>Number(await surface.getAttribute("data-replay-tick"))).toBeGreaterThan(initialTick);
  await expect(page.getByRole("button",{name:"Replay timeframe"})).toHaveText("1m");
  const chooseInterval=async interval=>{await page.getByRole("button",{name:"Replay timeframe"}).click();await page.getByRole("group",{name:"Timeframes"}).getByRole("button",{name:interval,exact:true}).click();};
  for(const interval of ["1s","15s","30s"]){await chooseInterval(interval);await expect(surface).toHaveAttribute("data-interval",interval);expect(Number(await surface.getAttribute("data-candle-count"))).toBeGreaterThanOrEqual(interval==="1s"?3600:interval==="15s"?240:120);}
  await chooseInterval("4h");
  await expect(surface).toHaveAttribute("data-interval","4h");
  expect(Number(await surface.getAttribute("data-candle-count"))).toBeGreaterThanOrEqual(30);
  await chooseInterval("5m");
  await expect.poll(async()=>Number(await surface.getAttribute("data-candle-count"))).toBeGreaterThanOrEqual(1440);
  await page.locator("#trade").getByRole("button",{name:"Log",exact:true}).click();await expect(surface).toHaveAttribute("data-scale-mode","log");
  await page.locator("#trade").getByRole("button",{name:"Log",exact:true}).click();await expect(surface).toHaveAttribute("data-scale-mode","linear");
  await page.locator("#trade").getByRole("button",{name:"Auto",exact:true}).click();await expect(surface).toHaveAttribute("data-auto-scale","false");
  await page.locator("#trade").getByRole("button",{name:"Auto",exact:true}).click();await expect(surface).toHaveAttribute("data-auto-scale","true");
  // Pan away from the live tail, then verify that ticks preserve absolute replay time.
  const bounds=await surface.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.45,bounds.y+bounds.height*.45);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.7,bounds.y+bounds.height*.45,{steps:12});await page.mouse.up();
  await expect(surface).toHaveAttribute("data-following","false");
  const timeFrom=Number(await surface.getAttribute("data-time-from"));const timeTo=Number(await surface.getAttribute("data-time-to"));
  await page.waitForTimeout(2300);
  expect(Math.abs(Number(await surface.getAttribute("data-time-from"))-timeFrom)).toBeLessThan(300);
  expect(Math.abs(Number(await surface.getAttribute("data-time-to"))-timeTo)).toBeLessThan(300);
  await page.locator("#trade").getByRole("button",{name:"Auto",exact:true}).click();await expect(surface).toHaveAttribute("data-auto-scale","false");
  await expect.poll(async()=>Number(await surface.getAttribute("data-price-to"))).toBeGreaterThan(0);
  await page.waitForTimeout(1150);
  const priceFrom=Number(await surface.getAttribute("data-price-from")),priceTo=Number(await surface.getAttribute("data-price-to"));
  expect(priceTo).toBeGreaterThan(priceFrom);
  await page.waitForTimeout(2200);
  expect(Number(await surface.getAttribute("data-price-from"))).toBeCloseTo(priceFrom,12);
  expect(Number(await surface.getAttribute("data-price-to"))).toBeCloseTo(priceTo,12);
  await page.locator("#trade").getByRole("button",{name:"Auto",exact:true}).click();
  await page.locator("#trade").getByRole("button",{name:"Latest",exact:true}).click();await expect(surface).toHaveAttribute("data-following","true");
  await expect(page.locator("#trade .alpha-available")).toContainText("5 SOL");
  await page.getByRole("button",{name:"Sign up",exact:true}).click();
  await expect(page.locator("#dialog.r18-signup-dialog")).toBeVisible();
  await expect(page.locator("#dialog form")).toHaveCount(1);
  await expect(page.getByRole("button",{name:"Update capital"})).toHaveCount(0);
  await page.getByRole("button",{name:"Close account"}).click();
  await expect(page.locator("#dialog")).not.toBeVisible();
  await page.locator("#margin").fill("1");
  await page.locator("#levSlider").fill("37");
  await expect(page.locator("#qNotional")).toHaveText("37 SOL");
  await page.locator("#submit").click();
  await page.getByRole("button",{name:"Open position",exact:true}).click();
  await expect(page.locator(".alpha-toasts")).toContainText("Position opened");expect(await page.locator(".alpha-toast").count()).toBeLessThanOrEqual(2);
  await expect(surface).toHaveAttribute("data-entry-count","1");
  await expect(page.locator(".alpha-toast-progress").first()).toBeVisible();
  await expect(page.locator("#trade .live-positions")).toContainText("37 SOL");
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("dardo.alpha.session.v1")).ledger.positions.length)).toBe(1);
  await page.reload();
  await expect(page.locator("#trade .live-positions")).toContainText("37 SOL");
  await expect(surface).toHaveAttribute("data-entry-count","1");
  await expect(page.locator("#landing")).not.toBeVisible();
  await page.locator("#trade").getByRole("button",{name:"Close",exact:true}).click();
  await page.getByRole("button",{name:"Close position",exact:true}).click();
  await expect(page.locator("#trade")).toContainText("No open positions");
  await expect(page.locator(".alpha-toasts")).toContainText("Position closed");
  await expect(surface).toHaveAttribute("data-entry-count","0");
  await page.locator("#trade [data-pos=history]").click();
  await expect(page.locator("#trade .live-positions")).toContainText("DEMO-1");
  await expect(page.locator("#trade .live-positions")).toContainText("DEMO-1");
  await page.locator("#trade [data-pos=positions]").click();
  await page.locator("#margin").fill("1");
  await page.locator("#levSlider").fill("100");
  await page.locator("#trade").getByRole("button",{name:/^SHORT$/i,exact:true}).click();
  await page.locator("#submit").click();
  await page.getByRole("button",{name:"Open position",exact:true}).click();
  // Random-looking replay may or may not settle this position within a fixed window.
  await page.waitForTimeout(2500);
  if(await page.locator("#trade").getByRole("button",{name:"Close",exact:true}).count()){await page.locator("#trade").getByRole("button",{name:"Close",exact:true}).click();await page.getByRole("button",{name:"Close position",exact:true}).click();}
  await expect(page.locator("#trade")).toContainText("No open positions");
  await page.locator("#trade [data-pos=history]").click();
  await expect(page.locator("#trade .live-positions")).toContainText("DEMO-2");
  await nav.getByRole("button",{name:"Pool",exact:true}).click();
  await pool.getByRole("group",{name:"Pool visualization"}).getByRole("button",{name:"Pool",exact:true}).click();
  await pool.getByRole("button",{name:"Deposit",exact:true}).click();
  // After realized trader PnL, share price is not necessarily one lamport.
  // Verify exact ledger deltas and floor-rounded proportional equity, then the
  // deliberately truncated three-decimal presentation and restored session.
  const readLp=()=>page.evaluate(()=>{const l=JSON.parse(localStorage.getItem("dardo.alpha.session.v1")).ledger;return {balance:l.balance.$sol,vault:l.vault.$sol,fees:l.fees.$sol,supply:(l.poolShares??l.vault).$sol,shares:l.lpShares?.$sol??"0",positions:l.positions.length};});
  const beforeLp=await readLp(),deposit=100000000n;
  expect(beforeLp.positions).toBe(0);expect(BigInt(beforeLp.shares)).toBe(0n);
  const minted=deposit*BigInt(beforeLp.supply)/BigInt(beforeLp.vault);
  expect(minted).toBeGreaterThan(0n);
  const expectedLp={balance:String(BigInt(beforeLp.balance)-deposit),vault:String(BigInt(beforeLp.vault)+deposit),fees:beforeLp.fees,supply:String(BigInt(beforeLp.supply)+minted),shares:String(minted),positions:0};
  const equity=minted*BigInt(expectedLp.vault)/BigInt(expectedLp.supply);
  // Quantization error is bounded by one old share's value plus one lamport.
  expect(equity).toBeLessThanOrEqual(deposit);
  expect(deposit-equity).toBeLessThanOrEqual((BigInt(beforeLp.vault)+BigInt(beforeLp.supply)-1n)/BigInt(beforeLp.supply)+1n);
  const decimal=(equity%1000000000n/1000000n).toString().padStart(3,"0").replace(/0+$/,"");
  const equityText=String(equity/1000000000n)+(decimal?"."+decimal:"")+" SOL";
  await pool.getByRole("textbox",{name:"Liquidity amount"}).fill("0.1");
  await pool.getByRole("button",{name:"Deposit liquidity",exact:true}).click();
  await expect.poll(readLp).toEqual(expectedLp);
  await expect(pool.locator(".alpha-lp-equity strong")).toHaveText(equityText);
  await page.reload();
  await expect(pool.locator(".alpha-lp-equity strong")).toHaveText(equityText);
  await expect.poll(readLp).toEqual(expectedLp);
  await nav.getByRole("button",{name:"Trade",exact:true}).click();
  await page.locator("#trade [data-pos=history]").click();
  await expect(page.locator("#trade .live-positions")).toContainText("DEMO-1");
  await expect(page.locator("#trade .live-positions")).toContainText("DEMO-2");
 }
 if(alpha){
  await page.locator("#trade [data-pos=positions]").click();
  for(const side of ["LONG","SHORT"]){
   // Reload restores positions, not the unsubmitted ticket. Set terms afresh for each direction.
   await page.locator("#trade").getByRole("button",{name:side,exact:true}).click();
   await page.locator("#margin").fill("0.05");await page.locator("#levSlider").fill("5");
   await expect(page.locator("#margin")).toHaveValue("0.05");
   await expect(page.locator("#levSlider")).toHaveValue("5");
   await expect(page.locator("#qNotional")).toHaveText("0.25 SOL");
   await page.locator("#submit").click();await page.getByRole("button",{name:"Open position",exact:true}).click();
   await expect(page.locator("#levSlider")).toHaveValue("5");
   await expect(page.locator("#qNotional")).toHaveText("0.25 SOL");
   await page.locator("#submit").click();await expect(page.getByRole("button",{name:"Increase position",exact:true})).toBeVisible();
   await page.getByRole("button",{name:"Increase position",exact:true}).click();
   const rows=page.locator("#trade .live-positions tbody tr");await expect(rows).toHaveCount(1);
   await expect(rows.first()).toContainText("0.5 SOL");await expect(rows.first()).toContainText("Margin 0.1 SOL");await expect(rows.first()).toContainText("2 entries");
   await expect(page.locator("#trade .native-chart-surface")).toHaveAttribute("data-entry-count","1");
   await page.reload();await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText("2 entries");await rows.first().getByRole("button",{name:"Reduce",exact:true}).click();await page.getByRole("button",{name:"50%",exact:true}).click();await page.getByRole("button",{name:"Reduce position",exact:true}).click();await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText("0.25 SOL");
   await rows.first().getByRole("button",{name:"Close",exact:true}).click();await page.getByRole("button",{name:"Close position",exact:true}).click();
   await expect(page.locator("#trade")).toContainText("No open positions");
  }
 }
 await page.screenshot({path:info.outputPath("trade.png"),fullPage:true});
 expect(writes).toEqual([]);expect(errors).toEqual([]);
});

// Exercise the missing-image path separately; never demand a redundant fallback for a complete catalog.
if(alpha)test("selected Alpha reference restores missing same-mint metadata",async({page})=>{
 const requested=[];
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.href===image)return route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64")});
  if(u.origin!=="http://127.0.0.1:3198")return route.abort();
  if(!u.pathname.startsWith("/api/"))return route.continue();
  if(route.request().method()!=="GET")return route.fulfill({status:403,json:{error:"offline"}});
  if(u.pathname==="/api/alpha/catalog")return route.fulfill({json:{source:"GeckoTerminal",markets:[{...fixture,imageUrl:undefined}],pages:1,requestedPages:5,retrievedAt:new Date().toISOString(),executionAuthorized:false}});
  if(u.pathname==="/api/alpha/reference"){const mint=u.searchParams.get("mint");requested.push(mint);if(mint!==C)return route.fulfill({status:404,json:{error:"fixture_not_found"}});return route.fulfill({json:{source:"GeckoTerminal",mint:C,market:fixture,retrievedAt:new Date().toISOString(),executionAuthorized:false}});}
  return route.fulfill({status:503,json:{error:"offline"}});
 });
 await page.goto("/#markets");
 await expect(page.locator("#marketTable")).toContainText("CLAUDIA");
 await page.getByRole("navigation",{name:"Main navigation"}).getByRole("button",{name:"Trade",exact:true}).click();
 await expect(page.locator("#trade")).toBeVisible();
 await expect(page.locator("#marketTitle")).toHaveText("CLAUDIA / SOL");
 await expect.poll(()=>requested).toContain(C);
 await expect(page.locator("#mainToken img")).toHaveAttribute("src",image);
 await expect(page.locator("#mainToken img")).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>{const s=JSON.parse(localStorage.getItem("dardo.alpha.session.v1")||"{}");return s.external?.[s.symbol]?.mint;})).toBe(C);
 await expect.poll(async()=>page.locator("#markPrice").textContent()).not.toBe("—");
 await expect.poll(()=>page.evaluate(()=>document.querySelector("#markPrice")?.textContent===document.querySelector("#trade .native-chart-surface")?.getAttribute("data-estimated-cap"))).toBe(true);
});
