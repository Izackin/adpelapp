const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const learning = require('../js/course-learning.js');

test('progress counts only valid distinct lessons and never completes a course without lessons', () => {
  const p = learning.progress(3, [0, 0, 2, -1, 3, '1', 1.5]);
  assert.deepEqual([...p.completed], [0, 2]);
  assert.equal(p.done, 2);
  assert.equal(p.percent, 67);
  assert.deepEqual(learning.catalogProgress(0, 9), { total: 0, done: 0, percent: 0 });
  assert.deepEqual(learning.catalogProgress(2, 9), { total: 2, done: 2, percent: 100 });
  assert.equal(learning.countLessons(-5), 0);
  assert.equal(learning.countLessons('2.7'), 0);
  assert.equal(learning.countLessons(Infinity), 0);
});

test('resume tracks only account/course/selected index, validates range and falls back to pending or review', () => {
  let value;
  const storage = {getItem: () => value, setItem: (_, v) => { value = v; }};
  learning.recordLesson(storage, 'u1', 'a', 2);
  learning.recordLesson(storage, 'u2', 'a', 1);
  learning.recordLesson(storage, 'u1', 'b', 0);
  assert.equal(learning.lastLesson(storage, 'u1', 'a', 3), 2);
  assert.equal(learning.lastLesson(storage, 'u2', 'a', 3), 1);
  assert.equal(learning.lastLesson(storage, 'u1', 'a', 2), null);
  assert.equal(learning.lastLesson(storage, 'u3', 'a', 3), null);
  assert.deepEqual(Object.keys(JSON.parse(value)[0]).sort(), ['course','index','owner']);
  assert.equal(learning.recommendation(3, [0], 2), 2);
  assert.equal(learning.recommendation(3, [0,2], 2), 1);
  assert.equal(learning.recommendation(3, [0,1,2], 2), 2);
  assert.equal(learning.recommendation(0, [], 0), null);
  assert.equal(learning.recommendation(3, [], 99), 0);
  for (let i=0;i<40;i++) learning.recordLesson(storage, 'u1', 'c'+i, 0);
  assert.equal(JSON.parse(value).length, 32);
  value = 'invalid';
  assert.equal(learning.lastLesson(storage,'u1','a',3), null);
  assert.doesNotThrow(() => learning.recordLesson(null,'u1','a',2));
});

