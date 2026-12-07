// Synthetic public-shell browser smoke only. Never a wallet or Devnet test.
const {test,expect}=require("@playwright/test");
const A="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2",B="DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump";
const markets=[{mint:A,pool:A,symbol:"TROLL",name:"Troll"},{mint:B,pool:B,symbol:"FIXTURE",name:"Synthetic observation only"}];
function snapshot(mint,timeframe){
 const count=mint===B?3:timeframe==="1m"?4:2,seconds=timeframe==="1m"?60:300;
 const candles=Array.from({length:count},(_,i)=>({time:1700000400+i*seconds,open:"1000000000000",high:"1200000000000",low:"900000000000",close:"1100000000000",quote:"10000000",trades:1}));
 return {mint,timeframe,state:"partial",candles,market:markets.find(m=>m.mint===mint),spot:null,coverage:{since:candles[0].time,through:null,gap:true,partialCandidate:true},metrics:null};
}
test("R07 shell, partial chart, interval and observed mint isolation without a wallet",async({page},info)=>{
 const errors=[],posts=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!=="http://127.0.0.1:3197")return route.abort();
  if(!url.pathname.startsWith("/api/"))return route.continue();
  if(req.method()!=="GET"){posts.push(url.pathname);return route.fulfill({status:403,json:{error:"fixture-no-write"}});}
  if(url.pathname==="/api/terminal"&&url.searchParams.has("markets"))return route.fulfill({json:{mints:[A]}});
  if(url.pathname==="/api/market-data"){
   if(url.searchParams.has("q"))return route.fulfill({json:{markets}});
   if(url.searchParams.has("status"))return route.fulfill({json:{open:false}});
   if(url.searchParams.has("stream"))return route.fulfill({status:204});
   return route.fulfill({json:snapshot(url.searchParams.get("mint")||A,url.searchParams.get("interval")||"5m")});
  }
  return route.fulfill({status:503,json:{error:"fixture-offline"}});
 });
 await page.goto("/#trade");
 const chart=page.locator("#trade .native-chart");
 await expect(chart).toBeVisible();
 const surface=chart.locator(".native-chart-surface");
 await expect(surface).toHaveAttribute("data-interval","5m");
 await expect(surface).toHaveAttribute("data-candle-count","2");
 await expect(chart.getByText("Last snapshot · reconnecting")).toBeVisible();
 await expect(chart).toHaveAttribute("aria-description","Incomplete historical data");
 await chart.getByRole("button",{name:"1m",exact:true}).click();
 await expect(surface).toHaveAttribute("data-interval","1m");
 await expect(surface).toHaveAttribute("data-candle-count","4");
 await chart.getByRole("button",{name:"5m",exact:true}).click();
 await expect(surface).toHaveAttribute("data-candle-count","2");
 await page.locator("#marketTrigger").click();
 await page.getByRole("button",{name:"Observe FIXTURE "+B,exact:true}).click();
 await expect(page.locator("#marketTitle")).toHaveText("FIXTURE / SOL");
 await expect(surface).toHaveAttribute("data-candle-count","3");
 await expect(page.locator("#marketName")).toContainText("Watch only");
 await page.locator("#marketTrigger").click();
 await page.getByRole("button",{name:"Select TROLL",exact:true}).click();
 await expect(page.locator("#marketTitle")).toHaveText("TROLL / SOL");
 await expect(surface).toHaveAttribute("data-candle-count","2");
 await page.locator('#trade [data-pos="history"]').click();
 await expect(page.getByText("No confirmed transactions saved on this device")).toBeVisible();
 await page.screenshot({path:info.outputPath("r07-offline.png"),fullPage:true});
 expect(posts).toEqual([]);expect(errors).toEqual([]);
});
