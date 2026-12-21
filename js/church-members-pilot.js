/* Member directory pilot; scope and rights originate exclusively in server RPCs. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./church-agenda-pilot.js'));
  else root.ADPELMemberPilot=factory(root.ADPELAgendaPilot);
})(typeof window!=='undefined'?window:globalThis,function(context){
  'use strict';
  const {scope,keyOf}=context;
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const emptyFilters=()=>({name:'',status:'',roleId:''});
  function create(client,api,render,makeRequest=()=>globalThis.crypto.randomUUID()){
    let generation=0,user=null,scopes=[],selected=null,busy=false,status='idle',message='';
    let members=[],roles=[],root=false,filters=emptyFilters(),page=0,pending=null,history=null,historyGeneration=0;
    const unitScopes=()=>scopes.filter(s=>s.congregationId!==null&&s.canManage);
    const destinations=()=>selected&&root?unitScopes().filter(s=>s.churchId===selected.churchId&&s.congregationId!==selected.congregationId):[];
    const current=t=>t===generation;
    function publish(){
      render({user,scopes:unitScopes(),selected,busy,status,message,members:[...members],roles:[...roles],
        root,filters:{...filters},page,hasNext:members.length===100&&page<1000,destinations:destinations(),
        pending:pending?{atOrigin:selected&&keyOf(selected)===keyOf(pending.scope),canRetry:pending.canRetry}:null,
        history:history?{...history,rows:[...history.rows]}:null});
    }
    function clear(next='idle',msg=''){
      members=[];roles=[];root=false;historyGeneration++;history=null;status=next;message=msg;publish();
    }
    async function rpc(name,args){
      const r=await client.rpc(name,args);
      if(!r||r.error||!Array.isArray(r.data))throw Error('Escopo não confirmado.');
      return r.data;
    }
    async function account(id,force=false){
      if(id!==null&&!UUID.test(id))throw Error('Conta inválida.');
      if(!force&&id===user)return;
      if(id!==user)pending=null;
      const t=++generation;user=id;scopes=[];selected=null;busy=false;page=0;filters=emptyFilters();
      clear(id?'loading':'idle',id?'Verificando vínculos…':'Entre com uma conta de teste.');
      if(!id)return;
      try{
        const rows=await rpc('get_my_church_scopes');
        if(!current(t))return;
        scopes=rows.map(scope);
        if(new Set(scopes.map(keyOf)).size!==scopes.length)throw Error();
        clear('idle',unitScopes().length?'Selecione sua congregação.':'Nenhuma congregação administrativa autorizada.');
      }catch{if(current(t)){scopes=[];clear('error','Não foi possível verificar os vínculos. Atualize a conta.');}}
    }
    async function resolve(s,t){
      const rows=await rpc('resolve_my_church_scope',{p_church_id:s.churchId,p_congregation_id:s.congregationId});
      if(!current(t))return null;
      if(rows.length!==1||keyOf(scope(rows[0]))!==keyOf(s))throw Error('Escopo indisponível.');
      return scope(rows[0]);
    }
    async function rights(s,t){
      const [unit,matrix]=await Promise.all([resolve(s,t),resolve({churchId:s.churchId,congregationId:null},t)]);
      if(!current(t))return null;
      if(!unit?.canManage||s.congregationId===null)throw Error('Acesso revogado.');
      return {root:matrix?.canManage===true};
    }
    async function catalog(s,t){
      // A complete bounded catalog is needed to preserve historical inactive titles.
      const all=[];
      for(let i=0;i<=10;i++){
        const rs=await api.listRoles(s.churchId,i);
        if(!current(t))return null;
        if(!Array.isArray(rs)||rs.length>100||rs.some(r=>r.church_id!==s.churchId||!UUID.test(r.id)))throw Error();
        if(i===10&&rs.length)throw Error('Catálogo excede o limite de homologação.');
        all.push(...rs);
        if(rs.length<100){if(new Set(all.map(r=>r.id)).size!==all.length)throw Error();return all;}
      }
      throw Error('Catálogo excede o limite de homologação.');
    }
    async function read(t,s,opts,p){
      try{
        const access=await rights(s,t);
        if(!access||!current(t))return false;
        const [list,cat]=await Promise.all([api.listMembers(s,p,opts),catalog(s,t)]);
        if(!current(t))return false;
        if(!Array.isArray(list)||list.length>100||!cat||list.some(r=>r.church_id!==s.churchId||r.congregation_id!==s.congregationId||!UUID.test(r.id))
          ||new Set(list.map(r=>r.id)).size!==list.length)throw Error();
        // No stale catalog or out-of-scope data is used to infer permission.
        members=list;roles=cat;root=access.root;status='ready';message='';publish();return true;
      }catch{if(current(t))clear('error','Não foi possível consultar este escopo. Verifique vínculos, filtros e conexão.');return false;}
    }
    async function choose(key,opts=emptyFilters(),p=0){
      if(busy)return false;
      const t=++generation;
      selected=unitScopes().find(s=>keyOf(s)===key)||null;
      filters={...opts};page=p;
      clear(selected?'loading':'idle',selected?'Consultando fichas…':'Selecione uma congregação autorizada.');
      if(!selected)return false;
      return read(t,selected,filters,page);
    }
    function clearSelection(){
      if(busy)return;
      generation++;selected=null;filters=emptyFilters();page=0;clear('idle','Selecione uma congregação autorizada.');
    }
    async function refresh(){
      if(!selected||busy)return false;
      return choose(keyOf(selected),filters,page);
    }
    function canOperate(){return !!user&&!!selected&&status==='ready'&&!busy;}
    async function mutate(kind,id,input){
      if(!canOperate()||!['createRole','updateRole','createMember','updateMember'].includes(kind))return false;
      const s=selected,isRole=kind.endsWith('Role'),isUpdate=kind.startsWith('update');
      if(isRole&&!root)return false;
      if(isUpdate&&!(isRole?roles:members).some(r=>r.id===id))return false;
      if(!isRole&&!root&&Object.hasOwn(input||{},'member_number'))return false;
      const t=++generation;busy=true;historyGeneration++;history=null;message='Salvando…';publish();
      try{
        const access=await rights(s,t);if(!access||!current(t))return false;
        if((isRole||Object.hasOwn(input||{},'member_number'))&&!access.root)throw Error('Não autorizado.');
        if(isRole){
          if(isUpdate)await api.updateRole(s.churchId,id,input);else await api.createRole(s.churchId,input);
        }else{
          if(isUpdate)await api.updateMember(s,id,input);else await api.createMember(s,input);
        }
        if(!current(t))return false;
        clear('loading','Atualizando fichas…');
        const loaded=await read(t,s,filters,page);
        if(current(t))message=loaded?'Alteração confirmada.':'Alteração confirmada; atualize para consultar.';
        return true;
      }catch{if(current(t))clear('error','Resultado não confirmado. Consulte novamente antes de repetir a gravação.');return false;}
      finally{if(current(t)){busy=false;publish();}}
    }
    async function transferAccess(op,t){
      const access=await rights(op.scope,t);if(!access||!current(t))return false;
      if(!access.root)throw Error();
      const dest=await resolve({churchId:op.scope.churchId,congregationId:op.to},t);
      if(!current(t))return false;
      if(!dest?.canManage||op.to===op.scope.congregationId)throw Error();
      return true;
    }
    async function finishTransfer(t,op){
      if(!current(t))return false;
      pending=null;clear('loading','Atualizando fichas…');
      const loaded=await read(t,op.scope,filters,page);
      if(current(t))message=loaded?'Transferência confirmada.':'Transferência confirmada; atualize para consultar.';
      return true;
    }
    async function transfer(id,to){
      if(!canOperate()||!root||pending||!destinations().some(x=>x.congregationId===to)
        ||!members.some(r=>r.id===id&&['ativo','afastado'].includes(r.status)))return false;
      const s=selected,t=++generation;busy=true;historyGeneration++;history=null;message='Verificando transferência…';publish();
      const op={scope:s,memberId:id,to,requestId:null,canRetry:false};
      try{
        op.requestId=makeRequest();
        if(!UUID.test(op.requestId)||!await transferAccess(op,t)||!current(t))return false;
        // Set before sending. An ambiguous result preserves this same request UUID.
        pending=op;publish();
        await api.transferMember(s,id,to,op.requestId);
        return await finishTransfer(t,op);
      }catch{
        if(current(t))clear('error',pending?'Resultado da transferência incerto. Verifique o histórico antes de repetir.':'Transferência não autorizada ou indisponível.');
        return false;
      }finally{if(current(t)){busy=false;publish();}}
    }
    async function reconcile(retry=false){
      if(busy||!user||!selected||!pending||keyOf(selected)!==keyOf(pending.scope)||retry&&!pending.canRetry)return false;
      const op=pending,t=++generation;busy=true;op.canRetry=false;historyGeneration++;history=null;message='Verificando a operação…';publish();
      try{
        if(!await transferAccess(op,t)||!current(t))return false;
        const prior=await api.findTransfer(op.scope.churchId,op.memberId,op.requestId);
        if(!current(t))return false;
        if(prior){
          if(prior.church_id!==op.scope.churchId||prior.member_id!==op.memberId||prior.from_congregation_id!==op.scope.congregationId
            ||prior.to_congregation_id!==op.to||prior.request_id!==op.requestId)throw Error('Histórico divergente.');
          return await finishTransfer(t,op);
        }
        if(!retry){
          op.canRetry=true;clear('error','Transferência ainda não localizada. Se necessário, repita com o mesmo identificador.');
          return false;
        }
        await api.transferMember(op.scope,op.memberId,op.to,op.requestId);
        return await finishTransfer(t,op);
      }catch{if(current(t))clear('error','Não foi possível confirmar a transferência. Não inicie outra; verifique os vínculos e consulte novamente.');return false;}
      finally{if(current(t)){busy=false;publish();}}
    }
    async function showHistory(id,p=0){
      if(!canOperate()||!root||!members.some(r=>r.id===id))return false;
      const s=selected,t=generation,h=++historyGeneration;
      history={memberId:id,page:p,status:'loading',rows:[]};publish();
      try{
        const access=await rights(s,t);
        if(!current(t)||h!==historyGeneration)return false;
        if(!access?.root)throw Error();
        const rows=await api.listTransfers(s.churchId,id,p);
        if(!current(t)||h!==historyGeneration)return false;
        if(!Array.isArray(rows)||rows.length>100||rows.some(r=>r.church_id!==s.churchId||r.member_id!==id))throw Error();
        history={memberId:id,page:p,status:'ready',rows};publish();return true;
      }catch{
        if(current(t)&&h===historyGeneration)clear('error','Histórico não confirmado. Consulte novamente o escopo.');
        return false;
      }
    }
    function closeHistory(){historyGeneration++;history=null;publish();}
    publish();
    return Object.freeze({account,choose,clearSelection,refresh,mutate,transfer,reconcile,showHistory,closeHistory});
  }
  return Object.freeze({create});
});
