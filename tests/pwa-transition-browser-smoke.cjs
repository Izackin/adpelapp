const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const mark=fs.readFileSync(path.join(root,'images/amenfy-mark.png')).toString('base64');
const dialog=html.match(/<dialog id="amenfy-transition"[\s\S]*?<\/dialog>/)[0]
  .replace('images/amenfy-mark.png','data:image/png;base64,'+mark);
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,1024]){
   const page=await browser.newPage({viewport:{width,height:720}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>route.abort());
   await page.setContent('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><body><button id="amenfy-transition-open">Atualização do aplicativo</button>'+dialog+'</body></html>');
   await page.addStyleTag({path:path.join(root,'pwa-transition.css')});
   await page.evaluate(()=>{
    const storage=new Map([['simulated-draft','preserve']]);
    Object.defineProperty(window,'localStorage',{value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},configurable:true});
    Object.defineProperty(window,'sessionStorage',{value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},configurable:true});
    Object.defineProperty(window,'caches',{value:{keys:async()=>['adpel-pwa-precache']},configurable:true});
    const sw=new EventTarget();sw.controller={state:'activated'};
    sw.register=async()=>({active:sw.controller,waiting:null,installing:null,update:async()=>{throw Error('simulated offline')}});
    Object.defineProperty(navigator,'serviceWorker',{value:sw,configurable:true});
    Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
   });
   await page.addScriptTag({path:path.join(root,'js/pwa-transition.js')});
   await page.getByRole('dialog').waitFor();
   assert.equal(await page.getByRole('heading',{name:'ADPEL agora é Amenfy!'}).isVisible(),true);
   const dimensions=await page.locator('#amenfy-transition').boundingBox();
   assert.ok(dimensions.x>=0&&dimensions.x+dimensions.width<=width+1);
   assert.equal(await page.locator('.amenfy-transition-mark').evaluate(img=>img.complete&&img.naturalWidth===512),true);
   await page.getByRole('button',{name:'Atualizar meu aplicativo'}).click();
   await page.getByText(/Não foi possível confirmar a atualização/).waitFor();
   assert.equal(await page.getByRole('button',{name:'Continuar agora'}).isEnabled(),true);
   await page.getByRole('button',{name:'Continuar agora'}).click();
   assert.equal(await page.getByRole('dialog').isVisible(),false);
   assert.equal(await page.evaluate(()=>localStorage.getItem('simulated-draft')),'preserve');
   assert.equal(await page.evaluate(()=>localStorage.getItem('amenfy-transition-v1-seen')),'1');
   await page.getByRole('button',{name:'Atualização do aplicativo'}).click();
   await page.getByRole('dialog').waitFor();
   await page.getByText('Ainda aparece o ícone ou nome ADPEL?').click();
   await page.getByText('Não limpe dados do navegador.',{exact:false}).waitFor();
   await page.keyboard.press('Escape');
   assert.equal(await page.getByRole('dialog').isVisible(),false);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'amenfy-transition-open');
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PWA transition: diálogo, atualização com falha, consentimento, preservação e layout 320/390/1024px OK.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
