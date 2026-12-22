const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {create,master}=require('../admin/institutional-view.js');
const user='verified-account',row={id:'real-id',slug:'adpel-santo-andre',name:'Santo André',active:true};
function fixture(){
  const calls=[],states=[];let id=user,role='master',reply={data:row,error:null},wait=null,afterRead=null;
  const client={
    auth:{async getUser(){return {data:{user:id?{id,user_metadata:{role:'master'}}:null},error:null};}},
    from(table){
      calls.push(['from',table]);
      const chain={
        select(cols){calls.push(['select',table,cols]);return this;},
        eq(k,v){calls.push(['eq',table,k,v]);return this;},
        async single(){return {data:{role},error:null};},
        async maybeSingle(){if(wait)await wait;if(afterRead)afterRead();return reply;}
      };return chain;
    }
  };
  const controller=create(client,s=>states.push(s));
  return {client,controller,calls,states,last:()=>states.at(-1),setId:x=>id=x,setRole:x=>role=x,setReply:x=>reply=x,setWait:x=>wait=x,afterRead:x=>afterRead=x};
}
test('somente master confirmado consulta a unidade legada, com campos permitidos e slug fixo',async()=>{
  const f=fixture();assert.equal(await f.controller.refresh(),true);
  assert.deepEqual(f.last(),{status:'ready',unit:{name:'Santo André',active:true}});
  assert.deepEqual(f.calls.filter(c=>c[1]==='congregations'),[
    ['from','congregations'],['select','congregations','id,slug,name,active'],
    ['eq','congregations','slug','adpel-santo-andre'],['eq','congregations','active',true]
  ]);
  assert.equal(f.calls.filter(c=>c[0]==='from'&&c[1]==='profiles').length,2);
  assert.ok(!f.calls.some(c=>c[0]==='rpc'||c[1]==='platform_admins'));
});
test('não aceita conta comum, metadados, papel não literal nem sessão ausente',async()=>{
  for(const role of ['user','pastor',true,null]){
    const f=fixture();f.setRole(role);
    assert.equal(await f.controller.refresh(),false);assert.equal(f.last().status,'denied');
    assert.ok(!f.calls.some(c=>c[1]==='congregations'));
  }
  const f=fixture();f.setId(null);assert.equal(await master(f.client),null);assert.equal(await f.controller.refresh(),false);
  assert.deepEqual(f.last(),{status:'denied',unit:null});
});
test('revogação do papel ou mudança de conta durante a leitura não publica resultado',async()=>{
  for(const mutate of [f=>f.setRole('user'),f=>f.setId('new-account')]){
    const f=fixture();f.afterRead(()=>mutate(f));assert.equal(await f.controller.refresh(),false);assert.deepEqual(f.last(),{status:'denied',unit:null});
  }
});
test('resultado vazio confirmado é distinto de erro ou unidade cruzada',async()=>{
  const f=fixture();f.setReply({data:null,error:null});assert.equal(await f.controller.refresh(),true);assert.deepEqual(f.last(),{status:'ready',unit:null});
  for(const reply of [{data:null,error:{message:'offline'}},{data:{...row,slug:'outra-igreja'},error:null},{data:{...row,active:false},error:null},{data:{...row,name:''},error:null},{}]){
    f.setReply(reply);assert.equal(await f.controller.refresh(),false);assert.deepEqual(f.last(),{status:'error',unit:null});
  }
});
test('invalidação descarta resposta tardia, inclusive ao sair ou trocar a conta',async()=>{
  const f=fixture();let wake;f.setWait(new Promise(r=>wake=r));const p=f.controller.refresh();
  while(!f.calls.some(c=>c[1]==='congregations'))await new Promise(r=>setImmediate(r));
  f.controller.invalidate('denied');wake();await p;assert.deepEqual(f.last(),{status:'denied',unit:null});
});
test('entrada institucional é distinta da Administração da Plataforma e não tem fallback',()=>{
  const admin=fs.readFileSync('admin.html','utf8'),page=fs.readFileSync('institutional-admin.html','utf8');
  assert.match(admin,/id="admin-institutional-link"[^>]*institutional-admin\.html/);
  assert.match(admin,/id="admin-platform-link" hidden disabled/);
  assert.match(page,/id="institutional-content" hidden/);
  assert.match(page,/Validação do banco pendente/);
  assert.doesNotMatch(page,/config\.local\.js|platform_onboarding_command|bootstrap_first_platform_admin/);
});
