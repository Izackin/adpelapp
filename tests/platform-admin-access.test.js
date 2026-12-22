const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const access=require('../admin/platform-access.js');
const user='account-a';
function sdk({id=user,role=true,error=null}={}){
  return {auth:{getUser:async()=>({data:{user:id?{id}:null},error:null})},rpc:async()=>({data:role,error})};
}
test('only explicit server role for the verified Auth identity is accepted',async()=>{
  assert.equal(await access.allowed(sdk(),user),true);
  for(const c of [sdk({role:false}),sdk({role:'true'}),sdk({error:{code:'PGRST202'}}),sdk({id:'other'}),sdk({id:null})])
    assert.equal(await access.allowed(c,user),false);
  assert.equal(await access.allowed({auth:{getUser:async()=>{throw Error('offline')}}},user),false);
});
test('rejects a session switch even after a positive role response',async()=>{
  let id=user;const c=sdk();
  c.auth.getUser=async()=>({data:{user:{id}}});
  c.rpc=async()=>{id='account-b';return {data:true}};
  assert.equal(await access.allowed(c,user),false);
});
function fixture(){
  const c=sdk(),button=new EventTarget(),host=new EventTarget();
  let callback,navigations=0;
  host.setTimeout=setTimeout;
  c.auth.onAuthStateChange=fn=>{callback=fn;return {data:{subscription:{unsubscribe(){}}}}};
  const gate=access.mount(c,user,button,()=>navigations++,host);
  return {c,button,host,gate,emit:(e,s)=>callback(e,s),count:()=>navigations};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('menu stays hidden until authorized, revocation on click denies navigation',async()=>{
 const x=fixture();assert.equal(x.button.hidden,true);await flush();assert.equal(x.button.hidden,false);
 x.c.rpc=async()=>({data:false});x.button.dispatchEvent(new Event('click'));await flush();
 assert.equal(x.button.hidden,true);assert.equal(x.count(),0);x.gate.dispose();
});
test('late positive result cannot reveal menu after logout',async()=>{
 const x=fixture();let finish;
 x.c.rpc=()=>new Promise(r=>{finish=r});await flush();
 x.emit('SIGNED_OUT',null);assert.equal(x.button.hidden,true);
 finish({data:true});await flush();assert.equal(x.button.hidden,true);x.gate.dispose();
});
test('real page uses shared client; local page maintains sandbox; no implicit route',()=>{
 const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
 const admin=read('admin.html'),real=read('platform-admin.html'),local=read('homologacao/platform.html');
 assert.match(admin,/id="admin-platform-link" hidden disabled/);
 assert.match(admin,/mount\(window\.supabaseClient, session\.user\.id/);
 assert.match(real,/data-platform-mode="integrated"/);
 assert.match(real,/src="supabase\.js"/);
 assert.doesNotMatch(real,/config\.local\.js/);
 assert.match(real,/id="login" hidden/);
 assert.match(local,/src="config\.local\.js"/);
});
