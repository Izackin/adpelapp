const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const js=fs.readFileSync(require.resolve('../js/pulpito.js'),'utf8');
const css=fs.readFileSync(require.resolve('../pulpito.css'),'utf8');
test('modo imersivo usa contêiner próprio e fallback sem largura máxima',()=>{
 assert.match(js,/frame\.requestFullscreen\(\)/);
 assert.match(js,/frame\.append\(header,meta,progress,body,footer\)/);
 assert.match(js,/navigationGroup\.append\(el\('h3','Navegação'\),jump,track\)/);
 assert.match(css,/\.pulpito-reader\.pulpito-immersive \.pulpito-reader-content\{width:100%;max-width:none/);
});
test('mantém relógio e oferece saída sem perder o parágrafo',()=>{
 assert.match(js,/time\.addEventListener\('click',\(\)=>setImmersive\(!r\.immersive\)\)/);
 assert.match(js,/const anchor=captureAnchor\(\)/);
 assert.match(js,/restoreAnchor\(anchor\)/);
 assert.match(js,/if\(r\.immersive\)setImmersive\(false\);else closeReader\(\)/);
 assert.match(js,/if\(on&&!r\.continuous\)\{r\.continuous=true;draw\(\);\}/);
});

test('ajustes isolam completamente a leitura e devolvem foco',()=>{
 assert.match(js,/settingsPanel\.setAttribute\('aria-modal','true'\)/);
 assert.match(js,/for\(const n of readingNodes\)n\.inert=true/);
 assert.match(js,/for\(const n of readingNodes\)n\.inert=false/);
 assert.match(js,/else if\(r\.settingsOpen\)closeSettings\(\)/);
 assert.match(css,/\.pulpito-reader-settings\{position:absolute;inset:0;z-index:4;background:#0b1420/);
 assert.match(css,/pulpito-settings-open>\.pulpito-reader-content,\n\.pulpito-reader-frame\.pulpito-settings-open>\.pulpito-reader-footer\{visibility:hidden!important\}/);
});
