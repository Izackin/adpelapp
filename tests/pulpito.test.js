const {test}=require('node:test');
const assert=require('node:assert/strict');
const {newOutline,block,move,payload}=require('../js/pulpito.js');
test('modelos independentes e livre',()=>{const a=newOutline('Temática'),b=newOutline('Temática');a.blocks[0].text='Teste';assert.equal(b.blocks[0].text,'');assert.deepEqual(newOutline('Livre').blocks,[]);assert.throws(()=>newOutline('__proto__'));});
test('reordenação preserva original e limites',()=>{const a=[block('Introdução'),block('Conclusão')];assert.deepEqual(move(a,0,1),[a[1],a[0]]);assert.equal(a[0].type,'Introdução');assert.deepEqual(move(a,0,-1),a);});
test('validação e cópia do conteúdo',()=>{const a=newOutline('Textual');a.blocks[0].text='<img onerror=alert(1)>';const p=payload(a);assert.equal(p.blocks[0].text,a.blocks[0].text);assert.notEqual(p.blocks[0],a.blocks[0]);assert.throws(()=>payload({...a,title:'x'.repeat(201)}));assert.throws(()=>payload({...a,blocks:Array(61).fill(block('Tópico'))}));assert.throws(()=>payload({...a,blocks:[{type:'unknown'}]}));});
