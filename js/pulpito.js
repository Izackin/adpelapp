(function(){
'use strict';
const TYPES=['Introdução','Contexto bíblico','Tópico','Subtópico','Referência bíblica','Frase de impacto','Ilustração','Aplicação prática','Conclusão','Apelo','Nota pessoal'];
const MODELS={'Livre':[],'Temática':['Introdução','Tópico','Tópico','Aplicação prática','Conclusão'],'Expositiva':['Contexto bíblico','Introdução','Tópico','Tópico','Aplicação prática','Conclusão'],'Textual':['Introdução','Tópico','Tópico','Conclusão'],'Evangelística':['Introdução','Tópico','Aplicação prática','Apelo'],'Estudo bíblico / EBD':['Contexto bíblico','Tópico','Aplicação prática','Conclusão']};
const MAX=60;
function block(type){if(!TYPES.includes(type))throw Error('Tipo inválido');return {type,title:'',text:''};}
function newOutline(model){if(!Object.hasOwn(MODELS,model))throw Error('Modelo inválido');return {title:'',reference:'',model,status:'draft',blocks:MODELS[model].map(block)};}
function move(blocks,a,b){const copy=blocks.slice();if([a,b].every(i=>Number.isInteger(i)&&i>=0&&i<copy.length))copy.splice(b,0,copy.splice(a,1)[0]);return copy;}
function payload(d){if(!Object.hasOwn(MODELS,d.model)||!['draft','ready'].includes(d.status)||!Array.isArray(d.blocks)||d.blocks.length>MAX)throw Error('Esboço inválido');const str=(v,n)=>{if(typeof v!=='string'||v.length>n)throw Error('Limite de texto excedido');return v;};return {title:str(d.title,200),reference:str(d.reference,200),model:d.model,status:d.status,blocks:d.blocks.map(b=>({...block(b.type),title:str(b.title,200),text:str(b.text,12000)}))};}

const FORMAT='PULPITO/1', HEAD=['formato','tema','texto_base','modelo','situacao','ordem','tipo','titulo','conteudo'];
const FILE_MAX=4*1024*1024;
const lf=s=>s.replace(/\r\n?/g,'\n');
function portable(d){
 const p=payload(d);
 for(const x of [p.title,p.reference,...p.blocks.map(b=>b.title)])if(/[\r\n]/.test(x))throw Error('Tema, referência e títulos dos blocos devem ter uma única linha.');
 if(new TextEncoder().encode(JSON.stringify(p.blocks)).length>850000)throw Error('O conteúdo ultrapassa o limite de tamanho do esboço.');
 return p;
}
function source(s){if(typeof s!=='string'||new TextEncoder().encode(s).length>FILE_MAX)throw Error('Arquivo maior que 4 MB.');return lf(s.replace(/^\uFEFF/,''));}
function toTXT(d){
 const p=portable(d), lines=[FORMAT,'TEMA: '+p.title,'TEXTO BASE: '+p.reference,'MODELO: '+p.model,'SITUAÇÃO: '+p.status];
 for(const b of p.blocks){lines.push('## '+b.type+' | '+b.title,...lf(b.text).split('\n').map(x=>/^(\\|## )/.test(x)?'\\'+x:x));}
 return lines.join('\n');
}
function fromTXT(s){
 const lines=source(s).split('\n');
 if(lines.shift()!==FORMAT)throw Error('Cabeçalho TXT inválido. Use o modelo PULPITO/1.');
 const take=prefix=>{const l=lines.shift();if(typeof l!=='string'||!l.startsWith(prefix))throw Error('Campo obrigatório: '+prefix);return l.slice(prefix.length);};
 const d={title:take('TEMA: '),reference:take('TEXTO BASE: '),model:take('MODELO: '),status:take('SITUAÇÃO: '),blocks:[]};
 let current=null,content=[];
 const flush=()=>{if(current){current.text=content.join('\n');d.blocks.push(current);if(d.blocks.length>MAX)throw Error('Máximo de 60 blocos.');}};
 for(const l of lines){
  if(l.startsWith('## ')){flush();const idx=l.indexOf(' | ',3);if(idx<0)throw Error('Bloco inválido: use ## Tipo | Título.');current={...block(l.slice(3,idx)),title:l.slice(idx+3)};content=[];}
  else if(current)content.push(/^\\(\\|## )/.test(l)?l.slice(1):l);
  else if(l!=='')throw Error('Conteúdo antes do primeiro bloco.');
 }
 flush();return portable(d);
}
const risky=s=>/^\s*[=+\-@]/u.test(s)||/^[\t\r\n]/.test(s);
function shield(s){return s.startsWith("'")||risky(s)?"'"+s:s;}
function unshield(s){return s.startsWith("''")||(s.startsWith("'")&&risky(s.slice(1)))?s.slice(1):s;}
function toCSV(d){
 const p=portable(d),meta=[FORMAT,p.title,p.reference,p.model,p.status];
 const rows=p.blocks.length?p.blocks.map((b,i)=>[...meta,String(i+1),b.type,b.title,b.text]):[[...meta,'0','','','']];
 return '\uFEFF'+[HEAD,...rows].map(r=>r.map(s=>'"'+shield(s).replace(/"/g,'""')+'"').join(';')).join('\r\n');
}
function csvRows(s){
 const input=source(s),rows=[];let row=[],cell='',state=0; // 0 start, 1 unquoted, 2 quoted, 3 closed
 const push=()=>{row.push(cell);cell='';state=0;if(row.length>HEAD.length)throw Error('Colunas CSV excedentes.');};
 const finish=()=>{push();rows.push(row);row=[];if(rows.length>MAX+1)throw Error('Máximo de 60 blocos.');};
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(state===2){if(c==='"'){if(input[i+1]==='"'){cell+='"';i++;}else state=3;}else cell+=c;continue;}
  if(c===';'){push();continue;}
  if(c==='\n'){finish();continue;}
  if(state===3)throw Error('CSV inválido após aspas.');
  if(c==='"'){if(state!==0)throw Error('Aspas CSV inválidas.');state=2;continue;}
  cell+=c;state=1;
 }
 if(state===2)throw Error('Aspas CSV não fechadas.');
 if(row.length||cell!==''||state!==0)finish();
 return rows;
}
function fromCSV(s){
 const rows=csvRows(s);
 if(JSON.stringify(rows.shift())!==JSON.stringify(HEAD)||!rows.length)throw Error('Cabeçalho CSV inválido. Use o modelo exportado pelo Púlpito.');
 const values=rows.map(r=>{if(r.length!==HEAD.length)throw Error('Cada linha deve ter 9 colunas.');return r.map(unshield);});
 const [format,title,reference,model,status]=values[0];
 if(format!==FORMAT)throw Error('Versão de arquivo incompatível.');
 const d={title,reference,model,status,blocks:[]};
 for(const [i,r] of values.entries()){
  if(JSON.stringify(r.slice(0,5))!==JSON.stringify(values[0].slice(0,5)))throw Error('O CSV deve conter apenas um esboço e os mesmos dados em todas as linhas.');
  if(values.length===1&&r[5]==='0'&&r.slice(6).every(x=>x===''))break;
  if(r[5]!==String(i+1))throw Error('A ordem dos blocos deve ser sequencial, começando em 1.');
  d.blocks.push({...block(r[6]),title:r[7],text:r[8]});
 }
 return portable(d);
}
function parseImport(s){const raw=source(s);return raw.startsWith(FORMAT+'\n')?fromTXT(raw):fromCSV(raw);}
function sample(){return {title:'Tema da mensagem',reference:'2 Timóteo 2:22-26',model:'Livre',status:'draft',blocks:[{type:'Introdução',title:'Apresentação',text:'Escreva sua introdução.'},{type:'Tópico',title:'Primeiro ponto',text:'Desenvolva a ideia aqui.'},{type:'Aplicação prática',title:'Como viver isso?',text:'Inclua uma aplicação.'},{type:'Conclusão',title:'Encerramento',text:'Retome a mensagem central.'}]};}


function preachingSections(blocks){
 const groups=[];let group=null;
 for(const [index,b] of blocks.entries()){
  if(!b.title.trim()&&!b.text.trim())continue;
  const boundary=b.type==='Tópico'||b.type==='Conclusão'||(b.type==='Apelo'&&group?.kind!=='Conclusão'&&group?.kind!=='Apelo');
  if(!group||boundary){group={kind:boundary?b.type:'Introdução',title:boundary?(b.title.trim()||b.type):'Introdução e contexto',blocks:[]};groups.push(group);}
  group.blocks.push({...b,index});
 }
 return groups;
}

if(typeof module!=='undefined'&&module.exports){module.exports={newOutline,block,move,payload,toTXT,fromTXT,toCSV,fromCSV,parseImport,sample,preachingSections};return;}
let owner=null,epoch=0,draft=null,dirty=false,saving=false,timer=null,busy=false,loaded=false,rows=[],page=0,notice='',message='',search='',importing=false,preview=null,importError='',importText='',importGeneration=0;
let reader=null,readerFont=24;
const root=()=>document.getElementById('pulpito-root');
const uid=()=>getCurrentUserInfo().user?.id||null;
const valid=(e,u)=>epoch===e&&owner===u&&uid()===u;
const db=()=>window.supabaseClient.from('sermon_outlines');
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function btn(text,fn,cls=''){const n=el('button',text,'pulpito-button '+cls);n.type='button';n.addEventListener('click',fn);return n;}
function field(label,value,fn,multi=false,max=200,placeholder=''){const w=el('label',undefined,'pulpito-field'),n=el(multi?'textarea':'input');if(multi)n.rows=4;else n.type='text';n.maxLength=max;n.placeholder=placeholder;n.value=value;n.addEventListener('input',()=>fn(n.value));w.append(el('span',label),n);return w;}
function select(label,choices,value,fn){const w=el('label',undefined,'pulpito-field'),n=el('select');for(const [v,t] of choices){const o=el('option',t);o.value=v;n.append(o);}n.value=value;n.addEventListener('change',()=>fn(n.value));w.append(el('span',label),n);return w;}
const choices=a=>a.map(x=>[x,x]);
function status(s){message=s;const n=document.getElementById('pulpito-status');if(n)n.textContent=s;}
function sessionChanged(u){if(u===owner)return;closeReader();owner=u;++epoch;clearTimeout(timer);timer=null;draft=null;dirty=false;saving=false;busy=false;loaded=false;rows=[];page=0;notice='';message='';search='';importing=false;preview=null;importError='';importText='';++importGeneration;root()?.replaceChildren();}
function schedule(){dirty=true;status('Alterações não salvas');clearTimeout(timer);timer=setTimeout(save,900);}
async function save(){
 if(saving)return;
 clearTimeout(timer);timer=null;
 if(!draft||!dirty||!owner||owner!==uid())return;
 const d=draft,e=epoch,u=owner;let dataToSave;
 try{dataToSave=payload(d);}catch(err){status(err.message);return;}
 saving=true;dirty=false;status('Salvando…');let success=false;
 try{
  const q=d.id?db().update({...dataToSave,revision:d.revision+1}).eq('id',d.id).eq('user_id',u).eq('revision',d.revision):db().insert({...dataToSave,user_id:u});
  const {data,error}=await q.select('id,revision,updated_at').single();
  if(!valid(e,u)||draft!==d)return;
  if(error||!data)throw Error('Falha ou conflito de edição.');
  Object.assign(d,data);success=true;status(dirty?'Alterações pendentes':'Salvo na sua conta');
 }catch(err){if(valid(e,u)&&draft===d){dirty=true;status('Não salvo. Verifique a conexão ou alterações em outro dispositivo. Tente Salvar agora.');}}
 finally{if(valid(e,u)&&draft===d){saving=false;clearTimeout(timer);timer=null;if(success&&dirty)timer=setTimeout(save,900);}}
}
async function back(){if(saving){status('Aguarde o salvamento.');return;}if(dirty){await save();if(dirty||saving||!draft)return;}draft=null;message='';loadList();}
async function loadList(){if(!owner||owner!==uid()||busy)return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().select('id,title,reference,model,status,updated_at').eq('user_id',u).order('updated_at',{ascending:false}).order('id').range(page*24,page*24+24);if(!valid(e,u))return;if(error)throw error;rows=data||[];loaded=true;}
 catch(err){if(valid(e,u)){loaded=false;notice='Não foi possível carregar. Verifique a conexão ou a configuração do módulo.';}}
 finally{if(valid(e,u)){busy=false;render();}}
}
async function open(id,copy=false,preach=false){if(busy||!owner)return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().select('id,title,reference,model,status,blocks,revision,updated_at').eq('id',id).eq('user_id',u).single();if(!valid(e,u))return;if(error||!data)throw Error();const p=payload(data);draft=copy?{...p,title:(p.title||'Sem título').slice(0,190)+' (cópia)',status:'draft'}:{...data,...p};notice='';message='Salvo na sua conta';if(copy)schedule();}
 catch(err){if(valid(e,u))notice='Não foi possível abrir este esboço.';}
 finally{if(valid(e,u)){busy=false;render();if(preach&&draft)startReader(draft);}}
}
async function remove(id){if(busy||!owner||!window.confirm('Excluir este esboço definitivamente?'))return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().delete().eq('id',id).eq('user_id',u).select('id').single();if(!valid(e,u))return;if(error||!data)throw Error();notice='Esboço excluído.';if(rows.length===1&&page>0)page--;}
 catch(err){if(valid(e,u))notice='Não foi possível excluir.';}
 finally{if(valid(e,u)){busy=false;loadList();}}
}

function exportFile(d,format){
 if(!owner||owner!==uid())return;
 try{
  const text=format==='txt'?toTXT(d):toCSV(d);
  const blob=new Blob([text],{type:format==='txt'?'text/plain;charset=utf-8':'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=el('a');
  const name=(d.title||'esboco').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80)||'esboco';
  a.href=url;a.download=name+'.'+format;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(error){if(draft)status(error.message);else{importError=error.message;render();}}
}
function resetImport(){++importGeneration;importing=false;preview=null;importError='';importText='';}
function showImport(){resetImport();importing=true;render();}
function parsePreview(s){preview=null;importError='';try{preview=parseImport(s);}catch(error){importError=error.message||'Formato inválido.';}render();}
async function readImport(file){
 if(!file)return;
 const e=epoch,u=owner,g=++importGeneration;
 preview=null;importError='';importText='';
 try{
  if(!/\.(txt|csv)$/i.test(file.name))throw Error('Selecione um TXT ou CSV do Púlpito.');
  if(file.size>FILE_MAX)throw Error('Arquivo maior que 4 MB.');
  const s=await file.text();if(!valid(e,u)||g!==importGeneration||!importing)return;
  importText=s;parsePreview(s);
 }catch(error){if(valid(e,u)&&g===importGeneration&&importing){importError=error.message||'Não foi possível ler o arquivo.';render();}}
}
function importUI(host){
 const c=el('div',undefined,'pulpito-card'),top=el('div',undefined,'pulpito-actions');
 top.append(btn('← Meus esboços',()=>{resetImport();render();}),btn('Modelo TXT',()=>exportFile(sample(),'txt')),btn('Modelo CSV',()=>exportFile(sample(),'csv')));
 c.append(top,el('h3','Importar esboço'),el('p','Use um TXT PULPITO/1 ou CSV do modelo (Excel). Você também pode colar o texto. A importação cria um novo esboço, sem substituir os existentes.','pulpito-muted'));
 const label=el('label',undefined,'pulpito-field'),input=el('input');input.type='file';input.accept='.txt,.csv,text/plain,text/csv';input.addEventListener('change',()=>readImport(input.files?.[0]));label.append(el('span','Selecionar arquivo (até 4 MB)'),input);c.append(label);
 const paste=field('Ou cole o conteúdo estruturado',importText,v=>{++importGeneration;importText=v;preview=null;const area=document.getElementById('pulpito-import-preview');if(area)area.replaceChildren();},true,FILE_MAX,'PULPITO/1…');
 c.append(paste,btn('Analisar conteúdo',()=>{++importGeneration;parsePreview(importText);},'primary'));
 const area=el('div',undefined,'pulpito-card');area.id='pulpito-import-preview';if(importError){const err=el('p',importError,'pulpito-muted');err.setAttribute('role','alert');area.append(err);}
 if(preview){
  const p=preview;area.append(el('h3','Prévia · '+p.blocks.length+' blocos'),el('strong',p.title||'Sem título'),el('p',[p.reference,p.model,p.status==='ready'?'Pronto':'Rascunho'].filter(Boolean).join(' · '),'pulpito-muted'));
  p.blocks.forEach((b,i)=>{const item=el('details');item.append(el('summary',(i+1)+'. '+b.type+(b.title?' · '+b.title:'')),el('p',b.text,'pulpito-preview-text'));area.append(item);});
  area.append(btn('Importar como novo esboço',()=>{if(preview!==p||!owner||owner!==uid()||draft)return;draft=payload(p);resetImport();notice='';schedule();render();},'primary'));
 }
 c.append(area);host.append(c);
}


function closeReader(){
 const r=reader;if(!r)return;reader=null;clearInterval(r.timer);
 if(r.wake)r.wake.release().catch(()=>{});
 if(document.fullscreenElement===r.frame&&document.exitFullscreen)document.exitFullscreen().catch(()=>{});
 if(r.dialog.open)r.dialog.close();r.dialog.remove();
 if(r.focus?.isConnected)r.focus.focus({preventScroll:true});
}
async function keepAwake(r){
 if(reader!==r||document.visibilityState!=='visible'||!navigator.wakeLock||r.wake||r.wakePending)return;
 r.wakePending=true;
 try{const lock=await navigator.wakeLock.request('screen');if(reader!==r){await lock.release();return;}r.wake=lock;lock.addEventListener('release',()=>{if(r.wake===lock)r.wake=null;});}catch(error){}finally{r.wakePending=false;}
}
function clock(ms){const s=Math.max(0,Math.floor(ms/1000));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
function startReader(d){
 if(!owner||owner!==uid()||reader)return;
 const groups=preachingSections(d.blocks);
 if(!groups.length){status('Adicione conteúdo antes de ministrar.');return;}
 const dialog=el('dialog',undefined,'pulpito-reader');
 dialog.setAttribute('aria-label','Modo pregação');
 if(typeof dialog.showModal!=='function'){status('Modo pregação indisponível neste navegador.');return;}
 const frame=el('div',undefined,'pulpito-reader-frame');
 const r={dialog,frame,groups,index:0,continuous:false,immersive:false,started:Date.now(),focus:document.activeElement,wake:null,wakePending:false,timer:null};reader=r;
 const header=el('header',undefined,'pulpito-reader-header'),brand=el('div',undefined,'pulpito-reader-brand'),tools=el('div',undefined,'pulpito-reader-tools');
 const time=el('button','00:00','pulpito-reader-clock');time.type='button';time.setAttribute('aria-label','Tempo de ministração; alternar tela cheia');time.title='Toque para mostrar ou ocultar os controles';time.addEventListener('click',()=>setImmersive(!r.immersive));brand.append(el('span','MODO PREGAÇÃO'),time);
 const smaller=btn('A−',()=>font(-2)),bigger=btn('A+',()=>font(2));smaller.setAttribute('aria-label','Diminuir letras');bigger.setAttribute('aria-label','Aumentar letras');
 const mode=btn('Ver tudo',()=>{r.continuous=!r.continuous;draw();});const full=btn('Tela cheia',()=>setImmersive(true));tools.append(smaller,bigger,mode,full,btn('Sair',closeReader));header.append(brand,tools);
 const meta=el('div',undefined,'pulpito-reader-meta');meta.append(el('h2',d.title||'Sem título'),el('p',d.reference||'','pulpito-reader-reference'));
 const jump=el('select');jump.setAttribute('aria-label','Ir para tópico');groups.forEach((g,i)=>{const opt=el('option',(i+1)+'. '+g.title);opt.value=String(i);jump.append(opt);});jump.addEventListener('change',()=>go(Number(jump.value)));
 const progress=el('p','','pulpito-reader-progress');progress.setAttribute('aria-live','polite');
 const body=el('main',undefined,'pulpito-reader-content');body.tabIndex=0;
 const footer=el('footer',undefined,'pulpito-reader-footer'),prev=btn('← Anterior',()=>go(r.index-1)),next=btn('Próximo →',()=>go(r.index+1),'primary');footer.append(prev,next);
 frame.append(header,meta,jump,progress,body,footer);dialog.append(frame);
 function font(delta){readerFont=Math.min(34,Math.max(18,readerFont+delta));body.style.setProperty('--pulpito-reader-font',readerFont+'px');smaller.disabled=readerFont===18;bigger.disabled=readerFont===34;}
 function renderGroup(g,i){
  const section=el('section',undefined,'pulpito-reader-section');section.dataset.group=String(i);section.append(el('h3',g.title,'pulpito-reader-heading'));
  for(const [j,b] of g.blocks.entries()){
   const part=el('article',undefined,'pulpito-reader-block');
   part.dataset.tone={'Frase de impacto':'impact','Referência bíblica':'verse','Aplicação prática':'application','Nota pessoal':'note','Ilustração':'illustration'}[b.type]||'plain';
   if(!(j===0&&g.title===b.title.trim())){part.append(el('span',b.type,'pulpito-reader-label'));if(b.title.trim()&&b.title.trim()!==b.type)part.append(el('h4',b.title,'pulpito-reader-subheading'));}
   for(const line of b.text.split(/\r?\n/)){if(!line.trim())continue;part.append(el('p',line,/^\s*[“"]/.test(line)?'pulpito-reader-quote':'pulpito-reader-paragraph'));}
   section.append(part);
  }
  return section;
 }
 function go(index){if(!Number.isInteger(index)||index<0||index>=groups.length)return;r.index=index;draw();}
 function draw(){
  if(reader!==r)return;
  body.replaceChildren();jump.value=String(r.index);progress.textContent=(r.continuous?'Selecionado: ':'Parte ')+(r.index+1)+' de '+groups.length;
  mode.textContent=r.continuous?'Por tópico':'Ver tudo';prev.disabled=r.index===0;next.disabled=r.index===groups.length-1;
  font(0);
  if(r.continuous){groups.forEach((g,i)=>body.append(renderGroup(g,i)));const target=body.querySelector('[data-group="'+r.index+'"]');body.scrollTop=target?target.offsetTop:0;}
  else{body.append(renderGroup(groups[r.index],r.index));body.scrollTop=0;}
 }

 // Preserve the paragraph at the top of the reading area when changing layout.
 const anchorNodes='h3,h4,p';
 function captureAnchor(){
  const top=body.getBoundingClientRect().top;
  for(const section of body.querySelectorAll('[data-group]')){
   if(section.getBoundingClientRect().bottom<=top)continue;
   const nodes=Array.from(section.querySelectorAll(anchorNodes));
   const at=nodes.findIndex(n=>n.getBoundingClientRect().bottom>top);
   if(at>=0)return {group:Number(section.dataset.group),at,offset:nodes[at].getBoundingClientRect().top-top};
  }
  return {group:r.index,at:0,offset:0};
 }
 function restoreAnchor(a){
  const section=body.querySelector('[data-group="'+a.group+'"]');
  if(!section)return;
  const n=section.querySelectorAll(anchorNodes)[a.at]||section;
  body.scrollTop+=n.getBoundingClientRect().top-body.getBoundingClientRect().top-a.offset;
 }
 function setImmersive(on,fromBrowser=false){
  if(reader!==r||on===r.immersive)return;
  const anchor=captureAnchor();r.index=anchor.group;r.immersive=on;
  dialog.classList.toggle('pulpito-immersive',on);
  time.setAttribute('aria-pressed',String(on));
  if(on&&!r.continuous){r.continuous=true;draw();}
  else{jump.value=String(r.index);progress.textContent=(r.continuous?'Selecionado: ':'Parte ')+(r.index+1)+' de '+groups.length;prev.disabled=r.index===0;next.disabled=r.index===groups.length-1;}
  restoreAnchor(anchor);body.focus({preventScroll:true});
  if(on&&!document.fullscreenElement&&document.fullscreenEnabled&&typeof frame.requestFullscreen==='function'){
   frame.requestFullscreen().then(()=>{
    if(reader!==r||!r.immersive){if(document.fullscreenElement===frame)document.exitFullscreen().catch(()=>{});return;}
    restoreAnchor(anchor);
   }).catch(()=>{}); // CSS still fills the app viewport when native fullscreen is unavailable.
  }else if(!on&&!fromBrowser&&document.fullscreenElement===frame&&document.exitFullscreen){
   document.exitFullscreen().then(()=>{if(reader===r&&!r.immersive)restoreAnchor(anchor);}).catch(()=>{});
  }
 }
 frame.addEventListener('fullscreenchange',()=>{
  if(reader!==r)return;
  if(document.fullscreenElement===frame)r.nativeFullscreen=true;
  else if(r.nativeFullscreen){r.nativeFullscreen=false;setImmersive(false,true);}
 });
 body.addEventListener('click',()=>{
  if(r.immersive&&!window.getSelection()?.toString())setImmersive(false);
 });
 body.addEventListener('keydown',event=>{
  if(r.immersive&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setImmersive(false);}
 });

 dialog.addEventListener('cancel',event=>{event.preventDefault();if(r.immersive)setImmersive(false);else closeReader();});
 dialog.addEventListener('close',()=>{if(reader===r)closeReader();});
 dialog.addEventListener('keydown',event=>{if(event.target===jump||event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();if(r.continuous)r.index=captureAnchor().group;go(r.index+(event.key==='ArrowRight'?1:-1));}});
 document.body.append(dialog);
 try{dialog.showModal();}catch(error){closeReader();status('Não foi possível abrir o modo pregação.');return;}
 draw();r.timer=setInterval(()=>{time.textContent=clock(Date.now()-r.started);},1000);keepAwake(r);
}
document.addEventListener('visibilitychange',()=>{if(reader&&document.visibilityState==='visible')keepAwake(reader);});

function start(model){draft=newOutline(model);notice='';schedule();render();}
function listUI(host){let model='Livre';const tools=el('div',undefined,'pulpito-toolbar');tools.append(select('Modelo inicial',choices(Object.keys(MODELS)),model,v=>model=v),btn('+ Novo esboço',()=>start(model),'primary'),btn('Importar esboço',showImport));host.append(tools);
 if(notice)host.append(el('p',notice,'pulpito-muted'));
 if(!loaded){host.append(btn('Tentar novamente',loadList));return;}
 const list=el('div',undefined,'pulpito-list');
 function draw(){list.replaceChildren();const visible=rows.slice(0,24).filter(r=>[r.title,r.reference,r.model].join(' ').toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')));
 if(!visible.length)list.append(el('p',rows.length?'Nenhum resultado nesta página.':'Nenhum esboço ainda. Comece com uma ideia!','pulpito-empty'));
 for(const r of visible){const c=el('article',undefined,'pulpito-card'),a=el('div',undefined,'pulpito-actions');a.append(btn('Ministrar',()=>open(r.id,false,true),'primary'),btn('Editar',()=>open(r.id)),btn('Duplicar',()=>open(r.id,true)),btn('Excluir',()=>remove(r.id),'danger'));c.append(el('small',r.status==='ready'?'Pronto':'Rascunho','pulpito-muted'),el('h3',r.title||'Sem título'),el('p',[r.reference,r.model].filter(Boolean).join(' · '),'pulpito-muted'),a);list.append(c);}}
 host.append(field('Buscar nesta página',search,v=>{search=v;draw();},false,200,'Tema ou referência'),list);draw();
 const a=el('div',undefined,'pulpito-actions'),p=btn('Anterior',()=>{page--;loadList();}),n=btn('Próxima',()=>{page++;loadList();});p.disabled=page===0;n.disabled=rows.length<=24;a.append(p,el('span','Página '+(page+1)),n,btn('Atualizar',loadList));host.append(a);
}
function editor(host){const d=draft,bar=el('div',undefined,'pulpito-toolbar');bar.append(btn('← Meus esboços',back),btn('Ministrar',()=>startReader(d),'primary'),btn('Salvar agora',save),btn('Exportar TXT',()=>exportFile(d,'txt')),btn('Exportar CSV',()=>exportFile(d,'csv')));const s=el('p',message,'pulpito-muted');s.id='pulpito-status';s.setAttribute('role','status');host.append(bar,s);
 const meta=el('div',undefined,'pulpito-card');meta.append(field('Tema',d.title,v=>{d.title=v;schedule();},false,200,'Qual é a mensagem central?'),field('Texto base',d.reference,v=>{d.reference=v;schedule();},false,200,'Ex.: 2 Timóteo 2:22-26'),select('Situação',[['draft','Rascunho'],['ready','Pronto para ministrar']],d.status,v=>{d.status=v;schedule();}));host.append(meta);
 d.blocks.forEach((b,i)=>{const c=el('article',undefined,'pulpito-card'),a=el('div',undefined,'pulpito-actions');const up=btn('↑',()=>{d.blocks=move(d.blocks,i,i-1);schedule();render();}),down=btn('↓',()=>{d.blocks=move(d.blocks,i,i+1);schedule();render();});up.disabled=i===0;down.disabled=i===d.blocks.length-1;up.setAttribute('aria-label','Mover bloco para cima');down.setAttribute('aria-label','Mover bloco para baixo');const cp=btn('Duplicar',()=>{d.blocks.splice(i+1,0,{...b});schedule();render();});cp.disabled=d.blocks.length>=MAX;
 a.append(el('strong',(i+1)+'. '+b.type),up,down,cp,btn('Remover',()=>{if((b.title||b.text)&&!window.confirm('Remover este bloco?'))return;d.blocks.splice(i,1);schedule();render();},'danger'));c.append(a,field('Título do bloco',b.title,v=>{b.title=v;schedule();}),field('Conteúdo',b.text,v=>{b.text=v;schedule();},true,12000,'Escreva sua ideia, explicação ou aplicação…'));host.append(c);});
 const a=el('div',undefined,'pulpito-toolbar');let type=TYPES[0];const add=btn('+ Adicionar bloco',()=>{if(d.blocks.length<MAX){d.blocks.push(block(type));schedule();render();}},'primary');add.disabled=d.blocks.length>=MAX;a.append(select('Tipo de bloco',choices(TYPES),type,v=>type=v),add);host.append(a,el('p',d.blocks.length+'/'+MAX+' blocos · '+d.model,'pulpito-muted'));
}
function render(){const h=root();if(!h)return;h.replaceChildren();if(!owner||owner!==uid()){h.append(el('p','Entre na sua conta para acessar seus esboços.'),btn('Entrar',()=>openModal('login-modal'),'primary'));return;}if(draft)editor(h);else if(importing)importUI(h);else if(busy)h.append(el('p','Carregando…','pulpito-muted'));else listUI(h);}
function activate(){sessionChanged(uid());if(draft||importing||busy||loaded){render();return;}loadList();}
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});
window.ADPELPulpito={activate,sessionChanged};
})();
