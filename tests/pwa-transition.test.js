const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {shouldAnnounce,readSeen,markSeen,createUpdater,SEEN}=require('../js/pwa-transition');
const defaults={hostname:'amenfy.com.br',standalone:false,hadController:false,cacheNames:[],seen:false,home:true};

test('aviso só automático quando há indícios de instalação anterior, sem afetar novos visitantes',()=>{
  assert.equal(shouldAnnounce(defaults),false);
  assert.equal(shouldAnnounce({...defaults,standalone:true,cacheNames:['adpel-pwa-precache-amenfy-2']}),false);
  assert.equal(shouldAnnounce({...defaults,cacheNames:['adpel-pwa-precache']}),true);
  assert.equal(shouldAnnounce({...defaults,standalone:true,cacheNames:['adpel-pwa-precache-amenfy-1']}),true);
  assert.equal(shouldAnnounce({...defaults,standalone:true,hadController:true,hostname:'adpelsantoandre.netlify.app'}),true);
  assert.equal(shouldAnnounce({...defaults,standalone:true,hostname:'adpelsantoandre.netlify.app'}),false);
  assert.equal(shouldAnnounce({...defaults,cacheNames:['adpel-pwa-runtime'],seen:true}),false);
  assert.equal(shouldAnnounce({...defaults,cacheNames:['adpel-pwa-runtime'],home:false}),false);
  assert.equal(shouldAnnounce({...defaults,cacheNames:['adpel-push-diagnostics-v1']}),false);
});

test('somente a chave de ciência é escrita; falhas de storage são toleradas',()=>{
  const data=new Map([['auth-token','unchanged'],['draft','unchanged']]);
  const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  assert.equal(readSeen(storage),false);
  markSeen(storage);
  assert.equal(readSeen(storage),true);
  assert.deepEqual([...data],[['auth-token','unchanged'],['draft','unchanged'],[SEEN,'1']]);
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
  assert.equal(readSeen(blocked),false);assert.doesNotThrow(()=>markSeen(blocked));
});

function fixture() {
  const serviceWorker=new EventTarget();
  const calls=[];
  serviceWorker.controller={state:'activated'};
  const registration={active:serviceWorker.controller,waiting:null,installing:null,update:async()=>{calls.push('check')}};
  serviceWorker.register=async(url,options)=>{calls.push(['register',url,options]);return registration};
  return {serviceWorker,registration,calls};
}
test('checagem passiva encontra atualização mas não ativa nem recarrega',async()=>{
  const f=fixture();
  f.registration.waiting={postMessage:()=>f.calls.push('skip')};
  const u=createUpdater(f.serviceWorker,50);
  await u.check();
  assert.equal(f.calls.includes('skip'),false);
  assert.deepEqual(f.calls[0],['register','./sw.js',{scope:'./',updateViaCache:'none'}]);
  f.registration.waiting=null;
  await u.check();
  assert.equal(f.calls.includes('check'),true);
});
test('atualização explícita espera controllerchange, com um único envio',async()=>{
  const f=fixture();let release;
  f.registration.waiting={postMessage:message=>{f.calls.push(message);release=()=>f.serviceWorker.dispatchEvent(new Event('controllerchange'));}};
  const u=createUpdater(f.serviceWorker,100);
  let completed=false;
  const p=u.refresh();const p2=u.refresh();assert.equal(p,p2);
  p.then(()=>{completed=true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(completed,false);
  assert.deepEqual(f.calls[1],{type:'SKIP_WAITING'});
  release();await p;assert.equal(completed,true);
  assert.equal(f.calls.filter(x=>x.type==='SKIP_WAITING').length,1);
});

test('aguarda instalação e trata offline/timeout sem declarar atualização concluída',async()=>{
  const f=fixture();
  const worker=new EventTarget();worker.state='installing';f.registration.installing=worker;
  f.registration.waiting=null;
  const u=createUpdater(f.serviceWorker,100);
  const checking=u.check();
  await new Promise(resolve=>setImmediate(resolve));
  worker.state='installed';f.registration.installing=null;f.registration.waiting={};
  worker.dispatchEvent(new Event('statechange'));assert.equal(await checking,f.registration);
  f.registration.waiting={postMessage(){}};
  await assert.rejects(createUpdater(f.serviceWorker,10).refresh(),/UPDATE_TIMEOUT/);
  f.registration.waiting=null;f.registration.update=async()=>{throw Error('offline')};
  await assert.rejects(u.refresh(),/offline/);
});

test('interface contém aviso, controles e splash com saída de segurança; manifesto mantém id e escopo',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
  const html=read('index.html'),css=read('pwa-transition.css'),manifest=JSON.parse(read('manifest.json'));
  assert.match(html,/ADPEL agora é Amenfy!/);
  assert.match(html,/<dialog id="amenfy-transition"/);
  assert.match(html,/id="amenfy-transition-open"/);
  assert.match(html,/id="amenfy-transition-update"/);
  assert.match(html,/id="amenfy-transition-later"/);
  assert.match(html,/setTimeout\(hide, 2400\)/);
  assert.match(html,/Não limpe dados do navegador/);
  assert.match(css,/prefers|dialog|amenfy-transition/);
  assert.equal(manifest.id,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
  for(const icon of manifest.icons) assert.match(icon.src,/images\/amenfy-icon-/);
});
