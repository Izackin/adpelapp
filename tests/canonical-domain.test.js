const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('Netlify: primeira regra força 301 exclusivamente do domínio legado para o canônico',()=>{
  const rules=read('_redirects').split(/\r?\n/).map(line=>line.trim())
    .filter(line=>line&&!line.startsWith('#'));
  assert.deepEqual(rules[0].split(/\s+/),[
    'https://adpelsantoandre.netlify.app/*',
    'https://amenfy.com.br/:splat',
    '301!'
  ]);
  assert.notEqual(new URL(rules[0].split(/\s+/)[0]).host,
    new URL(rules[0].split(/\s+/)[1]).host);
});

test('PWA mantém ID, escopo, ponto de entrada e ícones relativos ao domínio canônico',()=>{
  const manifest=JSON.parse(read('manifest.json'));
  const canonical='https://amenfy.com.br/';
  assert.equal(manifest.name,'Amenfy');
  for(const key of ['id','scope','start_url']){
    assert.equal(manifest[key],'./',key);
    assert.equal(new URL(manifest[key],canonical).href,canonical);
  }
  for(const icon of manifest.icons){
    assert.ok(icon.src.startsWith('./images/amenfy-'));
    assert.equal(new URL(icon.src,canonical).origin,new URL(canonical).origin);
    assert.ok(fs.existsSync(path.resolve(root,icon.src)));
  }
  assert.match(read('index.html'),/<link rel="canonical" href="https:\/\/amenfy\.com\.br\/">/);
  assert.match(read('js/config.js'),/platformUrl: "https:\/\/amenfy\.com\.br\//);
});
