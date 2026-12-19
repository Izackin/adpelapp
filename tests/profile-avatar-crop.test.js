const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

function harness() {
  const context = vm.createContext({window:{},document:{addEventListener(){}}});
  vm.runInContext(readFileSync(join(__dirname,'../js/profile.js'),'utf8'),context);
  return context;
}

test('recorte quadrado centraliza fotos panorâmicas e retratos', () => {
  const {computeAvatarCrop} = harness();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(computeAvatarCrop(1200,600)), {x:300,y:0,size:600});
  assert.deepEqual(plain(computeAvatarCrop(600,1200)), {x:0,y:300,size:600});
  assert.deepEqual(plain(computeAvatarCrop(600,1200,{zoom:1.5,x:0,y:100})), {x:0,y:800,size:400});
});

test('zoom e deslocamento ficam dentro dos limites da foto', () => {
  const {computeAvatarCrop} = harness();
  for (const [w,h] of [[900,300],[300,900],[400,400]]) {
    for (const z of [-1,1,1.6,3,10]) {
      for (const x of [-50,0,50,100,200]) {
        for (const y of [-50,0,50,100,200]) {
          const crop = computeAvatarCrop(w,h,{zoom:z,x,y});
          assert.ok(crop.x >= 0 && crop.y >= 0 && crop.size > 0);
          assert.ok(crop.x+crop.size <= w+1e-9 && crop.y+crop.size <= h+1e-9);
        }
      }
    }
  }
  assert.throws(()=>computeAvatarCrop(0,600),/Imagem inválida/);
});

test('prévia e imagem de 512 px usam exatamente o mesmo recorte', () => {
  const {drawAvatarCrop} = harness();
  const calls=[];
  const canvas = size => ({width:size,height:size,getContext:()=>({clearRect(){},drawImage(...args){calls.push(args)}})});
  const image={naturalWidth:600,naturalHeight:1200};
  const crop={zoom:1.5,x:20,y:100};
  drawAvatarCrop(canvas(256),image,crop);
  drawAvatarCrop(canvas(512),image,crop);
  assert.deepEqual(calls[0].slice(1,5),[40,800,400,400]);
  assert.deepEqual(calls[0].slice(1,5),calls[1].slice(1,5));
  assert.deepEqual(calls[1].slice(5),[0,0,512,512]);
});
