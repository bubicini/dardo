const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";

test("landing renders pixelated mark before hydration",async({browser})=>{
 const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:1440,height:900}});
 await page.goto("/preview");
 await expect(page.locator("#landing .hero-matrix-first-frame")).toBeVisible();
 await expect(page.locator("#landing .hero-matrix-first-frame path")).toHaveAttribute("d",/^M 0 100/);
 await page.close();
});
test("landing canvas needs no asynchronous isotipo fetch",async({page})=>{
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/r07/dardo-isotipo.svg",route=>route.abort());
 await page.goto("/preview");
 await expect(page.locator("#dots")).toHaveAttribute("data-matrix-ready","true");
 expect(await page.locator("#dots").evaluate(c=>c.getContext("2d").getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0))).toBe(true);
 expect(errors).toEqual([]);
});
test("verified historical USD and SOL chart switches do not crash",async({page})=>{
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.emulateMedia({reducedMotion:"reduce"});
 const fixture=await createTerminalFixture();await attachTerminal(page,fixture);
 await page.route("**/api/market-data?**",async route=>{
  const q=new URL(route.request().url()).searchParams;
  if(q.has("status"))return route.fulfill({json:{required:true,open:true}});
  if(q.has("q"))return route.fulfill({json:{markets:[],state:"live"}});
  const timeframe=q.get("interval"),time=1796400000;
  const candles=[{time,open:"333000000000000",high:"334000000000000",low:"332000000000000",close:"333500000000000",quote:"7401744",trades:1},{time:time+300,open:"333500000000000",high:"335000000000000",low:"333000000000000",close:"334000000000000",quote:"10000000",trades:1}];
  const snapshot={mint,timeframe,state:"partial",candles,spot:{price:candles[1].close,time:time+300},usdCandles:[{time,open:18900000,high:19000000,low:18800000,close:18950000,quote:"7401744",trades:1}],usdHistory:{basis:"historical-receiver-cpi-and-mint-supply",matched:1,total:2,complete:false,executionAuthorized:false},coverage:{since:time,through:time+300,gap:true,partialCandidate:true},metrics:null};
  return q.has("stream")?route.fulfill({contentType:"text/event-stream",body:`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`}):route.fulfill({json:snapshot});
 });
 await page.goto("/#trade");
 const chart=page.locator(".native-chart");
 await expect(chart).toHaveAttribute("aria-label","USD market cap chart");
 await expect(chart.locator(".native-chart-surface canvas").first()).toBeVisible();
 for(let i=0;i<3;i++){
  await chart.getByRole("button",{name:"SOL",exact:true}).click();
  await expect(chart).toHaveAttribute("aria-label","SOL price chart");
  await expect(chart.locator(".native-chart-surface canvas").first()).toBeVisible();
  await chart.getByRole("button",{name:"USD",exact:true}).click();
  await expect(chart).toHaveAttribute("aria-label","USD market cap chart");
 }
 expect(errors).toEqual([]);
 expect(fixture.signed).toBe(0);
});
