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
  assert.match(r.body,/"@type":"Article"/);assert.match(r.body,/<h2 id="section-1">1. Estude o contexto/);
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

test('editorial redesign renders a single featured story and every published entry exactly once in the archive',async()=>{
  const r=await handle(event('/blog/'),ok(seed));
  assert.equal(r.statusCode,200);
  assert.match(r.body,/<link rel="stylesheet" href="\/portal-public.css">/);
  assert.match(r.body,/<h1>Blog <em>Amenfy<\/em><\/h1>/);
  assert.equal((r.body.match(/class="portal-feature"/g)||[]).length,1);
  assert.match(r.body,/Artigos e guias/);assert.match(r.body,/Notícias e novidades/);
  for(const a of seed){
    const href='href="/blog/'+a.slug+'/"';
    assert.equal(r.body.split(href).length-1,1,'article link is unique: '+a.slug);
  }
  assert.doesNotMatch(r.body,/<script(?! type="application\/ld\+json")/);
  const news=await handle(event('/noticias/'),ok(seed));
  assert.match(news.body,/<h1>Notícias da <em>Amenfy/);
  assert.doesNotMatch(news.body,/como-preparar-uma-pregacao|modelo-de-esboco-de-pregacao/);
  const empty=await handle(event('/noticias/'),ok([seed[0]]));
  assert.match(empty.body,/Ainda não há publicações/);
  assert.match(empty.headers['X-Robots-Tag'],/noindex/);
});
test('article layout has safe generated anchors, related links, actual metadata and no empty outline',async()=>{
  const a={...seed[0],body:'## Um título <img onerror=alert(1)>\n\nTexto.\n\n### Um título <img onerror=alert(1)>'};
  const r=await handle(event('/blog/'+a.slug+'/'),ok([a,...seed.slice(1)]));
  assert.equal(r.statusCode,200);
  assert.match(r.body,/<nav class="portal-outline" aria-label="Neste artigo">/);
  assert.match(r.body,/<a href="#section-1">Um título &lt;img/);
  assert.match(r.body,/<h2 id="section-1">Um título/);
  assert.match(r.body,/<h3 id="section-2">Um título/);
  assert.doesNotMatch(r.body,/<img onerror=/);
  assert.match(r.body,/Continue explorando/);
  assert.match(r.body,/href="\/blog\/modelo-de-esboco-de-pregacao\/"/);
  assert.equal((r.body.match(/id="section-1"/g)||[]).length,1);
  const noOutline=await handle(event('/blog/'+a.slug+'/'),ok([{...a,body:'Apenas um parágrafo.'}]));
  assert.doesNotMatch(noOutline.body,/class="portal-outline"/);
  assert.doesNotMatch(noOutline.body,/Continue explorando/);
});
test('only public portal uses redesigned stylesheet; HEAD, feed and sitemap remain stable',async()=>{
  assert.doesNotMatch(read('editorial-admin.html'),/portal-public\.css/);
  assert.doesNotMatch(read('index.html'),/portal-public\.css/);
  const r=await handle({...event('/blog/'),httpMethod:'HEAD'},ok(seed));
  assert.equal(r.statusCode,200);assert.equal(r.body,'');
  const f=await handle(event('/portal-feed.json'),ok(seed));
  assert.deepEqual(JSON.parse(f.body),seed.map(({slug,title,summary,category,image,published_at})=>({slug,title,summary,category,image,published_at})));
  const sitemap=await handle(event('/sitemap.xml'),ok(seed));
  for(const a of seed)assert.ok(sitemap.body.includes('https://amenfy.com.br/blog/'+a.slug+'/'));
  assert.doesNotMatch(sitemap.body,/#section-|portal-public\.css/);
});
