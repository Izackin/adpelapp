// Optional browser smoke test using Playwright (no Supabase/network calls).
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),U=id(2),V=id(3),M=id(4);
const fixture=()=>{
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const A=id(1),U=id(2),V=id(3),M=id(4),B=id(5),W=id(6);let admin=true,cb,n=20;
 const row=(c,u)=>({church_id:c,church_slug:c===A?'a':'b',church_name:c===A?'Igreja A':'Igreja B',congregation_id:u,congregation_slug:u===null?null:'unit-'+u.slice(-1),congregation_name:'Unidade '+u?.slice(-1),can_manage_church:c===A&&admin,can_manage_congregation:c===A&&(admin||u===U)});
 const rows=()=>[row(A,null),row(A,U),row(A,V),row(B,null),row(B,W)];
 const members=[{id:M,church_id:A,congregation_id:U,full_name:'Ana <img src=x onerror=alert(1)>',status:'ativo',ecclesiastical_role_id:null,baptized:false,member_number:'001'},{id:id(10),church_id:B,congregation_id:W,full_name:'Ficha de outra igreja',status:'ativo'}],roles=[],moves=[];
 window.supabase={createClient(){return {auth:{onAuthStateChange(f){cb=f;},async signInWithPassword({email}){admin=email.startsWith('admin');const session={user:{id:admin?id(11):id(12)}};cb?.('SIGNED_IN',session);return {data:{session}}},async signOut(){cb?.('SIGNED_OUT',null);return {error:null}}},
 async rpc(name,p){if(name==='get_my_church_scopes')return {data:rows()};if(name==='resolve_my_church_scope')return {data:rows().filter(r=>r.church_id===p.p_church_id&&r.congregation_id===p.p_congregation_id)};
 if(name==='transfer_church_member'){const m=members.find(r=>r.id===p.p_member_id);moves.push({id:id(n++),church_id:p.p_church_id,member_id:m.id,from_congregation_id:m.congregation_id,to_congregation_id:p.p_to_congregation_id,request_id:p.p_request_id,created_at:new Date().toISOString()});m.congregation_id=p.p_to_congregation_id;return {data:m.id};}throw Error('RPC inesperada');},
 from(table){const data=table==='church_member_roles'?roles:table==='church_member_records'?members:moves,filters=[];let insertion,update,single=false,start=0,end=99;
 const q={select(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},is(k,v){return q.eq(k,v)},ilike(k,v){filters.push(r=>String(r[k]).toLowerCase().includes(v.slice(1,-1).toLowerCase()));return q},order(){return q},range(a,b){start=a;end=b;return q},insert(v){insertion=v;return q},update(v){update=v;return q},single(){single=true;return q},maybeSingle(){single=true;return q},then(resolve){let result=data.filter(r=>filters.every(f=>f(r)));if(insertion){const record={id:id(n++),...insertion};data.push(record);result=[record];}if(update)for(const r of result)Object.assign(r,update);return Promise.resolve({data:structuredClone(single?result[0]||null:result.slice(start,end+1)),error:null}).then(resolve)}};return q;}
 }}};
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
    await page.goto('http://127.0.0.1:'+server.address().port+'/homologacao/members.html');
    const click=label=>page.getByRole('button',{name:label,exact:true}).click();
    const login=async(email)=>{await page.locator('#login-email').fill(email);await page.locator('#login-password').fill('senha-teste');await click('Entrar');await page.locator('#scope-choice option').nth(1).waitFor({state:'attached'});};
    const choose=async(u)=>{await page.locator('#scope-choice').selectOption(A+'/'+u);await click('Consultar membros');await page.locator('#results').waitFor();};
    await login('admin@example.invalid');await choose(U);
    await page.getByRole('heading',{name:'Ana <img src=x onerror=alert(1)>',exact:true}).waitFor();
    assert.equal(await page.locator('#members img').count(),0);assert.equal(await page.getByText('Ficha de outra igreja').count(),0);
    await page.locator('#search-name').fill('inexistente');await click('Filtrar');await page.getByText('Nenhuma ficha encontrada nesta página.').waitFor();
    await click('Limpar');await page.getByRole('heading',{name:'Ana <img src=x onerror=alert(1)>',exact:true}).waitFor();
    await click('Novo cargo');await page.locator('#role-name').fill('Diácono teste');await click('Salvar cargo');await page.getByRole('heading',{name:'Diácono teste',exact:true}).waitFor();
    await click('Novo membro');await page.locator('#member-name').fill('Maria teste');await page.locator('#member-number').fill('002');await click('Salvar ficha');await page.getByText('Maria teste',{exact:true}).waitFor();
    const ana=page.locator('.member-row').filter({hasText:'Ana <img'});
    await ana.getByRole('button',{name:'Transferir'}).click();await page.locator('#transfer-to').selectOption(V);await click('Confirmar transferência');await page.getByText('Transferência confirmada.').waitFor();assert.equal(await ana.count(),0);
    await choose(V);await page.getByRole('heading',{name:'Ana <img src=x onerror=alert(1)>',exact:true}).waitFor();await click('Histórico');await page.getByText('Igreja A / Unidade 2 → Igreja A / Unidade 3').waitFor();
    for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);}
    await click('Sair');await login('local@example.invalid');await choose(U);
    assert.equal(await page.locator('#new-role').isVisible(),false);assert.equal(await page.getByRole('button',{name:'Transferir',exact:true}).count(),0);
    await click('Ver ficha');assert.equal(await page.locator('#member-number').isDisabled(),true);
    await page.locator('#member-name').fill('Maria editada');await click('Salvar ficha');await page.getByText('Maria editada',{exact:true}).waitFor();
    await click('Sair');assert.equal(await page.locator('#results').isVisible(),false);assert.deepEqual(errors,[]);
    console.log('Smoke de membros: isolamento, filtros, cargo, ficha, transferência, histórico, permissões e layout OK.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
