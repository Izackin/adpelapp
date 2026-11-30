(function(){
'use strict';
const vault=window.ADPELPulpitoVault,reader=window.ADPELPulpitoOfflineReader,root=document.getElementById('pulpito-offline-root');
const form=document.getElementById('offline-unlock'),pass=document.getElementById('offline-password'),list=document.getElementById('offline-list'),msg=document.getElementById('offline-message'),lock=document.getElementById('offline-lock'),erase=document.getElementById('offline-erase');
let generation=0,unlocked=null;
function clear(){++generation;unlocked=null;reader.close();list.replaceChildren();pass.value='';form.hidden=false;lock.hidden=true;form.querySelector('button').disabled=false;}
function message(s){msg.textContent=s;}
function availability(){try{const exists=!!vault.load();form.hidden=!exists;erase.hidden=!exists;message(exists?'Digite a senha offline para abrir suas cópias.':'Nenhuma cópia preparada. Volte ao Púlpito com internet e use Salvar offline.');}catch(e){form.hidden=true;erase.hidden=true;message('Armazenamento local indisponível.');}}
function node(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
function draw(v){
 list.replaceChildren();form.hidden=true;lock.hidden=false;message('Cópias locais · somente leitura. Os dados podem estar desatualizados.');
 for(const item of v.items){
  const d=reader.parse(item.txt),card=node('article','');card.className='pulpito-card';
  const h=node('h3',d.title||'Sem título'),p=node('p',d.reference),date=node('p','Cópia de '+new Date(item.savedAt).toLocaleString('pt-BR')),b=node('button','Ministrar');b.type='button';b.className='pulpito-button primary';
  b.addEventListener('click',()=>{if(unlocked===v)reader.open(item.txt);});card.append(h,p,date,b);list.append(card);
 }
}
form.addEventListener('submit',async e=>{
 e.preventDefault();const g=++generation,button=form.querySelector('button');button.disabled=true;message('Desbloqueando…');
 try{const raw=vault.load();if(!raw)throw Error('Nenhuma cópia disponível.');const v=await vault.unseal(raw,pass.value);if(g!==generation)return;if(vault.load()!==raw)throw Error('A cópia mudou em outra aba.');for(const x of v.items)reader.parse(x.txt);unlocked=v;draw(v);}
 catch(error){if(g===generation){clear();message(error.message);}}
 finally{pass.value='';if(g===generation)button.disabled=false;}
});
lock.addEventListener('click',()=>{clear();availability();});
erase.addEventListener('click',()=>{if(!window.confirm('Excluir todas as cópias offline deste dispositivo? Os esboços online não serão afetados.'))return;clear();try{vault.erase();availability();}catch(e){message('Não foi possível excluir as cópias locais.');}});
window.addEventListener('storage',e=>{if(e.key===vault.KEY||e.key===null){clear();availability();}});
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',()=>{if(!unlocked)availability();});
availability();
})();
