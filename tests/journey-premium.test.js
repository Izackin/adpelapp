const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function harness(){
  function node(){const values=new Set();return {innerHTML:'',textContent:'',isConnected:true,style:{},classList:{add:x=>values.add(x),remove:x=>values.delete(x),contains:x=>values.has(x),toggle(x,v){if(v)values.add(x);else values.delete(x)}},replaceChildren(){this.innerHTML=''},querySelector(){return null},querySelectorAll(){return []},setAttribute(){},focus(){}}}
  const nodes=new Map(['journey-card-content','profile-journey-dashboard','daily-challenges-content','profile-cover-level','profile-content','public-profile-modal'].map(id=>[id,node()]));
  const requests=[],queryRequests=[];
  const c={owner:'u1',console:{error(){},warn(){},log(){}},window:{},document:{getElementById:id=>nodes.get(id)||null,addEventListener(){},querySelectorAll(){return []}},getCurrentUserInfo(){return {isLoggedIn:!!c.owner,user:c.owner?{id:c.owner}:null,profile:{id:c.owner,public_name:'Membro'}}},safeImageUrl:()=>null,escapeHtml:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),showToast(){},setTimeout,Intl,Date,URL};
  c.window.supabaseClient={rpc(name,args){return new Promise(resolve=>requests.push({name,args,resolve}))},from(table){let id;const q={select:()=>q,eq(k,v){id=v;return q},single(){return new Promise(resolve=>queryRequests.push({table,id,resolve}))},maybeSingle(){return new Promise(resolve=>queryRequests.push({table,id,resolve}))}};return q}};
  vm.createContext(c);vm.runInContext(read('spiritual-progress.js'),c);vm.runInContext(read('js/profile.js'),c);
  return {c,nodes,requests,queryRequests,journey:c.window.ADPELJourney};
}
const next=()=>new Promise(r=>setImmediate(r));
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function snapshot(id){return {progress:{user_id:id,xp:255,total_points:310,longest_streak:12,streak_days:2,bible_chapters:16},missions:[{id:'m',title:'Leia a Bíblia',activity_type:'bible_chapter_read',target_count:1,current_count:0,xp_reward:20}],completed_count:0,total_count:1,mission_date:day()};}
test('personal journey: trusted confirmed RPC snapshot, no additional award or query on re-render',async()=>{
  const {journey,nodes,requests}=harness();
  const result=journey.init();await next();assert.equal(requests.length,1);assert.equal(requests[0].name,'record_journey_action');
  requests[0].resolve({data:snapshot('u1'),error:null});await result;
  assert.match(nodes.get('profile-journey-dashboard').innerHTML,/255/);assert.match(nodes.get('profile-journey-dashboard').innerHTML,/310/);
  assert.match(nodes.get('journey-card-content').innerHTML,/0 de 1 missões hoje/);
  assert.match(nodes.get('daily-challenges-content').innerHTML,/Leia a Bíblia/);
  journey.renderCurrentJourney();await journey.init();assert.equal(requests.length,1);
});
test('personal journey: no prior account metrics or fabricated zero state after session change or RPC failure',async()=>{
  const {c,journey,nodes,requests}=harness();
  const first=journey.init();await next();
  c.owner='u2';journey.resetSession();journey.renderJourneyWidgets(null);
  requests[0].resolve({data:snapshot('u1'),error:null});await first;
  assert.doesNotMatch(nodes.get('profile-journey-dashboard').innerHTML,/255|310/);
  assert.match(nodes.get('profile-journey-dashboard').innerHTML,/Não foi possível consultar/);
  const second=journey.init();await next();requests[1].resolve({data:null,error:{message:'denied'}});await second;
  assert.match(nodes.get('profile-journey-dashboard').innerHTML,/Atualizar caminhada/);
  assert.doesNotMatch(nodes.get('profile-journey-dashboard').innerHTML,/journey-stat-card/);
});
test('personal journey: earned streak medal progress agrees with longest streak',()=>{
  const {journey}=harness();const medal=journey.getEarnedMedals({streak_days:1,longest_streak:10}).find(m=>m.id==='streak_7');
  assert.equal(medal.earned,true);assert.equal(medal.percent,100);
});
test('public profile: late response after another profile opens cannot replace selected member',async()=>{
  const {c,nodes,queryRequests}=harness();
  const first=c.loadPublicProfile('a');await next();const second=c.loadPublicProfile('b');await next();
  queryRequests[1].resolve({data:{id:'b',public_name:'Beto',show_public_profile:true},error:null});await next();
  queryRequests[2].resolve({data:null,error:null});await second;
  queryRequests[0].resolve({data:{id:'a',public_name:'Ana',show_public_profile:true},error:null});await first;
  assert.match(nodes.get('public-profile-modal').innerHTML,/Beto/);assert.doesNotMatch(nodes.get('public-profile-modal').innerHTML,/Ana/);
});
test('public profile: close and account change invalidate pending reads and clear personal data',async()=>{
  const {c,nodes,queryRequests}=harness();
  const pending=c.loadPublicProfile('a');await next();c.owner='u2';c.resetProfileSession();
  queryRequests[0].resolve({data:{id:'a',public_name:'Ana',show_public_profile:true},error:null});await pending;
  assert.equal(nodes.get('profile-content').innerHTML,'');assert.equal(nodes.get('public-profile-modal').innerHTML,'');
  assert.equal(c.window.ADPELOfferingReportData,null);
});
test('navigation: personal journey link reaches profile, ranking remains separate',()=>{
  const html=read('index.html');
  assert.match(html,/onclick="openProfileJourney\(\)" class="app-premium-link"/);
  assert.match(html,/onclick="navigateTo\('ranking'\)" class="app-list-link".*Ranking Amenfy/);
  assert.doesNotMatch(html,/visitante@adpel\.org\.br/);
});
test('profile: effective visibility matches the ranking/public profile filters',()=>{
  const {c}=harness();
  const privateProfile=c.profileVisibility({show_public_profile:false,show_in_ranking:true,show_phone:true});
  assert.equal(privateProfile.ranking,false);assert.equal(privateProfile.phone,false);
  assert.equal(c.profileVisibility(null).ranking,null);
});
