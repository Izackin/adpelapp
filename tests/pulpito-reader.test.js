const {test}=require('node:test');
const assert=require('node:assert/strict');
const {preachingSections}=require('../js/pulpito.js');
const b=(type,title,text='conteúdo')=>({type,title,text});
test('agrupa introdução, tópicos e conclusão sem perder ordem ou conteúdo',()=>{
 const blocks=[b('Nota pessoal','Objetivo'),b('Introdução','Introdução'),b('Contexto bíblico','Contexto'),b('Tópico','Ponto 1'),b('Aplicação prática','Aplicação'),b('Frase de impacto','Destaque'),b('Tópico','Ponto 2'),b('Subtópico','Detalhe'),b('Conclusão','Conclusão'),b('Apelo','Apelo')];
 const groups=preachingSections(blocks);assert.deepEqual(groups.map(g=>g.blocks.length),[3,3,2,2]);
 assert.deepEqual(groups.flatMap(g=>g.blocks.map(({index,...block})=>block)),blocks);
 assert.equal(groups[1].title,'Ponto 1');assert.equal(groups[3].title,'Conclusão');
});
test('ignora blocos totalmente vazios e preserva conteúdo sem título',()=>{
 const blocks=[b('Introdução','',''),b('Tópico','','texto'),b('Frase de impacto','frase','')];const g=preachingSections(blocks);
 assert.equal(g.length,1);assert.equal(g[0].title,'Tópico');assert.deepEqual(g[0].blocks.map(x=>x.index),[1,2]);assert.deepEqual(preachingSections([]),[]);
});
test('apelo sem conclusão inicia parte própria',()=>{assert.deepEqual(preachingSections([b('Tópico','Ponto'),b('Apelo','Convite')]).map(g=>g.kind),['Tópico','Apelo']);});
