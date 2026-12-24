const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8');
const seed=require('../lib/portal-seed.json');
test('home has no editorial cards or request; public links preserved',()=>{
 const html=read('index.html'),home=html.slice(html.indexOf('<!-- SECT: HOME -->'),html.indexOf('<!-- SECT: PALAVRA -->'));
 assert.doesNotMatch(home,/portal-feed|portal-home-cta|Notícias e conteúdo/);
 assert.match(html,/<a href="\/blog\/" data-blog-entry class="app-list-link"/);
 assert.match(html,/id="blog" class="app-hub app-blog hidden"/);
 assert.match(html,/href="\/pulpito-digital\/"/);
 assert.match(read('js/app-shell.js'),/blog: 'more'/);
 assert.equal((read('js/app-shell.js').match(/label: '/g)||[]).length,5);
});
function harness(){
 const elements=new Map(),links=[],timers=new Set(),calls=[];
 function el(tag='div'){return {tag,className:'',textContent:'',children:[],dataset:{},attributes:{},events:{},hidden:false,
  addEventListener(e,f){this.events[e]=f;},setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];},
  append(...args){this.children.push(...args);},replaceChildren(...args){this.children=args.flatMap(a=>a.tag==='fragment'?a.children:[a]);}}}
 const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id)};
 const filters=['all','blog','noticias'].map(value=>Object.assign(el('button'),{dataset:{blogFilter:value}}));
 const blog=get('blog');blog.querySelectorAll=()=>filters;
 links.push(el('a'));
 const ctx={document:{getElementById:get,querySelectorAll:()=>links,createElement:el,createDocumentFragment:()=>el('fragment')},
 window:{addEventListener(){},navigateTo(){}},AbortController,Intl,Date,
 fetch:(url,opts)=>new Promise((resolve,reject)=>{calls.push({url,opts,resolve,reject})}),
 setTimeout(fn){timers.add(fn);return fn;},clearTimeout(fn){timers.delete(fn);}};
 vm.createContext(ctx);vm.runInContext(read('js/portal-feed.js'),ctx);
 return {api:ctx.window.AmenfyBlog,get,calls,filters,links};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('loads only when visiting, filters items, sanitizes image and links',async()=>{
 const h=harness();assert.equal(h.calls.length,0);
 h.api.activate();h.api.activate();assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].url,'/portal-feed.json');assert.equal(h.calls[0].opts.credentials,'omit');
 h.calls[0].resolve({ok:true,json:async()=>[{...seed[0],image:'https://bad.example/a',title:'<img onerror=x>'},seed[2],{...seed[1],slug:'//evil.test'}]});
 await tick();
 assert.equal(h.get('portal-feed').children.length,2);
 const card=h.get('portal-feed').children[0];assert.equal(card.href,'/blog/'+seed[0].slug+'/');
 assert.equal(card.children[0].src,'/images/premium/bible-reading.webp');
 assert.equal(card.children[1].children[1].textContent,'<img onerror=x>');
 h.filters[2].events.click();assert.equal(h.get('portal-feed').children.length,1);
 assert.equal(h.get('blog-archive-link').href,'/noticias/');
 assert.equal(h.filters[2].attributes['aria-pressed'],'true');
 h.api.deactivate();assert.equal(h.get('portal-feed').children.length,0);
});
test('discard old response on leave, distinguish empty from failure, retry',async()=>{
 const h=harness();h.api.activate();h.api.deactivate();assert.equal(h.calls[0].opts.signal.aborted,true);
 h.api.activate();h.calls[0].resolve({ok:true,json:async()=>seed});await tick();assert.equal(h.get('portal-feed').children.length,0);
 h.calls[1].resolve({ok:false});await tick();assert.equal(h.get('blog-retry').hidden,false);
 assert.match(h.get('blog-status').textContent,/Não foi possível/);
 h.get('blog-retry').events.click();h.calls[2].resolve({ok:true,json:async()=>[]});await tick();
 assert.equal(h.get('blog-retry').hidden,true);assert.match(h.get('blog-status').textContent,/Ainda não há/);
});
