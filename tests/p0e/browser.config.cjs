const {defineConfig}=require("@playwright/test");
module.exports=defineConfig({
 testDir:__dirname,testMatch:"terminal.spec.cjs",workers:1,retries:0,timeout:30000,
 reporter:"list",outputDir:process.env.DARDO_P0E_OUTPUT+"/browser",
 use:{baseURL:"http://127.0.0.1:3197",browserName:"chromium",serviceWorkers:"block",trace:"retain-on-failure",launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined}},
 webServer:{cwd:require("node:path").resolve(__dirname,"../.."),command:"corepack pnpm --filter @adaptive-perps/web start --hostname 127.0.0.1 --port 3197",url:"http://127.0.0.1:3197",reuseExistingServer:false,timeout:60000},
 projects:[{name:"desktop",use:{viewport:{width:1440,height:900}}},{name:"mobile",use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}]
});
