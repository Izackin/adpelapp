const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readingLines,referencesIn,checkPassage}=require('../js/pulpito.js');
const api=require('../js/bible-references.js');
test('níveis de leitura não alteram o conteúdo original',()=>{
 const b={type:'Tópico',title:'Fuja',text:'Ideia principal\nExplicação extensa\n- Orgulho\n- Vaidade'};
 const original=JSON.stringify(b);
 assert.deepEqual(readingLines(b,'full'),['Ideia principal','Explicação extensa','- Orgulho','- Vaidade']);
 assert.deepEqual(readingLines(b,'outline'),['Ideia principal','- Orgulho','- Vaidade']);
 assert.deepEqual(readingLines(b,'keys'),['- Orgulho','- Vaidade']);assert.equal(JSON.stringify(b),original);
});
test('impacto e referência permanecem integrais; aplicação permanece no esboço',()=>{
 for(const type of ['Frase de impacto','Referência bíblica'])assert.deepEqual(readingLines({type,title:'',text:'a\nb'},'keys'),['a','b']);
 assert.deepEqual(readingLines({type:'Aplicação prática',title:'A',text:'a\nb'},'outline'),['a','b']);
});
test('referências completas e relativas são reconhecidas sem inventar capítulo',()=>{
 const base=api.parseReference('2 Timóteo 2:22-26');
 assert.deepEqual(referencesIn('Ponto — v. 24; cf. 1 Timóteo 4:12 e João 3:16',api,base).map(api.label),['1 Timóteo 4:12','João 3:16','2 Timóteo 2:24']);
 assert.deepEqual(referencesIn('v. 24',api,null),[]);
 assert.deepEqual(referencesIn('2 Timóteo 9:1',api),[]);
});
test('valida intervalo completo antes de apresentar texto',()=>{
 const ref=api.parseReference('2 Timóteo 2:22-24');
 assert.throws(()=>checkPassage([{verse:22},{verse:24}],ref));
 assert.equal(checkPassage([{verse:22},{verse:23},{verse:24}],ref).length,3);
});
