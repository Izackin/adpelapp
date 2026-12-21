/* Scoped member directory pilot. No legacy, cache, or implicit Auth access. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.ADPELChurchMembers=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const roleFields=['name','is_active'];
  const memberFields=['member_number','full_name','birth_date','phone','email','entry_date','ecclesiastical_role_id','status','baptized','baptism_date'];
  const roleCols=['id','church_id',...roleFields,'created_at','updated_at'].join(',');
  const memberCols=['id','church_id','congregation_id',...memberFields,'created_at','updated_at'].join(',');
  const transferCols='id,church_id,member_id,from_congregation_id,to_congregation_id,request_id,created_at';
  function uuid(v){if(typeof v!=='string'||!uuidPattern.test(v))throw Error('Identificador obrigatório e inválido.');return v;}
  function local(s){return {church:uuid(s?.churchId),unit:uuid(s?.congregationId)};}
  function allowed(input,fields){
    if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Dados inválidos.');
    const result={};
    for(const k of Object.keys(input)){
      if(!fields.includes(k))throw Error('Campo não permitido: '+k);
      result[k]=input[k];
    }
    if(!Object.keys(result).length)throw Error('Nenhum campo informado.');
    return result;
  }
  const statuses=['pendente','ativo','afastado','transferido','falecido','removido'];
  function filterMembers(q,filters={}){
    if(!filters||typeof filters!=='object'||Array.isArray(filters))throw Error('Filtros inválidos.');
    if(Object.keys(filters).some(k=>!['name','status','roleId'].includes(k)))throw Error('Filtro inválido.');
    const name=filters.name??'';
    if(typeof name!=='string'||name.length>160||/[%_*\\\u0000-\u001f]/.test(name))throw Error('Busca inválida.');
    if(name.trim())q=q.ilike('full_name','%'+name.trim()+'%');
    if(filters.status){
      if(!statuses.includes(filters.status))throw Error('Situação inválida.');
      q=q.eq('status',filters.status);
    }
    if(filters.roleId===null)q=q.is('ecclesiastical_role_id',null);
    else if(filters.roleId)q=q.eq('ecclesiastical_role_id',uuid(filters.roleId));
    return q;
  }
  function paginate(q,page=0){
    if(!Number.isInteger(page)||page<0||page>1000)throw Error('Página inválida.');
    return q.range(page*100,page*100+99);
  }
  async function checked(q,kind){
    const r=await q;
    if(!r||r.error)throw r?.error||Error('Resposta inválida.');
    if(kind==='list'&&!Array.isArray(r.data))throw Error('Lista inválida.');
    if(kind==='record'&&!r.data?.id)throw Error('Registro não encontrado ou fora do escopo.');
    return r.data;
  }
  function make(client){
    if(!client||typeof client.from!=='function'||typeof client.rpc!=='function')throw Error('Cliente Supabase indisponível.');
    const roles='church_member_roles',members='church_member_records',history='church_member_transfers';
    const filter=(q,s)=>q.eq('church_id',s.church).eq('congregation_id',s.unit);
    return Object.freeze({
      listRoles:async(churchId,page)=>checked(paginate(client.from(roles).select(roleCols).eq('church_id',uuid(churchId)).order('name').order('id'),page),'list'),
      createRole:async(churchId,input)=>checked(client.from(roles).insert({...allowed(input,roleFields),church_id:uuid(churchId)}).select('id').single(),'record'),
      updateRole:async(churchId,id,input)=>checked(client.from(roles).update(allowed(input,roleFields)).eq('church_id',uuid(churchId)).eq('id',uuid(id)).select('id').maybeSingle(),'record'),
      listMembers:async(scope,page,filters={})=>{
        const s=local(scope);
        return checked(paginate(filterMembers(filter(client.from(members).select(memberCols),s),filters).order('full_name').order('id'),page),'list');
      },
      createMember:async(scope,input)=>{
        const s=local(scope);
        return checked(client.from(members).insert({...allowed(input,memberFields),church_id:s.church,congregation_id:s.unit}).select('id').single(),'record');
      },
      updateMember:async(scope,id,input)=>{
        const s=local(scope);
        return checked(filter(client.from(members).update(allowed(input,memberFields)),s).eq('id',uuid(id)).select('id').maybeSingle(),'record');
      },
      listTransfers:async(churchId,memberId,page)=>checked(paginate(client.from(history).select(transferCols).eq('church_id',uuid(churchId)).eq('member_id',uuid(memberId)).order('created_at',{ascending:false}).order('id'),page),'list'),
      findTransfer:async(churchId,memberId,requestId)=>checked(client.from(history).select(transferCols)
        .eq('church_id',uuid(churchId)).eq('member_id',uuid(memberId)).eq('request_id',uuid(requestId)).maybeSingle()),
      transferMember:async(scope,id,toCongregationId,requestId)=>{
        const s=local(scope),to=uuid(toCongregationId);
        if(to.toLowerCase()===s.unit.toLowerCase())throw Error('Escolha outra congregação da mesma igreja.');
        const result=await checked(client.rpc('transfer_church_member',{p_church_id:s.church,p_member_id:uuid(id),p_from_congregation_id:s.unit,p_to_congregation_id:to,p_request_id:uuid(requestId)}));
        return uuid(result);
      }
    });
  }
  return Object.freeze({create:make});
});
