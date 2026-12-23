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
// Plain-text import is deliberately separate from the lossless PULPITO/1 importer.
// Only recognizable headings are classified; all other lines remain in the body.
function fromPlainText(value){
 const raw=source(value);if(!raw.trim())throw Error('Cole o conteúdo da mensagem.');
 if(/^\s*PULPITO\/1(?:\n|$)/.test(raw)||/^"?formato"?;/.test(raw))throw Error('Use a opção TXT/CSV estruturado para esse arquivo.');
 const d=newOutline('Livre');let current=null,lines=[],bodyStarted=false;
 const flush=()=>{if(current){current.text=lines.join('\n');d.blocks.push(current);current=null;lines=[];}};
 const begin=(type,title='')=>{flush();current={...block(type),title};bodyStarted=true;};
 const normalize=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
 for(const line of raw.split('\n')){
  const trimmed=line.trim();
  if(!bodyStarted){
   const meta=/^(tema|t[ií]tulo|texto base|refer[eê]ncia b[ií]blica)\s*:\s*(.+)$/i.exec(trimmed);
   if(meta){const key=/^(tema|t[ií]tulo)$/i.test(meta[1])?'title':'reference';if(!d[key]){d[key]=meta[2];continue;}}
   if(!trimmed)continue;
  }
  const heading=trimmed.replace(/^#{1,6}\s+/,'');
  const named=/^(introdução|introducao|contexto bíblico|contexto biblico|conclusão|conclusao|apelo|aplicação prática|aplicacao pratica|tópico|topico|subtópico|subtopico)(?:\s*[:–—-]\s*(.*))?$/i.exec(heading);
  if(named){const type=TYPES.find(t=>normalize(t)===normalize(named[1]));begin(type,named[2]||'');continue;}
  const numbered=/^\d{1,2}[.)]\s+\S/.test(heading)||/^(?:t[oó]pico|ponto)\s+\d{1,2}\s*[:–—-]\s*\S/i.test(heading);
  if((numbered&&(!current||!lines.length||!lines.at(-1).trim()))||/^#{1,6}\s+\S/.test(trimmed)){
   if(heading.length>200)throw Error('Um título identificado ultrapassa 200 caracteres. Ajuste o texto antes de importar.');
   begin('Tópico',heading);continue;
  }
  if(!current)begin('Introdução');
  lines.push(line);
 }
 flush();
 if(!d.blocks.some(b=>b.title.trim()||b.text.trim()))throw Error('Adicione conteúdo à mensagem.');
 if(d.blocks.length>MAX)throw Error('O texto gerou mais de 60 partes. Divida a mensagem antes de importar.');
 return portable(d);
}
function outlinePreview(rows){return rows.slice(0,24).find(r=>r.status==='draft')||null;}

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



const MARKERS={bold:'**',underline:'__',highlight:'=='};
function markupParts(value){
 const s=String(value),parts=[],re=/\*\*((?:(?!\*\*)[^\r\n])+)\*\*|__((?:(?!__)[^\r\n])+)__|==((?:(?!==)[^\r\n])+)==/g;let at=0;
 for(const m of s.matchAll(re)){
  if(m.index>at)parts.push({kind:'plain',text:s.slice(at,m.index),start:at,end:m.index});
  const kind=m[1]!==undefined?'bold':m[2]!==undefined?'underline':'highlight';
  parts.push({kind,text:m[1]??m[2]??m[3],start:m.index,end:m.index+m[0].length});at=m.index+m[0].length;
 }
 if(at<s.length)parts.push({kind:'plain',text:s.slice(at),start:at,end:s.length});
 return parts;
}
const plainMarkup=s=>markupParts(s).map(p=>p.text).join('');
const hasMarkup=s=>markupParts(s).some(p=>p.kind!=='plain');
function formatSelection(value,start,end,kind,max=12000){
 if(!Object.hasOwn(MARKERS,kind)&&kind!=='clear')throw Error('Marcação inválida.');
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>value.length||start>=end)throw Error('Selecione uma palavra ou trecho primeiro.');
 const parts=markupParts(value),overlap=parts.filter(p=>p.kind!=='plain'&&p.start<end&&p.end>start);
 let text=value.slice(start,end);
 if(overlap.length){
  const p=overlap[0];
  if(overlap.length!==1||!((start===p.start&&end===p.end)||(start===p.start+2&&end===p.end-2)))throw Error('Selecione todo o trecho marcado para alterá-lo.');
  start=p.start;end=p.end;text=p.text;if(kind===p.kind)kind='clear';
 }
 if(kind==='clear'&&!overlap.length)throw Error('Selecione um trecho já marcado.');
 if(!text.trim()||/[\r\n]/.test(text)||/(\*\*|__|==)/.test(text))throw Error('Marque um trecho de uma única linha, sem outras marcações.');
 if(kind!=='clear'&&(text.startsWith(MARKERS[kind][0])||text.endsWith(MARKERS[kind][0])))throw Error('Não inclua o caractere delimitador nas extremidades do trecho.');
 const marker=kind==='clear'?'':MARKERS[kind],next=value.slice(0,start)+marker+text+marker+value.slice(end);
 if(next.length>max)throw Error('Limite do conteúdo excedido.');
 return {value:next,start:start+marker.length,end:start+marker.length+text.length};
}
function toggleCompleted(completed,index,total){
 const next=new Set(completed);
 if(Number.isInteger(index)&&index>=0&&index<total){if(next.has(index))next.delete(index);else next.add(index);}
 return next;
}