const source = fs.readFileSync(require.resolve('../js/paid-courses.js'), 'utf8');
const extract = (a,b) => source.slice(source.indexOf(a),source.indexOf(b));
function harness() {
  const els = {};
  let owner='u1';
  const calls=[];
  function el() {const classes = new Set(['hidden']);return {innerHTML:'',textContent:'',classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)},appendChild(child){this.child=child;}};}
  const ctx = {
    window:{ADPELCourseLearning:learning},
    document:{getElementById:id=>els[id]||(els[id]=el()),createElement:el},
    currentOpenCourse:null,
    getCurrentUserInfo:()=>({isLoggedIn:!!owner,user:owner?{id:owner}:null}),
    resetCourseLearning:(c)=>calls.push(['reset', c.lessons.length]),
    presentCourseLearningModal:()=>{},
    authorizeCourseLearning:c=>calls.push(['authorized',c.id]),
    renderCourseLessons:async c=>calls.push(['render',c.id]),
    updateCertificateButton:async(id,n)=>calls.push(['certificate',id,n]),
    normalizeLessons:rows=>rows,
    openModal: id=>calls.push(['login', id]),
    paidGetCurrentCourseAccess:async()=>({status:'pending'}),
    paidLoadProtectedLessons:async id=>{calls.push(['protected',id]);return [{title:'Aula',url:'https://youtu.be/abcdefghijk'}];},
    escapeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'),
    safeImageUrl:s=>String(s||'').startsWith('https://')?s:'',
    encodeInlineJson:v=>encodeURIComponent(JSON.stringify(v)).replace(/'/g,'%27'),
    console:{error(){},warn(){}}
  };
  vm.createContext(ctx);
  vm.runInContext(extract('function paidCoursesFormatBRL','async function paidGetCurrentCourseAccess'),ctx);
  vm.runInContext(extract('function paidSetCourseContentVisibility','async function requestCurrentCourseAccess'),ctx);
  return {ctx,els,calls,setOwner:v=>{owner=v;},open:course=>ctx.paidOpenCourseModal(encodeURIComponent(JSON.stringify(course)))};
}
test('locked courses hide progress on cards and reject embedded lesson URLs before access gate', async () => {
  const h=harness(), locked={id:'a',title:'<img onerror=alert(1)>',description:'<script>',is_paid:true,hasAccess:false,accessStatus:'pending',price_cents:900,totalLessons:3,completedLessons:2,thumbnail_url:'javascript:alert(1)',lessons:[{url:'forged'}]};
  const card=h.ctx.paidCourseCarouselCard(locked,'Continuar');
  assert.match(card,/Aguardando liberação/);
  assert.match(card,/&lt;img/);
  assert.doesNotMatch(card,/javascript:|course-card-progress|<script>/);
  await h.open(locked);
  assert.deepEqual(h.calls,[['reset',0]]);
  assert.equal(h.els['course-access-panel'].classList.contains('hidden'),false);
  assert.equal(h.els['course-content-area'].classList.contains('hidden'),true);
  assert.equal(h.els['course-access-action'].disabled,true);
  h.ctx.paidGetCurrentCourseAccess=async()=>({status:'active'});
  await h.open(locked);
  assert.deepEqual(h.calls.slice(1),[['reset',0],['protected','a'],['authorized','a'],['render','a'],['certificate','a',1]]);
});
test('paid course authorizes only after successful content fetch; ignores stale account and modal', async () => {
  const h=harness();
  let resolve;
  h.ctx.paidGetCurrentCourseAccess=()=>new Promise(r=>resolve=r);
  const request=h.open({id:'paid',is_paid:true});
  h.setOwner('u2');resolve({status:'active'});await request;
  assert.deepEqual(h.calls,[['reset',0]]);
  h.ctx.paidLoadProtectedLessons=()=>Promise.reject(Error('failed'));
  await h.open({id:'free'});
  assert.match(h.els['course-content-status'].textContent,/Não foi possível/);
  assert.equal(h.els['course-content-area'].classList.contains('hidden'),true);
  assert.equal(h.els['course-content-status'].child.textContent,'Tentar novamente');
  let resolveContent;
  h.ctx.paidLoadProtectedLessons=()=>new Promise(r=>resolveContent=r);
  const pending=h.open({id:'free'});
  h.ctx.currentOpenCourse=null;resolveContent([{title:'private'}]);await pending;
  assert.deepEqual(h.calls,[['reset',0],['reset',0],['reset',0]]);
  h.setOwner(null);await h.open({id:'free'});
  assert.deepEqual(h.calls.at(-1),['login','login-modal']);
});
test('catalog sync uses only progress metadata, respects owner and locked state', () => {
  const h=harness();
  vm.runInContext("paidCatalogOwner='u1';paidCatalog=[{id:'a',totalLessons:2,completedLessons:0,status:'not-started'},{id:'paid',is_paid:true,hasAccess:false,totalLessons:2,completedLessons:0,status:'locked'}]",h.ctx);
  h.ctx.paidSyncCatalogProgress({id:'a',lessons:['private']},{total:2,done:2},'u2');
  h.ctx.paidSyncCatalogProgress({id:'paid',lessons:['private']},{total:2,done:2},'u1');
  assert.equal(h.ctx.paidCatalog[0].status,'not-started');
  assert.equal(h.ctx.paidCatalog[1].status,'locked');
  h.ctx.paidSyncCatalogProgress({id:'a',lessons:['private']},{total:2,done:2},'u1');
  assert.equal(h.ctx.paidCatalog[0].status,'completed');
  assert.equal(h.ctx.paidCatalog[0].lessons,undefined);
  h.ctx.paidSyncCatalogProgress({id:'a'},{total:0,done:0},'u1');
  assert.equal(h.ctx.paidCatalog[0].status,'not-started');
});

test('certificate and contribution dialogs are not nested within the hidden offer dialog; PIX steps are siblings', () => {
  const html = fs.readFileSync(require.resolve('../index.html'),'utf8');
  const stack = [], locations = {};
  for (const token of html.matchAll(/<div\b[^>]*>|<\/div>/gi)) {
    if (token[0] === '</div>') { stack.pop(); continue; }
    const id = token[0].match(/\bid="([^"]+)"/)?.[1] || '';
    if (id) locations[id] = [...stack];
    stack.push(id);
  }
  assert.ok(!locations['certificate-view-modal'].includes('oferta-modal'));
  assert.ok(!locations['contribution-modal'].includes('oferta-modal'));
  assert.ok(!locations['login-modal'].includes('oferta-modal'));
  assert.ok(!locations['oferta-pix-container'].includes('oferta-etapa-valor'));
  assert.ok(!locations['oferta-sucesso'].includes('oferta-etapa-valor'));
});
