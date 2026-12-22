/* Browser integration using real GoTrue/PostgREST in the existing disposable suite.
 * No production URLs, credentials, or application data. The SDK is real; only
 * its public API URL/key are replaced at the test server with loopback config. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
export async function runPlatformBrowser({AUTH,REST,sql,account,password}){
  for(const endpoint of [AUTH,REST]){
    const u=new URL(endpoint);assert.equal(u.protocol,'http:');assert.equal(u.hostname,'127.0.0.1');assert.ok(u.port);
  }
  const {chromium}=require('playwright');
  const sdk=await readFile(process.env.ADPEL_BROWSER_SDK,'utf8');
  const ordinary=await account('browser-ordinary'),platform=await account('browser-platform');
  sql("insert into public.platform_admins(user_id,active) values (:'p',true);",{p:platform.id});
  const key='sb_publishable_local_browser_test';
  const server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,'http://127.0.0.1');
      const upstream=u.pathname.startsWith('/auth/v1/')?AUTH:u.pathname.startsWith('/rest/v1/')?REST:null;
      if(upstream){
        const headers={...req.headers};delete headers.host;delete headers.connection;delete headers['content-length'];delete headers['accept-encoding'];
        if(headers.authorization==='Bearer '+key)delete headers.authorization;
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const out=await fetch(upstream+u.pathname.slice(8)+u.search,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks),redirect:'manual'});
        const outHeaders=Object.fromEntries(out.headers);delete outHeaders['content-encoding'];delete outHeaders['content-length'];delete outHeaders['transfer-encoding'];
        res.writeHead(out.status,outHeaders);res.end(Buffer.from(await out.arrayBuffer()));return;
      }
      const p=resolve(root,'.'+u.pathname);
      if(!p.startsWith(root+sep)){res.writeHead(403).end();return;}
      let data=await readFile(p);
      if(u.pathname==='/supabase.js'){
        // Preserve the application client/session settings, change only test endpoint/credential.
        data=data.toString().replace(/const supabaseUrl = '[^']+';/,"const supabaseUrl = location.origin;").replace(/const supabaseAnonKey = '[^']+';/,"const supabaseAnonKey = '"+key+"';");
        assert.ok(data.includes('const supabaseUrl = location.origin;'));
      }
      res.setHeader('Content-Type',{'.js':'application/javascript','.css':'text/css','.html':'text/html'}[extname(p)]||'application/octet-stream');res.end(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await page.route('**/supabase.min.js',route=>route.fulfill({contentType:'application/javascript',body:sdk}));
    await page.goto(origin+'/platform-admin.html');
    await page.getByText('Entre no aplicativo com uma conta autorizada.',{exact:true}).waitFor();
    assert.equal(await page.locator('#catalog').isVisible(),false);
    assert.equal(await page.locator('#login').isVisible(),false);
    async function signIn(email){
      await page.evaluate(async({email,password})=>{
        const {error}=await window.supabaseClient.auth.signInWithPassword({email,password});
        if(error)throw Error(error.message);
      },{email,password});
    }
    await signIn('browser-ordinary@example.com');
    await page.getByText('Esta conta não possui autorização de administração da plataforma.').waitFor();
    assert.equal(await page.locator('#catalog').isVisible(),false);
    await signIn('browser-platform@example.com');
    await page.locator('#catalog').waitFor();
    await page.reload();
    await page.locator('#catalog').waitFor();
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    await page.locator('#church-list button').filter({hasText:'ADPEL'}).click();
    await page.locator('#church-title').waitFor();
    assert.equal(await page.locator('#configure').isVisible(),false);
    await click('Nova igreja');
    await page.locator('#creation-name').fill('Igreja browser sintética');
    await page.locator('#creation-slug').fill('igreja-browser-sintetica');
    await click('Criar rascunho');
    await page.getByRole('heading',{name:'Igreja browser sintética',exact:true}).waitFor();
    await page.getByText('0 de 4 itens registrados',{exact:true}).waitFor();
    await click('Identidade e módulos');await click('Editar configuração');
    await page.locator('#config-name').fill('Igreja browser preparada');
    await page.locator('#module-options input[value="agenda"]').check();
    await click('Salvar configuração');
    await page.getByText('Revisão 1',{exact:true}).waitFor();
    await click('Congregações');await click('Nova congregação');
    await page.locator('#creation-name').fill('Centro browser');
    await page.locator('#creation-slug').fill('igreja-browser-centro');
    await click('Criar congregação inativa');
    await page.getByRole('heading',{name:'Centro browser',exact:true}).waitFor();
    await click('Administradores');await click('Indicar administrador');
    await page.locator('#candidate-id').fill(ordinary.id);
    await page.locator('#candidate-confirm').check();await click('Registrar indicação');
    await page.getByText(ordinary.id,{exact:true}).waitFor();
    await click('Visão geral');await page.getByText('4 de 4 itens registrados',{exact:true}).waitFor();
    assert.equal(await page.locator('#church-state').textContent(),'Rascunho');
    await click('Auditoria');await page.getByRole('heading',{name:'Administrador indicado',exact:true}).waitFor();
    assert.equal(sql("select state from public.churches where slug='igreja-browser-sintetica';"),'draft');
    assert.equal(sql("select active from public.congregations where slug='igreja-browser-centro';"),'f');
    assert.equal(sql("select count(*) from public.church_memberships m join public.churches c on c.id=m.church_id where c.slug='igreja-browser-sintetica';"),'0');
    sql("update public.platform_admins set active=false where user_id=:'p';",{p:platform.id});
    await click('Atualizar sessão');
    await page.getByText('Esta conta não possui autorização de administração da plataforma.').waitFor();
    assert.equal(await page.locator('#catalog').isVisible(),false);
    assert.equal(await page.locator('#church-list').textContent(),'');
    assert.equal(await page.locator('#audit-list').textContent(),'');
    assert.equal(await page.locator('#preparation-content').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('PASS navegador real: sessão compartilhada, cadastro privado, configuração, indicação sem vínculo e revogação.');
  }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
