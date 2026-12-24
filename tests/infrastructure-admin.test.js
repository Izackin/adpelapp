const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/infrastructure-admin.js','utf8');
function harness({origin='https://amenfy.com.br',role='master',rpcError=false}={}){
 const elements=new Map(),calls=[];
 function el(){return {textContent:'',hidden:true,disabled:false,list:[],events:{},addEventListener(name,fn){this.events[name]=fn},replaceChildren(){this.list=[]},append(...items){this.list.push(...items)}}}
 const doc={hidden:false,getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el,addEventListener(){},head:{append(){throw Error('unexpected script')}}};
 let listener;
 const client={auth:{getUser:async()=>({data:{user:{id:'master-id'}}}),onAuthStateChange(fn){listener=fn}},
 from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{role}})})})}),
 rpc:async(name,p)=>{calls.push([name,p]);return rpcError?{error:{code:'missing'}}:p.p_action==='status'?{data:{configured:true,heartbeat:null,automatic:false,jobs:[]}}:{data:{id:'job'}}}};
 vm.runInNewContext(source,{window:{supabaseClient:client,confirm:()=>true,addEventListener(){}},document:doc,location:{origin},crypto:{randomUUID:()=>'test-id'},setInterval(){},setTimeout(){},Date});
 return {get:doc.getElementById,calls,signOut:()=>listener('SIGNED_OUT')};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('preview never reads real RPC',async()=>{const h=harness({origin:'https://deploy-preview-97--example.netlify.app'});await settle();assert.equal(h.calls.length,0);assert.match(h.get('infra-message').textContent,/prévia/);});
test('non-master cannot see workspace',async()=>{const h=harness({role:'user'});await settle();assert.equal(h.calls.length,0);assert.equal(h.get('infra-workspace').hidden,true);});
test('missing candidate stays closed',async()=>{const h=harness({rpcError:true});await settle();assert.equal(h.get('infra-workspace').hidden,true);assert.match(h.get('infra-message').textContent,/não habilitada/);});
test('master requests fixed action; session change clears data',async()=>{const h=harness();await settle();assert.equal(h.get('infra-workspace').hidden,false);assert.equal(h.get('infra-request').disabled,false);await h.get('infra-request').events.click();await settle();assert.equal(h.calls.filter(x=>x[1].p_action==='request').length,1);assert.equal(h.calls.find(x=>x[1].p_action==='request')[1].p_kind,'backup');h.signOut();assert.equal(h.get('infra-workspace').hidden,true);});
test('private route does not enter sitemap or caches',()=>{assert.match(fs.readFileSync('_headers','utf8'),/\/infrastructure-admin\.html\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store/);assert.match(fs.readFileSync('sw.js','utf8'),/'\/infrastructure-admin'/);assert.doesNotMatch(fs.readFileSync('netlify/functions/portal.js','utf8'),/infrastructure-admin/);});
