const {test}=require('node:test');
const assert=require('node:assert/strict');
const p=require('../js/pulpito.js');
const api=require('../js/bible-references.js');
test('importa texto livre com metadados explícitos, títulos e conteúdo íntegro',()=>{
 const raw='Tema: Avançar\r\nTexto base: Deuteronômio 1:6\r\n\r\nIntrodução\r\nPrimeira linha\r\n\r\n1. Um novo tempo\r\nJoão 3:16\r\n- Aplicação\r\n\r\n## Segundo ponto\r\n**Fé**\r\nConclusão: Caminhada\r\nFinal';
 const d=p.fromPlainText(raw);
 assert.equal(d.title,'Avançar');assert.equal(d.reference,'Deuteronômio 1:6');assert.equal(d.status,'draft');
 assert.deepEqual(d.blocks.map(b=>[b.type,b.title]),[['Introdução',''],['Tópico','1. Um novo tempo'],['Tópico','Segundo ponto'],['Conclusão','Caminhada']]);
 assert.equal(d.blocks[0].text,'Primeira linha\n');
 assert.equal(d.blocks[1].text,'João 3:16\n- Aplicação\n');
 assert.equal(d.blocks[2].text,'**Fé**');assert.equal(d.blocks[3].text,'Final');
 assert.deepEqual(p.referencesIn(d.blocks[1].text,api).map(api.label),['João 3:16']);
 assert.deepEqual(p.fromCSV(p.toCSV(d)),d);assert.deepEqual(p.fromTXT(p.toTXT(d)),d);
});
test('texto livre sem títulos não é truncado ou interpretado como HTML',()=>{
 const raw='O Senhor é bom.\n1. Primeiro item\n2. Segundo item\n<img src=x onerror=alert(1)>\n';
 const d=p.fromPlainText(raw);
 assert.equal(d.title,'');assert.deepEqual(d.blocks,[{type:'Introdução',title:'',text:raw}]);
});
test('não trata formato estruturado, conteúdo vazio ou limites excedidos como importação válida',()=>{
 for(const raw of ['', '   ',p.toTXT(p.sample()),p.toCSV(p.sample()),'Tema: Apenas título','x'.repeat(12001),'Tema: '+ 'x'.repeat(201)+'\nTexto',Array.from({length:61},(_,i)=>'## Parte '+i+'\nTexto').join('\n')]){
  assert.throws(()=>p.fromPlainText(raw),undefined,raw.slice(0,40));
 }
 assert.throws(()=>p.parseImport('Uma mensagem comum'));
});
test('retomada só usa rascunho verdadeiro na página carregada e não altera a lista',()=>{
 const rows=[{id:'1',status:'ready'},{id:'2',status:'draft'},{id:'3',status:'draft'}],before=JSON.stringify(rows);
 assert.equal(p.outlinePreview(rows).id,'2');assert.equal(JSON.stringify(rows),before);assert.equal(p.outlinePreview(rows.slice(0,1)),null);
 assert.equal(p.outlinePreview([...Array.from({length:24},()=>({status:'ready'})),{status:'draft'}]),null);
});
