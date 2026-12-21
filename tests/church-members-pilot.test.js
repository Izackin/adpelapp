const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../js/church-members-pilot.js');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),U=id(2),V=id(3),B=id(4),W=id(5),M=id(6),R=id(7),USER=id(8),OTHER=id(9);
const key=(a,u)=>a+'/'+u;
function fixture(local=false){
  let state,root=!local,allowed=true,history=[],calls=[],mode='ok',wrong=false;
  const row=(c,u)=>({church_id:c,church_slug:c===A?'a':'b',church_name:c===A?'Igreja A':'Igreja B',congregation_id:u,congregation_slug:u===null?null:'unidade-'+u.slice(-1),congregation_name:'Unidade '+u?.slice(-1),can_manage_church:c===A&&root,can_manage_congregation:c===A&&(root||u===U)&&allowed});
  const rows=()=>[row(A,null),row(A,U),row(A,V),row(B,null),row(B,W)];
  const member={id:M,church_id:A,congregation_id:U,status:'ativo'};
  const api={async listRoles(){return[];},async listMembers(s,p,f){calls.push(['list',s,p,f]);return s.congregationId===U?[{...member,church_id:wrong?B:A}]:[];},
    async createMember(s,input){calls.push(['create',s,input]);return{id:M};},async updateMember(s,id,input){calls.push(['update',s,id,input]);},
    async createRole(c,input){calls.push(['role',c,input]);},
    async transferMember(s,m,to,request){calls.push(['transfer',request]);if(mode!=='lost-empty')history=[{church_id:s.churchId,member_id:m,from_congregation_id:s.congregationId,to_congregation_id:to,request_id:request}];if(mode!=='ok')throw Error('network');return M;},
    async findTransfer(c,m,r){calls.push(['find',c,m,r]);return history.find(x=>x.request_id===r)||null;},
    async listTransfers(){return history;}};
  const ctl=create({async rpc(name,args){return {data:name==='get_my_church_scopes'?rows():rows().filter(x=>x.church_id===args.p_church_id&&x.congregation_id===args.p_congregation_id)};}},api,s=>state=s,()=>R);
  return {ctl,api,calls,state:()=>state,root:x=>root=x,allowed:x=>allowed=x,mode:x=>mode=x,wrong:x=>wrong=x};
}
test('escopos explícitos, filtros e revogação não permitem gravação',async()=>{
  const f=fixture(true),c=f.ctl;await c.account(USER);
  assert.equal(f.state().scopes.length,1);
  assert.equal(await c.choose(key(A,null)),false);
  assert.equal(await c.choose(key(B,W)),false);
  assert.equal(await c.choose(key(A,U),{name:'Ana',status:'ativo'},2),true);
  assert.equal(f.state().root,false);assert.equal(f.state().page,2);
  assert.equal(await c.mutate('createRole',null,{name:'Cargo'}),false);
  assert.equal(await c.mutate('updateMember',M,{member_number:'1'}),false);
  assert.equal(await c.showHistory(M),false);
  assert.equal(await c.mutate('updateMember',M,{full_name:'Ana'}),true);
  f.allowed(false);
  assert.equal(await c.mutate('updateMember',M,{full_name:'Outro'}),false);
  assert.equal(f.calls.filter(x=>x[0]==='update').length,1);
  assert.equal(f.state().members.length,0);
});
test('consulta fora do escopo falha fechada e troca de conta descarta resultado tardio',async()=>{
  const f=fixture(),c=f.ctl;await c.account(USER);
  f.wrong(true);assert.equal(await c.choose(key(A,U)),false);assert.deepEqual(f.state().members,[]);
  f.wrong(false);let unblock;
  f.api.listMembers=()=>new Promise(r=>unblock=r);
  const read=c.choose(key(A,U));while(!unblock)await Promise.resolve();
  await c.account(OTHER);unblock([{id:M,church_id:A,congregation_id:U,status:'ativo'}]);await read;
  assert.equal(f.state().user,OTHER);assert.equal(f.state().selected,null);assert.deepEqual(f.state().members,[]);
});
test('transferência confirmada por histórico não reenvia operação perdida',async()=>{
  const f=fixture(),c=f.ctl;await c.account(USER);await c.choose(key(A,U));
  assert.equal(f.state().root,true);assert.deepEqual(f.state().destinations.map(x=>x.congregationId),[V]);
  assert.equal(await c.transfer(M,W),false);f.mode('lost-committed');
  assert.equal(await c.transfer(M,V),false);assert.ok(f.state().pending);
  assert.equal(await c.transfer(M,V),false);assert.equal(await c.reconcile(),true);
  assert.equal(f.state().pending,null);assert.equal(f.calls.filter(x=>x[0]==='transfer').length,1);
  assert.equal(await c.showHistory(M),true);assert.equal(f.state().history.rows.length,1);
});
test('operação não localizada só é repetida explicitamente com o mesmo identificador',async()=>{
  const f=fixture(),c=f.ctl;await c.account(USER);await c.choose(key(A,U));f.mode('lost-empty');
  assert.equal(await c.transfer(M,V),false);assert.equal(await c.reconcile(true),false);
  assert.equal(await c.reconcile(),false);assert.equal(f.state().pending.canRetry,true);
  f.mode('ok');assert.equal(await c.reconcile(true),true);
  assert.deepEqual(f.calls.filter(x=>x[0]==='transfer'),[['transfer',R],['transfer',R]]);
  f.mode('lost-empty');await c.transfer(M,V);await c.account(OTHER);
  assert.equal(f.state().pending,null);assert.deepEqual(f.state().members,[]);
});
