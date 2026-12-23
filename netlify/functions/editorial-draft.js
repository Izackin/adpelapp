'use strict';
const {timingSafeEqual}=require('node:crypto');
const {rpc}=require('../../lib/portal-rpc');
const response=(statusCode,message)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'},body:JSON.stringify({message})});
const tokenFormat=/^[a-f0-9]{64}$/;
async function handle(event,env=process.env,call=rpc){
 if(env.PORTAL_DEPLOY_ENV!=='production'||env.URL!=='https://amenfy.com.br'||env.PORTAL_DRAFT_ENABLED!=='true')return response(503,'Integration disabled');
 try{if(!event.rawUrl||new URL(event.rawUrl).origin!=='https://amenfy.com.br')return response(503,'Integration disabled');}catch{return response(400,'Invalid URL');}
 if(event.httpMethod!=='POST')return response(405,'POST required');
 const expected=env.PORTAL_DOT_TOKEN, backend=env.PORTAL_DRAFT_DB_TOKEN;
 if(!tokenFormat.test(expected||'')||!tokenFormat.test(backend||'')||expected===backend)return response(503,'Integration unavailable');
 const given=(event.headers?.authorization||event.headers?.Authorization||'').replace(/^Bearer /,'');
 if(!tokenFormat.test(given)||!timingSafeEqual(Buffer.from(given),Buffer.from(expected)))return response(401,'Unauthorized');
 if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>100000)return response(400,'Invalid payload');
 let data;try{data=JSON.parse(event.body);}catch{return response(400,'Invalid JSON');}
 if(!data||Object.keys(data).sort().join(',')!=='article,request_id'||!data.article||typeof data.article!=='object'||Array.isArray(data.article)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.request_id||''))return response(400,'Invalid request');
 if(Object.keys(data.article).some(k=>!['slug','title','summary','body','category','image','seo_title','seo_description'].includes(k)))return response(400,'Invalid field');
 try{if(await call('portal_submit_draft',{p_token:backend,p_request:data.request_id,p_payload:data.article})!==true)throw new Error();return response(202,'Draft received for human review');}
 catch(e){return response([400,409,422].includes(e.status)?e.status:503,'Draft not confirmed; retry with the same request ID');}
}
exports.handler=event=>handle(event);
exports._test={handle};
