const test=require('node:test');
const assert=require('node:assert/strict');
const {create,modules}=require('../js/platform-onboarding-api.js');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const C=id(1),R=id(2),U=id(3),OTHER=id(4);
function mock(data,error=null){
  const calls=[];return {calls,api:create({async rpc(n,p){calls.push([n,p]);return {data,error};}})};
}
test('autorização central somente por RPC explícito',async()=>{
  const m=mock(true);assert.equal(await m.api.authorized(),true);assert.deepEqual(m.calls,[['is_platform_admin',{}]]);
  assert.equal(await mock({role:'master'}).api.authorized(),false);
});
test('catálogo exige igreja explícita e valida escopo e paginação',async()=>{
  const m=mock([{id:U,church_id:C,active:false}]);await m.api.listUnits(C,2);
  assert.deepEqual(m.calls,[['platform_onboarding_catalog',{p_kind:'units',p_church_id:C,p_page:2}]]);
  await assert.rejects(m.api.listUnits(null),/Identificador/);
  await assert.rejects(m.api.listUnits(OTHER),/escopo/);
  await assert.rejects(m.api.listAudit(C,-1),/Página/);
});
test('criação sempre exige UUID de operação fornecido pelo chamador',async()=>{
  const m=mock({church_id:C,state:'draft'});await m.api.createChurch(C,R,' Igreja teste ','igreja-teste');await m.api.createChurch(C,R,' Igreja teste ','igreja-teste');
  assert.deepEqual(m.calls[0],m.calls[1]);assert.deepEqual(m.calls[0],['platform_onboarding_command',{p_request_id:R,p_action:'create_church',p_church_id:C,p_payload:{name:'Igreja teste',slug:'igreja-teste'}}]);
  await assert.rejects(m.api.createChurch(C,null,'Teste','teste'),/Identificador/);
  await assert.rejects(mock({church_id:C,state:'legacy'}).api.createChurch(C,R,'Teste','teste'),/incompatível/);
});
test('configuração planejada é validada e não aceita módulos de autorização',async()=>{
  const m=mock({church_id:C,revision:1});await m.api.configureChurch(C,R,'Teste','#001122','#AABBCC',['agenda'],0);
  assert.deepEqual(m.calls[0][1].p_payload,{name:'Teste',primary_color:'#001122',secondary_color:'#aabbcc',desired_modules:['agenda'],expected_revision:0});
  assert.ok(!modules.includes('platform_admin'));
  assert.throws(()=>m.api.configureChurch(C,R,'Teste','#001122','#aabbcc',['platform_admin'],0),/Módulos/);
  assert.throws(()=>m.api.configureChurch(C,R,'Teste','#001122','#aabbcc',[],null),/Revisão/);
});
test('indicação não concede papel e resposta incompatível é erro',async()=>{
  const m=mock({church_id:C,user_id:U,state:'proposed'});await m.api.proposeAdmin(C,R,U);
  assert.deepEqual(m.calls[0][1].p_payload,{user_id:U});assert.equal(m.calls[0][1].p_action,'propose_admin');
  await assert.rejects(mock({church_id:C,user_id:U,state:'active'}).api.proposeAdmin(C,R,U),/incompatível/);
  await assert.rejects(mock(null,Error('RLS')).api.listChurches(),/RLS/);
});
