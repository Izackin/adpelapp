const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../js/church-members-api.js');
const A='11111111-1111-4111-8111-111111111111',U='22222222-2222-4222-8222-222222222222',V='33333333-3333-4333-8333-333333333333',M='44444444-4444-4444-8444-444444444444',R='55555555-5555-4555-8555-555555555555';
const s={churchId:A,congregationId:U};
function mock(data,error=null){
  const calls=[];
  const q={then(resolve){return Promise.resolve({data,error}).then(resolve);}};
  for(const k of ['select','eq','is','ilike','order','range','insert','update','single','maybeSingle'])q[k]=(...args)=>{calls.push([k,...args]);return q;};
  return {calls,api:create({from(t){calls.push(['from',t]);return q;},rpc(n,p){calls.push(['rpc',n,p]);return q;}})};
}
test('fichas exigem unidade explícita e não usam fallback ou seleção de autoria',async()=>{
  const m=mock([]);
  await assert.rejects(m.api.listMembers({churchId:A,congregationId:null}),/Identificador/);
  assert.equal(m.calls.length,0);
  await m.api.listMembers(s,2);
  assert.ok(m.calls.some(c=>c[0]==='eq'&&c[1]==='church_id'&&c[2]===A));
  assert.ok(m.calls.some(c=>c[0]==='eq'&&c[1]==='congregation_id'&&c[2]===U));
  assert.deepEqual(m.calls.find(c=>c[0]==='range'),['range',200,299]);
  assert.ok(!m.calls.find(c=>c[0]==='select')[1].includes('created_by'));
});
test('criação e edição não aceitam autoria, mudança de escopo ou identidade Auth',async()=>{
  const m=mock({id:M});
  await assert.rejects(m.api.createMember(s,{full_name:'Teste',user_id:M}),/não permitido/);
  await assert.rejects(m.api.updateMember(s,M,{congregation_id:V}),/não permitido/);
  await m.api.createMember(s,{full_name:'Teste',status:'pendente'});
  assert.deepEqual(m.calls.find(c=>c[0]==='insert')[1],{full_name:'Teste',status:'pendente',church_id:A,congregation_id:U});
  m.calls.length=0;await m.api.updateMember(s,M,{full_name:'Editado'});
  assert.ok(m.calls.some(c=>c[0]==='eq'&&c[1]==='id'&&c[2]===M));
  assert.ok(m.calls.some(c=>c[0]==='eq'&&c[1]==='congregation_id'&&c[2]===U));
});
test('transferência usa somente RPC auditado com origem, destino e request explícitos',async()=>{
  const m=mock(M);
  await assert.rejects(m.api.transferMember(s,M,U,R),/outra congregação/);
  await assert.rejects(m.api.transferMember(s,M,V,null),/Identificador/);
  assert.equal(m.calls.length,0);
  assert.equal(await m.api.transferMember(s,M,V,R),M);
  assert.deepEqual(m.calls,[['rpc','transfer_church_member',{p_church_id:A,p_member_id:M,p_from_congregation_id:U,p_to_congregation_id:V,p_request_id:R}]]);
});
test('erro ou registro fora do escopo é falha, não sucesso ou consulta legada',async()=>{
  const m=mock(null);
  await assert.rejects(m.api.updateMember(s,M,{status:'ativo'}),/fora do escopo/);
  const denied=mock(null,Error('RLS'));
  await assert.rejects(denied.api.listMembers(s),/RLS/);
  assert.equal(denied.calls.filter(c=>c[0]==='from').length,1);
});

test('filtros são cumulativos e consulta de recuperação exige os três identificadores',async()=>{
  const m=mock([]);
  await m.api.listMembers(s,1,{name:' Ana ',status:'ativo',roleId:null});
  for(const c of [['ilike','full_name','%Ana%'],['eq','status','ativo'],['is','ecclesiastical_role_id',null],['eq','congregation_id',U]])assert.ok(m.calls.some(x=>JSON.stringify(x)===JSON.stringify(c)));
  await assert.rejects(m.api.listMembers(s,0,{name:'A%'}),/Busca inválida/);
  await assert.rejects(m.api.listMembers(s,0,{status:'qualquer'}),/Situação inválida/);
  m.calls.length=0;
  await m.api.findTransfer(A,M,R);
  assert.deepEqual(m.calls.filter(c=>c[0]==='eq'),[['eq','church_id',A],['eq','member_id',M],['eq','request_id',R]]);
});