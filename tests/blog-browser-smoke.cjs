const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const html=read('index.html');
const blog=html.slice(html.indexOf('<!-- SECT: BLOG '),html.indexOf('<!-- SECT: COURSES -->'));
const entry=html.match(/<a href="\/blog\/" data-blog-entry class="app-list-link">.*?<\/a>/)[0];
const seed=require('../lib/portal-seed.json').map(({slug,title,summary,category,image,published_at})=>({slug,title,summary,category,image,published_at}));
const fixture='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app-shell.css"><link rel="stylesheet" href="/blog-app.css"><style>body{margin:0;background:#080f20;font-family:system-ui}.hidden{display:none!important}#app-content{padding:16px}*{box-sizing:border-box}button{font:inherit}</style></head><body><nav id="mobile-nav"></nav><main id="app-content"><div id="home"><h1>Início</h1></div><section id="more" class="hidden">'+entry+'</section>'+blog+'</main><script>function getCurrentUserInfo(){return {isLoggedIn:false}}function loadHomeData(){} function openModal(){throw Error("unexpected login")}</script><script src="/js/app-shell.js"></script><script src="/js/navigation.js"></script><script src="/js/portal-feed.js"></script><script>initNavigation();</script></body></html>';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,1024]){
   const page=await browser.newPage({viewport:{width,height:760}});const errors=[];let requests=0,fail=false;
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://amenfy.test')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:fixture});
    if(url.pathname==='/portal-feed.json'){requests++;return route.fulfill({status:fail?503:200,contentType:'application/json',body:JSON.stringify(seed)});}
    if(['app-shell.css','blog-app.css','js/app-shell.js','js/navigation.js','js/portal-feed.js'].includes(url.pathname.slice(1))||/^\/images\/premium\/[a-z-]+\.webp$/.test(url.pathname))return route.fulfill({path:path.join(root,url.pathname.slice(1))});
    return route.abort();
   });
   await page.goto('https://amenfy.test/');
   await page.locator('#mobile-nav [data-section="more"]').waitFor({state:'attached'});
   assert.equal(requests,0);
   // On desktop the real app has a sidebar; use the same navigation function.
   if(width<768)await page.locator('#mobile-nav [data-section="more"]').click();else await page.evaluate(()=>navigateTo('more'));
   await page.locator('#more [data-blog-entry]').click();
   await page.locator('.app-blog-card').first().waitFor();
   assert.equal(await page.locator('.app-blog-card').count(),3);
   assert.equal(requests,1);assert.equal(new URL(page.url()).hash,'#blog');
   assert.equal(await page.locator('#home').isVisible(),false);
   assert.equal(await page.locator('#mobile-nav [data-section="more"]').getAttribute('aria-current'),'page');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
   await page.locator('[data-blog-filter=noticias]').click();
   assert.equal(await page.locator('[data-blog-filter=noticias]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('.app-blog-card').count(),1);
   assert.equal(await page.locator('.app-blog-card').getAttribute('href'),'/blog/conheca-amenfy/');
   assert.equal(await page.locator('#blog-archive-link').getAttribute('href'),'/noticias/');
   await page.getByRole('button',{name:'Voltar para Mais'}).click();
   assert.equal(await page.locator('#blog').isVisible(),false);
   fail=true;await page.locator('#more [data-blog-entry]').click();
   await page.getByRole('button',{name:'Tentar novamente'}).waitFor();
   fail=false;await page.getByRole('button',{name:'Tentar novamente'}).click();
   await page.locator('.app-blog-card').first().waitFor();
   assert.equal(await page.locator('.app-blog-card').count(),3);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('Blog: navegação, carregamento sob demanda, filtros, retry e layout 320/390/1024px aprovados.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
