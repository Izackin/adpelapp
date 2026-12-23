(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const status=$('editorial-status'), workspace=$('editorial-workspace'), list=$('editorial-list'), form=$('editorial-form'), more=$('editorial-more');
  const client=window.supabaseClient;
  const fields=['slug','title','summary','category','image','body','status'];
  let userId=null, generation=0, edit=null, offset=0, busy=false, scheduled=false;
  function message(text){status.textContent=text;}
  function clear(){workspace.hidden=true;list.replaceChildren();form.reset();form.hidden=true;edit=null;userId=null;generation++;offset=0;busy=false;}
  async function master(){
    const {data,error}=await client.auth.getUser();
    if(error||!data?.user) return null;
    const {data:profile,error:profileError}=await client.from('profiles').select('role').eq('id',data.user.id).maybeSingle();
    return !profileError&&profile?.role==='master'?data.user.id:null;
  }
  async function verify(epoch){
    const id=await master();
    if(epoch!==generation) return false;
    if(!id||id!==userId){clear();message('Acesso restrito à administração master. Entre novamente pelo aplicativo.');return false;}
    return true;
  }
  function setBusy(value){busy=value;for(const button of workspace.querySelectorAll('button'))button.disabled=value; }
  function open(row=null){
    edit=row;form.reset();
    for(const key of fields) if(row)form.elements.namedItem(key).value=row[key];
    form.elements.namedItem('slug').readOnly=!!row;
    $('editorial-heading').textContent=row?'Editar artigo':'Novo artigo';
    form.hidden=false;form.elements.namedItem('title').focus();
  }
  async function load(reset=true){
    if(busy||!userId)return;
    const epoch=generation;setBusy(true);
    try{
      if(!await verify(epoch))return;
      if(reset){offset=0;list.replaceChildren();}
      const {data,error}=await client.from('portal_articles').select('slug,title,summary,category,image,body,status,revision').order('updated_at',{ascending:false}).order('slug').range(offset,offset+49);
      if(epoch!==generation)return;
      if(error||!Array.isArray(data)){message('CMS indisponível. A migração editorial precisa ser validada e autorizada.');workspace.hidden=true;return;}
      for(const row of data){
        const button=document.createElement('button');button.type='button';button.textContent=(row.status==='published'?'Publicado · ':'Rascunho · ')+row.title;button.addEventListener('click',()=>open(row));list.append(button);
      }
      offset+=data.length;more.hidden=data.length<50;message('Acesso autorizado. '+offset+' artigo(s) carregado(s).');
    }catch{if(epoch===generation)message('Não foi possível carregar o CMS. Tente novamente.');}
    finally{if(epoch===generation)setBusy(false);}
  }
  async function initialize(){
    clear();message('Verificando acesso…');const epoch=generation;
    try{
      const id=await master();if(epoch!==generation)return;
      if(!id){message('Acesso restrito à administração master. Entre pelo aplicativo.');return;}
      userId=id;workspace.hidden=false;await load();
    }catch{if(epoch===generation)message('Não foi possível verificar seu acesso.');}
  }
  if(!client){message('Não foi possível iniciar a autenticação.');return;}
  $('editorial-new').addEventListener('click',()=>open());
  $('editorial-refresh').addEventListener('click',()=>load());
  more.addEventListener('click',()=>load(false));
  $('editorial-cancel').addEventListener('click',()=>{form.reset();form.hidden=true;edit=null;});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!userId)return;
    const payload=Object.fromEntries(fields.map(k=>[k,form.elements.namedItem(k).value.trim()]));
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug)||payload.title.length<5||payload.summary.length<15||payload.body.length<30){message('Revise os campos obrigatórios.');return;}
    if((payload.status==='published'||edit?.status==='published')&&!window.confirm(payload.status==='published'?'Publicar estas informações na internet?':'Retirar este artigo do portal público?'))return;
    const epoch=generation,current=edit;setBusy(true);
    try{
      if(!await verify(epoch))return;
      let query;
      if(current){delete payload.slug;query=client.from('portal_articles').update(payload).eq('slug',current.slug).eq('revision',current.revision);}
      else query=client.from('portal_articles').insert(payload);
      const {data,error}=await query.select('slug').maybeSingle();
      if(epoch!==generation)return;
      if(error||!data){message('Não foi possível salvar. Confira o endereço, as permissões e possíveis edições concorrentes.');return;}
      form.reset();form.hidden=true;edit=null;setBusy(false);await load();if(epoch===generation)message('Artigo salvo. A página pública e o sitemap refletem o status informado.');
    }catch{if(epoch===generation)message('Falha ao salvar. Tente novamente.');}
    finally{if(epoch===generation)setBusy(false);}
  });
  // Auth callback must not await Supabase while its own lock is held.
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(userId&&session?.user?.id!==userId)){clear();message('Sessão alterada.');}
    if(['SIGNED_IN','SIGNED_OUT','INITIAL_SESSION','USER_UPDATED'].includes(event)&&!scheduled){
      scheduled=true;setTimeout(()=>{scheduled=false;initialize();},0);
    }
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if(event.persisted)initialize();});
  initialize();
})();
