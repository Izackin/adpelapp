const {test}=require('node:test');
const assert=require('node:assert/strict');
const catalog=require('../js/church-content-api');
const church='11111111-1111-4111-8111-111111111111', unit='22222222-2222-4222-8222-222222222222';
const id='33333333-3333-4333-8333-333333333333';
function fixture(data,error=null){
  const calls=[];
  const q={select(...a){calls.push(['select',...a]);return q},eq(...a){calls.push(['eq',...a]);return q},is(...a){calls.push(['is',...a]);return q},order(...a){calls.push(['order',...a]);return q},range(...a){calls.push(['range',...a]);return Promise.resolve({data,error})}};
  return {api:catalog.create({from(t){calls.push(['from',t]);return q}}),calls};
}
const row=(churchId,unitId)=>({id,church_id:churchId,congregation_id:unitId,kind:'course',title:'Curso',summary:'',is_published:true});
test('public catalog selects only explicit platform scope, with bounded pagination',async()=>{
  const {api,calls}=fixture([row(null,null)]);
  assert.equal((await api.list({churchId:null,congregationId:null},'course',1)).length,1);
  assert.deepEqual(calls.filter(x=>x[0]==='is'),[['is','church_id',null],['is','congregation_id',null]]);
  assert.deepEqual(calls.at(-1),['range',24,47]);
});
test('church matrix and congregation are distinct; no implicit scope',async()=>{
  const {api,calls}=fixture([row(church,unit)]);
  await assert.rejects(api.list({churchId:church},'course'),/escopo/);
  await assert.rejects(api.list({churchId:null,congregationId:unit},'course'),/Escopo/);
  assert.equal(calls.length,0);
  await api.list({churchId:church,congregationId:unit},'course');
  assert.deepEqual(calls.filter(x=>x[0]==='eq'),[['eq','kind','course'],['eq','church_id',church],['eq','congregation_id',unit]]);
  await assert.rejects(api.list({churchId:church,congregationId:null},'course'),/fora do escopo/);
});
test('rejects duplicate and cross-tenant responses and propagates errors',async()=>{
  const scope={churchId:null,congregationId:null};
  await assert.rejects(fixture([row(church,null)]).api.list(scope,'course'),/fora do escopo/);
  await assert.rejects(fixture([row(null,null),row(null,null)]).api.list(scope,'course'),/fora do escopo/);
  await assert.rejects(fixture(null,Error('rede')).api.list(scope,'course'),/rede/);
  assert.deepEqual(await fixture([]).api.list(scope,'course'),[]);
});
