const {test}=require('node:test');
const assert=require('node:assert/strict');
const p=require('../js/pulpito.js');
test('histórico usa snapshot e valida data e duração',()=>{
 const d=p.sample(),v=p.historySeed(d,25);v.preached_on='2026-11-29';v.place='ADPEL';v.occasion='Culto de jovens';
 const h=p.historyPayload(v);assert.equal(h.title,d.title);assert.equal(h.reference,d.reference);assert.equal(h.duration_minutes,25);
 d.title='Alterado';assert.notEqual(h.title,d.title);
 assert.equal(p.historyPayload({...v,duration_minutes:''}).duration_minutes,null);
 for(const date of ['2026-02-30','2026-13-01','1899-01-01','2026-2-1'])assert.throws(()=>p.historyPayload({...v,preached_on:date}));
 for(const duration of [0,1441,'2.5','abc'])assert.throws(()=>p.historyPayload({...v,duration_minutes:duration}));
});
test('série valida título e posição sem modificar esboços',()=>{
 assert.deepEqual(p.seriesPayload({title:'  Jovens  ',description:' Fé '}),{title:'Jovens',description:'Fé'});
 assert.throws(()=>p.seriesPayload({title:' ',description:''}));
 assert.equal(p.seriesPosition('7'),7);for(const x of [0,-1,10000,'2.5',''])assert.throws(()=>p.seriesPosition(x));
});
