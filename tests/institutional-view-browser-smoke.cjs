// Browser smoke with an isolated simulated SDK. No production data or network.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const fixture=()=>{
  let id=null,role='user',callback,queryError=false,name='Congregação <img src=x onerror=alert(1)>',empty=false;
  window.reads=[];
  window.fixtureSession=(next,nextRole)=>{id=next;role=nextRole;callback?.(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null);};
  window.fixtureRole=value=>role=value;window.fixtureError=value=>queryError=value;window.fixtureEmpty=value=>empty=value;
  window.supabase={createClient(){
    return {auth:{
      async getUser(){return {data:{user:id?{id,user_metadata:{role:'master'}}:null},error:null};},
      onAuthStateChange(fn){callback=fn;return {data:{subscription:{unsubscribe(){}}}};}
    },from(table){
      window.reads.push(['from',table]);
      return {
        select(cols){window.reads.push(['select',table,cols]);return this;},
        eq(k,v){window.reads.push(['eq',table,k,v]);return this;},
        async single(){return {data:{role},error:null};},
        async maybeSingle(){return queryError?{data:null,error:{message:'simulated'}}:{data:empty?null:{id:'unit',slug:'adpel-santo-andre',name,active:true},error:null};}
      };
    }};
  }};
};
(async()=>{
  const server=http.createServer((req,res)=>{
    const target=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    fs.readFile(target,(err,data)=>{
      if(err){res.writeHead(404).end();return;}
      res.setHeader('Content-Type',{'.js':'application/javascript','.css':'text/css','.html':'text/html','.png':'image/png'}[path.extname(target)]||'application/octet-stream');
      res.end(data);
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.route('**/supabase.min.js',route=>route.fulfill({contentType:'application/javascript',body:'('+fixture.toString()+')()'}));
    await page.goto('http://127.0.0.1:'+server.address().port+'/institutional-admin.html');
    await page.getByText(/Não foi possível confirmar uma conta master/).waitFor();
    assert.equal(await page.locator('#institutional-content').isVisible(),false);
    await page.evaluate(()=>window.fixtureSession('ordinary','user'));
    await page.getByText(/Não foi possível confirmar uma conta master/).waitFor();
    assert.ok(!(await page.evaluate(()=>window.reads)).some(x=>x[1]==='congregations'));
    await page.evaluate(()=>window.fixtureSession('authorized','master'));
    await page.getByRole('heading',{name:'Congregação <img src=x onerror=alert(1)>',exact:true}).waitFor();
    assert.equal(await page.locator('#institutional-units img').count(),0);
    await page.getByText('Validação do banco pendente',{exact:true}).waitFor();
    assert.equal(await page.locator('.resource-card').count(),6);
    assert.equal(await page.locator('.resource-card button,.resource-card a').count(),0);
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
    }
    await page.evaluate(()=>window.fixtureError(true));await page.locator('#institutional-refresh').click();
    await page.getByText(/O cadastro não pôde ser consultado/).waitFor();
    assert.equal(await page.locator('#institutional-content').isVisible(),false);assert.equal(await page.locator('#institutional-units').textContent(),'');
    await page.evaluate(()=>{window.fixtureError(false);window.fixtureEmpty(true)});await page.locator('#gate-retry').click();
    await page.getByText(/Nenhuma unidade de referência ativa/).waitFor();
    await page.evaluate(()=>window.fixtureEmpty(false));await page.locator('#institutional-refresh').click();
    await page.getByRole('heading',{name:'Congregação <img src=x onerror=alert(1)>',exact:true}).waitFor();
    await page.evaluate(()=>window.fixtureRole('user'));await page.locator('#institutional-refresh').click();
    await page.getByText(/Não foi possível confirmar uma conta master/).waitFor();
    assert.equal(await page.locator('#institutional-units').textContent(),'');
    await page.evaluate(()=>window.fixtureSession('authorized','master'));
    await page.getByRole('heading',{name:'Congregação <img src=x onerror=alert(1)>',exact:true}).waitFor();
    await page.evaluate(()=>window.fixtureSession(null,'user'));
    await page.getByText(/Não foi possível confirmar uma conta master/).waitFor();
    assert.equal(await page.locator('#institutional-content').isVisible(),false);
    assert.equal(await page.locator('#institutional-units').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('Visão institucional: autorização, dados reais simulados, pendências, revogação e 320–1280 px OK.');
  }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
