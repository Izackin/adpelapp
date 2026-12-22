const test=require('node:test');
const assert=require('node:assert/strict');
const {create,preparation}=require('../js/platform-onboarding-pilot.js');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),U=id(3),C=id(4),USER=id(5),OTHER=id(6),LEGACY='8ba1cae0-d8b2-4b5f-9502-9042437f3047';
const record=(id,state='draft')=>({id,state,name:'Igreja '+id.slice(-1),slug:'igreja-'+id.slice(-1),primary_color:null,secondary_color:null,desired_modules:null,revision:0});
function fixture(){
  let allowed=true,mode='ok',n=100,state;
  const calls=[],churches=[record(A),record(B,'legacy'),record(LEGACY,'legacy')],unit={id:U,church_id:A,name:'Centro',slug:'centro',active:false};
  const api={async authorized(){return allowed;},async listChurches(p){calls.push(['catalog',p]);return churches;},
    async listUnits(c,p){calls.push(['units',c,p]);return c===A?[unit]:[];},
    async listCandidates(c){return c===A?[{church_id:A,user_id:C,state:'proposed'}]:[];},async listAudit(){return[];},
    async createChurch(c,r,...args){calls.push(['create',c,r,...args]);if(mode!=='ok')throw Error('Network');churches.push(record(c));return {church_id:c};},
    async configureChurch(c,r,...args){calls.push(['configure',c,r,...args]);if(mode!=='ok')throw Error('Network');return {church_id:c};},
    async createUnit(c,r,...args){calls.push(['newUnit',c,r,...args]);return {church_id:c};},
    async renameUnit(c,r,...args){calls.push(['rename',c,r,...args]);return {church_id:c};},
    async proposeAdmin(c,r,...args){calls.push(['propose',c,r,...args]);return {church_id:c};},
    async cancelAdmin(c,r,...args){calls.push(['cancel',c,r,...args]);return {church_id:c};}};
  return {api,ctl:create(api,s=>state=s,()=>id(n++)),calls,state:()=>state,allowed:x=>allowed=x,mode:x=>mode=x};
}
test('somente admin da plataforma consulta o catálogo; revogação apaga dados',async()=>{
  const f=fixture();f.allowed(false);assert.equal(await f.ctl.account(USER),false);assert.equal(f.state().authorized,false);assert.deepEqual(f.calls,[]);
  f.allowed(true);await f.ctl.refresh();assert.equal(f.state().churches.length,3);await f.ctl.choose(A);
  f.allowed(false);assert.equal(await f.ctl.command('proposeAdmin',{userId:C}),false);
  assert.equal(f.state().authorized,false);assert.equal(f.state().selected,null);assert.deepEqual(f.state().churches,[]);
  assert.ok(!f.calls.some(x=>x[0]==='propose'));
});
test('legado somente leitura e seleção explícita; unidade e indicação exigem escopo atual',async()=>{
  const f=fixture(),ctl=f.ctl;await ctl.account(USER);assert.equal(await ctl.choose(id(88)),false);
  assert.equal(await ctl.command('createUnit',{name:'Centro',slug:'centro'}),false);
  await ctl.choose(B);assert.equal(f.state().canWrite,false);assert.equal(await ctl.command('proposeAdmin',{userId:C}),false);
  await ctl.choose(A);assert.equal(f.state().canWrite,true);
  assert.equal(await ctl.command('renameUnit',{unitId:id(999),name:'Outro',previous:'Centro'}),false);
  assert.equal(await ctl.command('renameUnit',{unitId:U,name:'Outro',previous:'Desatualizado'}),false);
  assert.equal(await ctl.command('renameUnit',{unitId:U,name:'Centro novo',previous:'Centro'}),true);
  const renamed=f.calls.find(x=>x[0]==='rename');assert.equal(renamed[1],A);assert.deepEqual(renamed.slice(3),[U,'Centro novo','Centro']);
  assert.equal(await ctl.command('cancelAdmin',{userId:id(999)}),false);
  assert.equal(await ctl.command('cancelAdmin',{userId:C}),true);
});
test('revisão otimista, campos válidos e módulos de planejamento',async()=>{
  const f=fixture(),ctl=f.ctl;await ctl.account(USER);await ctl.choose(A);
  const input={name:'Igreja',primary:'#112233',secondary:'#445566',modules:['agenda'],revision:0};
  assert.equal(await ctl.command('configureChurch',{...input,revision:1}),false);
  assert.equal(await ctl.command('configureChurch',{...input,modules:['admin']}),false);
  assert.equal(await ctl.command('configureChurch',input),true);
  assert.deepEqual(f.calls.find(x=>x[0]==='configure').slice(3),['Igreja','#112233','#445566',['agenda'],0]);
});
test('resposta incerta bloqueia nova escrita e replay reutiliza todos os argumentos',async()=>{
  const f=fixture(),ctl=f.ctl;await ctl.account(USER);f.mode('lost');
  assert.equal(await ctl.command('createChurch',{name:'Nova',slug:'nova'}),false);const pending=f.state().pending;
  assert.ok(pending?.requestId);assert.equal(await ctl.command('createChurch',{name:'Outra',slug:'outra'}),false);
  await ctl.refresh();assert.equal(f.state().pending.requestId,pending.requestId);
  f.mode('ok');assert.equal(await ctl.retry(),true);assert.equal(f.state().pending,null);
  const writes=f.calls.filter(x=>x[0]==='create');assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
});
test('troca de conta descarta catálogo atrasado, indicação e pendência',async()=>{
  const f=fixture(),ctl=f.ctl;await ctl.account(USER);let wake;
  const original=f.api.listUnits;f.api.listUnits=()=>new Promise(r=>wake=r);
  const req=ctl.choose(A);while(!wake)await Promise.resolve();
  f.api.listUnits=original;await ctl.account(OTHER);wake([{id:U,church_id:A,name:'Centro',slug:'centro',active:false}]);await req;
  assert.equal(f.state().user,OTHER);assert.equal(f.state().selected,null);assert.deepEqual(f.state().details.units.rows,[]);
  f.mode('lost');await ctl.command('createChurch',{name:'Nova',slug:'nova'});assert.ok(f.state().hasPending);
  await ctl.account(USER);assert.equal(f.state().hasPending,false);
});
test('resposta de unidade cruzada é recusada, não uma lista vazia autorizada',async()=>{
  const f=fixture();await f.ctl.account(USER);f.api.listUnits=async()=>[{id:U,church_id:B,name:'Centro',slug:'centro',active:false}];
  assert.equal(await f.ctl.choose(A),false);assert.equal(f.state().selected,null);assert.deepEqual(f.state().details.units.rows,[]);
});

