'use strict';
const seed = require('../../lib/portal-seed.json');
const SITE = 'https://amenfy.com.br';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGES = new Set(['bible-reading.webp','library-reading.webp','community-fellowship.webp','course-learning.webp','journey-path.webp']);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jsonLD = obj => JSON.stringify(obj).replace(/</g,'\\u003c');
const url = a => '/blog/'+a.slug+'/';
const image = a => '/images/premium/'+(IMAGES.has(a.image)?a.image:'bible-reading.webp');
const date = value => new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(value));
const valid = (a,now) => a && SLUG.test(a.slug) && ['blog','noticias'].includes(a.category) && typeof a.title==='string' && typeof a.summary==='string' && typeof a.body==='string' && Number.isFinite(Date.parse(a.published_at)) && Date.parse(a.published_at)<=now && Number.isFinite(Date.parse(a.updated_at));
// Only a small, safe subset of Markdown; no arbitrary HTML or attributes.
function safeLink(raw){
  if(typeof raw!=='string'||/[\s\\<>\"']/.test(raw)||raw.startsWith('//'))return null;
  try{
    const u=new URL(raw,SITE);
    if(u.protocol!=='https:'||u.username||u.password)return null;
    if(u.origin===SITE){
      // Do not publish links into private app areas or arbitrary query strings.
      if(u.search||u.hash||!/^\/(?:|bible(?:\.html)?|harpa(?:\.html)?|pulpito-digital\/|noticias\/|blog\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?)$/.test(u.pathname))return null;
      return u.pathname;
    }
    if(!raw.startsWith('https://'))return null;
    return u.href;
  }catch{return null;}
}
function inline(text){
  const pattern=/\[([^\]\n]+)\]\(([^)\s]+)\)|https:\/\/[^\s<>"']+/g;
  let out='',at=0;
  for(const m of text.matchAll(pattern)){
    out+=esc(text.slice(at,m.index));
    const href=safeLink(m[2]||m[0]);
    out+=href?'<a href="'+esc(href)+'"'+(href.startsWith('https://')?' rel="noopener noreferrer"':'')+'>'+esc(m[1]||m[0])+'</a>':esc(m[0]);
    at=m.index+m[0].length;
  }
  return out+esc(text.slice(at));
}
function renderBody(body,outline){
  const out=[];let list=[],kind=null,paragraph=[];
  const flush=()=>{if(paragraph.length){out.push('<p>'+paragraph.map(inline).join('<br>')+'</p>');paragraph=[];}if(list.length){out.push('<'+kind+'>'+list.map(x=>'<li>'+inline(x)+'</li>').join('')+'</'+kind+'>');list=[];kind=null;}};
  for(const raw of body.replace(/\r\n/g,'\n').split('\n')){
    const line=raw.trim();if(!line){flush();continue;}
    const heading=/^(#{2,3}) +(.+)$/.exec(line);
    if(heading){flush();const level=heading[1].length;const id=outline?'section-'+(outline.length+1):null;if(outline)outline.push({id,level,text:heading[2]});out.push('<h'+level+(id?' id="'+id+'"':'')+'>'+inline(heading[2])+'</h'+level+'>');continue;}
    const bullet=/^(?:[-*•] +|([0-9]+)\. +)(.+)$/.exec(line);
    if(bullet){const next=bullet[1]?'ol':'ul';if(paragraph.length||(kind&&kind!==next))flush();kind=next;list.push(bullet[2]);continue;}
    if(list.length)flush();paragraph.push(line);
  }
  flush();return out.join('');
}
const PUBLIC_FIELDS='slug,title,summary,category,body,image,published_at,updated_at';
async function articles(fetcher=fetch,now=Date.now()) {
  // This is the same publishable browser configuration, never a privileged credential.
  const {supabaseUrl,supabaseAnonKey} = require('../../lib/portal-public-config.json');
  const list = []; let fields=PUBLIC_FIELDS+',seo_title,seo_description';
  for(let offset=0; ; offset+=100) {
    const endpoint = new URL(supabaseUrl+'/rest/v1/portal_articles');
    endpoint.search = new URLSearchParams({select:fields,status:'eq.published',published_at:'lte.'+new Date(now).toISOString(),order:'published_at.desc,slug.asc',limit:'100',offset:String(offset)});
    let res=await fetcher(endpoint,{headers:{apikey:supabaseAnonKey},signal:AbortSignal.timeout(7000)});
    let data=await res.json();
    if(offset===0 && !res.ok && ['42703','PGRST204'].includes(data?.code)){fields=PUBLIC_FIELDS;endpoint.searchParams.set('select',fields);res=await fetcher(endpoint,{headers:{apikey:supabaseAnonKey},signal:AbortSignal.timeout(7000)});data=await res.json();}
    // Before the migration is authorized, only the checked-in editorial articles exist.
    if(offset===0 && [404,400].includes(res.status) && ['PGRST205','42P01'].includes(data?.code)) return seed.filter(a=>valid(a,now));
    if(!res.ok || !Array.isArray(data)) throw new Error('Editorial source unavailable');
    list.push(...data.filter(a=>valid(a,now)));
    if(data.length<100) return list;
    if(offset>=9900) throw new Error('Editorial pagination limit reached');
  }
}
function header(active) {
  const nav=(href,label,key)=>'<a href="'+href+'"'+(active===key?' aria-current="page"':'')+'>'+label+'</a>';
  return '<a class="portal-skip" href="#portal-main">Ir para o conteúdo</a><header class="portal-header"><div class="portal-header-inner"><a class="portal-brand" href="/blog/" aria-label="Amenfy — Blog"><img src="/images/amenfy-mark.png" alt="" width="44" height="44"><span>Amenfy<span class="portal-brand-divider">/</span><small>Blog</small></span></a><nav aria-label="Navegação do portal">'+nav('/blog/','Blog','blog')+nav('/noticias/','Notícias','noticias')+nav('/pulpito-digital/','Púlpito Digital','pulpito')+'</nav><a class="portal-button portal-header-action" href="/">Abrir aplicativo <span aria-hidden="true">↗</span></a></div></header>';
}
const footer = '<footer class="portal-footer"><div class="portal-footer-inner"><a class="portal-brand" href="/blog/"><img src="/images/amenfy-mark.png" alt="" width="36" height="36"><span>Amenfy</span></a><p>Sua fé. Sua jornada.</p><nav aria-label="Navegação do rodapé"><a href="/">Aplicativo</a><a href="/blog/">Blog</a><a href="/noticias/">Notícias</a><a href="/pulpito-digital/">Púlpito Digital</a></nav></div></footer>';
function html({title,description,path,body,photo='/images/amenfy-social.jpg',structured,robots='index,follow',type='website',active='blog'}) {
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><meta name="robots" content="'+robots+'"><link rel="canonical" href="'+SITE+esc(path)+'"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+SITE+esc(path)+'"><meta property="og:type" content="'+type+'"><meta property="og:image" content="'+SITE+esc(photo)+'"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#091529"><link rel="icon" href="/images/amenfy-favicon-32.png"><link rel="stylesheet" href="/portal-public.css">'+(structured?'<script type="application/ld+json">'+jsonLD(structured)+'</script>':'')+'</head><body class="portal-page">'+header(active)+'<main id="portal-main" class="portal-main" tabindex="-1">'+body+'</main>'+footer+'</body></html>';
}
const category = a => a.category==='noticias'?'Notícia':'Artigo';
const readingTime = a => Math.max(1,Math.ceil(a.body.trim().split(/\s+/u).filter(Boolean).length/200));
function meta(a,{duration=false}={}) {
  return '<div class="portal-meta"><span class="portal-category'+(a.category==='noticias'?' portal-category-news':'')+'">'+category(a)+'</span><time datetime="'+esc(a.published_at)+'">'+date(a.published_at)+'</time>'+(duration?'<span>· '+readingTime(a)+' min de leitura</span>':'')+'</div>';
}
function cover(a,eager=false) {
  return '<img src="'+image(a)+'" alt="" width="960" height="540" '+(eager?'fetchpriority="high"':'loading="lazy"')+' decoding="async">';
}
function card(a,{level=3}={}) {
  const h='h'+level;
  return '<article class="portal-card"><a href="'+url(a)+'"><div class="portal-card-image">'+cover(a)+'</div><div class="portal-card-copy">'+meta(a)+'<'+h+'>'+esc(a.title)+'</'+h+'><p>'+esc(a.summary)+'</p><span class="portal-link">Ler publicação <span aria-hidden="true">↗</span></span></div></a></article>';
}
function featured(a) {
  return '<article class="portal-feature"><a class="portal-feature-link" href="'+url(a)+'"><div class="portal-feature-image">'+cover(a,true)+'<span class="portal-feature-label">Em destaque</span></div><div class="portal-feature-copy">'+meta(a,{duration:true})+'<h2>'+esc(a.title)+'</h2><p>'+esc(a.summary)+'</p><span class="portal-link portal-feature-action">Ler publicação <span aria-hidden="true">↗</span></span></div></a></article>';
}
function appPanel() {
  return '<aside class="portal-app-panel" aria-labelledby="portal-app-heading"><div class="portal-app-icon"><img src="/images/amenfy-mark.png" alt="" width="60" height="60"></div><div><h2 id="portal-app-heading">Leve a Amenfy com você.</h2><p>Estude a Bíblia, organize suas mensagens e acompanhe sua jornada cristã no aplicativo.</p></div><div class="portal-app-actions"><a class="portal-button" href="/">Abrir aplicativo <span aria-hidden="true">↗</span></a><a class="portal-text-link" href="/pulpito-digital/">Conhecer o Púlpito Digital <span aria-hidden="true">→</span></a></div></aside>';
}
function collection(rows,news) {
  const chosen=rows[0], rest=rows.slice(1), guides=rest.filter(a=>a.category==='blog'), updates=rest.filter(a=>a.category==='noticias');
  const group=(items,id,title,link='')=>items.length?'<section class="portal-section" id="'+id+'" aria-labelledby="'+id+'-title"><div class="portal-section-heading"><h2 id="'+id+'-title">'+title+'</h2>'+link+'</div><div class="portal-grid">'+items.map(a=>card(a)).join('')+'</div></section>':'';
  const archive= news ? group(rest,'noticias-recentes','Mais notícias') : '<div class="portal-collections'+(guides.length&&updates.length?' portal-collections-split':'')+'">'+group(guides,'artigos','Artigos e guias')+group(updates,'novidades','Notícias e novidades','<a class="portal-text-link" href="/noticias/">Ver notícias <span aria-hidden="true">→</span></a>')+'</div>';
  return '<section class="portal-intro"><div><h1>'+(news?'Notícias da <em>Amenfy</em>':'Blog <em>Amenfy</em>')+'</h1><p>'+(news?'Acompanhe novidades, atualizações e informações da plataforma.':'Guias para pregadores, recursos para igrejas e novidades da plataforma.')+'</p></div><nav class="portal-categories" aria-label="Categorias"><a href="/blog/"'+(!news?' aria-current="page"':'')+'>Todas</a><a href="/noticias/"'+(news?' aria-current="page"':'')+'>Notícias</a></nav></section>'+(chosen?featured(chosen)+archive:'<div class="portal-empty"><h2>Ainda não há publicações.</h2><p>Novos conteúdos aparecerão aqui quando forem publicados.</p><a class="portal-text-link" href="'+(news?'/blog/':'/')+'">'+(news?'Explorar o blog':'Abrir aplicativo')+' →</a></div>')+appPanel();
}
function articlePage(a,rows) {
  const isNews=a.category==='noticias', archive=isNews?'/noticias/':'/blog/', archiveLabel=isNews?'Notícias':'Blog';
  const outline=[], content=renderBody(a.body,outline);
  const index=outline.length?'<nav class="portal-outline" aria-label="Neste artigo"><h2>Neste artigo</h2><ol>'+outline.map(x=>'<li'+(x.level===3?' class="portal-outline-sub"':'')+'><a href="#'+x.id+'">'+esc(x.text)+'</a></li>').join('')+'</ol></nav>':'';
  const related=rows.filter(x=>x.slug!==a.slug).sort((x,y)=>Number(y.category===a.category)-Number(x.category===a.category)).slice(0,3);
  return '<article class="portal-story"><nav class="portal-breadcrumb" aria-label="Caminho de navegação"><a href="/blog/">Blog</a>'+(isNews?'<span aria-hidden="true">/</span><a href="/noticias/">Notícias</a>':'')+'<span aria-hidden="true">/</span><span aria-current="page">'+category(a)+'</span></nav><header class="portal-story-header">'+meta(a,{duration:true})+'<h1>'+esc(a.title)+'</h1><p class="portal-lead">'+esc(a.summary)+'</p><div class="portal-byline"><img src="/images/amenfy-mark.png" width="34" height="34" alt=""><span>Equipe Amenfy</span></div></header><div class="portal-story-cover">'+cover(a,true)+'</div><div class="portal-reading-layout'+(index?'':' portal-reading-solo')+'">'+index+'<div class="portal-prose">'+content+'<div class="portal-story-end"><a class="portal-text-link" href="'+archive+'">← Voltar para '+archiveLabel+'</a></div></div></div></article>'+appPanel()+(related.length?'<section class="portal-section portal-related" aria-labelledby="portal-related-heading"><div class="portal-section-heading"><h2 id="portal-related-heading">Continue explorando</h2><a href="/blog/" class="portal-text-link">Todas as publicações →</a></div><div class="portal-grid">'+related.map(x=>card(x)).join('')+'</div></section>':'');
}
function response(status,type,body,noindex=false) {
  return {statusCode:status,headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(noindex?{'X-Robots-Tag':'noindex, nofollow'}:{})},body};
}
function errorPage(status) {
  const title=status===404?'Página não encontrada':'Conteúdo temporariamente indisponível';
  return response(status,'text/html',html({title,description:title,path:'/blog/',robots:'noindex,nofollow',body:'<section class="portal-empty"><h1>'+title+'</h1><p><a class="portal-button" href="/blog/">Voltar ao blog</a></p></section>'}),true);
}
function route(event) {
  let path=event.path || '';
  if(event.rawUrl) {try {path=new URL(event.rawUrl).pathname;}catch{}}
  // Netlify may expose the rewritten path to legacy functions.
  if(path.startsWith('/.netlify/functions/portal/')) path=path.slice('/.netlify/functions/portal'.length);
  return path.replace(/\/$/,'') || '/';
}
async function handle(event,fetcher=fetch) {
  if(!['GET','HEAD'].includes(event.httpMethod)) return response(405,'text/plain','Método não permitido',true);
  const path=route(event);
  const match=/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  if(!match&&!['/blog','/noticias','/sitemap.xml','/portal-feed.json'].includes(path)) return errorPage(404);
  // Direct function URLs are not canonical and must never be indexed.
  const direct=String(event.rawUrl||'').includes('/.netlify/functions/') || String(event.path||'').startsWith('/.netlify/functions/');
  try {
    const rows=await articles(fetcher);
    let result;
    if(path==='/sitemap.xml'){
      const entries=[['/'],['/pulpito-digital/'],...(rows.length?[['/blog/']]:[]),...(rows.some(a=>a.category==='noticias')?[['/noticias/']]:[]),...rows.map(a=>[url(a),new Date(a.updated_at).toISOString()])];
      result=response(200,'application/xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+entries.map(([p,d])=>'<url><loc>'+esc(SITE+p)+'</loc>'+(d?'<lastmod>'+d+'</lastmod>':'')+'</url>').join('')+'</urlset>');
    }else if(path==='/portal-feed.json'){
      result=response(200,'application/json',JSON.stringify(rows.slice(0,12).map(({slug,title,summary,category,image,published_at})=>({slug,title,summary,category,image,published_at}))),true);
    }else if(match){
      const a=rows.find(r=>r.slug===match[1]);
      if(!a) return errorPage(404);
      const body=articlePage(a,rows);
      result=response(200,'text/html',html({title:a.seo_title||a.title+' | Amenfy',description:a.seo_description||a.summary,path:url(a),body,photo:image(a),type:'article',active:a.category==='noticias'?'noticias':'blog',structured:{'@context':'https://schema.org','@type':'Article',headline:a.title,description:a.summary,datePublished:a.published_at,dateModified:a.updated_at,image:SITE+image(a),mainEntityOfPage:SITE+url(a),author:{'@type':'Organization',name:'Amenfy',url:SITE},publisher:{'@type':'Organization',name:'Amenfy',logo:{'@type':'ImageObject',url:SITE+'/images/amenfy-icon-512.png'}}}}));
    }else{
      const news=path==='/noticias', filtered=news?rows.filter(a=>a.category==='noticias'):rows, title=news?'Notícias da Amenfy':'Blog Amenfy: guias para pregadores e igrejas',description=news?'Acompanhe as novidades da plataforma.':'Encontre guias práticos, recursos para pregadores e novidades da Amenfy.';
      result=response(200,'text/html',html({title,description,path:path+'/',active:news?'noticias':'blog',robots:filtered.length?'index,follow':'noindex,follow',body:collection(filtered,news)}),!filtered.length);
    }
    // A rewritten public URL can have event.path set to the function path; rawUrl is authoritative.
    if(direct && (!event.rawUrl || new URL(event.rawUrl).pathname.startsWith('/.netlify/'))) result.headers['X-Robots-Tag']='noindex, nofollow';
    if(event.httpMethod==='HEAD') result.body='';
    return result;
  }catch{return errorPage(503);}
}
exports.handler=event=>handle(event);
exports._test={handle,articles,html,renderBody,safeLink};
