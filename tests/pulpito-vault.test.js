const {test}=require('node:test');
const assert=require('node:assert/strict');
const vault=require('../js/pulpito-vault.js');
const {toTXT,sample}=require('../js/pulpito.js');
const item={id:'a',txt:toTXT(sample()),savedAt:'2026-11-29T12:00:00Z'};
const data={owner:'owner-1',items:[item]},password='teste senha exclusiva';
test('cofre criptografa e recupera sem expor título, texto ou dono',async()=>{
 const encrypted=await vault.seal(data,password);assert.doesNotMatch(encrypted,/owner-1|Tema da mensagem|PULPITO\/1/);
 assert.deepEqual(await vault.unseal(encrypted,password),data);
 await assert.rejects(vault.unseal(encrypted,'senha incorreta 123'));
 const again=await vault.seal(data,password);assert.notEqual(encrypted,again);
 const broken=JSON.parse(encrypted);broken.data=(broken.data[0]==='A'?'B':'A')+broken.data.slice(1);await assert.rejects(vault.unseal(JSON.stringify(broken),password));
});
test('não permite misturar contas ou ultrapassar limites',async()=>{
 assert.throws(()=>vault.upsert(data,'owner-2',item));
 assert.equal(vault.upsert(data,'owner-1',{...item,savedAt:'2026-11-30T12:00:00Z'}).items.length,1);
 assert.throws(()=>vault.upsert({owner:'owner-1',items:Array.from({length:12},(_,i)=>({...item,id:String(i)}))},'owner-1',item));
 await assert.rejects(vault.seal(data,'123456'));
});
test('cópia local detecta alteração concorrente',()=>{
 let value=null;global.localStorage={getItem:()=>value,setItem:(_,v)=>{value=v;},removeItem:()=>{value=null;}};
 try{vault.write(null,'cipher');assert.equal(vault.load(),'cipher');assert.throws(()=>vault.write(null,'new'));vault.erase();assert.equal(vault.load(),null);}finally{delete global.localStorage;}
});
