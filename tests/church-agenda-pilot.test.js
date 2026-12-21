const test=require('node:test');
const assert=require('node:assert/strict');
const {create,keyOf,scope,stagingConfig,defaultRange}=require('../js/church-agenda-pilot.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',
  U='33333333-3333-4333-8333-333333333333',V='44444444-4444-4444-8444-444444444444',
  G='55555555-5555-4555-8555-555555555555',E='66666666-6666-4666-8666-666666666666';
const row=(church=A,unit=null,manage=true)=>({church_id:church,church_slug:church===A?'a':'b',church_name:'Igreja '+church[0],
  congregation_id:unit,congregation_slug:unit?'unidade':null,congregation_name:unit?'Unidade':null,can_manage_church:manage,can_manage_congregation:manage});
const days={from:'2026-12-21',through:'2027-01-20'};
const record=s=>({id:E,church_id:s.churchId,congregation_id:s.congregationId,title:'Culto'});
function deferred(){let resolve;const p=new Promise(r=>resolve=r);return {p,resolve};}
function mock(){
  let state,rows=[row(),row(A,G,false),row(B,null,false)],calls=[];
  const client={async rpc(name,args){calls.push([name,args]);return {data:name==='get_my_church_scopes'?rows:rows.filter(r=>r.church_id===args.p_church_id&&r.congregation_id===args.p_congregation_id)};}};
  const api={
    async listEvents(s,opt){calls.push(['events',s,opt]);return [record(s)];},
    async listAnnouncements(s,opt){calls.push(['announcements',s,opt]);return [];},
    async listPublicEvents(s,opt){calls.push(['publicEvents',s,opt]);return [{id:E,title:'Público'}];},
    async listPublicAnnouncements(s){calls.push(['publicAnnouncements',s]);return [];},
    async listOwnAttendances(s,u,ids){calls.push(['presence',s,u,ids]);return [];},
    async createEvent(s,data){calls.push(['create',s,data]);return {id:E};},
    async confirmAttendance(s,id){calls.push(['confirm',s,id]);return {event_id:id};},
    async cancelAttendance(s,u,id){calls.push(['cancel',s,u,id]);return {event_id:id};}
  };
  const c=create(client,api,v=>state=v);
  return {c,api,client,calls,get state(){return state;},set rows(v){rows=v;}};
}
test('configuração local e chave pública somente; produção bloqueada',()=>{
  const mode='agenda-homologacao',key='sb_publishable_demo',url='https://abcdefghijklmnopqrst.supabase.co';
  assert.deepEqual(stagingConfig({mode,key,url},'http://localhost:8000'),{url,key});
  for(const bad of ['https://piqlrjzlepcpqootpyvq.supabase.co','https://evil.example','https://abcdefghijklmnopqrst.supabase.co/other','https://abcdefghijklmnopqrst.supabase.co?x=1'])
    assert.throws(()=>stagingConfig({mode,key,url:bad},'http://localhost:8000'));
  assert.throws(()=>stagingConfig({mode,key,url},'https://adpel.example'));
  assert.throws(()=>stagingConfig({mode,key:'sb_secret_demo',url},'http://localhost:8000'));
  assert.throws(()=>stagingConfig({mode,key:'e30.'+Buffer.from('{"role":"service_role"}').toString('base64url')+'.abc',url},'http://localhost:8000'));
  assert.equal(defaultRange(new Date('2026-12-22T01:00:00Z')).from,'2026-12-21');
});
test('visitante exige matriz ou unidade explícita e só usa RPC público',async()=>{
  const m=mock();
  await m.c.choose({churchSlug:'a'},'visitor',days);assert.equal(m.state.status,'error');assert.equal(m.calls.length,0);
  await m.c.choose({churchSlug:'a',congregationSlug:null},'visitor',days);
  assert.equal(m.state.status,'ready');assert.equal(m.state.events[0].title,'Público');assert.equal(m.state.manage,false);
  assert.deepEqual(m.calls.map(c=>c[0]),['publicEvents','publicAnnouncements']);
  assert.equal(await m.c.mutate('createEvent',null,{title:'Não'}),false);
});
test('conta vê apenas vínculos retornados; matriz/admin não é curinga',async()=>{
  const m=mock();
  await m.c.account(U);assert.equal(m.state.scopes.length,3);assert.equal(m.state.selected,null);
  await m.c.choose(keyOf(scope(row(A,G,false))),'admin',days);
  assert.equal(m.state.status,'error');assert.ok(!m.calls.some(c=>c[0]==='events'));
  await m.c.choose(keyOf(scope(row())),'admin',days);assert.equal(m.state.manage,true);
  assert.equal(m.calls.find(c=>c[0]==='events')[2].includeDrafts,true);
  assert.equal(await m.c.mutate('createEvent',null,{title:'Novo'}),true);
  await m.c.choose(keyOf(scope(row(B,null,false))),'member',days);
  assert.equal(m.state.events[0].church_id,B);assert.equal(m.state.manage,false);
  assert.equal(await m.c.mutate('createEvent',null,{title:'Não'}),false);
  assert.equal(await m.c.mutate('confirm',V),false);
  assert.equal(await m.c.mutate('confirm',E),true);
  assert.ok(m.calls.some(c=>c[0]==='confirm'&&c[1].churchId===B));
  assert.equal(await m.c.mutate('cancel',E),true);
  assert.ok(m.calls.some(c=>c[0]==='cancel'&&c[2]===U));
});
test('revogação é consultada antes da escrita e não gera fallback',async()=>{
  const m=mock();await m.c.account(U);await m.c.choose(keyOf(scope(row())),'admin',days);
  m.rows=[];assert.equal(await m.c.mutate('createEvent',null,{title:'Não'}),false);
  assert.equal(m.state.events.length,0);assert.equal(m.state.manage,false);assert.equal(m.state.status,'error');
  assert.ok(!m.calls.some(c=>c[0]==='create'));
});
test('troca de escopo/conta descarta respostas antigas e limpa imediatamente',async()=>{
  const m=mock();await m.c.account(U);
  const gate=deferred();let started=deferred();
  m.api.listEvents=async s=>{if(s.churchId===A){started.resolve();return gate.p;}return [record(s)];};
  const slow=m.c.choose(keyOf(scope(row())),'admin',days);await started.p;
  await m.c.choose(keyOf(scope(row(B,null,false))),'member',days);
  gate.resolve([record(scope(row()))]);await slow;assert.equal(m.state.events[0].church_id,B);
  m.c.clearSelection();assert.equal(m.state.events.length,0);assert.equal(m.state.selected,null);
  await m.c.choose(keyOf(scope(row(B,null,false))),'member',days);
  await m.c.account(V);assert.equal(m.state.events.length,0);assert.equal(m.state.selected,null);
  await m.c.account(null);assert.equal(m.state.scopes.length,0);
});
test('falha e resposta cruzada não mostram lista anterior ou vazia como sucesso',async()=>{
  const m=mock();await m.c.account(U);await m.c.choose(keyOf(scope(row())),'admin',days);
  m.api.listEvents=async()=>[record(scope(row(B)))];
  await m.c.refresh();assert.equal(m.state.status,'error');assert.equal(m.state.events.length,0);
  m.api.listEvents=async()=>{throw Error('network');};
  await m.c.refresh();assert.equal(m.state.status,'error');assert.equal(m.state.events.length,0);
});
test('mutações simultâneas bloqueadas; resultado incerto exige nova consulta',async()=>{
  const m=mock();await m.c.account(U);await m.c.choose(keyOf(scope(row())),'admin',days);
  const gate=deferred();m.api.createEvent=()=>gate.p;
  const save=m.c.mutate('createEvent',null,{title:'Novo'});
  assert.equal(await m.c.mutate('createEvent',null,{title:'Repetido'}),false);
  gate.resolve({id:E});assert.equal(await save,true);
  m.api.createEvent=async()=>{throw Error('timeout');};
  assert.equal(await m.c.mutate('createEvent',null,{title:'Incerto'}),false);
  assert.equal(m.state.status,'error');assert.equal(await m.c.mutate('createEvent',null,{title:'Repetido'}),false);
});