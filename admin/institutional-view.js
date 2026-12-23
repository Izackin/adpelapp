/* Read-only legacy institutional view. Does not authorize or emulate the platform. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./platform-access.js'));
  else{
    const module=factory(root.ADPELPlatformAccess);root.ADPELInstitutionalView=module;
    if(document.getElementById('institutional-gate'))module.mount(root.supabaseClient,document,root);
  }
})(typeof window!=='undefined'?window:globalThis,function(access){
  'use strict';
  // The current installation's known slug is immutable; do not list all active
  // congregations because after rollout that catalog can include other churches.
  const LEGACY_SLUG='adpel-santo-andre';
  async function master(client,expected=null){
    try{
      const id=await access.verifiedUser(client);
      if(!id||(expected!==null&&id!==expected))return null;
      const r=await client.from('profiles').select('role').eq('id',id).single();
      if(r?.error||r?.data?.role!=='master')return null;
      return await access.verifiedUser(client)===id?id:null;
    }catch{return null;}
  }
  function parseUnit(r){
    if(!r||r.error||!Object.hasOwn(r,'data'))throw Error('Consulta não confirmada');
    if(r.data===null)return null; // maybeSingle, no matching active legacy row
    const u=r.data;
    if(!u||u.slug!==LEGACY_SLUG||u.active!==true||typeof u.name!=='string'||!u.name.trim()||!u.id||typeof u.id!=='string')throw Error('Resposta inválida');
    return {name:u.name,active:true};
  }
  function create(client,render){
    let generation=0;
    function show(status,unit=null){render({status,unit});}
    function invalidate(status='loading'){generation++;show(status);}
    async function refresh(){
      const t=++generation;show('loading');
      const id=await master(client);
      if(t!==generation)return false;
      if(!id){show('denied');return false;}
      let unit,failed=false;
      try{
        const r=await client.from('congregations').select('id,slug,name,active').eq('slug',LEGACY_SLUG).eq('active',true).maybeSingle();
        unit=parseUnit(r);
      }catch{failed=true;}
      if(t!==generation)return false;
      const confirmed=await master(client,id);
      if(t!==generation)return false;
      if(!confirmed){show('denied');return false;}
      if(failed){show('error');return false;}
      show('ready',unit);return true;
    }
    return Object.freeze({refresh,invalidate});
  }
  function mount(client,doc,host){
    const $=id=>doc.getElementById(id),gate=$('institutional-gate'),content=$('institutional-content'),
      retry=$('gate-retry'),refreshButton=$('institutional-refresh'),units=$('institutional-units');
    const element=(tag,text,cls)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
    function render(state){
      const ready=state.status==='ready',loading=state.status==='loading';
      // Replace the data nodes even when hiding the panel; a session change
      // must not leave an old result in the DOM.
      units.replaceChildren();content.hidden=!ready;gate.hidden=ready;retry.hidden=loading;retry.disabled=loading;refreshButton.disabled=loading;
      $('gate-message').textContent=state.status==='denied'?'Não foi possível confirmar uma conta master autorizada. Entre no aplicativo com uma conta autorizada.':
        state.status==='error'?'O cadastro não pôde ser consultado. Tente novamente; nenhum dado foi presumido.':'Verificando autorização e cadastro atual…';
      $('tree-connector').hidden=!state.unit;
      if(!ready)return;
      if(!state.unit){units.append(element('p','Nenhuma unidade de referência ativa foi encontrada no cadastro atual.','unit-empty'));return;}
      const card=element('article',undefined,'unit-card'),icon=element('span',undefined,'unit-icon'),glyph=element('i',undefined,'fa-solid fa-church');
      glyph.setAttribute('aria-hidden','true');icon.append(glyph);
      const copy=element('div',undefined,'unit-copy');
      copy.append(element('p','Congregação de referência'),element('h3',state.unit.name),element('p','Cadastro atual da ADPEL'));
      const badge=element('span','Ativa no cadastro','chip live');
      card.append(icon,copy,badge);units.append(card,element('p','1 unidade de referência consultada','unit-count'));
    }
    const controller=create(client,render);
    let eventEpoch=0;
    const check=()=>{eventEpoch++;void controller.refresh();};
    retry.addEventListener('click',check);refreshButton.addEventListener('click',check);
    if(!client||!access){controller.invalidate('error');return;}
    client.auth.onAuthStateChange((_event,session)=>{
      const t=++eventEpoch;controller.invalidate(session?.user?.id?'loading':'denied');
      // Supabase calls must run outside the synchronous Auth event callback.
      if(session?.user?.id)host.setTimeout(()=>{if(t===eventEpoch)void controller.refresh();},0);
    });
    host.addEventListener('focus',check);
    host.addEventListener('pagehide',()=>{eventEpoch++;controller.invalidate();});
    host.addEventListener('pageshow',e=>{if(e.persisted)check();});
    check();
  }
  return Object.freeze({create,mount,master});
});
