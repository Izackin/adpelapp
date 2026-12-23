const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const base=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,1024]){
   const page=await browser.newPage({viewport:{width,height:800}});
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',route=>route.abort());
   await page.setContent('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:12px;background:#08111f;color:#e2e8f0;font:16px system-ui}button,input,textarea,select{font:inherit}</style><main id="pulpito-root"></main></html>');
   await page.addStyleTag({path:path.join(base,'pulpito.css')});
   await page.evaluate(()=>{
    window.activeUser='a';
    window.getCurrentUserInfo=()=>({user:{id:window.activeUser}});
    window.openModal=()=>{};
    window.records=[
     {id:'draft-a',user_id:'a',title:'Mensagem em preparação',reference:'João 3:16',model:'Livre',status:'draft',blocks:[{type:'Tópico',title:'Primeiro ponto',text:'Primeira explicação'}],revision:1,updated_at:'2026-12-21'},
     {id:'ready-a',user_id:'a',title:'Mensagem pronta',reference:'',model:'Livre',status:'ready',blocks:[],revision:1,updated_at:'2026-12-20'},
     {id:'draft-b',user_id:'b',title:'Mensagem privada da outra conta',reference:'',model:'Livre',status:'draft',blocks:[],revision:1,updated_at:'2026-12-22'}
    ];
    window.supabaseClient={from(table){
     const filters={},q={op:'select',data:null,select(){return this},eq(k,v){filters[k]=v;return this},order(){return this},range(a,b){return this.execute(a,b)},insert(data){this.op='insert';this.data=data;return this},update(data){this.op='update';this.data=data;return this},delete(){this.op='delete';return this},single(){return this.execute(0,0,true)},maybeSingle(){return this.single()},then(resolve,reject){return this.execute().then(resolve,reject)},async execute(a=0,b=999,one=false){
      let rows=[];
      if(table==='sermon_outlines'){
       rows=window.records.filter(x=>Object.entries(filters).every(([k,v])=>x[k]===v));
       if(this.op==='insert'){const row={...this.data,id:'new-'+window.records.length,revision:1,updated_at:'2026-12-23'};window.records.unshift(row);rows=[row]}
       if(this.op==='update'){rows.forEach(row=>Object.assign(row,this.data,{updated_at:'2026-12-23'}))}
       if(this.op==='delete'){window.records=window.records.filter(row=>!rows.includes(row))}
      }else if(table==='bible_translations'){rows=[{id:'acf',short_name:'ACF',name:'Tradução de teste'}]}
      else if(table==='bible_verses'){rows=[{verse:16,text:'Texto bíblico simulado para validar a interface.'}]}
      return {data:structuredClone(one?(rows[0]||null):rows.slice(a,b+1)),error:null};
     }};
     return q;
    }};
   });
   await page.addScriptTag({path:path.join(base,'js/bible-references.js')});await page.addScriptTag({path:path.join(base,'js/pulpito.js')});
   await page.evaluate(()=>window.ADPELPulpito.activate());
   await page.getByRole('button',{name:'Continuar escrevendo'}).waitFor();
   assert.equal(await page.getByText('Mensagem privada da outra conta',{exact:true}).count(),0);
   const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);
   await fit();
   await page.getByRole('button',{name:'Colar mensagem'}).click();
   await page.getByLabel('Mensagem',{exact:true}).fill('Tema: Nova mensagem\nTexto base: João 3:16\nIntrodução\nComeço\n\n1. Fé\nDesenvolvimento\nConclusão\nFinal');
   await page.getByRole('button',{name:'Conferir prévia'}).click();
   await page.getByText('Prévia · 3 partes',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Criar novo esboço'}).click();
   await page.getByLabel('Tema',{exact:true}).waitFor();
   assert.equal(await page.getByLabel('Tema',{exact:true}).inputValue(),'Nova mensagem');
   assert.equal(await page.locator('.pulpito-notebook-part').count(),3);
   await page.getByRole('button',{name:'+ Novo tópico',exact:true}).click();
   await page.locator('.pulpito-notebook-part').last().locator('input').fill('Extra');
   await page.locator('.pulpito-notebook-part').last().locator('textarea').fill('Minha anotação');
   assert.equal(await page.locator('.pulpito-notebook-part .pulpito-compact-menu').count(),0);
   await page.getByRole('button',{name:'Organizar',exact:true}).click();
   assert.equal(await page.locator('.pulpito-organize-part').count(),4);
   assert.equal(await page.locator('.pulpito-organize-part textarea').count(),0);
   await page.getByLabel('Opções da parte 4',{exact:true}).click();
   await page.getByRole('button',{name:'↑ Subir',exact:true}).click();
   assert.equal(await page.locator('.pulpito-organize-part').nth(2).locator('.pulpito-organize-title').innerText(),'Extra');
   await page.getByRole('button',{name:'Escrever',exact:true}).click();
   assert.equal(await page.locator('.pulpito-notebook-part').nth(2).locator('input').inputValue(),'Extra');
   await page.getByText('Inserir',{exact:true}).click();
   await page.getByText('Inserir passagem bíblica',{exact:true}).click();
   await page.getByLabel('Referência',{exact:true}).fill('João 3:16');
   await page.getByRole('button',{name:'Buscar texto ACF'}).click();
   await page.getByRole('button',{name:'Adicionar ao final da mensagem'}).click();
   assert.equal(await page.locator('.pulpito-notebook-part').count(),5);
   await page.getByRole('button',{name:'Ministrar',exact:true}).first().click();
   await page.getByRole('dialog',{name:'Modo pregação'}).waitFor();
   assert.equal(await page.locator('.pulpito-reader-tools').isVisible(),false);
   assert.equal(await page.locator('.pulpito-reader-progress progress').getAttribute('max'),'4');
   await page.getByRole('button',{name:'Próximo →'}).click();
   assert.match(await page.locator('.pulpito-reader-heading').innerText(),/Fé/);
   await page.getByRole('button',{name:'Ajustes',exact:true}).click();
   await page.getByRole('dialog',{name:'Ajustes de pregação'}).waitFor();
   assert.equal(await page.locator('.pulpito-reader-tools').isVisible(),true);
   assert.equal(await page.locator('.pulpito-reader-content').isVisible(),false);
   assert.equal(await page.locator('.pulpito-reader-content').evaluate(n=>n.inert),true);
   assert.equal(await page.locator('.pulpito-reader-settings').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(11, 20, 32)');
   assert.ok(await page.locator('.pulpito-reader-settings').evaluate(n=>n.getBoundingClientRect().height>=innerHeight-2));
   await page.getByRole('button',{name:'Aumentar letras',exact:true}).click();
   await page.getByRole('button',{name:'Voltar à pregação',exact:true}).click();
   assert.equal(await page.locator('.pulpito-reader-content').isVisible(),true);
   assert.equal(await page.locator('.pulpito-reader-content').evaluate(n=>n.inert),false);
   assert.match(await page.locator('.pulpito-reader-heading').innerText(),/Fé/);
   await page.getByRole('button',{name:'Ajustes',exact:true}).click();
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('.pulpito-reader-settings').isVisible(),false);
   await page.getByRole('button',{name:'Ajustes',exact:true}).click();
   await page.getByLabel('Ir para tópico').selectOption('3');
   assert.match(await page.locator('.pulpito-reader-heading').innerText(),/Conclusão/);
   assert.equal(await page.locator('.pulpito-reader-tools').isVisible(),false);
   await fit();
   await page.getByRole('button',{name:'Sair',exact:true}).click();
   await page.waitForFunction(()=>document.getElementById('pulpito-status')?.textContent==='Salvo na sua conta');
   const saved=await page.evaluate(()=>window.records.find(x=>x.title==='Nova mensagem'));
   assert.equal(saved.user_id,'a');assert.equal(saved.blocks.length,5);assert.match(saved.blocks[4].text,/Texto bíblico simulado/);
   await page.getByRole('button',{name:'← Mensagens',exact:true}).click();
   await page.getByText('Último rascunho',{exact:true}).waitFor();
   // Direct reading returns to the list, without leaving a draft editor open.
   await page.locator('.pulpito-resume').getByRole('button',{name:'Ministrar',exact:true}).click();
   await page.getByRole('dialog',{name:'Modo pregação'}).waitFor();
   await page.getByRole('button',{name:'Sair',exact:true}).click();
   assert.equal(await page.locator('.pulpito-notebook').count(),0);
   const total=await page.evaluate(()=>window.records.length);
   await page.getByRole('button',{name:'+ Novo esboço',exact:true}).click();
   await page.getByRole('button',{name:'← Mensagens',exact:true}).click();
   await page.getByText('Último rascunho',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.records.length),total);
   await page.evaluate(()=>{window.activeUser='b';window.ADPELPulpito.sessionChanged('b');window.ADPELPulpito.activate();});
   await page.getByRole('heading',{name:'Mensagem privada da outra conta',exact:true}).waitFor();
   assert.equal(await page.getByText('Nova mensagem',{exact:true}).count(),0);
   assert.deepEqual(errors,[]);await page.close();
   console.log('Púlpito 2.0: fluxos simulados aprovados em '+width+'px');
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
