// Guided presentation only; Supabase remains the authority for authentication.
(function(){
  'use strict';
  const byId=id=>document.getElementById(id);
  const authIds=['login-modal','register-modal'];
  const isAuth=id=>authIds.includes(id);
  let opener=null,active=null,step=1,resetMode=false,resultMode=null,resetGeneration=0;
  const visible=el=>el&&!el.classList.contains('hidden');
  const hide=(el,hidden)=>el?.classList.toggle('hidden',!!hidden);
  const setText=(id,text)=>{const el=byId(id);if(el)el.textContent=text;};
  const value=id=>byId(id)?.value||'';
  function message(id,text,success=false){
    const el=byId(id);if(!el)return;
    el.textContent=text||'';el.className='auth-premium-message'+(success?' is-success':'')+(text?'':' hidden');
  }
  function clearError(){
    message('register-message-area','');
    byId('register-form')?.querySelectorAll('[aria-invalid=true]').forEach(el=>el.removeAttribute('aria-invalid'));
  }
  function focusHeading(id){byId(id)?.focus({preventScroll:true});}
  function scrollTop(id){const el=byId(id+'-content');if(el)el.scrollTop=0;}
  function updateContact(){
    const input=byId('register-contact-allowed');if(!input)return;
    const raw=value('register-birth-date');
    const birth=new Date(raw+'T00:00:00Z');
    const today=new Date();
    const cutoff=new Date(Date.UTC(today.getUTCFullYear()-18,today.getUTCMonth(),today.getUTCDate()));
    const eligible=/^\d{4}-\d{2}-\d{2}$/.test(raw)&&!isNaN(birth.getTime())&&birth.toISOString().slice(0,10)===raw&&birth<=cutoff;
    // Reflect the server's existing age rule without making birth date required.
    input.disabled=!eligible||byId('register-form')?.dataset.submitting==='true';
    if(!eligible)input.checked=false;
  }
  function updateStep(next,{focus=true,clear=true}={}){
    step=next;resultMode=null;
    if(clear)clearError();
    byId('register-form')?.querySelectorAll('[data-register-step]').forEach(el=>hide(el,Number(el.dataset.registerStep)!==step));
    document.querySelectorAll('[data-register-indicator]').forEach(el=>{
      const n=Number(el.dataset.registerIndicator);
      if(n===step)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
      el.classList.toggle('is-complete',n<step);
      el.setAttribute('aria-label',['Conta','Congregação','Privacidade'][n-1]+(n<step?' — concluída':''));
    });
    hide(byId('register-form'),false);hide(byId('register-progress'),false);hide(byId('register-result'),true);
    hide(byId('register-back-btn'),step===1);
    setText('register-modal-title',['Crie sua conta','Sua congregação','Privacidade e consentimento'][step-1]);
    setText('register-subtitle',['Comece com seus dados de acesso.','Conte um pouco sobre você.','Revise a finalidade dos dados antes de concluir.'][step-1]);
    setText('register-submit-btn',step===3?'Criar minha conta':'Continuar');
    updateContact();
    if(focus){scrollTop('register-modal');focusHeading('register-modal-title');}
  }
  function registerValues(){
    return {congregation:value('register-congregation'),kind:value('register-kind'),whatsapp:value('register-whatsapp'),birthDate:value('register-birth-date'),privacyAck:!!byId('register-privacy-ack')?.checked,contactAllowed:!!byId('register-contact-allowed')?.checked&&!byId('register-contact-allowed')?.disabled};
  }
  function validateStep(index){
    const invalid=(id,text)=>({id,text,step:index});
    if(index===1){
      const n=value('register-name').trim(),email=value('register-email').trim(),password=value('register-password');
      if(n.length<2||n.length>120)return invalid('register-name','Informe seu nome completo (de 2 a 120 caracteres).');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||byId('register-email')?.validity?.typeMismatch)return invalid('register-email','Informe um e-mail válido.');
      if(password.length<6)return invalid('register-password','A senha deve ter pelo menos 6 caracteres.');
      if(password!==value('register-confirm'))return invalid('register-confirm','As senhas não coincidem.');
    }
    if(index===2){
      const data=registerValues();
      if(data.congregation!=='adpel-santo-andre')return invalid('register-congregation','Selecione sua congregação.');
      if(!['membro','visitante'].includes(data.kind))return invalid('register-kind','Informe como você participa.');
      try{buildRegistrationDetails({...data,privacyAck:true});}
      catch(error){return invalid(error.message.includes('nascimento')?'register-birth-date':'register-whatsapp',error.message);}
    }
    if(index===3&&!registerValues().privacyAck)return invalid('register-privacy-ack','Confirme que leu a finalidade do cadastro.');
    return null;
  }
  function revealError(error){
    if(step!==error.step)updateStep(error.step,{focus:false});
    message('register-message-area',error.text);
    const field=byId(error.id);field?.setAttribute('aria-invalid','true');field?.focus();
  }
  function handleRegisterSubmit(){
    const form=byId('register-form');
    if(active!=='register-modal'||resultMode||form?.dataset.submitting==='true')return false;
    clearError();updateContact();
    for(let i=1;i<=step;i++){
      const error=validateStep(i);if(error){revealError(error);return false;}
    }
    if(step<3){updateStep(step+1);return false;}
    return true;
  }
  function back(){if(active==='register-modal'&&!busy('register-modal')&&!resultMode&&step>1)updateStep(step-1);}
  function busy(id){
    return id==='login-modal'?(typeof authLoginBusy!=='undefined'&&authLoginBusy)||byId('reset-password-box')?.dataset.submitting==='true'
      :id==='register-modal'&&byId('register-form')?.dataset.submitting==='true';
  }
  function setBusy(id,flag){
    const modal=byId(id);if(!modal)return;
    modal.setAttribute('aria-busy',String(!!flag));
    modal.querySelectorAll('button,input,select').forEach(el=>{
      if(flag){
        if(!el.disabled){el.disabled=true;el.dataset.authDisabled='true';}
      }else if(el.dataset.authDisabled==='true'){el.disabled=false;delete el.dataset.authDisabled;}
    });
    if(!flag&&id==='register-modal')updateContact();
  }
  function toggleReset(show,{focus=true}={}){
    if(busy('login-modal'))return;
    resetMode=!!show;++resetGeneration;
    hide(byId('login-form'),resetMode);
    hide(byId('reset-password-box'),!resetMode);
    setText('login-modal-title',resetMode?'Recuperar senha':'Que bom ter você aqui!');
    setText('login-subtitle',resetMode?'Solicite um link por e-mail.':'Entre para continuar sua caminhada.');
    message('reset-message-area','');
    const msg=byId('login-message-area');if(msg){msg.textContent='';hide(msg,true);}
    const reset=byId('reset-email');
    if(resetMode&&reset)reset.value=value('login-email').trim();
    if(!resetMode&&reset)reset.value='';
    if(focus){scrollTop('login-modal');focusHeading('login-modal-title');}
  }
  function opened(id){
    if(!isAuth(id))return;
    if(!opener||!opener.isConnected)opener=document.activeElement;
    active=id;
    if(id==='login-modal'){toggleReset(false,{focus:false});focusHeading('login-modal-title');}
    else {updateStep(1,{focus:false});focusHeading('register-modal-title');}
    scrollTop(id);
  }
  function closed(id,{switching=false}={}){
    if(!isAuth(id))return;
    if(id==='login-modal'){
      ++resetGeneration;resetMode=false;
      byId('login-form')?.reset();byId('reset-password-box')?.reset();message('reset-message-area','');
      const loginMsg=byId('login-message-area');if(loginMsg){loginMsg.textContent='';hide(loginMsg,true);}
    }else{
      byId('register-form')?.reset();clearError();resultMode=null;
    }
    if(active===id)active=null;
    if(!switching){if(opener?.isConnected&&typeof opener.focus==='function')opener.focus({preventScroll:true});opener=null;}
  }
  function registrationResult(mode,profileAvailable=true){
    if(active!=='register-modal')return false;
    resultMode=mode;
    byId('register-form')?.reset();clearError();
    hide(byId('register-form'),true);hide(byId('register-progress'),true);hide(byId('register-result'),false);
    const connected=mode==='connected', pending=mode==='pending';
    hide(byId('register-result-connected'),!connected);hide(byId('register-result-login'),connected);
    setText('register-modal-title',connected?'Bem-vindo à Amenfy!':pending?'Confirme seu e-mail':'Conta criada');
    setText('register-subtitle',connected?'Sua conta foi criada.':pending?'Seu cadastro foi iniciado.':'Entre para continuar.');
    setText('register-result-copy',connected
      ?(profileAvailable?'Escolha por onde quer começar. Você pode acessar todas essas áreas pelo menu do app.':'Sua conta está conectada, mas o perfil ainda não carregou. Se precisar, fale com a igreja.')
      :pending?'Verifique sua caixa de entrada e o spam. Use o link de confirmação enviado pelo serviço de cadastro antes de entrar.':'Não foi possível confirmar a sessão atual. Volte ao login, sem criar outra conta.');
    const icon=byId('register-result-icon');if(icon)icon.className=connected?'fas fa-check':'fas fa-envelope';
    scrollTop('register-modal');focusHeading('register-modal-title');return true;
  }
  function explore(section){
    if(resultMode!=='connected'||active!=='register-modal'||busy('register-modal')||!['word','learn','community-hub','home'].includes(section))return;
    if(typeof getCurrentUserInfo!=='function'||!getCurrentUserInfo().isLoggedIn){window.closeModal('register-modal');return;}
    window.closeModal('register-modal');if(typeof navigateTo==='function')navigateTo(section);
  }
  function sessionChanged(){
    // A new session cannot inherit an abandoned form or former welcome screen.
    // An in-flight login/sign-up verifies its own result before showing success.
    if(active&&!busy(active))window.closeModal(active,{force:true});
  }
  function resetRequestCurrent(generation){return active==='login-modal'&&resetMode&&resetGeneration===generation;}
  function init(){
    const form=byId('register-form');if(form)form.noValidate=true;
    byId('register-birth-date')?.addEventListener('input',updateContact);
    form?.addEventListener('input',event=>{event.target?.removeAttribute('aria-invalid');message('register-message-area','');});
    byId('reset-password-box')?.addEventListener('submit',event=>{event.preventDefault();if(typeof sendPasswordReset==='function')sendPasswordReset();});
    document.addEventListener('keydown',event=>{
      if(event.key!=='Tab'||!active)return;
      const modal=byId(active);if(!visible(modal))return;
      const tabbable=[...modal.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]')].filter(el=>el.getClientRects().length>0);
      if(!tabbable.length){event.preventDefault();return;}
      const first=tabbable[0],last=tabbable[tabbable.length-1],focused=document.activeElement;
      if(event.shiftKey&&(focused===first||!tabbable.includes(focused))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(focused===last||!modal.contains(focused))){event.preventDefault();first.focus();}
    });
  }
  window.ADPELAuthPresentation={isAuth,busy,opened,closed,setBusy,message,back,handleRegisterSubmit,registrationResult,explore,sessionChanged,toggleReset,resetRequestCurrent,getResetGeneration:()=>resetGeneration,isResetMode:()=>resetMode,isActive:id=>active===id};
  document.addEventListener('DOMContentLoaded',init);
})();
