'use strict';
const {createHash}=require('node:crypto');
const {rpc}=require('../../lib/portal-rpc');
const {key}=require('../../lib/portal-indexnow-public.json');
const SITE='https://amenfy.com.br', allowed=/^\/(?:|pulpito-digital\/|noticias\/|blog\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?)$/;
const hash=s=>createHash('sha256').update(s).digest('hex');
const validPath=p=>typeof p==='string'&&p.length<=110&&allowed.test(p);
function sitemapPaths(xml){
 if(!xml.includes('<urlset')||!xml.includes('</urlset>'))throw new Error('Invalid sitemap');
 const paths=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]).map(u=>u.startsWith(SITE)?u.slice(SITE.length):'');
 if(!paths.includes('/')||paths.some(p=>!validPath(p))||paths.length>10000)throw new Error('Invalid sitemap URL');
 return [...new Set(paths)];
}
function retryDelay(header,attempt,now=Date.now()){
 const seconds=header===null||header===undefined?NaN:Number(header);
 const date=header?Date.parse(header):NaN;
 const delay=Number.isFinite(seconds)?seconds:Number.isFinite(date)?(date-now)/1000:Math.min(86400,300*2**Math.max(0,attempt-1));
 return Math.max(60,Math.min(604800,Math.ceil(delay)));
}
async function observe(path,current,fetcher){
 const r=await fetcher(SITE+path,{redirect:'manual',signal:AbortSignal.timeout(3500),headers:{'User-Agent':'Amenfy-IndexNow/1.1'}});
 if(current&&r.status===200){
   if(/noindex/i.test(r.headers.get('x-robots-tag')||''))return null;
   const body=await r.text();
   if(body.length>2000000||/<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(body))return null;
   const canonical=body.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
   if(canonical?.[1]!==SITE+path)return null;
   return {path,fingerprint:hash(body),removed:false};
 }
 if(!current&&[404,410].includes(r.status))return {path,fingerprint:hash('removed:'+r.status),removed:true};
 if(!current&&r.status===301){
   const target=new URL(r.headers.get('location')||'',SITE);
   if(target.origin===SITE&&validPath(target.pathname)&&!target.search&&!target.hash&&target.pathname!==path)return {path,fingerprint:hash('redirect:'+target.pathname),removed:true};
 }
 return null;
}
async function run(env=process.env,fetcher=fetch,call=rpc){
 if(env.PORTAL_DEPLOY_ENV!=='production'||env.URL!==SITE||env.PORTAL_INDEXNOW_ENABLED!=='true'||!/^[a-f0-9]{64}$/.test(env.PORTAL_INDEX_DB_TOKEN||''))return {disabled:true};
 const token=env.PORTAL_INDEX_DB_TOKEN;
 const op=(p_op,p_data)=>call('portal_index_op',{p_token:token,p_op,p_data},fetcher);
 const sitemap=await fetcher(SITE+'/sitemap.xml',{redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!sitemap.ok)throw new Error('Sitemap unavailable');
 const current=new Set(sitemapPaths(await sitemap.text()));
 const known=await op('paths',null);
 if(!Array.isArray(known))throw new Error('Queue unavailable');
 const byPath=new Map(known.filter(x=>validPath(x.path)).map(x=>[x.path,x]));
 const candidates=[...new Set([...current,...byPath.keys()])].filter(p=>current.has(p)||!byPath.get(p)?.removed||byPath.get(p)?.pending);
 candidates.sort((a,b)=>(byPath.get(a)?.checked||'').localeCompare(byPath.get(b)?.checked||'')||a.localeCompare(b));
 // Bound network work per scheduled invocation; oldest paths first.
 const results=await Promise.allSettled(candidates.slice(0,12).map(p=>observe(p,current.has(p),fetcher)));
 const observations=results.filter(r=>r.status==='fulfilled'&&r.value).map(r=>r.value);
 if(!observations.length)return {checked:0};
 const claims=await op('observe',observations);
 if(!Array.isArray(claims)||!claims.length)return {checked:observations.length,submitted:0};
 const verified=new Map(observations.map(x=>[x.path,x.fingerprint]));
 const jobs=claims.filter(x=>validPath(x.path)&&verified.get(x.path)===x.fingerprint);
 if(!jobs.length)return {checked:observations.length,submitted:0};
 let status=0,retry=null;
 try{
   const r=await fetcher('https://api.indexnow.org/indexnow',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify({host:'amenfy.com.br',key,keyLocation:SITE+'/'+key+'.txt',urlList:jobs.map(x=>SITE+x.path)}),signal:AbortSignal.timeout(5000)});
   status=r.status;retry=r.headers.get('retry-after');
 }catch{/* bounded retry for network faults */}
 const outcome=[200,202].includes(status)?'accepted':status===0||status===429||status>=500?'retry':'failed';
 await op('finish',jobs.map(x=>({path:x.path,lease:x.lease,fingerprint:x.fingerprint,outcome,delay:retryDelay(retry,x.attempts)})));
 return {checked:observations.length,submitted:jobs.length,status,outcome};
}
exports.handler=async()=>{try{const result=await run();return {statusCode:200,body:JSON.stringify(result)};}catch{return {statusCode:503,body:'IndexNow deferred'};}};
exports._test={run,observe,sitemapPaths,retryDelay,validPath};
