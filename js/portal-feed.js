(function(){
  'use strict';
  const section=document.getElementById('blog');
  const root=document.getElementById('portal-feed');
  if(!section||!root)return;
  const status=document.getElementById('blog-status');
  const retry=document.getElementById('blog-retry');
  const archive=document.getElementById('blog-archive-link');
  const filters=Array.from(section.querySelectorAll('[data-blog-filter]'));
  const entryLinks=Array.from(document.querySelectorAll('[data-blog-entry]'));
  const images=new Set(['bible-reading.webp','library-reading.webp','community-fellowship.webp','course-learning.webp','journey-path.webp']);
  const dateFormatter=new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  let active=false,filter='all',entries=null,request=null,revision=0;
  function normalize(items){
    if(!Array.isArray(items))throw Error('invalid feed');
    const seen=new Set();
    const rows=[];
    for(const item of items.slice(0,12)){
      if(!item||typeof item.slug!=='string'||item.slug.length>100||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)||seen.has(item.slug)
        ||typeof item.title!=='string'||!item.title.trim()||item.title.length>120
        ||typeof item.summary!=='string'||item.summary.length>300||!['blog','noticias'].includes(item.category)
        ||!Number.isFinite(Date.parse(item.published_at)))continue;
      seen.add(item.slug);rows.push({slug:item.slug,title:item.title,summary:item.summary,category:item.category,image:images.has(item.image)?item.image:'bible-reading.webp',published_at:item.published_at});
    }
    if(items.length&&!rows.length)throw Error('invalid feed rows');
    return rows;
  }
  function node(tag,className,text){
    const el=document.createElement(tag);
    if(className)el.className=className;
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function makeCard(item,index){
    const card=node('a','app-blog-card');
    card.href='/blog/'+item.slug+'/';
    const photo=node('img');
    photo.src='/images/premium/'+item.image;photo.alt='';photo.width=480;photo.height=270;
    photo.loading=index===0?'eager':'lazy';photo.decoding='async';
    const copy=node('div','app-blog-card-copy');
    const meta=node('div','app-blog-meta');
    const badge=node('span','app-blog-category',item.category==='noticias'?'Notícia':'Artigo');
    const time=node('time',null,dateFormatter.format(new Date(item.published_at)));time.dateTime=item.published_at;
    meta.append(badge,time);
    const heading=node('h3',null,item.title);
    const summary=node('p',null,item.summary);
    const read=node('span','app-blog-read','Ler publicação');
    const arrow=node('i','fas fa-arrow-right');arrow.setAttribute('aria-hidden','true');read.append(arrow);
    copy.append(meta,heading,summary,read);card.append(photo,copy);
    return card;
  }
  function render(){
    for(const button of filters)button.setAttribute('aria-pressed',String(button.dataset.blogFilter===filter));
    archive.href=filter==='noticias'?'/noticias/':'/blog/';
    if(entries===null)return;
    const rows=filter==='all'?entries:entries.filter(item=>item.category===filter);
    const fragment=document.createDocumentFragment();
    rows.forEach((item,index)=>fragment.append(makeCard(item,index)));
    root.replaceChildren(fragment);
    status.textContent=rows.length?'':filter==='all'?'Ainda não há publicações recentes.':'Nenhuma publicação recente nesta categoria. Consulte o arquivo completo.';
    retry.hidden=true;
  }
  async function load(){
    if(!active||request)return;
    const current=++revision,controller=new AbortController();
    request=controller;entries=null;root.replaceChildren();retry.hidden=true;
    status.textContent='Carregando publicações…';root.setAttribute('aria-busy','true');
    const timer=setTimeout(()=>controller.abort(),6000);
    try{
      const response=await fetch('/portal-feed.json',{cache:'no-store',credentials:'omit',signal:controller.signal});
      if(!response.ok)throw Error('unavailable');
      const result=normalize(await response.json());
      if(!active||revision!==current)return;
      entries=result;render();
    }catch{
      if(!active||revision!==current)return;
      status.textContent='Não foi possível carregar as publicações. Verifique sua conexão e tente novamente.';
      retry.hidden=false;
    }finally{
      clearTimeout(timer);
      if(revision===current){request=null;root.setAttribute('aria-busy','false');}
    }
  }
  function activate(){
    if(active)return;
    active=true;filter='all';entries=null;
    entryLinks.forEach(link=>link.setAttribute('aria-current','page'));
    render();void load();
  }
  function deactivate(){
    active=false;revision++;request?.abort();request=null;entries=null;
    entryLinks.forEach(link=>link.removeAttribute('aria-current'));
    root.setAttribute('aria-busy','false');root.replaceChildren();retry.hidden=true;
    status.textContent='';
  }
  for(const button of filters)button.addEventListener('click',()=>{if(!active)return;filter=button.dataset.blogFilter;render();});
  retry.addEventListener('click',()=>{void load();});
  window.addEventListener('online',()=>{if(active&&entries===null)void load();});
  for(const link of entryLinks)link.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||typeof window.navigateTo!=='function')return;
    event.preventDefault();window.navigateTo('blog');
  });
  window.AmenfyBlog={activate,deactivate};
})();
