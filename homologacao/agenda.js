(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const pilot=window.ADPELAgendaPilot;
  let config;
  try{
    config=pilot.stagingConfig(window.ADPEL_AGENDA_HOMOLOGATION_CONFIG,location.origin);
    if(!window.supabase?.createClient)throw Error('SDK indisponível.');
  }catch(error){$('setup').textContent=error.message||'Homologação indisponível.';return;}
  const client=window.supabase.createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
  const api=window.ADPELChurchAgenda.create(client);
  let state,controller,authBusy=false,locked=false,editor=null,optionsKey='',previousUser;
  const text=(tag,value,className)=>{const n=document.createElement(tag);n.textContent=value??'';if(className)n.className=className;return n;};
  function action(label,handler){
    const b=text('button',label,'secondary');b.type='button';b.disabled=state.busy||authBusy||locked;b.addEventListener('click',handler);return b;
  }
  function formattedDate(day){return /^\d{4}-\d{2}-\d{2}$/.test(day||'')?day.split('-').reverse().join('/'):'';}
  function recordList(target,rows,event){
    target.replaceChildren();
    if(!rows.length){target.append(text('p',event?'Nenhum evento neste período.':'Nenhum aviso neste escopo.','muted'));return;}
    for(const r of rows){
      const item=document.createElement('article');item.className='item';
      if(event){item.append(text('div',[formattedDate(r.event_date),r.event_time?.slice(0,5)].filter(Boolean).join(' · '),'muted'));}
      else if(r.start_date||r.end_date)item.append(text('div',[formattedDate(r.start_date),formattedDate(r.end_date)].filter(Boolean).join(' a '),'muted'));
      item.append(text('h3',r.title),text('p',event?r.description:r.message));
      if(event&&r.location)item.append(text('p',r.location,'muted'));
      if(state.manage){
        item.append(text('p',[r.visibility==='public'?'Público':'Membros',r.is_published?'Publicado':'Rascunho',r.is_active?'Ativo':'Inativo'].join(' · '),'muted'));
        item.append(action('Editar',()=>openEditor(event,r)));
      }
      if(event&&state.view==='member'){
        const confirmed=state.confirmed.includes(r.id);
        if(confirmed || (r.end_date||r.event_date)>=pilot.saoPauloDay()){
          item.append(action(confirmed?'Cancelar presença':'Confirmar presença',()=>controller.mutate(confirmed?'cancel':'confirm',r.id)));
        }
      }
      target.append(item);
    }
  }
  function closeEditor(){if($('editor').open)$('editor').close();editor=null;$('editor-form').reset();}
  function syncControls(){
    const disabled=authBusy||locked||state.busy;
    for(const el of document.querySelectorAll('#scope-form input,#scope-form select,#scope-form button,#login input,#login button,#logout,#refresh-scopes'))el.disabled=disabled;
  }
  function render(next){
    state=next;
    if(previousUser!==state.user){
      previousUser=state.user;optionsKey='';$('scope-choice').value='';$('mode').value='member';
      $('church-slug').value='';$('public-unit').value='';$('unit-slug').value='';$('unit-label').hidden=true;
      closeEditor();
    }
    $('login').hidden=!!state.user;$('signed-in').hidden=!state.user;
    $('public-scope').hidden=!!state.user;$('member-scope').hidden=!state.user;
    const signature=JSON.stringify(state.scopes);
    if(signature!==optionsKey){
      optionsKey=signature;
      const old=$('scope-choice').value;
      const placeholder=text('option','Escolha um vínculo');placeholder.value='';
      $('scope-choice').replaceChildren(placeholder);
      for(const s of state.scopes){const option=text('option',s.label);option.value=pilot.keyOf(s);$('scope-choice').append(option);}
      $('scope-choice').value=state.scopes.some(s=>pilot.keyOf(s)===old)?old:'';
    }
    const chosen=state.scopes.find(s=>pilot.keyOf(s)===$('scope-choice').value);
    $('mode').querySelector('[value=admin]').disabled=!chosen?.canManage;
    if(!chosen?.canManage&&$('mode').value==='admin')$('mode').value='member';
    const active=state.status==='ready';
    if(!active||state.busy||!state.manage)closeEditor();
    $('context').textContent=state.selected?(state.selected.label||state.selected.churchSlug+' / '+(state.selected.congregationSlug===null?'Matriz':state.selected.congregationSlug)):'';
    $('status').textContent=state.message;
    $('results').hidden=!active;
    $('new-event').hidden=!state.manage||!active;$('new-announcement').hidden=!state.manage||!active;
    $('new-event').disabled=state.busy;$('new-announcement').disabled=state.busy;
    recordList($('events'),active?state.events:[],true);recordList($('announcements'),active?state.announcements:[],false);
    syncControls();
  }
  controller=pilot.create(client,api,render);
  $('from').value=state.range.from;$('through').value=state.range.through;
  $('setup').textContent='Use somente contas e dados sintéticos de homologação. Nenhuma conexão com a ADPEL em produção.';
  $('workspace').hidden=false;
  // SDK may hold its Auth lock during callbacks; run queries outside that callback.
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='INITIAL_SESSION'||event==='TOKEN_REFRESHED'){
      const id=session?.user?.id||null;
      setTimeout(()=>{if(!locked&&!authBusy)void controller.account(id);},0);
    }
  });
  $('login').addEventListener('submit',async e=>{
    e.preventDefault();if(authBusy||locked)return;
    authBusy=true;syncControls();$('auth-status').textContent='Entrando…';
    const email=$('email').value.trim(),password=$('password').value;
    $('password').value='';
    try{
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error||!data?.session?.user?.id)throw Error();
      $('email').value='';$('auth-status').textContent='';
      await controller.account(data.session.user.id);
    }catch{$('auth-status').textContent='Não foi possível entrar com a conta de teste.';}
    finally{authBusy=false;syncControls();}
  });
  $('logout').addEventListener('click',async()=>{
    if(authBusy||state.busy||locked)return;
    authBusy=true;syncControls();await controller.account(null,true);
    try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;$('auth-status').textContent='Sessão encerrada.';}
    catch{locked=true;$('auth-status').textContent='Sessão não confirmada. Recarregue a página antes de continuar.';}
    finally{authBusy=false;syncControls();}
  });
  $('refresh-scopes').addEventListener('click',()=>{if(!authBusy&&!state.busy&&state.user)void controller.account(state.user,true);});
  $('public-unit').addEventListener('change',()=>{$('unit-label').hidden=$('public-unit').value!=='unit';if($('unit-label').hidden)$('unit-slug').value='';});
  for(const id of ['scope-choice','mode','church-slug','public-unit','unit-slug','from','through']){
    $(id).addEventListener($(id).tagName==='INPUT'?'input':'change',()=>controller.clearSelection());
  }
  $('scope-form').addEventListener('submit',e=>{
    e.preventDefault();if(locked||authBusy||state.busy)return;
    const days={from:$('from').value,through:$('through').value};
    if(state.user)void controller.choose($('scope-choice').value,$('mode').value,days);
    else{
      const selection={churchSlug:$('church-slug').value.trim()};
      if($('public-unit').value==='root')selection.congregationSlug=null;
      else if($('public-unit').value==='unit')selection.congregationSlug=$('unit-slug').value.trim();
      void controller.choose(selection,'visitor',days);
    }
  });
  const value=id=>$(id).value;
  const optional=id=>value(id).trim()||null;
  function openEditor(event,r={}){
    if(!state.manage||state.busy||state.status!=='ready')return;
    editor={event,id:r.id||null};
    $('editor-form').reset();$('editor-error').textContent='';
    $('editor-title').textContent=(r.id?'Editar ':'Novo ')+(event?'evento':'aviso');
    $('event-fields').hidden=!event;$('announcement-fields').hidden=event;
    $('event-date').required=event;$('category').required=event;
    $('title').value=r.title||'';$('body').value=(event?r.description:r.message)||'';
    $('location').value=r.location||'';$('category').value=r.category||'evento';
    $('event-date').value=r.event_date||$('from').value;
    $('event-time').value=r.event_time?.slice(0,5)||'';$('end-date').value=r.end_date||'';$('end-time').value=r.end_time?.slice(0,5)||'';
    $('start-validity').value=r.start_date||'';$('end-validity').value=r.end_date||'';
    $('priority').value=r.priority||'normal';$('visibility').value=r.visibility||'members';
    $('active').checked=r.is_active!==false;$('published').checked=r.is_published===true;
    $('editor').showModal();$('title').focus();
  }
  $('new-event').addEventListener('click',()=>openEditor(true));
  $('new-announcement').addEventListener('click',()=>openEditor(false));
  $('close-editor').addEventListener('click',closeEditor);
  $('editor').addEventListener('cancel',()=>{editor=null;});
  $('editor-form').addEventListener('submit',e=>{
    e.preventDefault();if(!editor||!state.manage||state.busy||locked)return;
    const {event,id}=editor;
    const common={title:value('title').trim(),visibility:value('visibility'),is_active:$('active').checked,is_published:$('published').checked};
    const data=event?{...common,description:optional('body'),location:optional('location'),category:value('category').trim(),
      event_date:value('event-date'),event_time:optional('event-time'),end_date:optional('end-date'),end_time:optional('end-time')}:
      {...common,message:optional('body'),start_date:optional('start-validity'),end_date:optional('end-validity'),priority:value('priority')};
    if(!common.title||(event&&(!data.category||!data.event_date))||
      (event&&data.end_date&&data.end_date<data.event_date)||
      (event&&data.end_time&&data.event_time&&(!data.end_date||data.end_date===data.event_date)&&data.end_time<data.event_time)||
      (!event&&data.start_date&&data.end_date&&data.end_date<data.start_date)){
      $('editor-error').textContent='Confira o título, as datas e os horários.';return;
    }
    closeEditor();
    void controller.mutate((id?'update':'create')+(event?'Event':'Announcement'),id,data);
  });
})();