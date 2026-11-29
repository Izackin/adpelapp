(function(){
'use strict';
const TYPES=['Introdução','Contexto bíblico','Tópico','Subtópico','Referência bíblica','Frase de impacto','Ilustração','Aplicação prática','Conclusão','Apelo','Nota pessoal'];
const MODELS={'Livre':[],'Temática':['Introdução','Tópico','Tópico','Aplicação prática','Conclusão'],'Expositiva':['Contexto bíblico','Introdução','Tópico','Tópico','Aplicação prática','Conclusão'],'Textual':['Introdução','Tópico','Tópico','Conclusão'],'Evangelística':['Introdução','Tópico','Aplicação prática','Apelo'],'Estudo bíblico / EBD':['Contexto bíblico','Tópico','Aplicação prática','Conclusão']};
const MAX=60;
function block(type){if(!TYPES.includes(type))throw Error('Tipo inválido');return {type,title:'',text:''};}
function newOutline(model){if(!Object.hasOwn(MODELS,model))throw Error('Modelo inválido');return {title:'',reference:'',model,status:'draft',blocks:MODELS[model].map(block)};}
function move(blocks,a,b){const copy=blocks.slice();if([a,b].every(i=>Number.isInteger(i)&&i>=0&&i<copy.length))copy.splice(b,0,copy.splice(a,1)[0]);return copy;}
function payload(d){if(!Object.hasOwn(MODELS,d.model)||!['draft','ready'].includes(d.status)||!Array.isArray(d.blocks)||d.blocks.length>MAX)throw Error('Esboço inválido');const str=(v,n)=>{if(typeof v!=='string'||v.length>n)throw Error('Limite de texto excedido');return v;};return {title:str(d.title,200),reference:str(d.reference,200),model:d.model,status:d.status,blocks:d.blocks.map(b=>({...block(b.type),title:str(b.title,200),text:str(b.text,12000)}))};}
if(typeof module!=='undefined'&&module.exports){module.exports={newOutline,block,move,payload};return;}
let owner=null,epoch=0,draft=null,dirty=false,saving=false,timer=null,busy=false,loaded=false,rows=[],page=0,notice='',message='',search='';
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
function sessionChanged(u){if(u===owner)return;owner=u;++epoch;clearTimeout(timer);timer=null;draft=null;dirty=false;saving=false;busy=false;loaded=false;rows=[];page=0;notice='';message='';search='';root()?.replaceChildren();}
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
async function open(id,copy=false){if(busy||!owner)return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().select('id,title,reference,model,status,blocks,revision,updated_at').eq('id',id).eq('user_id',u).single();if(!valid(e,u))return;if(error||!data)throw Error();const p=payload(data);draft=copy?{...p,title:(p.title||'Sem título').slice(0,190)+' (cópia)',status:'draft'}:{...data,...p};notice='';message='Salvo na sua conta';if(copy)schedule();}
 catch(err){if(valid(e,u))notice='Não foi possível abrir este esboço.';}
 finally{if(valid(e,u)){busy=false;render();}}
}
async function remove(id){if(busy||!owner||!window.confirm('Excluir este esboço definitivamente?'))return;const e=epoch,u=owner;busy=true;render();
 try{const {data,error}=await db().delete().eq('id',id).eq('user_id',u).select('id').single();if(!valid(e,u))return;if(error||!data)throw Error();notice='Esboço excluído.';if(rows.length===1&&page>0)page--;}
 catch(err){if(valid(e,u))notice='Não foi possível excluir.';}
 finally{if(valid(e,u)){busy=false;loadList();}}
}
function start(model){draft=newOutline(model);notice='';schedule();render();}
function listUI(host){let model='Livre';const tools=el('div',undefined,'pulpito-toolbar');tools.append(select('Modelo inicial',choices(Object.keys(MODELS)),model,v=>model=v),btn('+ Novo esboço',()=>start(model),'primary'));host.append(tools);
 if(notice)host.append(el('p',notice,'pulpito-muted'));
 if(!loaded){host.append(btn('Tentar novamente',loadList));return;}
 const list=el('div',undefined,'pulpito-list');
 function draw(){list.replaceChildren();const visible=rows.slice(0,24).filter(r=>[r.title,r.reference,r.model].join(' ').toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')));
 if(!visible.length)list.append(el('p',rows.length?'Nenhum resultado nesta página.':'Nenhum esboço ainda. Comece com uma ideia!','pulpito-empty'));
 for(const r of visible){const c=el('article',undefined,'pulpito-card'),a=el('div',undefined,'pulpito-actions');a.append(btn('Abrir',()=>open(r.id),'primary'),btn('Duplicar',()=>open(r.id,true)),btn('Excluir',()=>remove(r.id),'danger'));c.append(el('small',r.status==='ready'?'Pronto':'Rascunho','pulpito-muted'),el('h3',r.title||'Sem título'),el('p',[r.reference,r.model].filter(Boolean).join(' · '),'pulpito-muted'),a);list.append(c);}}
 host.append(field('Buscar nesta página',search,v=>{search=v;draw();},false,200,'Tema ou referência'),list);draw();
 const a=el('div',undefined,'pulpito-actions'),p=btn('Anterior',()=>{page--;loadList();}),n=btn('Próxima',()=>{page++;loadList();});p.disabled=page===0;n.disabled=rows.length<=24;a.append(p,el('span','Página '+(page+1)),n,btn('Atualizar',loadList));host.append(a);
}
function editor(host){const d=draft,bar=el('div',undefined,'pulpito-toolbar');bar.append(btn('← Meus esboços',back),btn('Salvar agora',save,'primary'));const s=el('p',message,'pulpito-muted');s.id='pulpito-status';s.setAttribute('role','status');host.append(bar,s);
 const meta=el('div',undefined,'pulpito-card');meta.append(field('Tema',d.title,v=>{d.title=v;schedule();},false,200,'Qual é a mensagem central?'),field('Texto base',d.reference,v=>{d.reference=v;schedule();},false,200,'Ex.: 2 Timóteo 2:22-26'),select('Situação',[['draft','Rascunho'],['ready','Pronto para ministrar']],d.status,v=>{d.status=v;schedule();}));host.append(meta);
 d.blocks.forEach((b,i)=>{const c=el('article',undefined,'pulpito-card'),a=el('div',undefined,'pulpito-actions');const up=btn('↑',()=>{d.blocks=move(d.blocks,i,i-1);schedule();render();}),down=btn('↓',()=>{d.blocks=move(d.blocks,i,i+1);schedule();render();});up.disabled=i===0;down.disabled=i===d.blocks.length-1;up.setAttribute('aria-label','Mover bloco para cima');down.setAttribute('aria-label','Mover bloco para baixo');const cp=btn('Duplicar',()=>{d.blocks.splice(i+1,0,{...b});schedule();render();});cp.disabled=d.blocks.length>=MAX;
 a.append(el('strong',(i+1)+'. '+b.type),up,down,cp,btn('Remover',()=>{if((b.title||b.text)&&!window.confirm('Remover este bloco?'))return;d.blocks.splice(i,1);schedule();render();},'danger'));c.append(a,field('Título do bloco',b.title,v=>{b.title=v;schedule();}),field('Conteúdo',b.text,v=>{b.text=v;schedule();},true,12000,'Escreva sua ideia, explicação ou aplicação…'));host.append(c);});
 const a=el('div',undefined,'pulpito-toolbar');let type=TYPES[0];const add=btn('+ Adicionar bloco',()=>{if(d.blocks.length<MAX){d.blocks.push(block(type));schedule();render();}},'primary');add.disabled=d.blocks.length>=MAX;a.append(select('Tipo de bloco',choices(TYPES),type,v=>type=v),add);host.append(a,el('p',d.blocks.length+'/'+MAX+' blocos · '+d.model,'pulpito-muted'));
}
function render(){const h=root();if(!h)return;h.replaceChildren();if(!owner||owner!==uid()){h.append(el('p','Entre na sua conta para acessar seus esboços.'),btn('Entrar',()=>openModal('login-modal'),'primary'));return;}if(draft)editor(h);else if(busy)h.append(el('p','Carregando…','pulpito-muted'));else listUI(h);}
function activate(){sessionChanged(uid());if(draft||busy||loaded){render();return;}loadList();}
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});
window.ADPELPulpito={activate,sessionChanged};
})();
