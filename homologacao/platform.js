(function(){
  'use strict';
  const $=id=>document.getElementById(id),context=window.ADPELAgendaPilot,platform=window.ADPELPlatformOnboarding;
  const integrated=document.documentElement.dataset.platformMode==='integrated';
  const access=window.ADPELPlatformAccess;
  let client;
  try{
    if(integrated){
      if(!access||!window.supabaseClient||!platform||!window.ADPELPlatformPilot)throw Error('Central indisponível. Recarregue a página.');
      client=window.supabaseClient;
    }else{
    const config=context.stagingConfig(window.ADPEL_AGENDA_HOMOLOGATION_CONFIG,location.origin);
    if(!window.supabase?.createClient||!platform||!window.ADPELPlatformPilot)throw Error('SDK indisponível.');
    client=window.supabase.createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
    }
  }catch(error){$('setup').textContent=error.message||'Homologação indisponível.';return;}
  // Bind authorization to the verified Auth identity, not merely a stored session.
  let verifiedAccount=null;
  const rawApi=platform.create(client);
  const api=integrated?Object.freeze({...rawApi,authorized:()=>access.allowed(client,verifiedAccount)}):rawApi;
  const moduleLabels={bible:'Bíblia',hymnal:'Harpa Cristã',library:'Biblioteca',courses:'Cursos',certificates:'Certificados',agenda:'Agenda e eventos',offerings:'Ofertas',members:'Gestão de membros',notifications:'Notificações'};
  const actionLabels={create_church:'Igreja criada',configure_church:'Configuração alterada',create_unit:'Congregação criada',rename_unit:'Congregação renomeada',propose_admin:'Administrador indicado',cancel_admin:'Indicação cancelada'};
  const dialogs=['creation-dialog','config-dialog','rename-dialog','candidate-dialog','cancel-dialog'];
  let controller,state,authBusy=false,locked=false,authEpoch=0,previousUser,previousChurch,editor=null,section='overview';
  const node=(tag,v,cls)=>{const el=document.createElement(tag);if(v!==undefined)el.textContent=v;if(cls)el.className=cls;return el;};
  const validColor=v=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v);
  const disabled=()=>authBusy||locked||state.busy;
  const canEdit=()=>state.authorized&&state.status==='ready'&&!disabled()&&!state.hasPending&&state.canWrite;
  const action=(label,handler,primary=false)=>{const b=node('button',label,primary?'':'secondary');b.type='button';b.disabled=disabled()||state.hasPending;b.addEventListener('click',handler);return b;};
  const pill=(value,style)=>node('span',value,'status-pill '+style);
  function closeDialog(id){
    const d=$(id);if(d.open)d.close();d.querySelector('form').reset();
    for(const element of d.querySelectorAll('[id$="-context"],#cancel-user'))element.textContent='';
    if(editor?.dialog===id)editor=null;
  }
  function closeEditors(){for(const id of dialogs)closeDialog(id);}
  function selectSection(k){
    section=k;
    for(const b of document.querySelectorAll('[data-section]'))b.setAttribute('aria-pressed',String(b.dataset.section===k));
    for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==k;
  }
  function sync(){
    const off=disabled(),ready=state.authorized&&state.status==='ready';
    for(const el of document.querySelectorAll('#login input,#login button,#logout,#refresh'))el.disabled=off;
    $('new-church').disabled=off||!ready||state.hasPending;
    $('church-prev').disabled=off||!ready||state.page===0;
    $('church-next').disabled=off||!ready||state.churches.length<100||state.page>=1000;
    $('retry').disabled=off||!state.pending;$('abandon').disabled=off||!state.pending;
    for(const id of ['configure','new-unit','propose'])$(id).disabled=!canEdit();
    for(const b of document.querySelectorAll('#church-list button'))b.disabled=off||!ready;
    for(const b of document.querySelectorAll('#units-list button,#candidates-list button'))b.disabled=!canEdit();
    for(const b of document.querySelectorAll('[data-kind]')){
      const d=state.details[b.dataset.kind];b.disabled=off||!ready||!state.selected||(b.dataset.dir==='-1'?d.page===0:d.rows.length<100||d.page>=1000);
    }
  }
  function renderChurches(ready){
    const list=$('church-list');list.replaceChildren();
    $('catalog-count').textContent=ready?state.churches.length+' nesta página':'';
    $('church-page').textContent='Página '+(state.page+1);
    if(!ready)return;
    if(!state.churches.length){list.append(node('p','Nenhuma igreja nesta página.','muted'));return;}
    for(const c of state.churches){
      const b=node('button');b.type='button';b.disabled=disabled();b.setAttribute('aria-pressed',String(c.id===state.selected?.id));
      const info=node('div');info.append(node('strong',c.name),node('small',c.slug));b.append(info,pill(c.state==='draft'?'Rascunho':'Em operação',c.state));b.addEventListener('click',()=>{if(c.id!==state.selected?.id)selectSection('overview');void controller.choose(c.id);});list.append(b);
    }
  }
  function renderOverview(c){
    const content=$('preparation-content'),status=$('preparation-status'),note=$('preparation-note');
    content.replaceChildren();status.hidden=true;status.textContent='';note.textContent='';
    $('overview-title').textContent=c?.state==='legacy'?'Organização em operação':'Preparação da igreja';
    if(!c)return;
    if(!state.canWrite){
      content.append(node('p','Esta organização permanece no sistema atual. As configurações de onboarding estão disponíveis somente para novas igrejas em rascunho.','muted'));
      const button=action('Consultar congregações',()=>openSection('units'));content.append(button);
      return;
    }
    const summary=window.ADPELPlatformPilot.preparation(state);
    if(!summary){
      content.append(node('p',state.hasPending?'Confira a operação pendente na auditoria antes de avaliar a preparação.':'Consultando os registros da igreja…','muted'));
      return;
    }
    const labels={identity:'Identidade visual',modules:'Seleção de módulos',units:'Congregações',candidates:'Administrador indicado'};
    const targets={identity:'identity',modules:'identity',units:'units',candidates:'candidates'};
    const states={recorded:'Registrado',missing:'Pendente',review:'A conferir'};
    status.hidden=false;status.className='status-pill preparation-count';status.textContent=summary.recorded+' de 4 itens registrados';
    const progress=node('div',undefined,'preparation-progress');
    progress.setAttribute('aria-hidden','true');
    for(const step of summary.steps)progress.append(node('span',undefined,step.status==='recorded'?'filled':''));
    const list=node('ul',undefined,'preparation-list');
    for(const step of summary.steps){
      const item=node('li',undefined,'preparation-item');item.dataset.step=step.key;item.dataset.status=step.status;
      const copy=node('div',undefined,'preparation-copy');
      copy.append(node('strong',labels[step.key]),node('p',step.detail,'muted small'));
      const controls=node('div',undefined,'preparation-controls');
      const mark=pill(states[step.status],step.status==='recorded'?'active':step.status==='review'?'inactive':'');
      const button=action(step.status==='recorded'?'Revisar':'Consultar',()=>openSection(targets[step.key]));
      button.setAttribute('aria-label',(step.status==='recorded'?'Revisar ':'Consultar ')+labels[step.key].toLowerCase());
      controls.append(mark,button);item.append(copy,controls);list.append(item);
    }
    if(c.revision>0){
      const brand=node('div',undefined,'preparation-brand'),bars=node('div',undefined,'brand-stripes');
      for(const color of [c.primary_color,c.secondary_color]){const bar=node('span');if(validColor(color))bar.style.backgroundColor=color;bars.append(bar);}
      bars.setAttribute('aria-hidden','true');
      const copy=node('div');copy.append(node('small','Identidade salva','muted'),node('strong',c.name));
      brand.append(bars,copy);content.append(brand);
    }
    content.append(progress,list);
    note.textContent='O resumo reflete a configuração salva e as páginas consultadas. Mesmo com todos os itens registrados, a igreja continua em rascunho, as unidades inativas, os módulos não ativados e as indicações sem acesso. Logotipo, provisionamento e isolamento integral ainda exigem outras etapas.';
  }
  function openSection(key){
    selectSection(key);
    document.querySelector('[data-section="'+key+'"]').focus();
  }
  function renderIdentity(c){
    const preview=$('brand-preview'),list=$('module-list');preview.replaceChildren();list.replaceChildren();$('revision').textContent='';
    if(!c)return;
    if(c.revision===0)preview.append(node('p','Identidade visual ainda não configurada.','muted'));
    else for(const [label,value] of [['Cor primária',c.primary_color],['Cor secundária',c.secondary_color]]){
      const card=node('div',undefined,'color-sample'),swatch=node('div',undefined,'swatch');if(validColor(value))swatch.style.backgroundColor=value;
      card.append(swatch,node('strong',label),node('p',value,'mono muted'));preview.append(card);
    }
    $('revision').textContent=c.revision?'Revisão '+c.revision:'Sem configuração';
    for(const m of platform.modules){
      const chosen=c.desired_modules?.includes(m)===true;
      const row=node('div',undefined,'module-option'+(chosen?' chosen':''));
      row.append(node('span',moduleLabels[m]),node('small',chosen?'Planejado':'Não selecionado'));list.append(row);
    }
  }
  function renderUnits(c){
    const list=$('units-list');list.replaceChildren();if(!c)return;
    const rows=state.details.units.rows;
    if(!rows.length)list.append(node('p','Nenhuma congregação nesta página.','muted'));
    for(const u of rows){
      const row=node('article',undefined,'data-row'),info=node('div'),buttons=node('div',undefined,'actions');
      info.append(node('h3',u.name),node('p',u.slug,'mono muted'));buttons.append(pill(u.active?'Ativa':'Inativa',u.active?'active':'inactive'));
      if(state.canWrite&&u.active===false)buttons.append(action('Renomear',()=>openRename(u)));
      row.append(info,buttons);list.append(row);
    }
  }
  function renderCandidates(c){
    const list=$('candidates-list');list.replaceChildren();if(!c)return;
    const rows=state.details.candidates.rows;
    if(!rows.length)list.append(node('p','Nenhuma indicação nesta página.','muted'));
    for(const u of rows){
      const row=node('article',undefined,'data-row'),info=node('div'),buttons=node('div',undefined,'actions');
      info.append(node('h3','Conta indicada'),node('p',u.user_id,'mono muted'));buttons.append(pill(u.state==='proposed'?'Pendente':'Cancelada',u.state));
      if(state.canWrite&&u.state==='proposed')buttons.append(action('Cancelar indicação',()=>openCancel(u)));
      row.append(info,buttons);list.append(row);
    }
  }
  function renderAudit(c){
    const list=$('audit-list');list.replaceChildren();if(!c)return;
    if(!state.details.audit.rows.length)list.append(node('p','Nenhuma operação nesta página.','muted'));
    for(const a of state.details.audit.rows){
      const row=node('article',undefined,'data-row audit-row'),d=new Date(a.created_at);
      const stamp=Number.isFinite(d.getTime())?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(d):'Data indisponível';
      row.append(node('h3',actionLabels[a.action]||'Operação administrativa'),node('p',stamp,'muted'),node('p','Operação: '+a.request_id,'mono muted'));
      if(state.pending?.requestId===a.request_id)row.append(pill('Operação pendente localizada','active'));
      const det=node('details');det.append(node('summary','Dados da operação'),node('p','Autor: '+a.actor_id,'mono muted'),node('pre',JSON.stringify({dados:a.input,resultado:a.result},null,2)));row.append(det);list.append(row);
    }
  }
  function render(next){
    state=next;
    const churchId=state.selected?.id||null;
    if(previousUser!==state.user){previousUser=state.user;selectSection('overview');$('login').reset();closeEditors();}
    if(previousChurch!==churchId||!state.authorized||state.busy){previousChurch=churchId;closeEditors();}
    $('login').hidden=integrated||!!state.user;$('signed-in').hidden=!state.user;
    $('auth-permission').textContent=state.authorized?'Administrador da plataforma confirmado':state.user?'Autorização não confirmada':'';
    $('status').textContent=integrated&&!state.user?'Entre no aplicativo com uma conta autorizada.':state.message;
    const ready=state.authorized&&state.status==='ready';
    $('catalog').hidden=!ready;$('church-empty').hidden=!!state.selected;$('church-detail').hidden=!ready||!state.selected;
    const c=ready?state.selected:null;
    $('church-title').textContent=c?.name||'';$('church-slug').textContent=c?.slug||'';
    $('church-state').textContent=c?.state==='draft'?'Rascunho':c?'Em operação':'';
    $('church-state').className='status-pill '+(c?.state||'');
    $('church-note').textContent=c?(state.canWrite?'Preparação privada; igreja e congregações permanecem indisponíveis para os usuários.':'Organização em operação — nesta tela, somente consulta.'):'';
    for(const id of ['configure','new-unit','propose'])$(id).hidden=!c||!state.canWrite;
    $('pending-panel').hidden=!state.pending;
    $('pending-operation').textContent=state.pending?state.pending.action+' — '+state.pending.churchName+' | '+state.pending.requestId:'';
    renderChurches(ready);renderOverview(c);renderIdentity(c);renderUnits(c);renderCandidates(c);renderAudit(c);
    for(const k of ['units','candidates','audit'])$(k+'-page').textContent='Página '+(state.details[k].page+1);
    sync();
  }
  controller=window.ADPELPlatformPilot.create(api,render);
  $('setup').textContent=integrated?'Gerencie organizações em preparação. A autorização é verificada no servidor.':'Ambiente de testes. Utilize exclusivamente contas e organizações sintéticas.';
  $('workspace').hidden=false;
  async function verifyIntegrated(){
    const t=++authEpoch;
    const id=await access.verifiedUser(client);
    if(t!==authEpoch)return;
    if(id!==verifiedAccount||state.user!==id){
      verifiedAccount=id;
      await controller.account(id,true);
    }else if(id&&!state.busy){
      await controller.refresh();
    }
  }
  if(integrated){
    // Clear private UI immediately on account change; defer SDK calls outside the Auth callback.
    client.auth.onAuthStateChange((_event,session)=>{
      const t=++authEpoch,id=session?.user?.id||null;
      if(id!==verifiedAccount){verifiedAccount=null;void controller.account(null,true);}
      setTimeout(()=>{if(t===authEpoch)void verifyIntegrated();},0);
    });
    addEventListener('focus',()=>{if(!state.busy)void verifyIntegrated();});
    addEventListener('pageshow',e=>{if(e.persisted)void verifyIntegrated();});
    void verifyIntegrated();
  }else client.auth.onAuthStateChange((event,session)=>{
    if(['SIGNED_OUT','SIGNED_IN','INITIAL_SESSION','TOKEN_REFRESHED','USER_UPDATED'].includes(event)){
      const epoch=++authEpoch,id=session?.user?.id||null;
      if(!authBusy&&!locked&&state.user&&state.user!==id)void controller.account(null);
      // Do not make Supabase calls inside an Auth callback.
      setTimeout(()=>{if(epoch===authEpoch&&!authBusy&&!locked)void controller.account(id);},0);
    }
  });
  $('login').addEventListener('submit',async e=>{
    e.preventDefault();if(integrated||disabled())return;
    authBusy=true;sync();$('auth-status').textContent='Entrando…';
    const email=$('login-email').value.trim(),password=$('login-password').value;$('login-password').value='';
    try{
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error||!data?.session?.user?.id)throw Error();
      $('auth-status').textContent='';await controller.account(data.session.user.id);
    }catch{$('auth-status').textContent='Não foi possível entrar com a conta de teste.';}
    finally{authEpoch++;authBusy=false;sync();}
  });
  $('logout').addEventListener('click',async()=>{
    if(integrated){location.assign('admin.html');return;}
    if(disabled())return;
    if(state.hasPending&&!window.confirm('Existe uma operação não confirmada. Ao sair, o identificador em memória será descartado. Verifique a auditoria antes de criar outra operação. Sair mesmo assim?'))return;
    authBusy=true;sync();await controller.account(null,true);
    try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error();$('auth-status').textContent='Sessão encerrada.';}
    catch{locked=true;$('auth-status').textContent='Encerramento não confirmado. Recarregue a página antes de continuar.';}
    finally{authEpoch++;authBusy=false;sync();}
  });
  $('refresh').addEventListener('click',()=>{if(!disabled()){if(integrated)void verifyIntegrated();else void controller.refresh();}});
  $('church-prev').addEventListener('click',()=>controller.browse(state.page-1,null));
  $('church-next').addEventListener('click',()=>controller.browse(state.page+1,null));
  for(const b of document.querySelectorAll('[data-section]'))b.addEventListener('click',()=>selectSection(b.dataset.section));
  for(const b of document.querySelectorAll('[data-kind]'))b.addEventListener('click',()=>controller.detailPage(b.dataset.kind,state.details[b.dataset.kind].page+Number(b.dataset.dir)));
  $('retry').addEventListener('click',()=>{if(!disabled())void controller.retry();});
  $('abandon').addEventListener('click',()=>{
    if(!disabled()&&window.confirm('Você conferiu o catálogo e a auditoria? Descartar não cancela uma operação no servidor.'))controller.abandon();
  });
  addEventListener('beforeunload',e=>{if(state.hasPending){e.preventDefault();e.returnValue='';}});
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const id of dialogs)$(id).addEventListener('cancel',e=>{e.preventDefault();closeDialog(id);});
  const value=id=>$(id).value.trim();
  function openCreation(method){
    if(!state.authorized||state.status!=='ready'||disabled()||state.hasPending||method==='createUnit'&&!canEdit())return;
    editor={dialog:'creation-dialog',method};$('creation-form').reset();
    $('creation-title').textContent=method==='createChurch'?'Nova igreja':'Nova congregação';
    $('creation-context').textContent=method==='createChurch'?'A nova igreja ficará em rascunho.':state.selected.name+' — a congregação ficará inativa.';
    $('creation-submit').textContent=method==='createChurch'?'Criar rascunho':'Criar congregação inativa';
    $('creation-dialog').showModal();$('creation-name').focus();
  }
  $('new-church').addEventListener('click',()=>openCreation('createChurch'));
  $('new-unit').addEventListener('click',()=>openCreation('createUnit'));
  $('creation-form').addEventListener('submit',e=>{
    e.preventDefault();if(editor?.dialog!=='creation-dialog'||disabled())return;
    const method=editor.method,input={name:value('creation-name'),slug:value('creation-slug')};closeDialog('creation-dialog');if(method==='createChurch')selectSection('overview');void controller.command(method,input);
  });
  for(const m of platform.modules){
    const label=node('label',undefined,'module-option check'),input=node('input');input.type='checkbox';input.value=m;label.append(input,node('span',moduleLabels[m]));$('module-options').append(label);
  }
  $('configure').addEventListener('click',()=>{
    if(!canEdit())return;const c=state.selected;
    editor={dialog:'config-dialog',revision:c.revision};$('config-form').reset();$('config-context').textContent=c.name;
    $('config-name').value=c.name;$('config-primary').value=validColor(c.primary_color)?c.primary_color:'#132238';$('config-secondary').value=validColor(c.secondary_color)?c.secondary_color:'#e1b76c';
    for(const box of $('module-options').querySelectorAll('input'))box.checked=c.desired_modules?.includes(box.value)===true;
    $('config-dialog').showModal();$('config-name').focus();
  });
  $('config-form').addEventListener('submit',e=>{
    e.preventDefault();if(editor?.dialog!=='config-dialog'||!canEdit())return;
    const input={name:value('config-name'),primary:value('config-primary'),secondary:value('config-secondary'),
      modules:[...$('module-options').querySelectorAll('input:checked')].map(b=>b.value),revision:editor.revision};
    closeDialog('config-dialog');void controller.command('configureChurch',input);
  });
  function openRename(u){
    if(!canEdit())return;editor={dialog:'rename-dialog',unitId:u.id,previous:u.name};$('rename-context').textContent=state.selected.name+' / '+u.name;$('rename-name').value=u.name;$('rename-dialog').showModal();$('rename-name').focus();
  }
  $('rename-form').addEventListener('submit',e=>{
    e.preventDefault();if(editor?.dialog!=='rename-dialog'||!canEdit())return;
    const input={unitId:editor.unitId,previous:editor.previous,name:value('rename-name')};closeDialog('rename-dialog');void controller.command('renameUnit',input);
  });
  $('propose').addEventListener('click',()=>{
    if(!canEdit())return;editor={dialog:'candidate-dialog'};$('candidate-form').reset();$('candidate-context').textContent=state.selected.name;$('candidate-dialog').showModal();$('candidate-id').focus();
  });
  $('candidate-form').addEventListener('submit',e=>{
    e.preventDefault();if(editor?.dialog!=='candidate-dialog'||!canEdit()||!$('candidate-confirm').checked)return;
    const input={userId:value('candidate-id')};closeDialog('candidate-dialog');void controller.command('proposeAdmin',input);
  });
  function openCancel(u){
    if(!canEdit())return;editor={dialog:'cancel-dialog',userId:u.user_id};$('cancel-context').textContent='Igreja: '+state.selected.name;$('cancel-user').textContent=u.user_id;$('cancel-dialog').showModal();
  }
  $('cancel-form').addEventListener('submit',e=>{
    e.preventDefault();if(editor?.dialog!=='cancel-dialog'||!canEdit())return;
    const input={userId:editor.userId};closeDialog('cancel-dialog');void controller.command('cancelAdmin',input);
  });
})();
