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
function renderBody(body){
  const out=[];let list=[],kind=null,paragraph=[];
  const flush=()=>{if(paragraph.length){out.push('<p>'+paragraph.map(inline).join('<br>')+'</p>');paragraph=[];}if(list.length){out.push('<'+kind+'>'+list.map(x=>'<li>'+inline(x)+'</li>').join('')+'</'+kind+'>');list=[];kind=null;}};
  for(const raw of body.replace(/\r\n/g,'\n').split('\n')){
    const line=raw.trim();if(!line){flush();continue;}
    const heading=/^(#{2,3}) +(.+)$/.exec(line);
    if(heading){flush();const level=heading[1].length;out.push('<h'+level+'>'+inline(heading[2])+'</h'+level+'>');continue;}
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
const header = '<header class="portal-header"><a class="portal-brand" href="/"><img src="/images/amenfy-mark.png" alt="" width="42" height="42">Amenfy</a><nav aria-label="Navegação"><a href="/blog/">Blog</a><a href="/noticias/">Notícias</a><a href="/pulpito-digital/">Púlpito</a><a class="portal-button" href="/">Abrir app</a></nav></header>';
const footer = '<footer class="portal-footer"><a href="/">Amenfy</a> · <a href="/blog/">Blog</a> · <a href="/noticias/">Notícias</a></footer>';
function html({title,description,path,body,photo='/images/amenfy-social.jpg',structured,robots='index,follow',type='website'}) {
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><meta name="robots" content="'+robots+'"><link rel="canonical" href="'+SITE+esc(path)+'"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+SITE+esc(path)+'"><meta property="og:type" content="'+type+'"><meta property="og:image" content="'+SITE+esc(photo)+'"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#123a68"><link rel="icon" href="/images/amenfy-favicon-32.png"><link rel="stylesheet" href="/portal.css">'+(structured?'<script type="application/ld+json">'+jsonLD(structured)+'</script>':'')+'</head><body class="portal-page">'+header+'<main class="portal-main">'+body+'</main>'+footer+'</body></html>';
}
function card(a) {return '<article class="portal-card"><a href="'+url(a)+'"><img src="'+image(a)+'" alt="" loading="lazy" width="640" height="320"><div><p class="portal-kicker">'+(a.category==='noticias'?'Notícias':'Guias')+' · '+date(a.published_at)+'</p><h2>'+esc(a.title)+'</h2><p>'+esc(a.summary)+'</p><span class="portal-link">Ler artigo →</span></div></a></article>';}
function response(status,type,body,noindex=false) {
  return {statusCode:status,headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(noindex?{'X-Robots-Tag':'noindex, nofollow'}:{})},body};
}
function errorPage(status) {
  const title=status===404?'Página não encontrada':'Conteúdo temporariamente indisponível';
  return response(status,'text/html',html({title,description:title,path:'/blog/',robots:'noindex,nofollow',body:'<h1>'+title+'</h1><p><a href="/blog/">Voltar ao blog</a></p>'}),true);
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
      const body='<article class="portal-article"><p class="portal-kicker">'+(a.category==='noticias'?'Notícias':'Guias')+'</p><h1>'+esc(a.title)+'</h1><p class="portal-lead">'+esc(a.summary)+'</p><time datetime="'+esc(a.published_at)+'">'+date(a.published_at)+'</time><img class="portal-cover" src="'+image(a)+'" alt="" width="960" height="480">'+renderBody(a.body)+'<aside class="portal-cta"><h2>Organize suas mensagens na Amenfy</h2><a href="/pulpito-digital/">Conheça o Púlpito Digital</a></aside><a href="/blog/">Todos os artigos</a></article>';
      result=response(200,'text/html',html({title:a.seo_title||a.title+' | Amenfy',description:a.seo_description||a.summary,path:url(a),body,photo:image(a),type:'article',structured:{'@context':'https://schema.org','@type':'Article',headline:a.title,description:a.summary,datePublished:a.published_at,dateModified:a.updated_at,image:SITE+image(a),mainEntityOfPage:SITE+url(a),author:{'@type':'Organization',name:'Amenfy',url:SITE},publisher:{'@type':'Organization',name:'Amenfy',logo:{'@type':'ImageObject',url:SITE+'/images/amenfy-icon-512.png'}}}}));
    }else{
      const news=path==='/noticias', filtered=news?rows.filter(a=>a.category==='noticias'):rows, title=news?'Notícias da Amenfy':'Blog Amenfy: guias para pregadores e igrejas',description=news?'Acompanhe as novidades da plataforma.':'Encontre guias práticos, recursos para pregadores e novidades da Amenfy.';
      result=response(200,'text/html',html({title,description,path:path+'/',robots:filtered.length?'index,follow':'noindex,follow',body:'<section class="portal-intro"><p class="portal-kicker">Conteúdo Amenfy</p><h1>'+title+'</h1><p>'+description+'</p></section><div class="portal-grid">'+(filtered.map(card).join('')||'<p>Ainda não há publicações.</p>')+'</div>'}),!filtered.length);
    }
    // A rewritten public URL can have event.path set to the function path; rawUrl is authoritative.
    if(direct && (!event.rawUrl || new URL(event.rawUrl).pathname.startsWith('/.netlify/'))) result.headers['X-Robots-Tag']='noindex, nofollow';
    if(event.httpMethod==='HEAD') result.body='';
    return result;
  }catch{return errorPage(503);}
}
exports.handler=event=>handle(event);
exports._test={handle,articles,html,renderBody,safeLink};
