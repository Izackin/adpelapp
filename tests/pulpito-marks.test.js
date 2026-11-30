const {test}=require('node:test');
const assert=require('node:assert/strict');
const p=require('../js/pulpito.js');
const api=require('../js/bible-references.js');
test('marcadores produzem partes textuais, sem interpretar HTML',()=>{
 const raw='Antes **fé** __amor__ ==<img src=x onerror=alert(1)>== depois';
 assert.deepEqual(p.markupParts(raw).map(({kind,text})=>[kind,text]),[['plain','Antes '],['bold','fé'],['plain',' '],['underline','amor'],['plain',' '],['highlight','<img src=x onerror=alert(1)>'],['plain',' depois']]);
 assert.equal(p.plainMarkup('**incompleto'),'**incompleto');
});
test('seleção formata, alterna e remove marcações sem perder conteúdo',()=>{
 const x=p.formatSelection('Tenha fé hoje',6,8,'highlight');assert.equal(x.value,'Tenha ==fé== hoje');
 const y=p.formatSelection(x.value,x.start,x.end,'bold');assert.equal(y.value,'Tenha **fé** hoje');
 assert.equal(p.formatSelection(y.value,y.start,y.end,'bold').value,'Tenha fé hoje');
 assert.equal(p.formatSelection(x.value,6,12,'clear').value,'Tenha fé hoje');
 assert.throws(()=>p.formatSelection('a\nb',0,3,'bold'));assert.throws(()=>p.formatSelection(x.value,7,9,'bold'));assert.throws(()=>p.formatSelection('fé',0,2,'bold',3));
});
test('linhas marcadas sobrevivem aos níveis simplificados e ao TXT/CSV',()=>{
 const d=p.sample();d.blocks[0].text='Contexto\nDetalhe dispensável\n==Ponto essencial==';
 assert.deepEqual(p.readingLines(d.blocks[0],'outline'),['Contexto','==Ponto essencial==']);
 assert.deepEqual(p.readingLines(d.blocks[0],'keys'),['==Ponto essencial==']);
 assert.deepEqual(p.fromTXT(p.toTXT(d)),d);assert.deepEqual(p.fromCSV(p.toCSV(d)),d);
 assert.deepEqual(p.referencesIn('**2 Timóteo 2:22-26**',api).map(api.label),['2 Timóteo 2:22–26']);
});
test('controle de tópicos é explícito, reversível e independente do original',()=>{
 const start=new Set(),one=p.toggleCompleted(start,1,3),two=p.toggleCompleted(one,2,3);
 assert.equal(start.size,0);assert.deepEqual([...two],[1,2]);assert.deepEqual([...p.toggleCompleted(two,1,3)],[2]);
 assert.deepEqual([...p.toggleCompleted(two,4,3)],[1,2]);
});

test('permite um sinal de igualdade dentro do destaque',()=>{const x=p.formatSelection('fé = confiança',0,14,'highlight');assert.equal(p.plainMarkup(x.value),'fé = confiança');assert.equal(p.markupParts(x.value)[0].kind,'highlight');});
