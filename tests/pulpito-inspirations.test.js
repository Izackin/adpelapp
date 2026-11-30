const {test}=require('node:test');
const assert=require('node:assert/strict');
const p=require('../js/pulpito.js');
const idea={title:'Identidade e caráter',category:'Frase de impacto',reference:'2 Timóteo 2:24',content:'O dom não substitui o caráter.',favorite:true};
test('inspiração é convertida para bloco com referência e conteúdo',()=>{
 assert.deepEqual(p.inspirationBlock(idea),{type:'Frase de impacto',title:idea.title,text:idea.reference+'\n'+idea.content});
 const d=p.inspirationOutline(idea);assert.equal(d.model,'Livre');assert.equal(d.title,idea.title);assert.equal(d.status,'draft');assert.deepEqual(p.fromTXT(p.toTXT(d)),d);
});
test('inserção não modifica esboço ou inspiração e respeita limite',()=>{
 const d=p.sample(),before=JSON.stringify(d),source=JSON.stringify(idea);const blocks=p.appendInspiration(d,idea);
 assert.equal(blocks.length,d.blocks.length+1);assert.equal(JSON.stringify(d),before);assert.equal(JSON.stringify(idea),source);
 assert.throws(()=>p.appendInspiration({blocks:Array(60).fill(d.blocks[0])},idea));
});
test('valida categoria, título e tamanho; busca sem acentos',()=>{
 assert.throws(()=>p.inspirationPayload({...idea,title:'   '}));assert.throws(()=>p.inspirationPayload({...idea,category:'x'}));
 assert.throws(()=>p.inspirationPayload({...idea,content:'x'.repeat(8001)}));
 assert.equal(p.inspirationMatches(idea,'TIMOTEO'),true);assert.equal(p.inspirationMatches(idea,'carater'),true);assert.equal(p.inspirationMatches(idea,'inexistente'),false);
});
test('todas as categorias mapeiam para tipos aceitos pelo Púlpito',()=>{
 for(const category of ['Pensamento','Versículo','Frase de impacto','Ilustração','Aplicação prática','Tema de mensagem','Anotação'])assert.equal(p.payload(p.inspirationOutline({...idea,category})).blocks.length,1);
});
