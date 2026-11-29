const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sample,newOutline,toTXT,fromTXT,toCSV,fromCSV,parseImport}=require('../js/pulpito.js');
test('TXT preserva todos os blocos, linhas, acentos e marcadores escapados',()=>{
 const d=sample();d.blocks[0].text='Ação;\n## Texto literal\n\\teste\n\núltima linha\n';d.blocks[1].title='Tema | detalhe';d.blocks[2].text='';
 assert.deepEqual(fromTXT(toTXT(d)),d);assert.deepEqual(parseImport('\uFEFF'+toTXT(d).replace(/\n/g,'\r\n')),d);
});
test('CSV preserva aspas, ponto e vírgula, texto e ordem',()=>{
 const d=sample();d.title='Tema "especial"; ação';d.blocks[0].text='primeira\nsegunda; "frase"\n';d.blocks[1].text='=1+1';d.blocks[2].text="'=texto";d.blocks[3].title='  @teste';
 const s=toCSV(d);assert.ok(s.includes("\"'=1+1\""));assert.ok(s.includes("\"'  @teste\""));assert.deepEqual(fromCSV(s),d);assert.deepEqual(parseImport(s),d);
});
test('formatos preservam esboço sem blocos',()=>{const d=newOutline('Livre');assert.deepEqual(fromTXT(toTXT(d)),d);assert.deepEqual(fromCSV(toCSV(d)),d);});
test('arquivos inválidos são rejeitados sem importação parcial',()=>{
 const d=sample();assert.throws(()=>fromTXT(toTXT(d).replace('## Introdução','## Desconhecido')));
 assert.throws(()=>fromCSV(toCSV(d).replace(';"2";',';"9";')));
 assert.throws(()=>fromCSV(toCSV(d).slice(0,-1)));
 assert.throws(()=>parseImport('Texto sem cabeçalho'));
 assert.throws(()=>fromTXT('PULPITO/1\nTEMA: teste'));
 assert.throws(()=>toTXT({...d,blocks:Array(61).fill(d.blocks[0])}));
 assert.throws(()=>fromTXT('x'.repeat(4*1024*1024+1)));
});
test('exporta somente conteúdo portátil, sem identificadores de conta',()=>{const d={...sample(),id:'private-id',user_id:'private-user',revision:9};for(const s of [toTXT(d),toCSV(d)])assert.doesNotMatch(s,/private-id|private-user/);});
