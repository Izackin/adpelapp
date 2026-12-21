const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../js/church-agenda-api.js');

const church='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const local='33333333-3333-4333-8333-333333333333';
const id='44444444-4444-4444-8444-444444444444';
const root={churchId:church,congregationId:null};
const unit={churchId:church,congregationId:local};
const days={from:'2026-12-21',through:'2027-01-20'};
function mock(data={id},error=null) {
  const calls=[];
  const chain={then(resolve){ return Promise.resolve({data,error}).then(resolve); }};
  for (const method of ['select','eq','is','lte','or','order','limit','insert','update','delete','single','maybeSingle','in']) {
    chain[method]=(...args)=>{calls.push([method,...args]); return chain;};
  }
  const client={from(table){calls.push(['from',table]);return chain;},rpc(name,params){calls.push(['rpc',name,params]);return chain;}};
  return {api:create(client),calls};
}
test('escopo explícito, matriz não é curinga e não há fallback',async()=>{
  const {api,calls}=mock([]);
  await assert.rejects(api.listEvents({churchId:church},days),/explicitamente/);
  await assert.rejects(api.listEvents({churchId:'not-uuid',congregationId:null},days),/inválido/);
  await assert.rejects(api.listEvents(root,{from:'2026-02-30',through:'2026-12-21'}),/Data inválida/);
  assert.equal(calls.length,0);
  await api.listEvents(root,days);
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='church_id'&&c[2]===church));
  assert.ok(calls.some(c=>c[0]==='is'&&c[1]==='congregation_id'&&c[2]===null));
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='is_published'&&c[2]===true));
  assert.ok(calls.some(c=>c[0]==='select'&&!c[1].includes('created_by')));
  calls.length=0;
  await api.listAnnouncements(unit,{asOf:'2026-12-21'});
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='congregation_id'&&c[2]===local));
});
test('visita pública exige slug e unidade explícitos',async()=>{
  const {api,calls}=mock([]);
  await assert.rejects(api.listPublicAnnouncements({churchSlug:'adpel'}),/explicitamente/);
  await assert.rejects(api.listPublicEvents({churchSlug:'adpel,b',congregationSlug:null},days),/Slug inválido/);
  assert.equal(calls.length,0);
  await api.listPublicEvents({churchSlug:'adpel',congregationSlug:null},days);
  assert.deepEqual(calls,[['rpc','list_public_church_events',{p_church_slug:'adpel',p_congregation_slug:null,p_from:days.from,p_through:days.through}]]);
  calls.length=0;
  await api.listPublicAnnouncements({churchSlug:'adpel',congregationSlug:'adpel-santo-andre'});
  assert.deepEqual(calls,[['rpc','list_public_church_announcements',{p_church_slug:'adpel',p_congregation_slug:'adpel-santo-andre'}]]);
});
test('CRUD ignora nenhuma permissão: campos imutáveis são rejeitados e escrita tem escopo',async()=>{
  const {api,calls}=mock();
  await assert.rejects(api.createEvent(root,{title:'Culto',church_id:other}),/não permitido/);
  await assert.rejects(api.updateAnnouncement(unit,id,{created_by:id}),/não permitido/);
  assert.equal(calls.length,0);
  await api.createEvent(unit,{title:'Culto',event_date:'2026-12-25'});
  assert.deepEqual(calls.find(c=>c[0]==='insert')[1],{title:'Culto',event_date:'2026-12-25',church_id:church,congregation_id:local});
  calls.length=0;
  await api.updateEvent(unit,id,{title:'Alterado'});
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='church_id'&&c[2]===church));
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='congregation_id'&&c[2]===local));
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='id'&&c[2]===id));
  calls.length=0;
  await api.deleteAnnouncement(root,id);
  assert.ok(calls.some(c=>c[0]==='is'&&c[1]==='congregation_id'&&c[2]===null));
});
test('ausência e falha de permissão não viram dados de outra igreja',async()=>{
  const {api,calls}=mock(null);
  await assert.rejects(api.updateEvent(unit,id,{title:'Não encontrado'}),/fora do escopo/);
  assert.equal(calls.filter(c=>c[0]==='from').length,1);
  const denied=mock(null,new Error('RLS denied'));
  await assert.rejects(denied.api.listEvents(unit,days),/RLS denied/);
  assert.equal(denied.calls.filter(c=>c[0]==='from').length,1);
});

test('presenças limitadas à conta, igreja e eventos carregados; insert não aceita user_id',async()=>{
  const {api,calls}=mock([{event_id:id}]);
  assert.deepEqual(await api.listOwnAttendances(unit,other,[]),[]);
  assert.equal(calls.length,0);
  await api.listOwnAttendances(unit,other,[id,id]);
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='church_id'&&c[2]===church));
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='user_id'&&c[2]===other));
  assert.deepEqual(calls.find(c=>c[0]==='in'),['in','event_id',[id]]);
  const write=mock({event_id:id});
  await write.api.confirmAttendance(unit,id);
  assert.deepEqual(write.calls.find(c=>c[0]==='insert')[1],{church_id:church,event_id:id});
  write.calls.length=0;
  await write.api.cancelAttendance(unit,other,id);
  assert.ok(write.calls.some(c=>c[0]==='eq'&&c[1]==='user_id'&&c[2]===other));
  assert.ok(write.calls.some(c=>c[0]==='eq'&&c[1]==='event_id'&&c[2]===id));
});