const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('Amenfy public identity and sharing metadata',()=>{
  const html=read('index.html');
  assert.match(html,/<title>Amenfy \| Sua fé\. Sua jornada\.<\/title>/);
  assert.equal((html.match(/<meta name="description"/g)||[]).length,1);
  assert.match(html,/<link rel="canonical" href="https:\/\/amenfy\.com\.br\/"\s*>/);
  assert.match(html,/<meta property="og:image" content="https:\/\/amenfy\.com\.br\/images\/amenfy-social\.jpg"/);
  assert.ok(fs.statSync(path.join(root,'images/amenfy-social.jpg')).size>1000);
  assert.equal((html.match(/src="images\/amenfy-mark\.png"/g)||[]).length,7);
  assert.doesNotMatch(html,/src="images\/adpel\.logo\.png"|>ADPEL<|Instale o App ADPEL/);
  for(const file of ['bible.html','harpa.html','admin.html','offline.html','pulpito-offline.html','platform-admin.html','institutional-admin.html']){
    assert.match(read(file),/<title>[^<]*Amenfy[^<]*<\/title>/,file);
  }
});

test('app icon identity has distinct maskable and legacy institutional assets',()=>{
  const png=file=>fs.readFileSync(path.join(root,'images',file));
  for(const [file,dimension] of [['amenfy-mark.png',512],['favicon-32.png',32],['apple-touch-icon.png',180],['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512],['amenfy-favicon-32.png',32],['amenfy-apple-touch-icon.png',180],['amenfy-icon-192.png',192],['amenfy-icon-512.png',512],['amenfy-icon-maskable-512.png',512]]){
    const b=png(file);assert.equal(b.subarray(1,4).toString(),'PNG');assert.equal(b.readUInt32BE(16),dimension);assert.equal(b.readUInt32BE(20),dimension);
  }
  assert.notDeepEqual(png('icon-512.png'),png('icon-maskable-512.png'));
  assert.notDeepEqual(png('amenfy-mark.png'),png('adpel.logo.png'));
  assert.match(read('certificate-print.js'),/images\/adpel\.logo\.png/);
  assert.match(read('js/offerings.js'),/PIX_NAME = 'ADPEL ASSEMBLEIA DE DEUS'/);
  assert.match(read('js/tutor.js'),/official_local: 'Documento oficial ADPEL'/);
  assert.match(read('index.html'),/value="adpel-santo-andre"/);
  assert.match(read('supabase.js'),/window\.ADPEL\s*=/);
});
