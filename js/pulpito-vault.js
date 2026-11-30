(function(root){
'use strict';
const KEY='adpel.pulpito.offline.v1',ITERATIONS=600000,MAX_BYTES=1500000,MAX_ITEMS=12;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const bytes=s=>encoder.encode(s);
function passphrase(p){if(typeof p!=='string'||p.length<12||p.length>256)throw Error('Use uma senha offline de 12 a 256 caracteres.');return p;}
function b64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);}
function un64(s){if(typeof s!=='string'||s.length>MAX_BYTES*2)throw Error('Cópia inválida.');return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
async function derive(p,salt){const key=await crypto.subtle.importKey('raw',bytes(passphrase(p)),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITERATIONS,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
function validate(v){
 if(!v||typeof v.owner!=='string'||!v.owner||!Array.isArray(v.items)||v.items.length>MAX_ITEMS)throw Error('Cópia offline inválida.');
 const ids=new Set();
 for(const x of v.items){
  if(!x||typeof x.id!=='string'||!x.id||ids.has(x.id)||typeof x.savedAt!=='string'||!Number.isFinite(Date.parse(x.savedAt))||typeof x.txt!=='string'||!x.txt.startsWith('PULPITO/1\n'))throw Error('Esboço offline inválido.');
  ids.add(x.id);
 }
 return v;
}
async function seal(v,p){
 validate(v);const plain=bytes(JSON.stringify(v));if(plain.length>MAX_BYTES)throw Error('Limite de armazenamento offline atingido.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await derive(p,salt);
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(KEY)},key,plain);
 return JSON.stringify({v:1,salt:b64(salt),iv:b64(iv),data:b64(new Uint8Array(data))});
}
async function unseal(raw,p){
 passphrase(p);if(typeof raw!=='string'||raw.length>MAX_BYTES*2)throw Error('Cópia inválida.');
 try{
  const x=JSON.parse(raw);if(x.v!==1)throw Error();
  const salt=un64(x.salt),iv=un64(x.iv),data=un64(x.data);if(salt.length!==16||iv.length!==12||data.length>MAX_BYTES+16)throw Error();
  const key=await derive(p,salt),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:bytes(KEY)},key,data);
  return validate(JSON.parse(decoder.decode(plain)));
 }catch(e){throw Error('Senha incorreta ou cópia offline danificada.');}
}
function upsert(v,owner,item){
 validate(v);if(v.owner!==owner)throw Error('Esta cópia offline pertence a outra conta. Use outro dispositivo ou exclua a cópia local conscientemente.');
 const items=[item,...v.items.filter(x=>x.id!==item.id)];return validate({owner,items});
}
function load(){return localStorage.getItem(KEY);}
function write(expected,encrypted){if(load()!==expected)throw Error('A cópia mudou em outra aba. Tente novamente.');localStorage.setItem(KEY,encrypted);if(load()!==encrypted)throw Error('Não foi possível confirmar o armazenamento local.');}
function erase(){localStorage.removeItem(KEY);}
const api=Object.freeze({KEY,MAX_ITEMS,seal,unseal,upsert,load,write,erase});
if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.ADPELPulpitoVault=api;
})(typeof window==='undefined'?null:window);
