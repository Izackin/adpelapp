const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const {handle}=require('../netlify/functions/portal')._test;
const seed=require('../lib/portal-seed.json');
const site='https://amenfy.test';
const fakeSource=async()=>({ok:true,json:async()=>seed});
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,768,1280]){
   // Test the actual rendered HTML and CSS with JavaScript disabled and no external network.
   const page=await browser.newPage({viewport:{width,height:820},javaScriptEnabled:false});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==site)return route.abort();
    if(u.pathname==='/portal-public.css'||/^\/images\/(?:premium\/[a-z-]+\.webp|amenfy-(?:mark|favicon-32)\.png)$/.test(u.pathname)){
     const asset=path.join(root,u.pathname.slice(1));
     if(fs.existsSync(asset))return route.fulfill({path:asset});
    }
    if(u.pathname.startsWith('/blog/')||u.pathname==='/noticias/'){
     const response=await handle({path:u.pathname,rawUrl:req.url(),httpMethod:'GET'},fakeSource);
     return route.fulfill({status:response.statusCode,headers:response.headers,body:response.body});
    }
    return route.abort();
   });
   const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width+' '+page.url());
   await page.goto(site+'/blog/');
   assert.equal(await page.locator('.portal-feature').count(),1);
   assert.equal(await page.locator('.portal-card').count(),2);
   await page.locator('.portal-feature-image img').waitFor();
   assert.ok(await page.locator('.portal-feature-image img').evaluate(i=>i.complete&&i.naturalWidth>0),'feature image missing');
   assert.equal(await page.locator('h1').count(),1);await fits();
   assert.equal(await page.locator('.portal-header nav [aria-current="page"]').getAttribute('href'),'/blog/');
   await page.locator('.portal-feature-link').click();
   assert.ok(page.url().endsWith('/blog/'+seed[0].slug+'/'));
   assert.equal(await page.locator('.portal-outline a').count(),4);
   assert.equal(await page.locator('.portal-prose h2').count(),4);
   await page.locator('.portal-outline a').last().click();
   assert.equal(new URL(page.url()).hash,'#section-4');await fits();
   assert.equal(await page.locator('.portal-related .portal-card').count(),2);
   await page.locator('.portal-header nav a[href="/noticias/"]').click();
   assert.equal(new URL(page.url()).pathname,'/noticias/');
   assert.equal(await page.locator('.portal-feature').count(),1);
   assert.equal(await page.locator('.portal-feature-link').getAttribute('href'),'/blog/conheca-amenfy/');
   assert.equal(await page.locator('.portal-card').count(),0);await fits();
   await page.locator('.portal-feature-link').click();
   assert.equal(await page.locator('.portal-header nav [aria-current="page"]').getAttribute('href'),'/noticias/');
   await fits();assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('Portal editorial: HTML sem JavaScript, imagens, links, índice e layout 320/390/768/1280px aprovados.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