const LEVELS={full:'Completo',outline:'Esboço',keys:'Palavras-chave'};
function readingLines(b,level){
 const lines=b.text.split(/\r?\n/).filter(s=>s.trim());
 if(level==='full'||b.type==='Frase de impacto'||b.type==='Referência bíblica')return lines;
 const cue=s=>/^\s*(?:[-•*]\s+|\d+[.)]\s+|[“"])/u.test(plainMarkup(s));
 if(level==='outline'){
  if(b.type==='Aplicação prática'||b.type==='Apelo'||b.type==='Conclusão')return lines;
  return lines.filter((s,i)=>i===0||cue(s)||hasMarkup(s));
 }
 const bullets=lines.filter(s=>hasMarkup(s)||(cue(s)&&plainMarkup(s).trim().length<=100&&!/^\s*[“"]/.test(plainMarkup(s))));
 if(bullets.length)return bullets;
 if(b.title.trim())return [];
 if(!lines.length)return [];
 const first=plainMarkup(lines[0]).trim();return [first.length<=100?first:first.slice(0,97).replace(/\s+\S*$/,'')+'…'];
}
function referencesIn(value,api,base=null){
 if(!api||!value)return [];
 value=plainMarkup(value);
 const normalized=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const escape=s=>s.replace(/[.*+?^$()|[\]\\]/g,ch=>'\\'+ch);
 const aliases=[...new Set(api.books.flatMap(b=>[b.name_pt,b.id,...b.aliases]).map(normalized))].sort((a,b)=>b.length-a.length).map(escape);
 const regex=new RegExp('(?<![\\p{L}\\p{N}])(?:'+aliases.join('|')+')\\s+\\d+\\s*[:,]\\s*\\d+(?:\\s*[-–—]\\s*\\d+)?(?![\\p{L}\\p{N}])','gu');
 const found=new Map();
 const add=r=>{if(r)found.set(api.label(r),r);};
 add(api.parseReference(value));
 for(const match of normalized(value).matchAll(regex))add(api.parseReference(match[0]));
 if(base)for(const m of normalized(value).matchAll(/(?:^|[^\p{L}\p{N}])v(?:v|ersiculo)?\.?\s+(\d+)(?:\s*[-–—]\s*(\d+))?(?![\p{L}\p{N}:])/gu))add(api.validate(base.book.id,base.chapter,m[1],m[2]));
 return [...found.values()];
}
function checkPassage(rows,ref){
 if(!Array.isArray(rows)||!rows.length)throw Error('Passagem não encontrada nesta tradução.');
 if(ref.verseStart){
  const nums=new Set(rows.map(v=>Number(v.verse)));
  for(let n=ref.verseStart;n<=ref.verseEnd;n++)if(!nums.has(n))throw Error('O intervalo completo não está disponível nesta tradução.');
 }
 return rows;
}

const INSPIRATION_TYPES={'Pensamento':'Nota pessoal','Versículo':'Referência bíblica','Frase de impacto':'Frase de impacto','Ilustração':'Ilustração','Aplicação prática':'Aplicação prática','Tema de mensagem':'Tópico','Anotação':'Nota pessoal'};
function inspirationPayload(x){
 if(!x||!Object.hasOwn(INSPIRATION_TYPES,x.category))throw Error('Categoria inválida.');
 const clean=(v,max,oneLine=false)=>{if(typeof v!=='string'||v.length>max||(oneLine&&/[\r\n]/.test(v)))throw Error('Verifique o tamanho dos campos.');return v.trim();};
 const title=clean(x.title,200,true);if(!title)throw Error('Informe um título para a inspiração.');
 if(typeof x.favorite!=='boolean')throw Error('Favorito inválido.');
 return {title,category:x.category,reference:clean(x.reference,200,true),content:clean(x.content,8000),favorite:x.favorite};
}
function inspirationBlock(x){
 const p=inspirationPayload(x);return {type:INSPIRATION_TYPES[p.category],title:p.title,text:[p.reference,p.content].filter(Boolean).join('\n')};
}
function inspirationOutline(x){
 const p=inspirationPayload(x),d=newOutline('Livre');d.title=p.title;d.reference=p.reference;d.blocks=[inspirationBlock(p)];return d;
}
function appendInspiration(d,x){
 if(!d||!Array.isArray(d.blocks)||d.blocks.length>=MAX)throw Error('O esboço já atingiu o limite de 60 blocos.');
 return [...d.blocks,inspirationBlock(x)];
}
function inspirationMatches(x,term){
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
 return normalize([x.title,x.reference,x.content].join(' ')).includes(normalize(term).trim());
}


function ministerialText(value,max,required=false,oneLine=false){
 if(typeof value!=='string'||value.length>max||(oneLine&&/[\r\n]/.test(value))||(required&&!value.trim()))throw Error('Preencha os campos obrigatórios e respeite os limites.');
 return value.trim();
}
function ministerialDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2200-12-31')throw Error('Informe uma data válida.');
 const d=new Date(value+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw Error('Informe uma data válida.');return value;
}
function ministerialNumber(value,max,optional=false){
 if(optional&&(value===''||value==null))return null;
 if(!/^\d+$/.test(String(value))||!Number.isInteger(Number(value))||Number(value)<1||Number(value)>max)throw Error('Informe um número inteiro de 1 a '+max+'.');return Number(value);
}
function historyPayload(v){return {title:ministerialText(v.title,200,true,true),reference:ministerialText(v.reference,200,false,true),preached_on:ministerialDate(v.preached_on),place:ministerialText(v.place,200,false,true),occasion:ministerialText(v.occasion,120,false,true),duration_minutes:ministerialNumber(v.duration_minutes,1440,true),notes:ministerialText(v.notes,4000)};}
function seriesPayload(v){return {title:ministerialText(v.title,200,true,true),description:ministerialText(v.description,2000)};}
function seriesPosition(v){return ministerialNumber(v,9999);}
function localDate(d=new Date()){return String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function historySeed(outline=null,minutes=null){return {title:outline?.title||'',reference:outline?.reference||'',preached_on:localDate(),place:'',occasion:'',duration_minutes:minutes,notes:''};}

if(typeof module!=='undefined'&&module.exports){module.exports={newOutline,block,move,payload,toTXT,fromTXT,toCSV,fromCSV,parseImport,fromPlainText,outlinePreview,sample,preachingSections,readingLines,referencesIn,checkPassage,markupParts,plainMarkup,formatSelection,toggleCompleted,inspirationPayload,inspirationBlock,inspirationOutline,appendInspiration,inspirationMatches,historyPayload,seriesPayload,seriesPosition,historySeed};return;}
let owner=null,epoch=0,draft=null,dirty=false,saving=false,timer=null,busy=false,loaded=false,rows=[],page=0,notice='',message='',search='',importing=false,preview=null,importError='',importText='',importGeneration=0,importMode='structured';
let reader=null,readerFont=24,readerLevel='full',editorMode='write';
let inspirationDialog=null,ministerialDialog=null;
const root=()=>document.getElementById('pulpito-root');
const uid=()=>getCurrentUserInfo().user?.id||null;
const valid=(e,u)=>epoch===e&&owner===u&&uid()===u;
const db=()=>window.supabaseClient.from('sermon_outlines');
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function btn(text,fn,cls=''){const n=el('button',text,'pulpito-button '+cls);n.type='button';n.addEventListener('click',fn);return n;}
function field(label,value,fn,multi=false,max=200,placeholder=''){const w=el('label',undefined,'pulpito-field'),n=el(multi?'textarea':'input');if(multi)n.rows=4;else n.type='text';n.maxLength=max;n.placeholder=placeholder;n.value=value;n.addEventListener('input',()=>fn(n.value));w.append(el('span',label),n);return w;}
function select(label,choices,value,fn){const w=el('label',undefined,'pulpito-field'),n=el('select');for(const [v,t] of choices){const o=el('option',t);o.value=v;n.append(o);}n.value=value;n.addEventListener('change',()=>fn(n.value));w.append(el('span',label),n);return w;}

function formatted(tag,value,cls){
 const n=el(tag,undefined,cls);
 for(const p of markupParts(value)){
  if(p.kind==='plain')n.append(document.createTextNode(p.text));
  else n.append(el({bold:'strong',underline:'u',highlight:'mark'}[p.kind],p.text,'pulpito-mark-'+p.kind));
 }
 return n;
}
function contentField(value,fn){
 const w=el('div',undefined,'pulpito-format-field'),fieldEl=field('Conteúdo',value,fn,true,12000,'Escreva sua ideia, explicação ou aplicação…'),input=fieldEl.querySelector('textarea');
 const actions=el('div',undefined,'pulpito-format-actions'),hint=el('p','','pulpito-muted');hint.setAttribute('role','status');input.rows=2;input.classList.add('pulpito-writing-area');
 const resize=()=>{if(!input.isConnected)return;input.style.height='auto';input.style.height=Math.min(640,Math.max(82,input.scrollHeight+2))+'px';};input.addEventListener('input',resize);requestAnimationFrame(resize);
 const preview=el('details'),summary=el('summary','Prévia do conteúdo'),output=el('div',undefined,'pulpito-format-preview');preview.append(summary,output);
 function drawPreview(){if(preview.open)output.replaceChildren(formatted('p',input.value,'pulpito-preview-text'));}
 preview.addEventListener('toggle',drawPreview);input.addEventListener('input',drawPreview);
 for(const [kind,label] of [['bold','Negrito'],['underline','Sublinhar'],['highlight','Destacar'],['clear','Remover marcação']]){
  const b=btn(label,()=>{
   try{const next=formatSelection(input.value,input.selectionStart,input.selectionEnd,kind,input.maxLength);input.value=next.value;fn(next.value);input.focus({preventScroll:true});input.setSelectionRange(next.start,next.end);drawPreview();resize();hint.textContent='Marcação atualizada.';}
   catch(error){hint.textContent=error.message;}
  });
  b.dataset.format=kind;b.addEventListener('mousedown',e=>e.preventDefault());actions.append(b);
 }
 const format=el('details',undefined,'pulpito-format-details');format.append(el('summary','Formatar texto'),actions,hint,preview);w.append(fieldEl,format);w.addEventListener('focusin',()=>{for(const other of root()?.querySelectorAll('.pulpito-format-details[open]')||[])if(other!==format)other.open=false;});return w;
}

const choices=a=>a.map(x=>[x,x]);
function status(s){message=s;const n=document.getElementById('pulpito-status');if(n)n.textContent=s;}
function sessionChanged(u){if(u===owner)return;closeMinisterial();closeInspirations();closeReader();document.querySelectorAll('.pulpito-offline-save[open]').forEach(x=>x.close());owner=u;++epoch;editorMode='write';clearTimeout(timer);timer=null;draft=null;dirty=false;saving=false;busy=false;loaded=false;rows=[];page=0;notice='';message='';search='';importing=false;preview=null;importError='';importText='';importMode='structured';++importGeneration;root()?.replaceChildren();}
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
async function back(){if(saving){status('Aguarde o salvamento.');return;}if(dirty){await save();if(dirty||saving||!draft)return;}draft=null;editorMode='write';message='';loadList();}
async function loadList(){if(!owner||owner!==uid()||busy)return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().select('id,title,reference,model,status,updated_at').eq('user_id',u).order('updated_at',{ascending:false}).order('id').range(page*24,page*24+24);if(!valid(e,u))return;if(error)throw error;rows=data||[];loaded=true;}
 catch(err){if(valid(e,u)){loaded=false;notice='Não foi possível carregar. Verifique a conexão ou a configuração do módulo.';}}
 finally{if(valid(e,u)){busy=false;render();}}
}
async function open(id,copy=false,preach=false){if(busy||!owner)return;const e=epoch,u=owner;busy=true;render();let direct=null;
 try{
  const {data,error}=await db().select('id,title,reference,model,status,blocks,revision,updated_at').eq('id',id).eq('user_id',u).single();
  if(!valid(e,u))return;if(error||!data)throw Error();const p=payload(data);
  notice='';message='Salvo na sua conta';editorMode='write';
  if(preach){
   if(preachingSections(p.blocks).length)direct={...data,...p};
   else notice='Esta mensagem ainda não tem conteúdo para ministrar. Abra o esboço para escrever.';
  }else{
   draft=copy?{...p,title:(p.title||'Sem título').slice(0,190)+' (cópia)',status:'draft'}:{...data,...p};if(copy)schedule();
  }
 }catch(err){if(valid(e,u))notice='Não foi possível abrir este esboço.';}
 finally{if(valid(e,u)){busy=false;render();if(direct)startReader(direct);}}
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
function resetImport(){++importGeneration;importing=false;preview=null;importError='';importText='';importMode='structured';}
function showImport(mode='structured'){resetImport();importMode=mode;importing=true;render();}
function parsePreview(s){preview=null;importError='';try{preview=importMode==='plain'?fromPlainText(s):parseImport(s);}catch(error){importError=error.message||'Formato inválido.';}render();}
async function readImport(file){
 if(!file)return;
 const e=epoch,u=owner,g=++importGeneration;
 preview=null;importError='';importText='';
 try{
  if(!(importMode==='plain'?/\.txt$/i:/\.(txt|csv)$/i).test(file.name))throw Error('Selecione um arquivo compatível com o formato escolhido.');
  if(file.size>FILE_MAX)throw Error('Arquivo maior que 4 MB.');
  const s=await file.text();if(!valid(e,u)||g!==importGeneration||!importing)return;
  importText=s;parsePreview(s);
 }catch(error){if(valid(e,u)&&g===importGeneration&&importing){importError=error.message||'Não foi possível ler o arquivo.';render();}}
}
function importUI(host){
 const plain=importMode==='plain',c=el('div',undefined,'pulpito-card pulpito-import'),top=el('div',undefined,'pulpito-actions');
 top.append(btn('← Meus esboços',()=>{resetImport();render();}));
 c.append(top,el('h3',plain?'Colar uma mensagem':'Importar esboço'),el('p',plain?'Cole seu texto. Títulos como Introdução, Conclusão, tópicos numerados e títulos Markdown podem virar partes. Confira a prévia antes de criar o esboço.':'Use um TXT PULPITO/1 ou CSV do modelo. A importação cria um novo esboço sem substituir os existentes.','pulpito-muted'));
 const kind=select('Formato',[['plain','Texto comum'],['structured','TXT/CSV estruturado']],importMode,v=>{++importGeneration;importMode=v;preview=null;importError='';render();});c.append(kind);
 if(!plain){const models=el('div',undefined,'pulpito-actions');models.append(btn('Modelo TXT',()=>exportFile(sample(),'txt')),btn('Modelo CSV',()=>exportFile(sample(),'csv')));c.append(models);}
 const label=el('label',undefined,'pulpito-field'),input=el('input');input.type='file';input.accept=plain?'.txt,text/plain':'.txt,.csv,text/plain,text/csv';input.addEventListener('change',()=>readImport(input.files?.[0]));label.append(el('span','Selecionar arquivo (até 4 MB)'),input);c.append(label);
 const paste=field(plain?'Mensagem':'Conteúdo estruturado',importText,v=>{++importGeneration;importText=v;preview=null;const area=document.getElementById('pulpito-import-preview');if(area)area.replaceChildren();},true,FILE_MAX,plain?'Tema: …\nTexto base: …\n\nIntrodução\n…':'PULPITO/1…');
 c.append(paste,btn('Conferir prévia',()=>{++importGeneration;parsePreview(importText);},'primary'));
 const area=el('div',undefined,'pulpito-import-preview');area.id='pulpito-import-preview';if(importError){const err=el('p',importError,'pulpito-muted');err.setAttribute('role','alert');area.append(err);}
 if(preview){
  const p=preview;area.append(el('h3','Prévia · '+p.blocks.length+' partes'),el('strong',p.title||'Sem título'),el('p',[p.reference,p.model,p.status==='ready'?'Pronto':'Rascunho'].filter(Boolean).join(' · '),'pulpito-muted'));
  p.blocks.forEach((b,i)=>{const item=el('details');item.append(el('summary',(i+1)+'. '+b.type+(b.title?' · '+b.title:'')),formatted('p',b.text,'pulpito-preview-text'));area.append(item);});
  area.append(btn('Criar novo esboço',()=>{if(preview!==p||!owner||owner!==uid()||draft)return;draft=payload(p);editorMode='write';resetImport();notice='';schedule();render();},'primary'));
 }
 c.append(area);host.append(c);
}


// Reuse the same verified ACF source in the editor and in the reader.
async function fetchBiblePassage(ref,current){
 const client=window.supabaseClient;
 const {data:t,error:te}=await client.from('bible_translations').select('id,code,name,short_name,copyright_notice,attribution,license_type').eq('is_active',true).eq('code','acf').maybeSingle();
 if(!current())return null;if(te||!t)throw Error('Tradução ACF indisponível.');
 const {data:verses,error:ve}=await client.from('bible_verses').select('verse,text').eq('translation_id',t.id).eq('book_id',ref.book.id).eq('chapter',ref.chapter).eq('is_canonical',true).order('verse');
 if(!current())return null;if(ve)throw Error('Não foi possível carregar a passagem.');
 const selected=checkPassage((verses||[]).filter(v=>!ref.verseStart||(v.verse>=ref.verseStart&&v.verse<=ref.verseEnd)),ref);
 if(selected.some(v=>typeof v.text!=='string'||!v.text.trim()))throw Error('Texto bíblico incompleto.');
 return {translation:t,verses:selected};
}
function editorBible(d,add){
 const details=el('details',undefined,'pulpito-card pulpito-editor-bible');details.append(el('summary','Inserir passagem bíblica'));
 const e=epoch,u=owner,api=window.ADPELBibleReferences,result=el('div',undefined,'pulpito-editor-bible-result');
 let value='',request=0;function clear(){++request;result.replaceChildren();lookup.disabled=false;}
 const input=field('Referência','',v=>{value=v;clear();},false,200,'Ex.: João 3:16–17');
 const getRef=()=>{const ref=api?.parseReference(value);if(!ref||!ref.verseStart||ref.verseEnd-ref.verseStart>=50)throw Error('Informe um versículo ou intervalo de até 50 versículos, por exemplo João 3:16–17.');return ref;};
 const current=()=>valid(e,u)&&draft===d&&details.isConnected&&d.blocks.length<MAX;
 const refOnly=btn('Inserir só referência',()=>{if(!current())return;try{const ref=getRef();add('Referência bíblica',api.label(ref));}catch(error){result.textContent=error.message;}});
 const lookup=btn('Buscar texto ACF',async()=>{
  if(!current())return;const generation=++request;const active=()=>current()&&generation===request;
  try{
   const ref=getRef();lookup.disabled=true;result.textContent='Consultando Bíblia…';
   const passage=await fetchBiblePassage(ref,active);if(!active()||!passage)return;
   const t=passage.translation,reference=api.label(ref),body=passage.verses.map(v=>v.verse+' '+v.text).join('\n'),rights=[t.license_type,t.copyright_notice,t.attribution].filter(Boolean).join(' · ');
   const text=body+'\n— '+(t.short_name||'ACF')+(rights?' · '+rights:'');
   if(text.length>12000)throw Error('A passagem ultrapassa o limite de uma parte. Selecione um intervalo menor.');
   const insert=btn('Adicionar ao final da mensagem',()=>{if(active())add('Referência bíblica',reference,text);},'primary');
   result.replaceChildren(el('strong',reference+' · '+(t.short_name||'ACF')),el('p',body,'pulpito-preview-text'),insert);
  }catch(error){if(active())result.textContent=error.message||'Não foi possível consultar a Bíblia.';}
  finally{if(active())lookup.disabled=false;}
 });
 const actions=el('div',undefined,'pulpito-actions');actions.append(lookup,refOnly);result.setAttribute('aria-live','polite');details.append(input,actions,result);
 if(d.blocks.length>=MAX){lookup.disabled=true;refOnly.disabled=true;input.querySelector('input').disabled=true;}
 return details;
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
function startReader(d,offline=false){
 if(reader||(!offline&&(!owner||owner!==uid())))return;
 const groups=preachingSections(d.blocks);
 if(!groups.length){status('Adicione conteúdo antes de ministrar.');return;}
 const dialog=el('dialog',undefined,'pulpito-reader');
 dialog.setAttribute('aria-label','Modo pregação');
 if(typeof dialog.showModal!=='function'){status('Modo pregação indisponível neste navegador.');return;}
 const frame=el('div',undefined,'pulpito-reader-frame');
 const r={dialog,frame,groups,index:0,continuous:false,immersive:false,tracking:false,completed:new Set(),settingsOpen:false,bibleOpen:false,bibleRequest:0,started:Date.now(),focus:document.activeElement,wake:null,wakePending:false,timer:null};reader=r;
 const header=el('header',undefined,'pulpito-reader-header'),brand=el('div',undefined,'pulpito-reader-brand'),tools=el('div',undefined,'pulpito-reader-tools');
 const time=el('button','00:00','pulpito-reader-clock');time.type='button';time.setAttribute('aria-label','Tempo de ministração; alternar tela cheia');time.title='Toque para mostrar ou ocultar os controles';time.addEventListener('click',()=>setImmersive(!r.immersive));brand.append(time);
 const smaller=btn('A−',()=>font(-2)),bigger=btn('A+',()=>font(2));smaller.setAttribute('aria-label','Diminuir letras');bigger.setAttribute('aria-label','Aumentar letras');
 const fontSize=el('span',readerFont+' px','pulpito-font-size');
 const level=el('select');level.className='pulpito-reader-level';level.setAttribute('aria-label','Nível de leitura');for(const [value,label] of Object.entries(LEVELS)){const opt=el('option',label);opt.value=value;level.append(opt);}level.value=readerLevel;level.addEventListener('change',()=>{r.index=captureAnchor().group;readerLevel=level.value;draw();});
 const mode=btn('Ver tudo',()=>{r.index=captureAnchor().group;r.continuous=!r.continuous;closeSettings(false);draw();body.focus({preventScroll:true});});
 const full=btn('Tela cheia',()=>setImmersive(true));
 const track=btn('Acompanhar tópicos',()=>{const anchor=captureAnchor();r.tracking=!r.tracking;updateCompletion();restoreAnchor(anchor);});track.setAttribute('aria-pressed','false');
 const options=btn('Ajustes',openSettings,'pulpito-reader-settings-trigger');options.setAttribute('aria-expanded','false');
 const exit=btn('Sair',closeReader,'pulpito-reader-exit');brand.append(options,exit);header.append(brand);
 const meta=el('div',undefined,'pulpito-reader-meta');meta.append(formatted('h2',d.title||'Sem título'));
 const jump=el('select');jump.setAttribute('aria-label','Ir para tópico');groups.forEach((g,i)=>{const opt=el('option',(i+1)+'. '+plainMarkup(g.title));opt.value=String(i);jump.append(opt);});jump.addEventListener('change',()=>{closeSettings(false);go(Number(jump.value));body.focus({preventScroll:true});});
 const progress=el('div',undefined,'pulpito-reader-progress'),progressText=el('p',''),progressBar=el('progress');progressText.setAttribute('aria-live','polite');progressBar.max=groups.length;progressBar.setAttribute('aria-label','Parte da mensagem');progress.append(progressBar,progressText);
 const body=el('main',undefined,'pulpito-reader-content');body.tabIndex=0;
 const footer=el('footer',undefined,'pulpito-reader-footer'),prev=btn('← Anterior',()=>go(r.index-1)),next=btn('Próximo →',()=>go(r.index+1),'primary');const nextHint=el('p','','pulpito-next-hint');footer.append(nextHint,prev,next);
 frame.append(header,meta,progress,body,footer);dialog.append(frame);
 const settingsPanel=el('section',undefined,'pulpito-reader-settings');settingsPanel.hidden=true;settingsPanel.setAttribute('role','dialog');settingsPanel.setAttribute('aria-modal','true');settingsPanel.setAttribute('aria-label','Ajustes de pregação');
 const settingsBox=el('div',undefined,'pulpito-reader-settings-box'),settingsHead=el('header',undefined,'pulpito-reader-settings-head'),settingsClose=btn('Voltar à pregação',()=>closeSettings(),'primary');
 settingsHead.append(el('h2','Ajustes de pregação'),settingsClose);
 const fontRow=el('div',undefined,'pulpito-settings-font');fontRow.append(smaller,fontSize,bigger);
 const fontGroup=el('div',undefined,'pulpito-setting-group');fontGroup.append(el('h3','Tamanho do texto'),fontRow);
 const readingGroup=el('div',undefined,'pulpito-setting-group');readingGroup.append(el('h3','Leitura'),level,mode,full);
 const navigationGroup=el('div',undefined,'pulpito-setting-group');navigationGroup.append(el('h3','Navegação'),jump,track);
 tools.append(fontGroup,readingGroup,navigationGroup);
 if(!offline)tools.append(btn('Encerrar e registrar',()=>{if(reader!==r||!owner||owner!==uid())return;const minutes=Math.max(1,Math.min(1440,Math.round((Date.now()-r.started)/60000)));closeReader();openMinisterial('history',d,minutes);}));
 settingsBox.append(settingsHead,tools);settingsPanel.append(settingsBox);frame.append(settingsPanel);
 const readingNodes=[header,meta,progress,body,footer];
 function openSettings(){
  if(reader!==r||r.bibleOpen||r.settingsOpen)return;
  r.settingsOpen=true;options.setAttribute('aria-expanded','true');settingsPanel.hidden=false;frame.classList.add('pulpito-settings-open');
  for(const n of readingNodes)n.inert=true;
  settingsClose.focus({preventScroll:true});
 }
 function closeSettings(restoreFocus=true){
  if(!r.settingsOpen)return;
  r.settingsOpen=false;options.setAttribute('aria-expanded','false');settingsPanel.hidden=true;frame.classList.remove('pulpito-settings-open');
  for(const n of readingNodes)n.inert=false;
  if(restoreFocus)options.focus({preventScroll:true});
 }
 const api=window.ADPELBibleReferences,base=api?.parseReference(d.reference)||null;
 const biblePanel=el('section',undefined,'pulpito-reader-bible');biblePanel.hidden=true;biblePanel.setAttribute('aria-label','Texto bíblico');frame.append(biblePanel);
 let bibleFocus=null;
 function closeBible(){
  if(!r.bibleOpen)return;r.bibleOpen=false;++r.bibleRequest;biblePanel.hidden=true;biblePanel.replaceChildren();
  for(const n of readingNodes)n.inert=false;
  if(bibleFocus?.isConnected)bibleFocus.focus({preventScroll:true});
 }
 async function showBible(ref){
  if(reader!==r||r.settingsOpen||(!offline&&owner!==uid())||!api)return;
  const request=++r.bibleRequest;if(!r.bibleOpen)bibleFocus=document.activeElement;r.bibleOpen=true;
  for(const n of readingNodes)n.inert=true;
  biblePanel.hidden=false;biblePanel.replaceChildren();
  const top=el('div',undefined,'pulpito-bible-top'),backButton=btn('← Voltar à pregação',closeBible,'primary');
  top.append(backButton,el('h3',api.label(ref)));biblePanel.append(top);
  const result=el('div',undefined,'pulpito-bible-verses');result.setAttribute('role','status');result.textContent='Carregando passagem…';biblePanel.append(result);backButton.focus({preventScroll:true});
  const current=()=>reader===r&&r.bibleOpen&&r.bibleRequest===request&&(offline||owner===uid());
  if(offline){result.textContent='A consulta bíblica precisa de internet. Os versículos escritos no próprio esboço continuam disponíveis.';return;}
  try{
   const passage=await fetchBiblePassage(ref,current);if(!current()||!passage)return;
   const {translation:t,verses:selected}=passage;
   result.removeAttribute('role');result.replaceChildren(el('p',t.short_name+' · '+t.name,'pulpito-bible-version'));
   for(const v of selected){const p=el('p');p.append(el('strong',String(v.verse)+' '),document.createTextNode(v.text));result.append(p);}
   const rights=[t.license_type,t.copyright_notice,t.attribution].filter(Boolean).join(' · ');if(rights)result.append(el('small',rights,'pulpito-bible-version'));
  }catch(error){if(current()){result.replaceChildren(el('p',error.message||'Não foi possível consultar a Bíblia.'));result.append(btn('Tentar novamente',()=>showBible(ref)));}}
 }
 function referenceButton(ref){const n=btn('📖 '+api.label(ref),event=>showBible(ref));n.classList.add('pulpito-reference-link');return n;}
 if(base)meta.append(referenceButton(base));else if(d.reference)meta.append(el('p',d.reference,'pulpito-reader-reference'));
 function font(delta){const anchor=delta?captureAnchor():null;readerFont=Math.min(34,Math.max(18,readerFont+delta));body.style.setProperty('--pulpito-reader-font',readerFont+'px');fontSize.textContent=readerFont+' px';smaller.disabled=readerFont===18;bigger.disabled=readerFont===34;if(anchor)restoreAnchor(anchor);}
 function renderGroup(g,i){
  const section=el('section',undefined,'pulpito-reader-section');section.dataset.group=String(i);const heading=formatted('h3',g.title,'pulpito-reader-heading'),done=el('span','✓ ','pulpito-completed-symbol');done.hidden=true;done.setAttribute('aria-label','Ministrado');heading.prepend(done);section.append(heading);
  if(i===0&&base){const ref=referenceButton(base);ref.classList.add('pulpito-base-reference');section.append(ref);}
  for(const [j,b] of g.blocks.entries()){
   const part=el('article',undefined,'pulpito-reader-block');
   part.dataset.tone={'Frase de impacto':'impact','Referência bíblica':'verse','Aplicação prática':'application','Nota pessoal':'note','Ilustração':'illustration'}[b.type]||'plain';
   const lines=readingLines(b,readerLevel),refs=referencesIn(b.title+'\n'+b.text,api,base);
   const head=j===0&&g.title===b.title.trim();
   if(readerLevel==='keys'&&!lines.length&&!refs.length&&!b.title.trim())continue;
   if(!head){if(readerLevel!=='keys'||!b.title.trim())part.append(el('span',b.type,'pulpito-reader-label'));if(b.title.trim()&&b.title.trim()!==b.type)part.append(formatted('h4',b.title,'pulpito-reader-subheading'));}
   for(const line of lines)part.append(formatted('p',line,/^\s*[“"]/.test(plainMarkup(line))?'pulpito-reader-quote':'pulpito-reader-paragraph'));
   if(refs.length){const links=el('div',undefined,'pulpito-reader-references');for(const ref of refs)links.append(referenceButton(ref));part.append(links);}
   if(part.childNodes.length)section.append(part);
  }
  const check=btn('Marcar como ministrado',()=>{r.completed=toggleCompleted(r.completed,i,groups.length);updateCompletion();});check.classList.add('pulpito-track-check');check.hidden=true;section.append(check);
  return section;
 }
 function updateCompletion(){
  track.setAttribute('aria-pressed',String(r.tracking));track.textContent=r.tracking?'Ocultar progresso':'Acompanhar tópicos';
  progressBar.value=r.index+1;progressText.textContent=(r.continuous?'Selecionado: ':'Parte ')+(r.index+1)+' de '+groups.length+(r.tracking?' · '+r.completed.size+'/'+groups.length+' ministradas':'');
  nextHint.textContent=r.index<groups.length-1?'Próximo: '+plainMarkup(groups[r.index+1].title):'Última parte da mensagem';
  for(const [i,opt] of Array.from(jump.options).entries())opt.textContent=(r.tracking&&r.completed.has(i)?'✓ ':'')+(i+1)+'. '+plainMarkup(groups[i].title);
  for(const section of body.querySelectorAll('[data-group]')){const complete=r.completed.has(Number(section.dataset.group)),symbol=section.querySelector('.pulpito-completed-symbol'),button=section.querySelector('.pulpito-track-check');symbol.hidden=!(r.tracking&&complete);button.hidden=!r.tracking;button.setAttribute('aria-pressed',String(complete));button.textContent=complete?'✓ Ministrado · desmarcar':'Marcar como ministrado';}
 }
 function go(index){if(!Number.isInteger(index)||index<0||index>=groups.length)return;r.index=index;draw();}
 function draw(){
  if(reader!==r)return;
  body.replaceChildren();body.dataset.level=readerLevel;jump.value=String(r.index);
  mode.textContent=r.continuous?'Por tópico':'Ver tudo';prev.disabled=r.index===0;next.disabled=r.index===groups.length-1;
  font(0);
  if(r.continuous){groups.forEach((g,i)=>body.append(renderGroup(g,i)));const target=body.querySelector('[data-group="'+r.index+'"]');body.scrollTop=target?target.offsetTop:0;}
  else{body.append(renderGroup(groups[r.index],r.index));body.scrollTop=0;}
  updateCompletion();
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
  const anchor=captureAnchor();r.index=anchor.group;r.immersive=on;closeSettings(false);
  dialog.classList.toggle('pulpito-immersive',on);
  time.setAttribute('aria-pressed',String(on));
  if(on&&!r.continuous){r.continuous=true;draw();}
  else{jump.value=String(r.index);prev.disabled=r.index===0;next.disabled=r.index===groups.length-1;}
  updateCompletion();restoreAnchor(anchor);body.focus({preventScroll:true});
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
 body.addEventListener('click',event=>{
  if(r.immersive&&!event.target.closest('button')&&!window.getSelection()?.toString())setImmersive(false);
 });
 body.addEventListener('keydown',event=>{
  if(event.target===body&&r.immersive&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setImmersive(false);}
 });

 dialog.addEventListener('cancel',event=>{event.preventDefault();if(r.bibleOpen)closeBible();else if(r.settingsOpen)closeSettings();else if(r.immersive)setImmersive(false);else closeReader();});
 dialog.addEventListener('close',()=>{if(reader===r)closeReader();});
 dialog.addEventListener('keydown',event=>{if(r.bibleOpen||r.settingsOpen||event.target===jump||event.target===level||event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();if(r.continuous)r.index=captureAnchor().group;go(r.index+(event.key==='ArrowRight'?1:-1));}});
 document.body.append(dialog);
 try{dialog.showModal();}catch(error){closeReader();status('Não foi possível abrir o modo pregação.');return;}
 draw();r.timer=setInterval(()=>{time.textContent=clock(Date.now()-r.started);},1000);keepAwake(r);
}
document.addEventListener('visibilitychange',()=>{if(reader&&document.visibilityState==='visible')keepAwake(reader);});


function offlineLink(){
 const a=el('a','Abrir cópias offline','pulpito-button');a.href='pulpito-offline.html';return a;
}
async function saveOffline(d){
 if(!owner||owner!==uid()||!d)return;
 const vault=window.ADPELPulpitoVault;
 if(!vault||!window.isSecureContext||!window.crypto?.subtle){status('O armazenamento protegido não está disponível neste navegador.');return;}
 if(!d.id||dirty||saving){status('Salve o esboço na sua conta antes de preparar a cópia offline.');return;}
 const e=epoch,u=owner,id=d.id;let txt;try{txt=toTXT(d);}catch(error){status(error.message);return;}
 let raw;
 try{raw=vault.load();}catch(error){status('Armazenamento local indisponível.');return;}
 const dlg=el('dialog',undefined,'pulpito-offline-save');
 if(typeof dlg.showModal!=='function'){status('Navegador sem suporte ao modo offline.');return;}
 const form=el('form',undefined,'pulpito-offline-form'),p=el('input');p.type='password';p.minLength=12;p.maxLength=256;p.required=true;p.autocomplete='new-password';p.placeholder='Senha offline (mín. 12 caracteres)';p.setAttribute('aria-label','Senha offline');
 const confirm=el('input');confirm.type='password';confirm.minLength=12;confirm.maxLength=256;confirm.required=!raw;confirm.autocomplete='new-password';confirm.placeholder='Repita a senha offline';confirm.setAttribute('aria-label','Confirme a senha offline');confirm.hidden=!!raw;
 const msg=el('p','', 'pulpito-muted');msg.setAttribute('role','status');
 const submit=el('button','Salvar cópia protegida','pulpito-button primary');submit.type='submit';
 const dismiss=btn('Cancelar',()=>dlg.close());
 form.append(el('h3','Preparar para pregar offline'),el('p','Guarde uma cópia neste dispositivo, com uma senha exclusiva. Ela não sincroniza alterações automaticamente. A senha não é a do seu login e não pode ser recuperada.'),p,confirm,submit,dismiss,msg);dlg.append(form);document.body.append(dlg);
 dlg.addEventListener('close',()=>{p.value='';confirm.value='';dlg.remove();});
 let pending=false;
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(pending)return;
  if(!raw&&p.value!==confirm.value){msg.textContent='As senhas não coincidem.';return;}
  if(!valid(e,u)||draft!==d||!dlg.open)return;
  pending=true;submit.disabled=true;msg.textContent='Protegendo cópia…';
  try{
   // Verify all public reader assets are available before claiming offline readiness.
   if(!navigator.serviceWorker?.controller||!window.caches)throw Error('Atualize o aplicativo antes de preparar o acesso offline.');
   for(const path of ['pulpito-offline.html','pulpito.css','js/pulpito.js','js/bible-references.js','js/pulpito-vault.js','js/pulpito-offline.js']){
    if(!await caches.match(new URL(path,location.href).href,{cacheName:'adpel-pwa-precache'}))throw Error('Os recursos offline ainda não estão prontos. Reabra o aplicativo e tente novamente.');
   }
   const v=raw?await vault.unseal(raw,p.value):{owner:u,items:[]};
   const updated=vault.upsert(v,u,{id,txt,savedAt:new Date().toISOString()});
   const encrypted=await vault.seal(updated,p.value);
   if(!valid(e,u)||draft!==d||!dlg.open)return;
   vault.write(raw,encrypted);dlg.close();status('Cópia offline protegida salva neste dispositivo. Teste em Abrir cópias offline.');
  }catch(error){if(dlg.open)msg.textContent=error.message||'Não foi possível salvar a cópia.';}
  finally{pending=false;submit.disabled=false;}
 });
 dlg.showModal();
}
function closeInspirations(){
 const dialog=inspirationDialog;if(!dialog)return;inspirationDialog=null;
 if(dialog.open)dialog.close();dialog.remove();
}
function openInspirations(target=null,quick=false){
 if(!owner||owner!==uid()||inspirationDialog||reader||(target&&draft!==target))return;
 const e=epoch,u=owner,dialog=el('dialog',undefined,'pulpito-inspiration-dialog');
 if(typeof dialog.showModal!=='function'){status('Navegador sem suporte a esta área.');return;}
 inspirationDialog=dialog;dialog.setAttribute('aria-label','Banco de inspirações');
 const active=()=>inspirationDialog===dialog&&dialog.open&&valid(e,u)&&(!target||draft===target);
 const table=()=>window.supabaseClient.from('sermon_inspirations');
 const columns='id,title,category,reference,content,favorite,revision,updated_at';
 const categories=Object.keys(INSPIRATION_TYPES);let currentPage=0,filter='',favorites=false,term='',items=[],working=false,editing=null;
 const head=el('header',undefined,'pulpito-inspiration-header'),title=el('h2','Banco de inspirações'),exit=btn('Voltar',closeInspirations);
 head.append(title,exit);
 const main=el('div',undefined,'pulpito-inspiration-main');
 const description=el('p',target?'Escolha uma inspiração para acrescentar ao esboço atual. A ideia original permanece guardada.':'Guarde ideias, versículos, pensamentos e ilustrações para usar em futuras mensagens. Somente você pode acessá-los.','pulpito-muted');
 const message=el('p','','pulpito-muted');message.setAttribute('role','status');
 const filters=el('fieldset',undefined,'pulpito-inspiration-filters'),newButton=btn('+ Nova inspiração',()=>form(null),'primary');
 const category=select('Categoria',[['','Todas'],...choices(categories)],'',v=>{filter=v;currentPage=0;load();});
 const favorite=el('label',undefined,'pulpito-inspiration-favorite'),check=el('input');check.type='checkbox';check.addEventListener('change',()=>{favorites=check.checked;currentPage=0;load();});favorite.append(check,el('span','Somente favoritas'));
 const searchField=field('Buscar nesta página','',v=>{term=v;drawList();},false,200,'Título, referência ou conteúdo');
 filters.append(newButton,category,favorite,searchField);
 const formHost=el('div',undefined,'pulpito-inspiration-formhost'),list=el('div',undefined,'pulpito-inspiration-list'),pager=el('div',undefined,'pulpito-actions');
 const prev=btn('← Anterior',()=>{if(!working&&currentPage>0){currentPage--;load();}}),next=btn('Próxima →',()=>{if(!working&&items.length>24){currentPage++;load();}}),pageLabel=el('span','Página 1'),refresh=btn('Atualizar',()=>load());
 pager.append(prev,pageLabel,next,refresh);main.append(description,message,filters,formHost,list,pager);dialog.append(head,main);
 const setMessage=s=>{message.textContent=s;};
 function busyState(on){
  working=on;filters.disabled=on;prev.disabled=on||currentPage===0;next.disabled=on||items.length<=24;refresh.disabled=on;
  for(const button of list.querySelectorAll('button'))button.disabled=on;
  for(const button of formHost.querySelectorAll('button'))button.disabled=on;
 }
 function resetForm(){editing=null;formHost.replaceChildren();}
 function use(item){
  if(!active()||working)return;
  try{
   if(target){target.blocks=appendInspiration(target,item);editorMode='write';closeInspirations();schedule();render();status('Inspiração adicionada como novo bloco.');}
   else{if(draft)return;draft=inspirationOutline(item);editorMode='write';closeInspirations();notice='';schedule();render();}
  }catch(error){setMessage(error.message);}
 }
 function drawList(){
  if(!active())return;list.replaceChildren();
  const visible=items.slice(0,24).filter(x=>inspirationMatches(x,term));
  if(!visible.length)list.append(el('p',items.length?'Nenhuma inspiração corresponde à busca nesta página.':'Nenhuma inspiração encontrada. Salve a primeira!','pulpito-muted'));
  for(const x of visible){
   const card=el('article',undefined,'pulpito-inspiration-card'),actions=el('div',undefined,'pulpito-actions');
   const star=btn(x.favorite?'★ Favorita':'☆ Favoritar',()=>mutate(x,{favorite:!x.favorite}));star.setAttribute('aria-pressed',String(x.favorite));
   actions.append(btn(target?'Inserir no esboço':'Criar esboço',()=>use(x),'primary'),star,btn('Editar',()=>form(x)),btn('Excluir',()=>removeIdea(x),'danger'));
   card.append(el('small',x.category,'pulpito-muted'),el('h3',x.title));
   if(x.reference)card.append(el('p',x.reference,'pulpito-inspiration-reference'));
   if(x.content){const detail=el('details');detail.append(el('summary','Ver conteúdo'),el('p',x.content,'pulpito-preview-text'));card.append(detail);}
   card.append(actions);list.append(card);
  }
  pageLabel.textContent='Página '+(currentPage+1);busyState(working);
 }
 async function load(){
  if(!active()||working)return;busyState(true);setMessage('Carregando inspirações…');
  try{
   let q=table().select(columns).eq('user_id',u);
   if(filter)q=q.eq('category',filter);if(favorites)q=q.eq('favorite',true);
   const {data,error}=await q.order('updated_at',{ascending:false}).order('id').range(currentPage*24,currentPage*24+24);
   if(!active())return;if(error)throw error;items=data||[];setMessage('');
  }catch(error){if(active()){items=[];setMessage('Não foi possível carregar suas inspirações. Tente atualizar.');}}
  finally{if(active()){working=false;drawList();}}
 }
 async function mutate(x,patch,formMessage=null){
  if(!active()||working)return;busyState(true);setMessage('Salvando…');
  try{
   const q=x?table().update({...patch,revision:x.revision+1}).eq('id',x.id).eq('user_id',u).eq('revision',x.revision):table().insert(patch);
   const {data,error}=await q.select('id').single();
   if(!active())return;if(error||!data)throw Error('Não foi possível salvar. Verifique a conexão ou se o registro foi editado em outro dispositivo.');
   if(formMessage)resetForm();currentPage=0;working=false;await load();
  }catch(error){if(active()){setMessage(error.message||'Não foi possível salvar.');if(formMessage)formMessage.textContent=error.message;}}
  finally{if(active())busyState(false);}
 }
 async function removeIdea(x){
  if(!active()||working||!window.confirm('Excluir esta inspiração? Os esboços já criados não serão afetados.'))return;
  busyState(true);setMessage('Excluindo…');
  try{
   const {data,error}=await table().delete().eq('id',x.id).eq('user_id',u).eq('revision',x.revision).select('id').single();
   if(!active())return;if(error||!data)throw Error('Não foi possível excluir. Atualize a lista e tente novamente.');
   if(editing?.id===x.id)resetForm();if(items.length===1&&currentPage>0)currentPage--;working=false;await load();
  }catch(error){if(active())setMessage(error.message);}
  finally{if(active())busyState(false);}
 }
 function form(x){
  if(!active()||working)return;
  editing=x;const values=x?{...x}:{title:'',category:categories[0],reference:'',content:'',favorite:false};
  const c=el('form',undefined,'pulpito-inspiration-card'),errorText=el('p','','pulpito-muted');errorText.setAttribute('role','status');
  const saveBtn=el('button',x?'Salvar alterações':'Guardar inspiração','pulpito-button primary');saveBtn.type='submit';
  c.append(el('h3',x?'Editar inspiração':'Nova inspiração'),field('Título',values.title,v=>values.title=v,false,200,'Qual é a ideia?'),select('Categoria',choices(categories),values.category,v=>values.category=v),field('Referência bíblica (opcional)',values.reference,v=>values.reference=v,false,200,'Ex.: 2 Timóteo 2:22'),field('Conteúdo',values.content,v=>values.content=v,true,8000,'Escreva o pensamento, frase ou anotação…'),saveBtn,btn('Cancelar',resetForm),errorText);
  c.addEventListener('submit',event=>{event.preventDefault();if(working||!active())return;try{const p=inspirationPayload(values);mutate(x,p,errorText);}catch(error){errorText.textContent=error.message;}});
  formHost.replaceChildren(c);c.querySelector('input')?.focus({preventScroll:true});c.scrollIntoView({block:'nearest'});
 }
 dialog.addEventListener('cancel',event=>{event.preventDefault();closeInspirations();});
 dialog.addEventListener('close',()=>{if(inspirationDialog===dialog)closeInspirations();});
 document.body.append(dialog);
 try{dialog.showModal();}catch(error){closeInspirations();status('Não foi possível abrir o banco de inspirações.');return;}
 if(quick)form(null);load();
}


function closeMinisterial(){
 const dialog=ministerialDialog;if(!dialog)return;ministerialDialog=null;if(dialog.open)dialog.close();dialog.remove();
}
function openMinisterial(kind,seed=null,minutes=null){
 if(!owner||owner!==uid()||ministerialDialog||inspirationDialog||reader||!['history','series','attach'].includes(kind))return;
 if(kind==='attach'&&!seed?.id){status('Salve o esboço antes de adicioná-lo a uma série.');return;}
 const e=epoch,u=owner,dialog=el('dialog',undefined,'pulpito-inspiration-dialog');
 if(typeof dialog.showModal!=='function'){status('Navegador sem suporte a esta área.');return;}
 ministerialDialog=dialog;
 const active=()=>ministerialDialog===dialog&&dialog.open&&valid(e,u);
 const table=t=>window.supabaseClient.from(t);
 let view=kind,parent=null,page=0,items=[],working=false,loadedOK=false;
 const head=el('header',undefined,'pulpito-inspiration-header'),heading=el('h2',''),exit=btn('Voltar',closeMinisterial);head.append(heading,exit);
 const main=el('div',undefined,'pulpito-inspiration-main'),desc=el('p','','pulpito-muted'),message=el('p','','pulpito-muted');message.setAttribute('role','status');
 const toolbar=el('div',undefined,'pulpito-actions'),formHost=el('div'),list=el('div',undefined,'pulpito-inspiration-list'),pager=el('div',undefined,'pulpito-actions');
 const prev=btn('← Anterior',()=>{if(!working&&page>0){page--;load();}}),next=btn('Próxima →',()=>{if(!working&&items.length>24){page++;load();}}),pageLabel=el('span','Página 1'),refresh=btn('Atualizar',()=>load());
 pager.append(prev,pageLabel,next,refresh);main.append(desc,message,toolbar,formHost,list,pager);dialog.append(head,main);
 const setMessage=s=>message.textContent=s;
 function busyState(on){
  working=on;for(const b of main.querySelectorAll('button'))b.disabled=on;prev.disabled=on||page===0;next.disabled=on||!loadedOK||items.length<=24;
 }
 function resetForm(){formHost.replaceChildren();}
 function drawHeader(){
  heading.textContent=view==='history'?'Histórico ministerial':view==='items'?parent.title:view==='attach'?'Adicionar à série':'Séries de pregações';
  dialog.setAttribute('aria-label',heading.textContent);
  desc.textContent=view==='history'?'Registre onde e quando ministrou. Os registros permanecem mesmo se o esboço for excluído.':view==='items'?'Organize a sequência pelo número de cada mensagem. Remover um vínculo não exclui o esboço.':view==='attach'?'Escolha uma série para este esboço: '+(seed.title||'Sem título'):'Organize suas mensagens em séries temáticas sem duplicar os esboços.';
  toolbar.replaceChildren();
  if(view==='items')toolbar.append(btn('← Todas as séries',()=>switchView('series')));
  else toolbar.append(btn(view==='history'?'+ Registrar ministração':'+ Nova série',()=>view==='history'?historyForm(null):seriesForm(null),'primary'));
 }
 function switchView(v,p=null){if(!active()||working)return;view=v;parent=p;page=0;items=[];loadedOK=false;resetForm();drawHeader();load();}
 function showForm(title,fields,save){
  const form=el('form',undefined,'pulpito-inspiration-card'),err=el('p','','pulpito-muted');err.setAttribute('role','status');
  const submit=el('button','Salvar','pulpito-button primary');submit.type='submit';
  form.append(el('h3',title),...fields,submit,btn('Cancelar',resetForm),err);
  form.addEventListener('submit',event=>{event.preventDefault();if(!active()||working)return;try{save(err);}catch(error){err.textContent=error.message;}});
  formHost.replaceChildren(form);form.querySelector('input')?.focus({preventScroll:true});form.scrollIntoView({block:'nearest'});
 }
 function specialField(label,type,value,fn,max=null){
  const wrap=el('label',undefined,'pulpito-field'),input=el('input');input.type=type;input.value=value??'';if(type==='number'){input.min='1';input.max=String(max);input.step='1';}
  if(type==='date'){input.min='1900-01-01';input.max='2200-12-31';input.required=true;}
  input.addEventListener('input',()=>fn(input.value));wrap.append(el('span',label),input);return wrap;
 }
 function historyForm(x,initial=null){
  if(!active()||working)return;const v=x?{...x}:historySeed(initial,initial?minutes:null);
  showForm(x?'Editar registro':'Registrar ministração',[
   field('Tema',v.title,t=>v.title=t,false,200),field('Texto bíblico',v.reference,t=>v.reference=t,false,200),
   specialField('Data da ministração','date',v.preached_on,t=>v.preached_on=t),
   field('Igreja ou local',v.place,t=>v.place=t,false,200,'Ex.: ADPEL Santo André'),
   field('Tipo de culto / evento',v.occasion,t=>v.occasion=t,false,120,'Ex.: Culto de jovens'),
   specialField('Duração em minutos (opcional)','number',v.duration_minutes,t=>v.duration_minutes=t,1440),
   field('Observações (opcional)',v.notes,t=>v.notes=t,true,4000)
  ],err=>mutate('sermon_history',x,historyPayload(v),err));
 }
 function seriesForm(x){
  if(!active()||working)return;const v=x?{...x}:{title:'',description:''};
  showForm(x?'Editar série':'Nova série',[field('Nome da série',v.title,t=>v.title=t,false,200),field('Descrição',v.description,t=>v.description=t,true,2000)],err=>mutate('sermon_series',x,seriesPayload(v),err));
 }
 function attachForm(s){
  let position='1';showForm('Adicionar a '+s.title,[specialField('Número da mensagem','number',position,t=>position=t,9999)],err=>mutate('sermon_series_items',null,{series_id:s.id,outline_id:seed.id,position:seriesPosition(position)},err));
 }
 function positionForm(x){
  let position=x.position;showForm('Alterar ordem',[specialField('Número da mensagem','number',position,t=>position=t,9999)],err=>mutate('sermon_series_items',x,{position:seriesPosition(position)},err));
 }
 function drawList(){
  if(!active())return;list.replaceChildren();
  if(!items.length&&loadedOK)list.append(el('p',view==='history'?'Nenhuma ministração registrada.':view==='items'?'Esta série ainda não contém mensagens. Adicione esboços pelo editor.':'Nenhuma série encontrada.','pulpito-muted'));
  for(const x of items.slice(0,24)){
   const c=el('article',undefined,'pulpito-inspiration-card'),a=el('div',undefined,'pulpito-actions');
   if(view==='history'){
    c.append(el('small',x.preached_on.split('-').reverse().join('/'),'pulpito-muted'),el('h3',x.title));
    if(x.reference)c.append(el('p',x.reference,'pulpito-inspiration-reference'));
    const info=[x.place,x.occasion,x.duration_minutes?x.duration_minutes+' min':''].filter(Boolean).join(' · ');if(info)c.append(el('p',info));
    if(x.notes){const detail=el('details');detail.append(el('summary','Observações'),el('p',x.notes,'pulpito-preview-text'));c.append(detail);}
    a.append(btn('Editar',()=>historyForm(x)),btn('Excluir',()=>removeRow('sermon_history',x,'Excluir este registro do histórico?'),'danger'));
   }else if(view==='items'){
    const o=x.sermon_outlines;c.append(el('small','Mensagem '+x.position,'pulpito-muted'),el('h3',o?.title||'Sem título'));if(o?.reference)c.append(el('p',o.reference,'pulpito-inspiration-reference'));
    a.append(btn('Abrir esboço',()=>{if(!active()||working||draft)return;closeMinisterial();open(x.outline_id);},'primary'),btn('Alterar ordem',()=>positionForm(x)),btn('Remover da série',()=>removeRow('sermon_series_items',x,'Remover o vínculo? O esboço será preservado.'),'danger'));
   }else{
    c.append(el('h3',x.title));if(x.description)c.append(el('p',x.description,'pulpito-preview-text'));
    if(view==='attach')a.append(btn('Adicionar mensagem',()=>attachForm(x),'primary'));
    else a.append(btn('Ver mensagens',()=>switchView('items',x),'primary'),btn('Editar',()=>seriesForm(x)),btn('Excluir série',()=>removeRow('sermon_series',x,'Excluir a série e seus vínculos? Os esboços serão preservados.'),'danger'));
   }
   c.append(a);list.append(c);
  }
  pageLabel.textContent='Página '+(page+1);busyState(working);
 }
 async function load(){
  if(!active()||working)return;busyState(true);setMessage('Carregando…');loadedOK=false;
  try{
   let q;if(view==='history')q=table('sermon_history').select('id,title,reference,preached_on,place,occasion,duration_minutes,notes').eq('user_id',u).order('preached_on',{ascending:false});
   else if(view==='items')q=table('sermon_series_items').select('id,outline_id,position,sermon_outlines(title,reference)').eq('user_id',u).eq('series_id',parent.id).order('position');
   else q=table('sermon_series').select('id,title,description').eq('user_id',u).order('created_at',{ascending:false});
   const {data,error}=await q.order('id').range(page*24,page*24+24);if(!active())return;if(error)throw error;items=data||[];loadedOK=true;setMessage('');
  }catch(error){if(active()){items=[];setMessage('Não foi possível carregar. Tente atualizar.');}}
  finally{if(active()){working=false;drawList();}}
 }
 async function mutate(t,x,p,err){
  if(!active()||working)return;busyState(true);setMessage('Salvando…');
  try{
   const q=x?table(t).update(p).eq('id',x.id).eq('user_id',u):table(t).insert(p);
   const {data,error}=await q.select('id').single();if(!active())return;if(error||!data)throw Error(error?.code==='23505'?'Este esboço já faz parte da série.':'Não foi possível salvar. Verifique a conexão e tente novamente.');
   resetForm();page=0;working=false;await load();if(active()&&loadedOK)setMessage('Salvo com sucesso.');
  }catch(error){if(active()){setMessage(error.message);err.textContent=error.message;}}
  finally{if(active())busyState(false);}
 }
 async function removeRow(t,x,question){
  if(!active()||working||!window.confirm(question))return;busyState(true);setMessage('Excluindo…');
  try{
   const {data,error}=await table(t).delete().eq('id',x.id).eq('user_id',u).select('id').single();if(!active())return;if(error||!data)throw Error('Não foi possível excluir.');
   resetForm();if(items.length===1&&page>0)page--;working=false;await load();
  }catch(error){if(active())setMessage(error.message);}
  finally{if(active())busyState(false);}
 }
 dialog.addEventListener('cancel',event=>{event.preventDefault();closeMinisterial();});
 dialog.addEventListener('close',()=>{if(ministerialDialog===dialog)closeMinisterial();});
 document.body.append(dialog);try{dialog.showModal();}catch(error){closeMinisterial();status('Não foi possível abrir esta área.');return;}
 drawHeader();if(kind==='history'&&seed)historyForm(null,seed);load();
}

function menu(label,...children){
 const details=el('details',undefined,'pulpito-menu');details.append(el('summary',label));const items=el('div',undefined,'pulpito-menu-items');items.append(...children);details.append(items);return details;
}
function start(model){
 if(draft||!owner||owner!==uid())return;
 draft=newOutline(model);editorMode='write';
 if(model==='Livre')draft.blocks.push(block('Introdução'));
 notice='';message='Novo rascunho';render();
 root()?.querySelector('.pulpito-notebook-title input')?.focus();
}
function listUI(host){
 const top=el('div',undefined,'pulpito-home-actions'),models=el('div',undefined,'pulpito-model-grid');
 for(const m of Object.keys(MODELS).filter(m=>m!=='Livre'))models.append(btn(m,()=>start(m)));
 const tools=menu('Ferramentas',menu('Criar com modelo',models),btn('Anotar ideia',()=>openInspirations(null,true)),btn('Banco de inspirações',()=>openInspirations()),btn('Histórico ministerial',()=>openMinisterial('history')),btn('Séries',()=>openMinisterial('series')),btn('Importar TXT / CSV',()=>showImport()),offlineLink(),btn('Atualizar lista',loadList));
 top.append(btn('+ Novo esboço',()=>start('Livre'),'primary'),btn('Colar mensagem',()=>showImport('plain')),tools);host.append(top);
 if(notice){const n=el('p',notice,'pulpito-muted');n.setAttribute('role','status');host.append(n);}
 if(!loaded){host.append(btn('Tentar novamente',loadList));return;}
 const resume=page===0?outlinePreview(rows):null,resumeHost=el('div',undefined,'pulpito-resume-host');
 if(resume){
  const hero=el('article',undefined,'pulpito-resume'),heading=el('div',undefined,'pulpito-resume-text'),actions=el('div',undefined,'pulpito-actions');
  heading.append(el('small','Último rascunho','pulpito-resume-label'),el('h3',resume.title||'Mensagem sem título'));if(resume.reference)heading.append(el('p',resume.reference,'pulpito-muted'));
  actions.append(btn('Continuar escrevendo',()=>open(resume.id),'primary'),btn('Ministrar',()=>open(resume.id,false,true)));
  hero.append(heading,actions);resumeHost.append(hero);host.append(resumeHost);
 }
 const list=el('div',undefined,'pulpito-list pulpito-message-list'),title=el('h3','Minhas mensagens','pulpito-section-title');
 function draw(){
  list.replaceChildren();const term=search.trim().toLocaleLowerCase('pt-BR');resumeHost.hidden=!!term;
  const matches=rows.slice(0,24).filter(r=>[r.title,r.reference,r.model].join(' ').toLocaleLowerCase('pt-BR').includes(term));
  const visible=matches.filter(r=>term||r.id!==resume?.id);
  if(!matches.length)list.append(el('p',rows.length?'Nenhum resultado nesta página.':'Nenhum esboço ainda. Crie uma mensagem ou cole um texto.','pulpito-empty'));
  for(const r of visible){
   const c=el('article',undefined,'pulpito-message'),title=btn(r.title||'Sem título',()=>open(r.id),'pulpito-open-message'),meta=el('div',undefined,'pulpito-message-meta'),a=el('div',undefined,'pulpito-actions');
   const chip=el('span',r.status==='ready'?'Pronto':'Rascunho','pulpito-state');chip.dataset.state=r.status;meta.append(chip);
   if(r.reference)meta.append(el('span',r.reference,'pulpito-muted'));
   const more=menu('⋯',btn('Editar',()=>open(r.id)),btn('Duplicar',()=>open(r.id,true)),btn('Excluir',()=>remove(r.id),'danger'));more.classList.add('pulpito-compact-menu');more.querySelector('summary').setAttribute('aria-label','Opções de '+(r.title||'mensagem'));
   a.append(btn('Ministrar',()=>open(r.id,false,true),'pulpito-quiet-button'),more);
   c.append(title,meta,a);list.append(c);
  }
 }
 const searchField=field('Buscar nesta página',search,v=>{search=v;draw();},false,200,'Buscar mensagens');
 searchField.classList.add('pulpito-search-field');host.append(title,searchField,list);draw();
 if(page>0||rows.length>24){const a=el('div',undefined,'pulpito-actions pulpito-pager'),p=btn('Anterior',()=>{page--;loadList();}),n=btn('Próxima',()=>{page++;loadList();});p.disabled=page===0;n.disabled=rows.length<=24;a.append(p,el('span','Página '+(page+1),'pulpito-muted'),n);host.append(a);}
}
function focusPart(index){const part=root()?.querySelector('[data-part-index="'+index+'"]');part?.querySelector('textarea')?.focus({preventScroll:true});part?.scrollIntoView({block:'nearest'});}
function editor(host){
 const d=draft,bar=el('div',undefined,'pulpito-editor-top');
 const statusLine=el('p',message,'pulpito-muted pulpito-save-status');statusLine.id='pulpito-status';statusLine.setAttribute('role','status');
 const settings=menu('⋯',btn('Salvar agora',save),select('Situação',[['draft','Rascunho'],['ready','Pronto para ministrar']],d.status,v=>{d.status=v;schedule();}),btn('Exportar TXT',()=>exportFile(d,'txt')),btn('Exportar CSV',()=>exportFile(d,'csv')),btn('Salvar offline',()=>saveOffline(d)),offlineLink(),btn('Adicionar à série',()=>openMinisterial('attach',d)),btn('Registrar ministração',()=>openMinisterial('history',d)));
 settings.classList.add('pulpito-compact-menu');settings.querySelector('summary').setAttribute('aria-label','Mais opções da mensagem');
 bar.append(btn('← Mensagens',back,'pulpito-quiet-button'),btn('Ministrar',()=>startReader(d),'primary'),settings,statusLine);host.append(bar);
 const tabs=el('div',undefined,'pulpito-editor-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Modo de edição');
 for(const [mode,label] of [['write','Escrever'],['organize','Organizar']]){
  const tab=btn(label,()=>{if(editorMode===mode)return;editorMode=mode;render();root()?.querySelector('.pulpito-editor-tabs [aria-pressed="true"]')?.focus({preventScroll:true});});
  tab.setAttribute('aria-pressed',String(editorMode===mode));tabs.append(tab);
 }
 host.append(tabs);
 function add(type='Tópico',title='',text=''){
  if(draft!==d||d.blocks.length>=MAX)return;
  d.blocks.push({...block(type),title,text});editorMode='write';schedule();render();focusPart(d.blocks.length-1);
 }
 function reorder(from,to){if(draft!==d||from===to||from<0||to<0||to>=d.blocks.length)return;d.blocks=move(d.blocks,from,to);schedule();render();root()?.querySelector('[data-part-index="'+to+'"] .pulpito-organize-title')?.focus({preventScroll:true});}
 function editPart(i){editorMode='write';render();focusPart(i);}
 if(editorMode==='organize'){
  const list=el('div',undefined,'pulpito-organize-list');let dragIndex=null;
  list.append(el('p','Organize a ordem e os tipos das partes. Toque no título para escrever.','pulpito-muted'));
  for(const [i,b] of d.blocks.entries()){
   const c=el('article',undefined,'pulpito-organize-part');c.dataset.partIndex=String(i);
   const grip=el('span','⋮⋮','pulpito-drag-grip');grip.draggable=true;grip.title='Arraste para reordenar';grip.setAttribute('aria-hidden','true');
   grip.addEventListener('dragstart',event=>{dragIndex=i;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(i));});
   grip.addEventListener('dragend',()=>{dragIndex=null;list.querySelectorAll('.pulpito-drop-target').forEach(n=>n.classList.remove('pulpito-drop-target'));});
   c.addEventListener('dragover',event=>{if(dragIndex===null||dragIndex===i)return;event.preventDefault();event.dataTransfer.dropEffect='move';c.classList.add('pulpito-drop-target');});
   c.addEventListener('dragleave',event=>{if(!c.contains(event.relatedTarget))c.classList.remove('pulpito-drop-target');});
   c.addEventListener('drop',event=>{if(dragIndex===null)return;event.preventDefault();const from=dragIndex;dragIndex=null;c.classList.remove('pulpito-drop-target');reorder(from,i);});
   const info=el('div',undefined,'pulpito-organize-info'),kind=el('span',b.type,'pulpito-muted'),title=btn(b.title||b.type,()=>editPart(i),'pulpito-organize-title');info.append(title,kind);
   const up=btn('↑ Subir',()=>reorder(i,i-1)),down=btn('↓ Descer',()=>reorder(i,i+1));up.disabled=i===0;down.disabled=i===d.blocks.length-1;
   const cp=btn('Duplicar parte',()=>{if(d.blocks.length>=MAX)return;d.blocks.splice(i+1,0,{...b});schedule();render();});cp.disabled=d.blocks.length>=MAX;
   const options=menu('⋯',select('Tipo',choices(TYPES),b.type,v=>{b.type=v;kind.textContent=v;title.textContent=b.title||b.type;schedule();}),up,down,cp,btn('Remover parte',()=>{if((b.title||b.text)&&!window.confirm('Remover esta parte?'))return;d.blocks.splice(i,1);schedule();render();},'danger'));
   options.classList.add('pulpito-compact-menu');options.querySelector('summary').setAttribute('aria-label','Opções da parte '+(i+1));
   c.append(grip,info,options);list.append(c);
  }
  if(!d.blocks.length)list.append(el('p','Nenhuma parte ainda.','pulpito-muted'));
  host.append(list);
 }else{
  const notebook=el('div',undefined,'pulpito-notebook'),meta=el('div',undefined,'pulpito-notebook-meta'),theme=field('Tema',d.title,v=>{d.title=v;schedule();},false,200,'Título da mensagem'),reference=field('Texto base',d.reference,v=>{d.reference=v;schedule();},false,200,'Ex.: Deuteronômio 1:6');
  theme.classList.add('pulpito-notebook-title');meta.append(theme,reference);notebook.append(meta);
  d.blocks.forEach((b,i)=>{
   const c=el('article',undefined,'pulpito-notebook-part');c.dataset.partIndex=String(i);
   const title=field('Título da parte (opcional)',b.title,v=>{b.title=v;schedule();},false,200,b.type==='Tópico'?'Título do tópico':b.type);
   title.classList.add('pulpito-part-title');if(b.type!=='Tópico'&&b.title)c.append(el('span',b.type,'pulpito-part-type'));
   c.append(title,contentField(b.text,v=>{b.text=v;schedule();}));notebook.append(c);
  });
  host.append(notebook);
 }
 const addRow=el('div',undefined,'pulpito-add-row'),addTopic=btn('+ Novo tópico',()=>add(),'primary');addTopic.disabled=d.blocks.length>=MAX;
 let type='Introdução';const addOther=btn('Adicionar parte',()=>add(type));addOther.disabled=d.blocks.length>=MAX;
 const inspire=btn('Inserir inspiração',()=>openInspirations(d));inspire.disabled=d.blocks.length>=MAX;
 const insert=menu('Inserir',editorBible(d,add),inspire,select('Outro tipo de parte',choices(TYPES.filter(t=>t!=='Tópico')),type,v=>type=v),addOther);addRow.append(addTopic,insert);host.append(addRow);
 if(d.blocks.length>=MAX)host.append(el('p','Limite de 60 partes alcançado.','pulpito-muted'));
}
function render(){const h=root();if(!h)return;h.replaceChildren();if(!owner||owner!==uid()){h.append(el('p','Entre na sua conta para acessar seus esboços.'),btn('Entrar',()=>openModal('login-modal'),'primary'));return;}if(draft)editor(h);else if(importing)importUI(h);else if(busy)h.append(el('p','Carregando…','pulpito-muted'));else listUI(h);}
function activate(){sessionChanged(uid());if(draft||importing||busy||loaded){render();return;}loadList();}
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});
window.ADPELPulpito={activate,sessionChanged};
if(document.getElementById('pulpito-offline-root'))window.ADPELPulpitoOfflineReader=Object.freeze({open:txt=>startReader(fromTXT(txt),true),close:closeReader,parse:fromTXT});
})();
