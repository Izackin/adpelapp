(function(){
  'use strict';
  const $=id=>document.getElementById(id), context=window.ADPELAgendaPilot;
  let config,client;
  try{
    config=context.stagingConfig(window.ADPEL_AGENDA_HOMOLOGATION_CONFIG,location.origin);
    if(!window.supabase?.createClient)throw Error('SDK indisponível.');
    client=window.supabase.createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
  }catch(error){$('setup').textContent=error.message||'Homologação indisponível.';return;}
  const api=window.ADPELChurchMembers.create(client);
  const labels={pendente:'Pendente',ativo:'Ativo',afastado:'Afastado',transferido:'Transferido',falecido:'Falecido',removido:'Removido'};
  let state,controller,authBusy=false,locked=false,scopeSignature='',roleSignature='',previousUser,editor=null;
  const text=(tag,value,className)=>{const n=document.createElement(tag);n.textContent=value??'';if(className)n.className=className;return n;};
  const option=(value,label)=>{const n=text('option',label);n.value=value;return n;};
  function action(label,handler){
    const b=text('button',label,'secondary');b.type='button';b.disabled=state.busy||authBusy||locked;b.addEventListener('click',handler);return b;
  }
  const dateText=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(d):'Data indisponível';};
  function roleName(id){
    if(!id)return 'Sem cargo';
    const role=state.roles.find(r=>r.id===id);
    return role?role.name+(role.is_active?'':' (inativo)'):'Cargo não disponível';
  }
  function unitName(id){return state.scopes.find(s=>s.churchId===state.selected?.churchId&&s.congregationId===id)?.label||'Unidade não disponível';}
  function closeDialog(id){
    const dialog=$(id);if(dialog.open)dialog.close();dialog.querySelector('form')?.reset();
    if(id==='transfer-dialog'){$('transfer-member').textContent='';$('transfer-to').replaceChildren(option('','Escolha a congregação'));}
    if(id==='member-dialog'){$('member-role').replaceChildren(option('','Sem cargo'));$('member-error').textContent='';}
    if(id==='role-dialog')$('role-error').textContent='';
    if(editor?.dialog===id)editor=null;
  }
  function closeEditors(){for(const id of ['member-dialog','role-dialog','transfer-dialog'])closeDialog(id);}
  function syncControls(){
    const disabled=state.busy||authBusy||locked;
    for(const el of document.querySelectorAll('#scope-form select,#scope-form button,#login input,#login button,#logout,#refresh-scopes,#filters input,#filters select,#filters button'))el.disabled=disabled;
    $('new-member').disabled=disabled;$('new-role').disabled=disabled;
    $('prev').disabled=disabled||state.page===0;$('next').disabled=disabled||!state.hasNext;
    $('reconcile').disabled=disabled||!state.pending?.atOrigin;
    $('retry').disabled=disabled||!state.pending?.atOrigin||!state.pending?.canRetry;
  }
  function renderMembers(active){
    const target=$('members');target.replaceChildren();
    if(!active)return;
    if(!state.members.length){target.append(text('p','Nenhuma ficha encontrada nesta página.','muted'));return;}
    for(const r of state.members){
      const row=document.createElement('article');row.className='member-row';
      const details=document.createElement('div');details.append(text('h3',r.full_name));
      const meta=document.createElement('div');meta.className='member-meta';
      meta.append(text('span',labels[r.status]||'Situação indisponível','state-pill '+(labels[r.status]?r.status:'')),
        text('span',roleName(r.ecclesiastical_role_id)));
      if(r.member_number)meta.append(text('span','Matrícula: '+r.member_number));
      details.append(meta);
      const actions=document.createElement('div');actions.className='actions';
      actions.append(action('Ver ficha',()=>openMember(r)));
      if(state.root){
        actions.append(action('Histórico',async()=>{if(await controller.showHistory(r.id))$('history-heading').focus();}));
        if(!state.pending&&state.destinations.length&&['ativo','afastado'].includes(r.status)){
          actions.append(action('Transferir',()=>openTransfer(r)));
        }
      }
      row.append(details,actions);target.append(row);
    }
  }
  function renderRoles(active){
    const target=$('roles');target.replaceChildren();
    if(!active)return;
    if(!state.roles.length){target.append(text('p','Nenhum cargo cadastrado nesta igreja.','muted'));return;}
    for(const r of state.roles){
      const row=document.createElement('article');row.className='role-row';
      const info=document.createElement('div');info.append(text('h3',r.name),text('span',r.is_active?'Ativo':'Inativo','muted'));
      row.append(info);
      if(state.root)row.append(action('Editar cargo',()=>openRole(r)));
      target.append(row);
    }
  }
  function renderHistory(active){
    const h=state.history;
    $('history-panel').hidden=!active||!state.root||!h;
    const list=$('history-list');list.replaceChildren();
    if(!h||!active||!state.root)return;
    if(h.status==='loading')list.append(text('p','Carregando histórico…','muted'));
    else if(!h.rows.length)list.append(text('p','Nenhuma transferência nesta página.','muted'));
    else for(const r of h.rows){
      const item=document.createElement('article');item.className='history-item';
      item.append(text('strong',unitName(r.from_congregation_id)+' → '+unitName(r.to_congregation_id)),text('p',dateText(r.created_at),'muted'));
      list.append(item);
    }
    $('history-page').textContent='Página '+(h.page+1);
    $('history-prev').disabled=state.busy||h.status!=='ready'||h.page===0;
    $('history-next').disabled=state.busy||h.status!=='ready'||h.rows.length<100||h.page>=1000;
  }
  function render(next){
    state=next;
    if(previousUser!==state.user){
      previousUser=state.user;scopeSignature='';roleSignature='';$('scope-choice').value='';
      $('filters').reset();closeEditors();
    }
    $('login').hidden=!!state.user;$('signed-in').hidden=!state.user;$('scope-panel').hidden=!state.user;
    const signature=JSON.stringify(state.scopes);
    if(scopeSignature!==signature){
      scopeSignature=signature;const old=$('scope-choice').value;
      $('scope-choice').replaceChildren(option('','Selecione sua congregação'),...state.scopes.map(s=>option(context.keyOf(s),s.label)));
      $('scope-choice').value=state.scopes.some(s=>context.keyOf(s)===old)?old:'';
    }
    const active=state.status==='ready';
    if(!active||state.busy)closeEditors();
    $('context').textContent=state.selected?.label||'';
    $('permission').hidden=!active;$('permission').textContent=state.root?'Administração da igreja':'Administração local';
    $('status').textContent=state.message;
    $('results').hidden=!active;
    $('new-role').hidden=!state.root;
    const roleSig=JSON.stringify(state.roles);
    if(roleSignature!==roleSig){
      roleSignature=roleSig;
      $('filter-role').replaceChildren(option('','Todos'),option('none','Sem cargo'),...state.roles.map(r=>option(r.id,r.name+(r.is_active?'':' (inativo)'))));
      $('filter-role').value=state.filters.roleId===null?'none':state.filters.roleId||'';
    }
    if(state.status==='loading'){
      $('search-name').value=state.filters.name||'';$('filter-status').value=state.filters.status||'';
    }
    $('page-info').textContent=active?state.members.length+' '+(state.members.length===1?'ficha':'fichas')+' nesta página':'';
    $('page-number').textContent='Página '+(state.page+1);
    $('pending-panel').hidden=!state.pending;
    $('pending-help').textContent=state.pending?(state.pending.atOrigin?'Verifique o histórico antes de repetir. A mesma identificação será mantida nesta sessão.':'Selecione a congregação de origem para verificar a operação.'):'';
    $('retry').hidden=!state.pending?.canRetry;
    renderMembers(active);renderRoles(active);renderHistory(active);syncControls();
  }
  controller=window.ADPELMemberPilot.create(client,api,render);
  $('setup').textContent='Use apenas contas e fichas sintéticas. Esta tela não acessa a ADPEL em produção.';
  $('workspace').hidden=false;
  client.auth.onAuthStateChange((event,session)=>{
    if(['SIGNED_OUT','SIGNED_IN','INITIAL_SESSION','TOKEN_REFRESHED','USER_UPDATED'].includes(event)){
      const id=session?.user?.id||null;
      setTimeout(()=>{if(!locked&&!authBusy)void controller.account(id);},0);
    }
  });
  $('login').addEventListener('submit',async e=>{
    e.preventDefault();if(authBusy||locked)return;
    authBusy=true;syncControls();$('auth-status').textContent='Entrando…';
    const email=$('login-email').value.trim(),password=$('login-password').value;$('login-password').value='';
    try{
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error||!data?.session?.user?.id)throw Error();
      $('login-email').value='';$('auth-status').textContent='';await controller.account(data.session.user.id);
    }catch{$('auth-status').textContent='Não foi possível entrar com esta conta de teste.';}
    finally{authBusy=false;syncControls();}
  });
  $('logout').addEventListener('click',async()=>{
    if(state.busy||authBusy||locked)return;
    if(state.pending&&!window.confirm('Há uma transferência ainda não confirmada. Ao sair, o identificador mantido em memória será perdido. Sair mesmo assim?'))return;
    authBusy=true;syncControls();await controller.account(null,true);
    try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error();$('auth-status').textContent='Sessão encerrada.';}
    catch{locked=true;$('auth-status').textContent='Sessão não confirmada. Recarregue a página antes de continuar.';}
    finally{authBusy=false;syncControls();}
  });
  $('refresh-scopes').addEventListener('click',()=>{if(state.user&&!state.busy&&!authBusy)void controller.account(state.user,true);});
  $('scope-choice').addEventListener('change',()=>{$('filters').reset();controller.clearSelection();});
  $('scope-form').addEventListener('submit',e=>{e.preventDefault();if(!locked&&!authBusy)void controller.choose($('scope-choice').value);});
  const getFilters=()=>({name:$('search-name').value.trim(),status:$('filter-status').value,roleId:$('filter-role').value==='none'?null:$('filter-role').value});
  $('filters').addEventListener('submit',e=>{e.preventDefault();if(state.selected)void controller.choose(context.keyOf(state.selected),getFilters(),0);});
  $('clear-filters').addEventListener('click',()=>{if(state.selected){$('filters').reset();void controller.choose(context.keyOf(state.selected));}});
  $('prev').addEventListener('click',()=>{if(state.selected&&state.page>0)void controller.choose(context.keyOf(state.selected),state.filters,state.page-1);});
  $('next').addEventListener('click',()=>{if(state.selected&&state.hasNext)void controller.choose(context.keyOf(state.selected),state.filters,state.page+1);});
  $('close-history').addEventListener('click',()=>controller.closeHistory());
  $('history-prev').addEventListener('click',()=>{if(state.history?.page>0)void controller.showHistory(state.history.memberId,state.history.page-1);});
  $('history-next').addEventListener('click',()=>{if(state.history?.rows.length===100)void controller.showHistory(state.history.memberId,state.history.page+1);});
  $('reconcile').addEventListener('click',()=>controller.reconcile());
  $('retry').addEventListener('click',()=>controller.reconcile(true));
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const id of ['member-dialog','role-dialog','transfer-dialog'])$(id).addEventListener('cancel',e=>{e.preventDefault();closeDialog(id);});
  function openMember(r={}){
    if(state.status!=='ready'||state.busy)return;
    editor={dialog:'member-dialog',id:r.id||null};
    $('member-form').reset();$('member-heading').textContent=r.id?'Editar ficha':'Novo membro';$('member-error').textContent='';
    for(const [id,field] of Object.entries({'member-name':'full_name','member-number':'member_number','member-birth':'birth_date','member-entry':'entry_date','member-phone':'phone','member-email':'email','member-baptism':'baptism_date'}))$(id).value=r[field]||'';
    $('member-status').value=r.status||'pendente';$('member-number').disabled=!state.root;
    $('number-note').textContent=state.root?'Opcional; única por igreja.':'Somente a administração da igreja pode alterar.';
    $('member-role').replaceChildren(option('','Sem cargo'));
    for(const role of state.roles){
      if(!role.is_active&&role.id!==r.ecclesiastical_role_id)continue;
      const opt=option(role.id,role.name+(role.is_active?'':' (inativo, mantido na ficha)'));$('member-role').append(opt);
    }
    $('member-role').value=r.ecclesiastical_role_id||'';
    $('member-baptized').checked=r.baptized===true;$('member-baptism').disabled=!$('member-baptized').checked;
    $('member-birth').max=context.saoPauloDay();$('member-baptism').max=context.saoPauloDay();
    $('member-dialog').showModal();$('member-name').focus();
  }
  $('member-baptized').addEventListener('change',()=>{if(!$('member-baptized').checked)$('member-baptism').value='';$('member-baptism').disabled=!$('member-baptized').checked;});
  const optional=id=>$(id).value.trim()||null;
  $('member-form').addEventListener('submit',e=>{
    e.preventDefault();if(!editor||editor.dialog!=='member-dialog'||state.busy||state.status!=='ready')return;
    const id=editor.id,data={full_name:$('member-name').value.trim(),status:$('member-status').value,birth_date:optional('member-birth'),
      entry_date:optional('member-entry'),phone:optional('member-phone'),email:optional('member-email'),ecclesiastical_role_id:optional('member-role'),
      baptized:$('member-baptized').checked,baptism_date:$('member-baptized').checked?optional('member-baptism'):null};
    if(state.root)data.member_number=optional('member-number');
    if(data.full_name.length<2||(data.birth_date&&data.entry_date&&data.entry_date<data.birth_date)||(data.birth_date&&data.baptism_date&&data.baptism_date<data.birth_date)){
      $('member-error').textContent='Confira o nome e as datas.';return;
    }
    closeDialog('member-dialog');void controller.mutate(id?'updateMember':'createMember',id,data);
  });
  function openRole(r={}){
    if(!state.root||state.busy||state.status!=='ready')return;
    editor={dialog:'role-dialog',id:r.id||null};$('role-form').reset();$('role-heading').textContent=r.id?'Editar cargo':'Novo cargo';
    $('role-name').value=r.name||'';$('role-active').checked=r.is_active!==false;$('role-error').textContent='';
    $('role-dialog').showModal();$('role-name').focus();
  }
  $('role-form').addEventListener('submit',e=>{
    e.preventDefault();if(!editor||editor.dialog!=='role-dialog'||!state.root||state.busy)return;
    const id=editor.id,data={name:$('role-name').value.trim(),is_active:$('role-active').checked};
    if(!data.name){$('role-error').textContent='Informe o nome do cargo.';return;}
    closeDialog('role-dialog');void controller.mutate(id?'updateRole':'createRole',id,data);
  });
  function openTransfer(r){
    if(!state.root||state.busy||state.pending||!state.destinations.length)return;
    editor={dialog:'transfer-dialog',id:r.id};$('transfer-member').textContent=r.full_name;$('transfer-from').value=state.selected.label;
    $('transfer-to').replaceChildren(option('','Escolha a congregação'),...state.destinations.map(s=>option(s.congregationId,s.label)));
    $('transfer-dialog').showModal();$('transfer-to').focus();
  }
  $('transfer-form').addEventListener('submit',e=>{
    e.preventDefault();if(!editor||editor.dialog!=='transfer-dialog'||state.busy||!state.root||state.pending)return;
    const id=editor.id,to=$('transfer-to').value;closeDialog('transfer-dialog');void controller.transfer(id,to);
  });
  $('new-member').addEventListener('click',()=>openMember());
  $('new-role').addEventListener('click',()=>openRole());
  // Warn about an unresolved operation before losing the in-memory request UUID.
  addEventListener('beforeunload',e=>{if(state.pending){e.preventDefault();e.returnValue='';}});
})();
