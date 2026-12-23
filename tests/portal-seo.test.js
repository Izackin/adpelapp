const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {handle,articles}=require('../netlify/functions/portal.js')._test;
const seed=require('../lib/portal-seed.json');
const read=p=>fs.readFileSync(p,'utf8');
const ok=rows=>async(url,options)=>{assert.equal(url.searchParams.get('status'),'eq.published');assert.ok(options.headers.apikey);assert.ok(!options.headers.Authorization);return {ok:true,json:async()=>rows};};
const event=path=>({path,rawUrl:'https://amenfy.com.br'+path,httpMethod:'GET'});
test('portal HTML contains actual article and metadata before any JavaScript',async()=>{
  const a=seed[0],r=await handle(event('/blog/'+a.slug+'/'),ok([a]));
  assert.equal(r.statusCode,200);assert.match(r.body,/<h1>Como preparar uma pregação/);
  assert.match(r.body,/<link rel="canonical" href="https:\/\/amenfy\.com\.br\/blog\/como-preparar-uma-pregacao\/"/);
  assert.match(r.body,/"@type":"Article"/);assert.match(r.body,/<h2>1. Estude o contexto/);
  assert.equal(r.headers['X-Robots-Tag'],undefined);
});
test('news, listing, sitemap and feed agree; unpublishing removes URL',async()=>{
  const f=ok(seed), news=await handle(event('/noticias/'),f), blog=await handle(event('/blog/'),f);
  assert.match(news.body,/Conheça a Amenfy/);assert.doesNotMatch(news.body,/Como preparar uma pregação/);assert.match(blog.body,/Como preparar uma pregação/);
  const sitemap=await handle(event('/sitemap.xml'),f);assert.match(sitemap.body,/https:\/\/amenfy\.com\.br\/blog\/como-preparar-uma-pregacao\//);assert.doesNotMatch(sitemap.body,/admin|offline/);
  const empty=await handle(event('/sitemap.xml'),ok([]));assert.doesNotMatch(empty.body,/\/noticias\/|\/blog\//);
  const feed=await handle(event('/portal-feed.json'),f);assert.equal(JSON.parse(feed.body).length,3);assert.ok(!Object.hasOwn(JSON.parse(feed.body)[0],'body'));
  assert.equal((await handle(event('/blog/'+seed[0].slug+'/'),ok([]))).statusCode,404);
});
test('HTML escaping, structured data and image allowlist reject executable markup',async()=>{
  const a={...seed[0],title:'<img src=x onerror=alert(1)>',body:'</script><script>alert(1)</script>',image:'https://evil.example/x'};
  const r=await handle(event('/blog/'+a.slug),ok([a]));assert.equal(r.statusCode,200);assert.doesNotMatch(r.body,/<img src=x|<script>alert|evil\.example/);assert.match(r.body,/&lt;script&gt;/);assert.match(r.body,/\\u003cimg/);
});
test('only table missing enables original editorial fallback; outages are 503 and noindex',async()=>{
  const fallback=await handle(event('/blog/'),async()=>({status:404,ok:false,json:async()=>({code:'PGRST205'})}));assert.equal(fallback.statusCode,200);
  const outage=await handle(event('/blog/'),async()=>({status:500,ok:false,json:async()=>({code:'XX000'})}));assert.equal(outage.statusCode,503);assert.match(outage.headers['X-Robots-Tag'],/noindex/);
  const direct=await handle(event('/.netlify/functions/portal/blog'),ok(seed));assert.match(direct.headers['X-Robots-Tag'],/noindex/);
  assert.equal((await handle({...event('/blog/'),httpMethod:'POST'},ok(seed))).statusCode,405);
});
test('future publications are excluded and data source paginates',async()=>{
  const future={...seed[0],published_at:'2099-01-01T00:00:00Z'};
  assert.equal((await articles(ok([future]))).length,0);
  let calls=0; const f=async u=>{calls++;return {ok:true,json:async()=>u.searchParams.get('offset')==='0'?Array(100).fill(seed[0]):[seed[1]]};};
  assert.equal((await articles(f)).length,101);assert.equal(calls,2);
});
test('private routes noindex and first redirect is preserved; CMS does not trust local role',()=>{
  const headers=read('_headers');for(const p of ['admin','editorial-admin','offline','pulpito-offline','certificate-print','index-updated','institutional-admin','platform-admin']){assert.ok(headers.includes('/'+p+'\n  X-Robots-Tag: noindex'));assert.match(read(p+'.html'),/name="robots" content="noindex/);}
  assert.match(read('robots.txt'),/Sitemap: https:\/\/amenfy\.com\.br\/sitemap\.xml/);assert.match(read('_redirects'),/301!/);
  const cms=read('js/editorial-admin.js');assert.match(cms,/auth\.getUser\(\)/);assert.match(cms,/profile\?\.role==='master'/);assert.match(cms,/eq\('revision',current\.revision\)/);
  const sql=read('supabase/migrations/20261223230000_portal_editorial.sql');assert.match(sql,/enable row level security/);assert.doesNotMatch(sql,/security definer/i);assert.match(sql,/status='published' and published_at<=now\(\)/);
});
