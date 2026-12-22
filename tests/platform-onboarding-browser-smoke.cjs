// Optional browser smoke test using Playwright (no Supabase/network calls).
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const LEGACY='8ba1cae0-d8b2-4b5f-9502-9042437f3047';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fixture=()=>{
 const LEGACY='8ba1cae0-d8b2-4b5f-9502-9042437f3047';
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const legacy={id:LEGACY,slug:'adpel',name:'ADPEL',state:'legacy',revision:0,primary_color:null,secondary_color:null,desired_modules:null};
 const churches=[legacy],units=[{id:id(2),church_id:LEGACY,slug:'adpel-santo-andre',name:'Santo André',active:true}],candidates=[],audit=[];
 let admin=false,callback,userId=null;
 window.setMockRole=value=>{admin=value;};
 window.mockWrites=[];window.useMockSession=(id,isAdmin)=>{userId=id;admin=isAdmin;callback?.('SIGNED_IN',{user:{id:userId}});};window.loseNext=false;
 window.supabase={createClient(){
  return {auth:{onAuthStateChange(cb){callback=cb;return {data:{subscription:{unsubscribe(){}}}};},async getUser(){return {data:{user:userId?{id:userId}:null},error:null};},async signInWithPassword({email}){admin=email.startsWith('admin');userId=admin?id(6):id(7);const session={user:{id:userId}};callback?.('SIGNED_IN',session);return{data:{session}};},async signOut(){admin=false;userId=null;callback?.('SIGNED_OUT',null);return {error:null};}},
  async rpc(fn,p){
   if(fn==='is_platform_admin')return {data:admin};
   if(!admin)return {error:{code:'42501',message:'denied'}};
   if(fn==='platform_onboarding_catalog'){
    const source={churches,units,candidates,audit}[p.p_kind];return {data:structuredClone(source.filter(x=>p.p_kind==='churches'||x.church_id===p.p_church_id).slice(p.p_page*100,p.p_page*100+100))};
   }
   if(fn!=='platform_onboarding_command')throw Error('RPC inesperada '+fn);
   const {p_request_id:r,p_action:a,p_church_id:c,p_payload:v}=p;window.mockWrites.push(structuredClone(p));
   const prior=audit.find(x=>x.request_id===r);if(prior)return {data:structuredClone(prior.result)};
   let result={church_id:c},church=churches.find(x=>x.id===c);
   if(a==='create_church'){church={id:c,slug:v.slug,name:v.name,state:'draft',revision:0,primary_color:null,secondary_color:null,desired_modules:null};churches.push(church);result.state='draft';}
   else if(a==='configure_church'){Object.assign(church,{name:v.name,primary_color:v.primary_color,secondary_color:v.secondary_color,desired_modules:v.desired_modules,revision:v.expected_revision+1});result.revision=church.revision;}
   else if(a==='create_unit'){units.push({id:v.unit_id,church_id:c,slug:v.slug,name:v.name,active:false});Object.assign(result,{unit_id:v.unit_id,active:false});}
   else if(a==='rename_unit'){units.find(u=>u.id===v.unit_id&&u.church_id===c).name=v.name;Object.assign(result,{unit_id:v.unit_id,active:false});}
   else if(a==='propose_admin'){candidates.push({church_id:c,user_id:v.user_id,state:'proposed'});Object.assign(result,{user_id:v.user_id,state:'proposed'});}
   else if(a==='cancel_admin'){candidates.find(x=>x.church_id===c&&x.user_id===v.user_id).state='cancelled';Object.assign(result,{user_id:v.user_id,state:'cancelled'});}
   audit.unshift({request_id:r,church_id:c,actor_id:userId,action:a,input:structuredClone(v),result:structuredClone(result),created_at:new Date().toISOString()});
   if(window.loseNext){window.loseNext=false;throw Error('lost response');}
   return {data:result};
  }};
 }};
};
(async()=>{
  const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const target=path.resolve(root,'.'+pathname);
    if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    fs.readFile(target,(err,data)=>{if(err){res.writeHead(404).end();return;}res.setHeader('Content-Type',target.endsWith('.js')?'application/javascript':target.endsWith('.css')?'text/css':'text/html');res.end(data);});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.route('**/supabase.min.js',route=>route.fulfill({contentType:'application/javascript',body:'('+fixture.toString()+')()'}));
    await page.route('**/config.local.js',route=>route.fulfill({contentType:'application/javascript',body:"window.ADPEL_AGENDA_HOMOLOGATION_CONFIG={mode:'agenda-homologacao',url:'http://127.0.0.1:54321',key:'sb_publishable_demo'}"}));
    await page.goto('http://127.0.0.1:'+server.address().port+'/homologacao/platform.html');
    const click=label=>page.getByRole('button',{name:label,exact:true}).click();
    async function login(email){await page.locator('#login-email').fill(email);await page.locator('#login-password').fill('senha-teste');await click('Entrar');}
    await login('local@example.invalid');await page.getByText('Esta conta não possui autorização de administração da plataforma.').waitFor();assert.equal(await page.locator('#catalog').isVisible(),false);
    await click('Sair');await login('admin@example.invalid');await page.locator('#catalog').waitFor();
    await page.locator('#church-list button').filter({hasText:'ADPEL'}).click();await page.locator('#church-title').waitFor();assert.equal(await page.locator('#configure').isVisible(),false);await page.getByRole('heading',{name:'Organização em operação'}).waitFor();assert.equal(await page.locator('#preparation-status').isVisible(),false);
    await click('Congregações');await page.getByRole('heading',{name:'Santo André'}).waitFor();assert.equal(await page.locator('#new-unit').isVisible(),false);
    await click('Nova igreja');await page.locator('#creation-name').fill('Igreja <img src=x onerror=alert(1)>');await page.locator('#creation-slug').fill('igreja-teste');await click('Criar rascunho');
    await page.getByRole('heading',{name:'Igreja <img src=x onerror=alert(1)>',exact:true}).waitFor();assert.equal(await page.locator('#catalog img').count(),0);await page.getByText('0 de 4 itens registrados',{exact:true}).waitFor();
    await click('Consultar identidade visual');await click('Editar configuração');await page.locator('#config-name').fill('Igreja teste');await page.locator('#module-options input[value="agenda"]').check();await click('Salvar configuração');await page.getByText('Revisão 1',{exact:true}).waitFor();await click('Visão geral');await page.getByText('2 de 4 itens registrados',{exact:true}).waitFor();
    await click('Congregações');await click('Nova congregação');await page.locator('#creation-name').fill('Centro');await page.locator('#creation-slug').fill('igreja-teste-centro');await click('Criar congregação inativa');await page.getByRole('heading',{name:'Centro',exact:true}).waitFor();
    await click('Renomear');await page.locator('#rename-name').fill('Centro renovado');await click('Salvar nome');await page.getByRole('heading',{name:'Centro renovado',exact:true}).waitFor();
    await click('Administradores');await click('Indicar administrador');await page.locator('#candidate-id').fill(id(20));await page.locator('#candidate-confirm').check();await click('Registrar indicação');await page.getByText(id(20),{exact:true}).waitFor();await click('Visão geral');await page.getByText('4 de 4 itens registrados',{exact:true}).waitFor();assert.equal(await page.locator('#church-state').textContent(),'Rascunho');assert.match(await page.locator('#preparation-note').textContent(),/continua em rascunho/);for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overview overflow '+width);}await click('Revisar administrador indicado');
    await click('Cancelar indicação');await click('Confirmar cancelamento');await page.getByText('Cancelada',{exact:true}).waitFor();await click('Visão geral');await page.getByText('3 de 4 itens registrados',{exact:true}).waitFor();
    await click('Auditoria');await page.getByRole('heading',{name:'Indicação cancelada',exact:true}).waitFor();
    for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);}
    await click('Nova igreja');await page.locator('#creation-name').fill('Resposta perdida');await page.locator('#creation-slug').fill('resposta-perdida');await page.evaluate(()=>window.loseNext=true);await click('Criar rascunho');await page.locator('#pending-panel').waitFor();
    await click('Repetir mesma operação');await page.getByRole('heading',{name:'Resposta perdida',exact:true}).waitFor();assert.equal(await page.locator('#pending-panel').isVisible(),false);
    const writes=await page.evaluate(()=>window.mockWrites);assert.deepEqual(writes.at(-1),writes.at(-2));
    await click('Sair');assert.equal(await page.locator('#catalog').isVisible(),false);assert.equal(await page.locator('#audit-list').textContent(),'');assert.equal(await page.locator('#preparation-content').textContent(),'');assert.deepEqual(errors,[]);
    // The real route has the same shared SDK client; direct access denies unknown accounts.
    await page.goto('http://127.0.0.1:'+server.address().port+'/platform-admin.html');
    await page.getByText('Entre no aplicativo com uma conta autorizada.',{exact:true}).waitFor();
    assert.equal(await page.locator('#login').isVisible(),false);
    assert.equal(await page.locator('#catalog').isVisible(),false);
    await page.evaluate(()=>window.useMockSession('00000000-0000-4000-8000-000000000007',false));
    await page.getByText('Esta conta não possui autorização de administração da plataforma.').waitFor();
    assert.equal(await page.locator('#catalog').isVisible(),false);
    await page.evaluate(()=>window.useMockSession('00000000-0000-4000-8000-000000000006',true));
    await page.locator('#catalog').waitFor();
    await page.locator('#church-list button').filter({hasText:'ADPEL'}).click();
    await page.getByRole('heading',{name:'ADPEL',exact:true}).waitFor();
    await page.evaluate(()=>window.setMockRole(false));
    await click('Atualizar sessão');
    await page.getByText('Esta conta não possui autorização de administração da plataforma.').waitFor();
    assert.equal(await page.locator('#catalog').isVisible(),false);
    assert.equal(await page.locator('#church-list').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('Smoke central: autorização, legado, criação, configuração, congregações, indicação, auditoria, replay e responsividade OK.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
