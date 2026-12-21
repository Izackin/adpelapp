// Optional browser smoke test using Playwright (no Supabase/network calls).
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333',E='44444444-4444-4444-8444-444444444444';
const fixture=()=>{
  const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333',E='44444444-4444-4444-8444-444444444444';
  const scope=(id,slug,manage)=>({church_id:id,church_slug:slug,church_name:'Igreja '+slug.toUpperCase(),congregation_id:null,congregation_slug:null,can_manage_church:manage,can_manage_congregation:false});
  const rows=[scope(A,'a',true),scope(B,'b',false)];
  const day=new Date().toISOString().slice(0,10);
  const records=[{id:E,church_id:A,congregation_id:null,title:'Culto A <img src=x onerror=alert(1)>',event_date:day,is_active:true,is_published:true,visibility:'public',category:'culto'},
    {id:'55555555-5555-4555-8555-555555555555',church_id:B,congregation_id:null,title:'Culto B',event_date:day,is_active:true,is_published:true,visibility:'public',category:'culto'}];
  const anns=[],pres=[];let callback;
  window.supabase={createClient(url,key,options){
    window.mockConfig={url,key,options};
    const auth={onAuthStateChange(cb){callback=cb;return {}},async signInWithPassword(){const session={user:{id:U}};callback?.('SIGNED_IN',session);return {data:{session}};},async signOut(){callback?.('SIGNED_OUT',null);return {error:null};}};
    return {auth,rpc:async(name,p)=>{
      if(name==='get_my_church_scopes')return {data:rows};
      if(name==='resolve_my_church_scope')return {data:rows.filter(r=>r.church_id===p.p_church_id&&r.congregation_id===p.p_congregation_id)};
      const id=rows.find(r=>r.church_slug===p.p_church_slug)?.church_id;
      if(name==='list_public_church_events')return {data:records.filter(r=>r.church_id===id&&r.is_published&&r.visibility==='public')};
      if(name==='list_public_church_announcements')return {data:[]};
      throw Error('unexpected RPC '+name);
    },from(table){
      const data=table==='church_agenda_events'?records:table==='church_agenda_announcements'?anns:pres;
      const filters=[];let insert,update,del=false,single=false;
      const q={select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},is(k,v){return q.eq(k,v)},in(k,ids){filters.push(r=>ids.includes(r[k]));return q},lte(){return q},or(){return q},order(){return q},limit(){return q},insert(v){insert=v;return q},update(v){update=v;return q},delete(){del=true;return q},single(){single=true;return q},maybeSingle(){single=true;return q},then(resolve){
        const matches=data.filter(r=>filters.every(f=>f(r)));
        let result=matches;
        if(insert){const r={id:'77777777-7777-4777-8777-777777777777',user_id:U,...insert};data.push(r);result=[r];}
        if(update){for(const r of matches)Object.assign(r,update);}
        if(del)for(const r of matches)data.splice(data.indexOf(r),1);
        return Promise.resolve({data:single?result[0]||null:result,error:null}).then(resolve);
      }};return q;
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
    const url='http://127.0.0.1:'+server.address().port+'/homologacao/agenda.html';
    await page.goto(url);
    await page.locator('#church-slug').fill('a');await page.locator('#public-unit').selectOption('root');
    const from=await page.locator('#from').inputValue();
    await page.getByRole('button',{name:'Consultar agenda'}).click();
    await page.getByText('Culto A <img src=x onerror=alert(1)>',{exact:true}).waitFor();
    assert.equal(await page.locator('#events img').count(),0);
    await page.locator('#email').fill('teste@example.invalid');await page.locator('#password').fill('senha-teste');
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    await page.locator('#scope-choice option').nth(1).waitFor({state:'attached'});
    await page.locator('#scope-choice').selectOption(A+'/matriz');await page.locator('#mode').selectOption('admin');
    await page.getByRole('button',{name:'Consultar agenda'}).click();
    await page.getByRole('button',{name:'Novo evento'}).click();
    await page.locator('#title').fill('Rascunho teste');await page.locator('#event-date').fill(from);
    await page.getByRole('button',{name:'Salvar na homologação'}).click();
    await page.getByText('Rascunho teste',{exact:true}).waitFor();
    await page.locator('#scope-choice').selectOption(B+'/matriz');
    assert.equal(await page.locator('#results').isVisible(),false);
    await page.getByRole('button',{name:'Consultar agenda'}).click();
    await page.getByText('Culto B',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Novo evento'}).isVisible(),false);
    await page.getByRole('button',{name:'Confirmar presença'}).click();
    await page.getByRole('button',{name:'Cancelar presença'}).waitFor();
    await page.getByRole('button',{name:'Cancelar presença'}).click();
    await page.getByRole('button',{name:'Confirmar presença'}).waitFor();
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
    }
    await page.getByRole('button',{name:'Sair',exact:true}).click();
    await page.locator('#login').waitFor();assert.equal(await page.locator('#results').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('Browser smoke passed (visitor, admin draft, scope change, attendance, logout, 320/390/768/1280px).');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});