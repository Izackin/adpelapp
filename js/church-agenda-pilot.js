/* Controller for the isolated multi-church agenda pilot. No legacy fallback. */
(function(root,factory){
  if(typeof module==='object' && module.exports) module.exports=factory();
  else root.ADPELAgendaPilot=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SLUG=/^[a-z0-9-]{1,80}$/;
  const PROD='piqlrjzlepcpqootpyvq';
  function stagingConfig(config, origin) {
    // No query-string configuration, no production credentials, no persistent auth.
    const page=new URL(origin);
    if(!['localhost','127.0.0.1'].includes(page.hostname)||page.protocol!=='http:') throw Error('Disponível apenas no servidor local de homologação.');
    if(!config||config.mode!=='agenda-homologacao') throw Error('Configure o projeto de homologação local.');
    const url=new URL(config.url);
    const cloud=url.protocol==='https:' && /^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) && !url.port && !url.hostname.startsWith(PROD+'.');
    const local=url.protocol==='http:' && url.hostname==='127.0.0.1' && url.port==='54321';
    if((!cloud&&!local)||url.pathname!=='/'||url.search||url.hash||url.username||url.password) throw Error('URL de homologação não permitida.');
    const key=config.key;
    let publicKey=typeof key==='string' && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
    if(!publicKey && typeof key==='string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)){
      try { publicKey=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon'; } catch {}
    }
    if(!publicKey) throw Error('Use somente a chave pública/anon de homologação.');
    return {url:url.origin,key};
  }
  function keyOf(s){return s.churchId+'/'+(s.congregationId===null?'matriz':s.congregationId);}
  function scope(row){
    if(!row||!UUID.test(row.church_id||'')||!SLUG.test(row.church_slug||'')||
       !Object.hasOwn(row,'congregation_id')||!Object.hasOwn(row,'congregation_slug')||
       (row.congregation_id===null?row.congregation_slug!==null:(!UUID.test(row.congregation_id)||!SLUG.test(row.congregation_slug||'')))) throw Error('Escopo inválido retornado pelo servidor.');
    return Object.freeze({churchId:row.church_id,congregationId:row.congregation_id,
      churchSlug:row.church_slug,congregationSlug:row.congregation_slug,
      label:String(row.church_name||row.church_slug)+' / '+(row.congregation_id===null?'Matriz':String(row.congregation_name||row.congregation_slug)),
      canManage:row.congregation_id===null?row.can_manage_church===true:row.can_manage_congregation===true});
  }
  function saoPauloDay(now=new Date()){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
    const get=type=>parts.find(p=>p.type===type).value;
    return get('year')+'-'+get('month')+'-'+get('day');
  }
  function defaultRange(now=new Date()){
    const from=saoPauloDay(now);
    const end=new Date(from+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+30);
    return {from,through:end.toISOString().slice(0,10)};
  }
  function create(client,api,render){
    let generation=0,user=null,scopes=[],selected=null,view='member',range=defaultRange(),busy=false;
    let events=[],announcements=[],confirmed=new Set(),manage=false,status='',message='';
    function publish(){
      render({user,scopes:[...scopes],selected,view,range:{...range},busy,events:[...events],announcements:[...announcements],confirmed:[...confirmed],manage,status,message});
    }
    function reset(state='idle',msg=''){
      events=[];announcements=[];confirmed=new Set();manage=false;status=state;message=msg;publish();
    }
    function current(ticket){return ticket===generation;}
    async function rpc(name,args){
      const r=await client.rpc(name,args);
      if(!r||r.error||!Array.isArray(r.data))throw Error('Não foi possível verificar o escopo.');
      return r.data;
    }
    async function account(userId,force=false){
      if(userId!==null && !UUID.test(userId))throw Error('Conta inválida.');
      if(!force&&user===userId)return;
      const ticket=++generation;
      user=userId;scopes=[];selected=null;view=user?'member':'visitor';busy=false;
      reset(user?'loading':'idle',user?'Verificando vínculos…':'Escolha o escopo público para consultar.');
      if(!user)return;
      try{
        const rows=await rpc('get_my_church_scopes');
        if(!current(ticket))return;
        scopes=rows.map(scope);
        if(new Set(scopes.map(keyOf)).size!==scopes.length)throw Error('Escopos duplicados.');
        reset('idle',scopes.length?'Selecione uma igreja e unidade.':'Nenhum vínculo autorizado para esta conta.');
      }catch{if(current(ticket)){scopes=[];reset('error','Não foi possível verificar os vínculos. Tente atualizar a conta.');}}
    }
    async function resolve(ticket,s){
      const rows=await rpc('resolve_my_church_scope',{p_church_id:s.churchId,p_congregation_id:s.congregationId});
      if(!current(ticket))return null;
      if(rows.length!==1)throw Error('Escopo não autorizado ou revogado.');
      const resolved=scope(rows[0]);
      if(keyOf(resolved)!==keyOf(s))throw Error('Escopo retornado diverge da seleção.');
      return resolved;
    }
    async function load(ticket){
      const s=selected,mode=view,days={...range},who=user;
      if(!s)return;
      try{
        let results,permission=false;
        if(mode==='visitor'){
          results=await Promise.all([api.listPublicEvents(s,days),api.listPublicAnnouncements(s)]);
        }else{
          const resolved=await resolve(ticket,s);
          if(!resolved||!current(ticket))return;
          permission=resolved.canManage;
          if(mode==='admin'&&!permission)throw Error('Administração não autorizada neste escopo.');
          const drafts=mode==='admin';
          results=await Promise.all([api.listEvents(s,{...days,includeDrafts:drafts}),
            api.listAnnouncements(s,{asOf:saoPauloDay(),includeDrafts:drafts})]);
        }
        if(!current(ticket))return;
        if(!results.every(Array.isArray))throw Error('Resposta inválida.');
        if(mode!=='visitor'&&results.flat().some(r=>r.church_id!==s.churchId||r.congregation_id!==s.congregationId))throw Error('Resposta fora do escopo.');
        let own=[];
        if(mode==='member'){
          own=await api.listOwnAttendances(s,who,results[0].map(e=>e.id));
          if(!current(ticket))return;
          if(!Array.isArray(own))throw Error('Presenças indisponíveis.');
        }
        events=results[0];announcements=results[1];confirmed=new Set(own.map(r=>r.event_id));manage=mode==='admin'&&permission;
        status='ready';message='';publish();
      }catch{if(current(ticket))reset('error','Não foi possível carregar este escopo. Verifique os vínculos, as migrações e a conexão. Nenhum dado alternativo foi carregado.');}
    }
    async function choose(selection,mode,days=range){
      if(busy)return;
      const ticket=++generation;selected=null;view=mode;range={...days};reset('loading','Carregando agenda…');
      try{
        if(mode==='visitor'){
          if(user!==null)throw Error('Saia da conta para testar como visitante.');
          if(!selection||!SLUG.test(selection.churchSlug||'')||!Object.hasOwn(selection,'congregationSlug')||
            (selection.congregationSlug!==null&&!SLUG.test(selection.congregationSlug)))throw Error('Informe igreja e unidade.');
          selected=Object.freeze({churchSlug:selection.churchSlug,congregationSlug:selection.congregationSlug});
        }else{
          if(!user||!['member','admin'].includes(mode))throw Error('Conta necessária.');
          selected=scopes.find(s=>keyOf(s)===selection)||null;
          if(!selected)throw Error('Selecione um vínculo autorizado.');
        }
        publish();await load(ticket);
      }catch{if(current(ticket))reset('error','Seleção inválida. Escolha explicitamente igreja e unidade autorizadas.');}
    }
    function clearSelection(){if(busy)return;generation++;selected=null;reset('idle','Consulte o escopo selecionado.');}
    async function refresh(){if(!busy&&selected)return choose(view==='visitor'?selected:keyOf(selected),view,range);}
    async function mutate(kind,id,input){
      if(busy||status!=='ready'||!selected||!user||view==='visitor')return false;
      const s=selected,who=user,mode=view;
      const isAttendance=kind==='confirm'||kind==='cancel';
      const records=kind.endsWith('Announcement')?announcements:events;
      if(isAttendance?(mode!=='member'||!events.some(r=>r.id===id)):
        (mode!=='admin'||!manage||!['createEvent','updateEvent','createAnnouncement','updateAnnouncement'].includes(kind)||
         (kind.startsWith('update')&&!records.some(r=>r.id===id))))return false;
      const ticket=++generation;
      busy=true;message='Salvando…';publish();
      try{
        const resolved=await resolve(ticket,s);
        if(!resolved||!current(ticket))return false;
        if(!isAttendance&&!resolved.canManage)throw Error('Permissão revogada.');
        if(kind==='confirm')await api.confirmAttendance(s,id);
        else if(kind==='cancel')await api.cancelAttendance(s,who,id);
        else if(kind.startsWith('create'))await api[kind](s,input);
        else await api[kind](s,id,input);
        if(!current(ticket))return false;
        reset('loading','Atualizando a agenda…');
        await load(ticket);
        if(!current(ticket))return false;
        if(status==='ready')message='Alteração confirmada.';
        else message='Alteração confirmada, mas não foi possível recarregar. Atualize antes de editar.';
        return true;
      }catch{
        if(current(ticket))reset('error','Resultado não confirmado. Atualize a agenda antes de repetir; a gravação pode ter sido concluída.');
        return false;
      }finally{if(current(ticket)){busy=false;publish();}}
    }
    view='visitor';publish();
    return Object.freeze({account,choose,clearSelection,refresh,mutate});
  }
  return Object.freeze({stagingConfig,scope,keyOf,saoPauloDay,defaultRange,create});
});