test('resumo de preparação reflete somente dados confirmados e não concede autorização', async()=>{
  const f=fixture();await f.ctl.account(USER);await f.ctl.choose(A);
  let summary=preparation(f.state());
  assert.deepEqual(summary.steps.map(x=>x.status),['missing','missing','recorded','recorded']);
  assert.equal(summary.recorded,2);
  const s=f.state();s.selected={...s.selected,revision:1,primary_color:'#112233',secondary_color:'#445566',desired_modules:['agenda']};
  summary=preparation(s);assert.equal(summary.recorded,4);assert.equal(s.selected.state,'draft');assert.equal(s.details.units.rows[0].active,false);
  s.selected.desired_modules=[];assert.equal(preparation(s).recorded,3);
  s.details.candidates.rows[0].state='cancelled';assert.equal(preparation(s).steps[3].status,'missing');
  assert.equal(preparation({...s,hasPending:true}),null);assert.equal(preparation({...s,busy:true}),null);
  assert.equal(preparation({...s,authorized:false}),null);assert.equal(preparation({...s,status:'error'}),null);
  await f.ctl.choose(B);assert.equal(preparation(f.state()),null);
  await f.ctl.account(OTHER);assert.equal(preparation(f.state()),null);
});
test('uma página parcial não confirma ausência em toda a organização',async()=>{
  const f=fixture();await f.ctl.account(USER);await f.ctl.choose(A);
  const s=f.state();
  s.details.candidates={page:0,rows:Array.from({length:100},(_,i)=>({church_id:A,user_id:id(i+100),state:'cancelled'}))};
  assert.equal(preparation(s).steps[3].status,'review');
  s.details.candidates={page:1,rows:[]};assert.equal(preparation(s).steps[3].status,'review');
  s.details.candidates={page:1,rows:[{church_id:A,user_id:C,state:'proposed'}]};
  assert.equal(preparation(s).steps[3].status,'recorded');assert.match(preparation(s).steps[3].detail,/página 2/);
  s.details.units={page:0,rows:[]};assert.equal(preparation(s).steps[2].status,'missing');
});
