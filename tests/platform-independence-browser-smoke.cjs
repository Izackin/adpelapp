const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  for(const width of [320,390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},javaScriptEnabled:false});
   await page.goto(pathToFileURL(path.join(__dirname,'../explorar.html')).href);
   await page.waitForLoadState('load');
   assert.equal(await page.locator('h1').count(),1);
   assert.equal(await page.locator('.explore-card').count(),3);
   for(const card of await page.locator('.explore-card').all())assert.ok(await card.isVisible());
   assert.equal(await page.locator('body').evaluate(el=>el.scrollWidth<=window.innerWidth),true,'overflow '+width);
   assert.equal(await page.locator('.explore-primary').evaluate(el=>el.getBoundingClientRect().height>=44),true);
   await page.locator('.explore-grid').scrollIntoViewIfNeeded();
   for(const image of await page.locator('.explore-card img').all()){
     await image.scrollIntoViewIfNeeded();
     await image.evaluate(el=>el.decode());
     assert.equal(await image.evaluate(el=>el.complete&&el.naturalWidth>0),true);
   }
   if(process.env.EXPLORE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.EXPLORE_SCREENSHOTS,'explore-'+width+'.png'),fullPage:true});
   await page.close();
  }
 }finally{await browser.close();}
 console.log('Amenfy exploration: 320/390/768/1280 passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
