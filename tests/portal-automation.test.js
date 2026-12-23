const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {renderBody,safeLink}=require('../netlify/functions/portal')._test;
const {run,observe,sitemapPaths,retryDelay}=require('../netlify/functions/portal-indexnow')._test;
const {handle}=require('../netlify/functions/editorial-draft')._test;
const SITE='https://amenfy.com.br';
test('rich text: links, headings, lists; escaped markup and unsafe link blocks',()=>{
 const html=renderBody('## Teste\n\n- primeiro\n- segundo\n\n[Guia](/blog/)\nhttps://example.org/guia\n[x](javascript:alert(1))\n<script>alert(1)</script>');
 assert.match(html,/<h2>Teste<\/h2>/);assert.match(html,/<ul><li>primeiro<\/li><li>segundo<\/li><\/ul>/);
 assert.match(html,/href="\/blog\/"/);assert.match(html,/href="https:\/\/example.org\/guia"/);
 assert.doesNotMatch(html,/<script>|href="javascript/);
 for(const s of ['/admin/','//evil.test','http://evil.test','https://user:pass@evil.test','/blog/?a=b','javascript:alert(1)'])assert.equal(safeLink(s),null);
});
test('public verification file has exact key; sitemap rejects private or foreign paths',()=>{
 const {key}=require('../lib/portal-indexnow-public.json');assert.equal(fs.readFileSync(key+'.txt','utf8'),key);
 assert.deepEqual(sitemapPaths('<urlset><loc>'+SITE+'/</loc><loc>'+SITE+'/blog/x/</loc></urlset>'),['/','/blog/x/']);
 for(const path of ['/admin/','/blog/x/?a=1','/blog/x/#a'])assert.throws(()=>sitemapPaths('<urlset><loc>'+SITE+'/</loc><loc>'+SITE+path+'</loc></urlset>'));
});
test('production gate blocks previews and never makes calls with no secret',async()=>{
 const fail=()=>{throw Error('called');};
 assert.deepEqual(await run({PORTAL_DEPLOY_ENV:'preview'},fail,fail),{disabled:true});
 assert.equal((await handle({httpMethod:'POST',rawUrl:SITE+'/.netlify/functions/editorial-draft'},{},fail)).statusCode,503);
});
const env={PORTAL_DEPLOY_ENV:'production',URL:SITE,PORTAL_DRAFT_ENABLED:'true',PORTAL_DOT_TOKEN:'a'.repeat(64),PORTAL_DRAFT_DB_TOKEN:'b'.repeat(64)};
const event={httpMethod:'POST',rawUrl:SITE+'/.netlify/functions/editorial-draft',headers:{authorization:'Bearer '+env.PORTAL_DOT_TOKEN},body:JSON.stringify({request_id:'00000000-0000-0000-0000-000000000001',article:{slug:'sample'}})};
test('Dot endpoint accepts only scoped requests, never publication, preview or wrong bearer',async()=>{
 let calls=0;const rpc=async(name,body)=>{calls++;assert.equal(name,'portal_submit_draft');assert.equal(body.p_token,env.PORTAL_DRAFT_DB_TOKEN);return true;};
 assert.equal((await handle(event,env,rpc)).statusCode,202);
 assert.equal((await handle({...event,rawUrl:'https://preview.netlify.app/.netlify/functions/editorial-draft'},env,rpc)).statusCode,503);
 assert.equal((await handle({...event,headers:{}},env,rpc)).statusCode,401);
 assert.equal((await handle({...event,body:JSON.stringify({request_id:'00000000-0000-0000-0000-000000000001',article:{status:'published'}})},env,rpc)).statusCode,400);
 assert.equal(calls,1);
});
test('IndexNow validates canonical HTML and only confirms real removals',async()=>{
 const h=()=>new Response('<link rel="canonical" href="'+SITE+'/blog/x/">');
 assert.equal((await observe('/blog/x/',true,h)).removed,false);
 assert.equal(await observe('/blog/x/',true,()=>new Response('error',{status:503})),null);
 assert.equal(await observe('/blog/x/',false,h),null);
 assert.equal((await observe('/blog/x/',false,()=>new Response('gone',{status:404}))).removed,true);
 assert.equal(await observe('/blog/x/',true,()=>new Response('<meta name="robots" content="noindex"><link rel="canonical" href="'+SITE+'/blog/x/">')),null);
 assert.equal(retryDelay('3600',1),3600);assert.equal(retryDelay(null,3),1200);
});
test('worker POSTs only validated URLs, handles 429 and persists receipt; no claim no POST',async()=>{
 const e={PORTAL_DEPLOY_ENV:'production',URL:SITE,PORTAL_INDEXNOW_ENABLED:'true',PORTAL_INDEX_DB_TOKEN:'c'.repeat(64)};
 let posts=0,finish=null;
 const fetcher=async(u,o)=>{
 if(u===SITE+'/sitemap.xml')return new Response('<urlset><loc>'+SITE+'/</loc><loc>'+SITE+'/blog/x/</loc></urlset>');
 if(u.startsWith(SITE))return new Response('<link rel="canonical" href="'+u+'">');
 assert.equal(u,'https://api.indexnow.org/indexnow');posts++;assert.deepEqual(JSON.parse(o.body).urlList,[SITE+'/blog/x/']);return new Response('',{status:429,headers:{'retry-after':'7200'}});
 };
 let skip=false;
 const rpc=async(name,{p_op,p_data})=>{if(p_op==='paths')return [];if(p_op==='observe')return skip?[]:p_data.filter(x=>x.path==='/blog/x/').map(x=>({...x,lease:'id',attempts:1}));finish=p_data;return true;};
 assert.equal((await run(e,fetcher,rpc)).outcome,'retry');assert.equal(finish[0].delay,7200);skip=true;await run(e,fetcher,rpc);assert.equal(posts,1);
});
