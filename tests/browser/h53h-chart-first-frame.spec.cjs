const { test, expect } = require("@playwright/test");
const { createTerminalFixture, attachTerminal } = require("../support/terminal.cjs");
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";

test("original hero paints and animates while React bundles are blocked",async({browser})=>{
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"no-preference"});
 await page.route("**/_next/static/**",route=>route.request().resourceType()==="script"?route.abort():route.continue());
 await page.route("**/r07/dardo-isotipo.svg",route=>route.abort());
 await page.goto("/preview");
 const canvas=page.locator("canvas#dots");await expect(canvas).toHaveAttribute("data-matrix-ready","true");
 const first=await canvas.evaluate(c=>c.toDataURL());
 await expect.poll(()=>canvas.evaluate(c=>c.toDataURL()),{timeout:2000}).not.toBe(first);
 await page.close();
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

test("basic live chart preserves manual zoom and exposes controls without overlap",async({page})=>{
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.setViewportSize({width:1440,height:900});
 await page.emulateMedia({reducedMotion:"reduce"});
 const fixture=await createTerminalFixture();await attachTerminal(page,fixture);
 let revision=0,usdAvailable=true;
 await page.route("**/api/market-data?**",async route=>{
  const q=new URL(route.request().url()).searchParams;
  if(q.has("status"))return route.fulfill({json:{required:true,open:true}});
  if(q.has("q"))return route.fulfill({json:{markets:[],state:"live"}});
  const time=1796400000,frame=q.get("interval"),rev=++revision;
  const candles=Array.from({length:30},(_,i)=>{
   const n=333000000000000n+BigInt(i)*100000000000n+(i===29?BigInt(rev)*100000000n:0n);
   return {time:time+i*300,open:String(n),high:String(n+10000000000n),low:String(n-10000000000n),close:String(n),quote:"7401744",trades:1};
  });
  const snapshot={mint,timeframe:frame,state:"partial",candles,spot:{time:candles.at(-1).time,price:candles.at(-1).close},usdCandles:usdAvailable?[{time,open:18900000,high:19000000,low:18800000,close:18950000,quote:"7401744",trades:1}]:[],usdHistory:{basis:"historical-receiver-cpi-and-mint-supply",matched:usdAvailable?1:0,total:30,complete:false,executionAuthorized:false},coverage:{since:time,through:time+8700,gap:true,partialCandidate:true},metrics:null};
  return q.has("stream")?route.fulfill({contentType:"text/event-stream",body:`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`}):route.fulfill({json:snapshot});
 });
 await page.goto("/#trade");
 const chart=page.locator(".native-chart"),surface=chart.locator(".native-chart-surface");
 await expect(surface).toHaveAttribute("data-data-revision",/^[1-9]/);
 await chart.getByRole("button",{name:"SOL",exact:true}).click();
 await expect(chart.getByRole("group",{name:"Chart tools"})).toHaveCount(0);
 await expect(chart.locator(".native-data-details")).toHaveCount(0);
 await page.setViewportSize({width:1440,height:758});
 await expect(chart.getByRole("button",{name:"Reset",exact:true})).toHaveCount(0);
 for(const name of ["USD","SOL","Log","Auto"]){
  const button=chart.getByRole("button",{name,exact:true});
  await expect(button).toBeVisible();
  await button.click({trial:true});
 }
 await page.setViewportSize({width:1440,height:900});
 const bounds=await surface.boundingBox();
 const range=async()=>[Number(await surface.getAttribute("data-visible-from")),Number(await surface.getAttribute("data-visible-to"))];
 const before=await range();
 await page.mouse.move(bounds.x+bounds.width*.5,bounds.y+bounds.height*.3);
 await page.mouse.wheel(0,-350);
 await expect.poll(async()=>JSON.stringify(await range())).not.toBe(JSON.stringify(before));
 const zoom=await range(),rev=Number(await surface.getAttribute("data-data-revision"));
 await expect.poll(async()=>Number(await surface.getAttribute("data-data-revision")),{timeout:15000}).toBeGreaterThan(rev);
 const after=await range();expect(after[0]).toBeCloseTo(zoom[0],1);expect(after[1]).toBeCloseTo(zoom[1],1);
 usdAvailable=false;
 await expect.poll(()=>revision,{timeout:15000}).toBeGreaterThan(3);
 await chart.getByRole("button",{name:"USD",exact:true}).click();
 await expect(chart).toHaveAttribute("aria-label","USD market cap chart");
 await expect(chart.getByText("USD history unavailable. Select SOL.")).toBeVisible({timeout:15000});
 expect(errors).toEqual([]);expect(fixture.signed).toBe(0);
});
