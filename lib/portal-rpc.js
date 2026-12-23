'use strict';
const {supabaseUrl,supabaseAnonKey}=require('./portal-public-config.json');
async function rpc(name,body,fetcher=fetch){
 const r=await fetcher(supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:supabaseAnonKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
 if(!r.ok) throw Object.assign(new Error('Editorial operation unavailable'),{status:r.status});
 return r.json();
}
module.exports={rpc};
