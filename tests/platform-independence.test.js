const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('public exploration links only to existing public content and explicit current community',()=>{
 const page=read('explorar.html');
 assert.match(page,/href="bible\.html"/);
 assert.match(page,/href="harpa\.html"/);
 assert.match(page,/href="\/blog\/"/);
 assert.match(page,/conta independente e a entrada de novas igrejas ainda estão em preparação/);
 assert.doesNotMatch(page,/<script|<form|openOfertaModal|supabase|localStorage|admin\.html/i);
 for(const file of ['bible.html','harpa.html','explorar.css'])assert.ok(fs.existsSync(path.join(__dirname,'..',file)));
});
test('account signup and offerings disclose current institution; no new registration scope',()=>{
 const page=read('index.html'),auth=read('auth.js'),admin=read('admin.html');
 assert.match(page,/id="registration-scope-note"[^>]*>O cadastro atual é para membros e visitantes da ADPEL Santo André/);
 assert.match(page,/As ofertas deste ambiente são destinadas à ADPEL Santo André, não à Amenfy/);
 assert.match(page,/Beneficiário: ADPEL Assembleia de Deus/);
 assert.match(page,/href="explorar\.html"/);
 assert.match(auth,/input\.congregation !== 'adpel-santo-andre'/);
 assert.match(admin,/ADPEL Santo André · Gestão atual/);
 assert.match(admin,/id="admin-platform-link" hidden disabled/);
});
test('catalog candidate is not a production migration, has distinct scope and immutable client scope',()=>{
 const sql=read('supabase/drafts/church_content_catalog_pilot.sql');
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/church_id IS NULL AND congregation_id IS NULL AND is_published IS TRUE/);
 assert.match(sql,/can_manage_church_scope\(church_id, congregation_id\)/);
 assert.match(sql,/GRANT UPDATE \(title, summary, is_published\)/);
 assert.doesNotMatch(sql,/DROP CONSTRAINT|ALTER POLICY|GRANT DELETE/i);
 assert.match(read('scripts/test-multi-church-db.sh'),/content-catalog\.sql/);
});
