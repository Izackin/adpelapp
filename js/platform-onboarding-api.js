/* Onboarding pilot only. No legacy fallback or operational permission grants. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.ADPELPlatformOnboarding=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const slug=/^[a-z0-9]+(-[a-z0-9]+)*$/;
  const color=/^#[0-9a-f]{6}$/i;
  const modules=Object.freeze(['bible','hymnal','library','courses','certificates','agenda','offerings','members','notifications']);
  function uuid(v){if(typeof v!=='string'||!UUID.test(v))throw Error('Identificador inválido.');return v;}
  function name(v){if(typeof v!=='string'||!v.trim()||v.trim().length>120||/[\u0000-\u001f\u007f]/.test(v))throw Error('Nome inválido.');return v.trim();}
  function slugValue(v){if(typeof v!=='string'||v.length>80||!slug.test(v))throw Error('Identificador de URL inválido.');return v;}
  function colorValue(v){if(typeof v!=='string'||!color.test(v))throw Error('Cor inválida.');return v.toLowerCase();}
  function moduleList(v){if(!Array.isArray(v)||new Set(v).size!==v.length||v.some(x=>!modules.includes(x)))throw Error('Módulos inválidos.');return [...v];}
  function revision(v){if(!Number.isInteger(v)||v<0||v>999999999)throw Error('Revisão inválida.');return v;}
  function make(client){
    if(!client||typeof client.rpc!=='function')throw Error('Cliente indisponível.');
    async function call(fn,args){
      const r=await client.rpc(fn,args);
      if(!r||r.error)throw r?.error||Error('Resposta indisponível.');
      return r.data;
    }
    async function catalog(kind,churchId,page=0){
      if(!Number.isInteger(page)||page<0||page>1000)throw Error('Página inválida.');
      const id=kind==='churches'?null:uuid(churchId);
      const rows=await call('platform_onboarding_catalog',{p_kind:kind,p_church_id:id,p_page:page});
      const key=kind==='churches'||kind==='units'?'id':kind==='candidates'?'user_id':'request_id';
      if(!Array.isArray(rows)||rows.length>100||rows.some(r=>!r||!UUID.test(r[key]||'')||(id!==null&&r.church_id!==id))
        ||new Set(rows.map(r=>r[key])).size!==rows.length)throw Error('Catálogo inválido ou fora do escopo.');
      return rows;
    }
    async function command(action,churchId,requestId,payload){
      const id=uuid(churchId),request=uuid(requestId);
      const result=await call('platform_onboarding_command',{p_request_id:request,p_action:action,p_church_id:id,p_payload:payload});
      if(!result||result.church_id!==id)throw Error('Resultado fora do escopo.');
      if(action==='create_church'&&result.state!=='draft'
        ||action==='configure_church'&&result.revision!==payload.expected_revision+1
        ||['create_unit','rename_unit'].includes(action)&&(result.active!==false||result.unit_id!==payload.unit_id)
        ||['propose_admin','cancel_admin'].includes(action)&&(result.user_id!==payload.user_id||result.state!==(action==='propose_admin'?'proposed':'cancelled')))
        throw Error('Resultado incompatível; consulte a auditoria.');
      return result;
    }
    return Object.freeze({
      authorized:async()=>await call('is_platform_admin',{})===true,
      listChurches:page=>catalog('churches',null,page),
      listUnits:(churchId,page)=>catalog('units',churchId,page),
      listCandidates:(churchId,page)=>catalog('candidates',churchId,page),
      listAudit:(churchId,page)=>catalog('audit',churchId,page),
      createChurch:(churchId,requestId,n,s)=>command('create_church',churchId,requestId,{name:name(n),slug:slugValue(s)}),
      configureChurch:(churchId,requestId,n,primary,secondary,desired,expected)=>command('configure_church',churchId,requestId,
        {name:name(n),primary_color:colorValue(primary),secondary_color:colorValue(secondary),desired_modules:moduleList(desired),expected_revision:revision(expected)}),
      createUnit:(churchId,requestId,unitId,n,s)=>command('create_unit',churchId,requestId,{unit_id:uuid(unitId),name:name(n),slug:slugValue(s)}),
      renameUnit:(churchId,requestId,unitId,n,previous)=>command('rename_unit',churchId,requestId,{unit_id:uuid(unitId),name:name(n),expected_name:name(previous)}),
      proposeAdmin:(churchId,requestId,userId)=>command('propose_admin',churchId,requestId,{user_id:uuid(userId)}),
      cancelAdmin:(churchId,requestId,userId)=>command('cancel_admin',churchId,requestId,{user_id:uuid(userId)})
    });
  }
  return Object.freeze({create:make,modules});
});
