const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const next=()=>new Promise(r=>setImmediate(r));
function harness(){
  const nodes=new Map(),requests=[],toasts=[];
  function node(){const classes=new Set();return {innerHTML:'',textContent:'',value:'',checked:false,disabled:false,style:{},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(x,v){if(v)classes.add(x);else classes.delete(x)}},replaceChildren(){this.innerHTML=''},setAttribute(){},removeAttribute(){},focus(){},querySelectorAll(){return []}}}
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
  const c={owner:'u1',cash:0,activity:0,console:{warn(){},log(){},error(){}},document:{getElementById:get,body:node(),documentElement:node(),querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}},window:{addEventListener(){},ADPELJourney:{registerSpiritualActivity(){c.activity++}}},getCurrentUserInfo(){return {isLoggedIn:!!c.owner,user:c.owner?{id:c.owner}:null}},showToast:(...args)=>toasts.push(args),escapeHtml:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),safeImageUrl:()=>'',Date,Intl};
  c.window.supabaseClient={from(table){const filters=[];let insert=null;const request=()=>new Promise(resolve=>requests.push({table,filters,insert,resolve}));const q={select:()=>q,eq(k,v){filters.push([k,v]);return q},order:()=>q,not:()=>q,limit:()=>q,insert(value){insert=value;return q},single:request,then(resolve,reject){return request().then(resolve,reject)}};return q}};
  vm.createContext(c);vm.runInContext(read('fundraising.js'),c);vm.runInContext(read('js/offerings.js'),c);
  c.createCashMovementFromOffering=async()=>{c.cash++};
  const prepare=()=>vm.runInContext("offeringModalState={generation:offeringGeneration,owner:offeringOwner(),overflow:''};offeringPix={owner:offeringOwner(),amount:12.5,goalId:null,goalName:'',destination:'Oferta livre — ADPEL',payload:'fixture',receipt:'R1'};ofertaEtapaAtual=4;",c);
  return {c,get,requests,toasts,prepare};
}
const stored={data:{id:'sim1',user_id:'u1',amount:12.5,goal_id:null},error:null};

test('offerings: exact decimal amount validation and PIX checksum',()=>{
  const {c}=harness();
  for(const [raw,expected] of [['12,50',12.5],['0,01',0.01],['9999999999,99',9999999999.99],['2',2],['0',0],['-5',0],['1e3',0],['1,234',0],['NaN',0],['10000000000',0],['1.000,00',0],['',0]])assert.equal(c.parseOfferingAmount(raw),expected,raw);
  const payload=c.gerarPixPayload(12.5,'TESTE');
  assert.match(payload,/540512\.50/);assert.equal(payload.slice(-4),c.calcularCRC16(payload.slice(0,-4)));
});
test('goals: missing stats never become invented progress and rounding cannot complete a goal',()=>{
  const {c}=harness();
  const goal={id:'g',target_amount:100};
  assert.equal(c.cofreMetrics(goal).current,null);assert.equal(c.cofreMetrics(goal).percent,null);
  vm.runInContext("cofresStats={g:{current_amount:99.99,contributor_count:1}}",c);
  assert.equal(c.cofreMetrics(goal).percent,99);assert.equal(c.cofreMetrics(goal).complete,false);
  vm.runInContext("cofresStats.g.current_amount=100",c);
  assert.equal(c.cofreMetrics(goal).percent,100);assert.equal(c.cofreMetrics(goal).complete,true);
});
test('offerings: explicit declaration, one in-flight insert, real stored record and one activity',async()=>{
  const {c,get,requests,prepare}=harness();prepare();
  await c.confirmarPagamento();assert.equal(requests.length,0);
  get('oferta-paid-check').checked=true;
  const first=c.confirmarPagamento();await next();await c.confirmarPagamento();
  assert.equal(requests.length,1);assert.equal(requests[0].insert[0].amount,12.5);assert.equal(requests[0].insert[0].user_id,'u1');
  requests[0].resolve(stored);await first;await c.confirmarPagamento();
  assert.equal(requests.length,1);assert.equal(c.cash,1);assert.equal(c.activity,1);
  assert.match(get('oferta-id-registrado').textContent,/sim1/);assert.equal(get('oferta-sucesso-valor').textContent,'R$ 12,50');
});
test('offerings: guest cannot submit a contribution record',async()=>{
  const {c,get,requests,prepare}=harness();c.owner=null;prepare();get('oferta-paid-check').checked=true;
  await c.confirmarPagamento();assert.equal(requests.length,0);
});
test('offerings: uncertain save blocks repeated insert and does not award activity',async()=>{
  const {c,get,requests,prepare}=harness();prepare();get('oferta-paid-check').checked=true;
  const first=c.confirmarPagamento();await next();requests[0].resolve({data:null,error:null});await first;
  await c.confirmarPagamento();assert.equal(requests.length,1);
  assert.equal(get('oferta-confirm-btn').disabled,true);assert.match(get('oferta-confirm-status').textContent,/Não repita o PIX/);
  assert.equal(c.cash,0);assert.equal(c.activity,0);assert.equal(get('oferta-id-registrado').textContent,'');
});
test('offerings: explicitly rejected save permits retry of registration only',async()=>{
  const {c,get,requests,prepare}=harness();prepare();get('oferta-paid-check').checked=true;
  const first=c.confirmarPagamento();await next();requests[0].resolve({data:null,error:{code:'42501'}});await first;
  assert.equal(get('oferta-confirm-btn').disabled,false);assert.match(get('oferta-confirm-status').textContent,/não pague novamente/);
  const retry=c.confirmarPagamento();await next();assert.equal(requests.length,2);requests[1].resolve(stored);await retry;
  assert.equal(c.cash,1);assert.equal(c.activity,1);
});
test('offerings: stale save after account change does not repopulate modal or update journey',async()=>{
  const {c,get,requests,prepare}=harness();prepare();get('oferta-paid-check').checked=true;
  const first=c.confirmarPagamento();await next();c.owner='u2';c.resetOfferingSession();
  requests[0].resolve(stored);await first;
  assert.equal(c.cash,0);assert.equal(c.activity,0);assert.equal(get('oferta-id-registrado').textContent,'');
  assert.equal(get('oferta-modal').classList.contains('hidden'),true);
});
test('goals: response from former account cannot populate the current account',async()=>{
  const {c,get,requests}=harness();
  const pending=c.loadCofresData();await next();assert.equal(requests[0].table,'fundraising_goals');
  c.owner='u2';c.resetCofresSession();
  requests[0].resolve({data:[{id:'g',name:'Objetivo da sessão anterior',is_active:true}],error:null});await pending;
  assert.equal(requests.length,1);assert.equal(vm.runInContext('cofresData.length',c),0);assert.doesNotMatch(get('cofres-list').innerHTML,/Objetivo da sessão anterior/);
});
