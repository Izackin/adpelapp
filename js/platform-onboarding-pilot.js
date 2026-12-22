/* Local platform onboarding controller. Never grants access or activates a tenant. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./platform-onboarding-api.js'));
  else root.ADPELPlatformPilot=factory(root.ADPELPlatformOnboarding);
})(typeof window!=='undefined'?window:globalThis,function(onboarding){
  'use strict';
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const LEGACY='8ba1cae0-d8b2-4b5f-9502-9042437f3047';
  const kinds=['units','candidates','audit'];
  const methods={units:'listUnits',candidates:'listCandidates',audit:'listAudit'};
  const emptyDetails=()=>Object.fromEntries(kinds.map(k=>[k,{page:0,rows:[]}]));
  const validId=x=>typeof x==='string'&&uuid.test(x);
  const validPage=x=>Number.isInteger(x)&&x>=0&&x<=1000;
  const validName=x=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=120&&!/[\x00-\x1f\x7f]/.test(x);
  const validSlug=x=>typeof x==='string'&&x.length<=80&&/^[a-z0-9]+(-[a-z0-9]+)*$/.test(x);
  const validColor=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
  const validModules=x=>Array.isArray(x)&&new Set(x).size===x.length&&x.every(m=>onboarding.modules.includes(m));
  const validRevision=x=>Number.isInteger(x)&&x>=0&&x<=999999999;
  const canWrite=c=>c?.state==='draft'&&c.id!==LEGACY;
  const actions={createChurch:'Criar igreja',configureChurch:'Configurar igreja',createUnit:'Criar congregação',
    renameUnit:'Renomear congregação',proposeAdmin:'Indicar administrador',cancelAdmin:'Cancelar indicação'};
  // A read-only aid for preparation, not an activation criterion. Only use
  // validated server pages; a partial page cannot prove global absence.
  function preparation(state){
    if(!state?.authorized||state.status!=='ready'||state.busy||state.hasPending||!canWrite(state.selected))return null;
    const c=state.selected,configured=c.revision>0;
    function pageEvidence(kind,predicate,present,absent){
      const d=state.details[kind],found=d.rows.filter(predicate).length;
      if(found)return {status:'recorded',detail:present(found,d.page+1)};
      if(d.page===0&&d.rows.length<100)return {status:'missing',detail:absent};
      return {status:'review',detail:'Nenhum registro correspondente nesta página. Confira as demais páginas.'};
    }
    const steps=[
      {key:'identity',status:configured?'recorded':'missing',detail:configured?'Nome e cores salvos.':'Salve o nome e as cores da igreja.'},
      {key:'modules',status:configured&&c.desired_modules.length>0?'recorded':'missing',
        detail:configured?c.desired_modules.length+' de '+onboarding.modules.length+' módulos planejados.':'Ainda não há seleção de módulos.'},
      {key:'units',...pageEvidence('units',x=>x.active===false,(n,p)=>n+' inativa(s) na página '+p+'.','Nenhuma congregação inativa cadastrada.')},
      {key:'candidates',...pageEvidence('candidates',x=>x.state==='proposed',(n,p)=>n+' indicação(ões) pendente(s) na página '+p+'.','Nenhuma indicação pendente encontrada.')}
    ];
    return {steps,recorded:steps.filter(x=>x.status==='recorded').length};
  }
  function create(api,render,makeId=()=>globalThis.crypto.randomUUID()){
    let user=null,generation=0,authorized=false,busy=false,status='idle',message='',churches=[],page=0,selected=null,details=emptyDetails(),pending=null;
    const current=t=>generation===t;
    function publish(){
      render({user,authorized,busy,status,message,churches:structuredClone(churches),page,selected:structuredClone(selected),
        details:structuredClone(details),canWrite:canWrite(selected),pending:authorized&&pending?{requestId:pending.requestId,churchId:pending.churchId,churchName:pending.churchName,action:actions[pending.method]}:null,
        hasPending:!!pending});
    }
    function clearData(){churches=[];selected=null;details=emptyDetails();}
    function lock(t,msg){if(current(t)){authorized=false;clearData();status='denied';message=msg;publish();}}
    async function check(t){
      if(!current(t)||!user)return false;
      try{
        const allowed=await api.authorized();
        if(!current(t))return false;
        if(allowed!==true){lock(t,'Esta conta não possui autorização de administração da plataforma.');return false;}
        authorized=true;return true;
      }catch{lock(t,'Não foi possível confirmar a autorização. Atualize a sessão.');return false;}
    }
    function validChurches(rows){
      return Array.isArray(rows)&&rows.length<=100&&rows.every(c=>validId(c.id)&&validName(c.name)&&validSlug(c.slug)
        &&['draft','legacy'].includes(c.state)&&validRevision(c.revision)
        &&(c.revision===0?c.primary_color===null&&c.secondary_color===null&&c.desired_modules===null:
          validColor(c.primary_color)&&validColor(c.secondary_color)&&validModules(c.desired_modules)))
        &&new Set(rows.map(c=>c.id)).size===rows.length;
    }
    function validDetails(kind,rows,churchId){
      if(!Array.isArray(rows)||rows.length>100||rows.some(x=>!x||x.church_id!==churchId))return false;
      if(kind==='units')return rows.every(x=>validId(x.id)&&validName(x.name)&&validSlug(x.slug)&&typeof x.active==='boolean');
      if(kind==='candidates')return rows.every(x=>validId(x.user_id)&&['proposed','cancelled'].includes(x.state));
      return rows.every(x=>validId(x.request_id)&&validId(x.actor_id)&&['create_church','configure_church','create_unit','rename_unit','propose_admin','cancel_admin'].includes(x.action)&&typeof x.created_at==='string');
    }
    async function fetchDetails(t,churchId,pages){
      const entries=await Promise.all(kinds.map(async k=>{
        const rows=await api[methods[k]](churchId,pages[k]);
        if(!validDetails(k,rows,churchId))throw Error('Detalhes inválidos.');
        return [k,{page:pages[k],rows}];
      }));
      if(!current(t))return null;
      return Object.fromEntries(entries);
    }
    async function load(t,p,preferredId=null){
      try{
        if(!await check(t))return false;
        const rows=await api.listChurches(p);
        if(!current(t))return false;
        if(!validChurches(rows))throw Error('Catálogo inválido.');
        const c=rows.find(x=>x.id===preferredId)||null;
        const loaded=c?await fetchDetails(t,c.id,{units:0,candidates:0,audit:0}):emptyDetails();
        if(!current(t)||!await check(t)||!current(t))return false;
        churches=rows;page=p;selected=c;details=loaded;
        status='ready';message='';publish();return true;
      }catch{if(current(t)){if(!await check(t))return false;clearData();status='error';message='Não foi possível consultar o catálogo. Atualize para tentar novamente.';publish();}return false;}
    }
    async function account(id,force=false){
      if(id!==null&&!validId(id))id=null;
      if(id===user&&!force)return false;
      if(id!==user)pending=null;
      const t=++generation;user=id;authorized=false;busy=!!id;clearData();page=0;status=id?'loading':'idle';
      message=id?'Verificando autorização…':'Entre com a conta de teste.';publish();
      if(!id)return false;
      try{return await load(t,0);}
      finally{if(current(t)){busy=false;publish();}}
    }
    async function browse(p=page,preferredId=selected?.id||null){
      if(!user||busy||!validPage(p))return false;
      const t=++generation;busy=true;clearData();status='loading';message='Consultando igrejas…';publish();
      try{return await load(t,p,preferredId);}
      finally{if(current(t)){busy=false;publish();}}
    }
    async function choose(id){
      if(!user||!authorized||busy||status!=='ready')return false;
      const c=churches.find(x=>x.id===id);
      const t=++generation;selected=null;details=emptyDetails();message='';
      if(!c){publish();return false;}
      busy=true;message='Consultando organização…';publish();
      try{
        if(!await check(t))return false;
        const loaded=await fetchDetails(t,c.id,{units:0,candidates:0,audit:0});
        if(!current(t)||!await check(t)||!current(t))return false;
        selected=c;details=loaded;message='';publish();return true;
      }catch{if(current(t)&&await check(t)){selected=null;details=emptyDetails();message='Não foi possível consultar esta organização.';publish();}return false;}
      finally{if(current(t)){busy=false;publish();}}
    }
    async function detailPage(kind,p){
      if(!user||!authorized||busy||status!=='ready'||!selected||!kinds.includes(kind)||!validPage(p))return false;
      const t=++generation,c=selected;busy=true;details={...details,[kind]:{page:p,rows:[]}};message='Consultando…';publish();
      try{
        if(!await check(t))return false;
        const rows=await api[methods[kind]](c.id,p);
        if(!current(t)||!await check(t)||!current(t))return false;
        if(!validDetails(kind,rows,c.id))throw Error();
        details={...details,[kind]:{page:p,rows}};message='';publish();return true;
      }catch{if(current(t)&&await check(t)){selected=null;details=emptyDetails();message='Consulta não confirmada. Selecione novamente a igreja.';publish();}return false;}
      finally{if(current(t)){busy=false;publish();}}
    }
    function prepare(method,input){
      if(!input||typeof input!=='object')throw Error();
      const c=selected,churchId=method==='createChurch'?makeId():c?.id;
      if(!validId(churchId)||method!=='createChurch'&&!canWrite(c))throw Error();
      const requestId=makeId();if(!validId(requestId))throw Error();
      let args;
      switch(method){
        case 'createChurch':
          if(!validName(input.name)||!validSlug(input.slug))throw Error();
          args=[input.name.trim(),input.slug];break;
        case 'configureChurch':
          if(!validName(input.name)||!validColor(input.primary)||!validColor(input.secondary)||!validModules(input.modules)||!validRevision(input.revision)||input.revision!==c.revision)throw Error();
          args=[input.name.trim(),input.primary,input.secondary,[...input.modules],c.revision];break;
        case 'createUnit': {
          const unitId=makeId();if(!validId(unitId)||!validName(input.name)||!validSlug(input.slug))throw Error();
          args=[unitId,input.name.trim(),input.slug];break;
        }
        case 'renameUnit': {
          const u=details.units.rows.find(x=>x.id===input.unitId);
          if(!u||u.active!==false||!validName(input.name)||input.previous!==u.name)throw Error();
          args=[u.id,input.name.trim(),u.name];break;
        }
        case 'proposeAdmin':
          if(!validId(input.userId))throw Error();
          args=[input.userId.toLowerCase()];break;
        case 'cancelAdmin':
          if(!details.candidates.rows.some(x=>x.user_id===input.userId&&x.state==='proposed'))throw Error();
          args=[input.userId];break;
        default:throw Error();
      }
      return {method,requestId,churchId,churchName:method==='createChurch'?input.name.trim():c.name,args};
    }
    // Do not infer success from a network error. The server atomically records the
    // request and guarantees same-actor/same-payload replay, even after a lost response.
    async function execute(op){
      const t=++generation;busy=true;message='Verificando autorização…';publish();
      try{
        if(!await check(t)||!current(t))return false;
        pending=op;message='Enviando operação…';publish();
        const result=await api[op.method](op.churchId,op.requestId,...op.args);
        if(!current(t))return false;
        if(!result||result.church_id!==op.churchId)throw Error('Resultado inválido.');
        pending=null;
        clearData();status='loading';message='Atualizando catálogo…';publish();
        const loaded=await load(t,page,op.churchId);
        if(current(t)&&authorized){message=loaded?'Operação confirmada.':'Operação confirmada; atualize para consultar.';publish();}
        return true;
      }catch{
        if(current(t)){
          // Keep exact args in memory; a denied or failed auth check clears all
          // visible catalog data. A subsequent explicit retry uses the same UUID.
          if(await check(t)&&current(t)){clearData();status='error';message='Resultado não confirmado. Verifique a auditoria ou repita a mesma operação.';publish();}
        }
        return false;
      }finally{if(current(t)){busy=false;publish();}}
    }
    async function command(method,input){
      if(!user||!authorized||busy||pending||status!=='ready')return false;
      let op;try{op=prepare(method,input);}catch{message='Dados ou contexto inválidos. Confira o formulário e atualize a consulta.';publish();return false;}
      return execute(op);
    }
    async function retry(){
      if(!user||!authorized||busy||!pending)return false;
      return execute(pending);
    }
    function abandon(){
      if(!user||!authorized||busy||!pending)return false;
      pending=null;message='Operação descartada apenas nesta sessão; verifique o histórico antes de iniciar outra.';publish();return true;
    }
    function refresh(){return browse(page,selected?.id||pending?.churchId||null);}
    publish();
    return Object.freeze({account,browse,choose,detailPage,command,retry,abandon,refresh});
  }
  return Object.freeze({create,preparation});
});
