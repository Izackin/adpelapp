const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../js/community.js'),'utf8');
function harness(){
  const nodes=new Map(),toasts=[],pending=[],queries=[];
  function node(){return {innerHTML:'',textContent:'',value:'',dataset:{},isConnected:true,classList:{add(){},remove(){},toggle(){},contains(){return false}},setAttribute(){},querySelectorAll(){return[]},querySelector(){return null},focus(){},replaceChildren(){this.innerHTML=''}}}
  ['community-content','community-posts-list','community-feed-count','community-post-content','community-post-category','community-comments-p','community-comment-input-p','community-post-stats-p'].forEach(id=>nodes.set(id,node()));
  const c={console:{error(){},warn(){}},setTimeout,window:{},owner:'u1',master:false,profile:{full_name:'PRIVADO',email:'private@example.com',show_public_profile:false},document:{getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[],addEventListener(){}},showToast:(...x)=>toasts.push(x),escapeHtml:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;'),safeImageUrl:x=>/^https:\/\//.test(x||'')?x:null};
  c.getCurrentUserInfo=()=>({isLoggedIn:!!c.owner,user:c.owner?{id:c.owner}:null,profile:c.profile,isMaster:c.master});
  c.window.supabaseClient={from(table){
    const query={table,filters:[],select(){return this},eq(k,v){this.filters.push([k,v]);return this},in(){return this},order(){return this},limit(n){this.max=n;return this},insert(data){this.inserted=data;return this},delete(){this.deleted=true;return this},single(){return this},maybeSingle(){return this},then(resolve,reject){queries.push(query);if(table==='community_posts'||query.inserted||query.deleted){return new Promise(r=>pending.push({query,resolve:r})).then(resolve,reject)}return Promise.resolve({data:[],error:null}).then(resolve,reject)}};
    return query;
  }};
  vm.createContext(c);vm.runInContext(source,c);
  c.communityOwner='u1';
  return {c,nodes,toasts,pending,queries};
}
const delay=()=>new Promise(r=>setImmediate(r));
const post=(id='p',category='oracao',extra={})=>({id,user_id:'u2',category,content:'Mensagem',status:'published',...extra});
test('community: categories use existing keys and markup escapes untrusted content and URL',()=>{
  const {c,nodes}=harness();
  assert.equal(c.communityCategory('constructor'),null);
  assert.deepEqual(Object.keys(c.communityCategories),['comunhao','testemunho','oracao','gratidao','reflexao']);
  c.communityPostsCache=[post('p','oracao',{content:'<script>alert(1)</script>',image_url:'javascript:alert(1)',is_pinned:true,profiles:{public_name:'<img onerror=x>'}})];
  c.renderCommunityPosts();
  const html=nodes.get('community-posts-list').innerHTML;
  assert.match(html,/Oração/);assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img onerror=x&gt;/);
  assert.doesNotMatch(html,/<script>|src="javascript:|Excluir publicação/);
  assert.equal(nodes.get('community-feed-count').textContent,'1 publicação exibida');
});
test('community: public-profile fallback does not expose private name or email; moderation role is preserved',()=>{
  const {c}=harness();
  assert.deepEqual(Object.keys(c.getCommunityCurrentUserProfile()),[]);
  c.profile.show_public_profile=true;
  assert.equal(c.getCommunityCurrentUserProfile().full_name,'PRIVADO');
  assert.equal(c.getCommunityCurrentUserProfile().email,undefined);
  assert.match(c.renderCommunityPostMenu(post('p','oracao',{user_id:'u1'}),c.getCurrentUserInfo()),/Excluir publicação/);
  c.master=true;
  assert.match(c.renderCommunityPostMenu(post(),c.getCurrentUserInfo()),/Ocultar publicação/);
});
test('community: older filter response cannot replace newer results; queries filter published and limit 50',async()=>{
  const {c,pending}=harness();
  const first=c.loadCommunityData();await delay();
  c.setCommunityFilter('oracao');await delay();
  assert.equal(pending.length,2);
  assert.equal(pending[1].query.max,50);
  assert.deepEqual(pending[1].query.filters,[['status','published'],['category','oracao']]);
  pending[1].resolve({data:[post(),post('hidden','oracao',{status:'hidden'})],error:null});await delay();await delay();
  pending[0].resolve({data:[post('old','gratidao')],error:null});await first;
  assert.equal(c.communityPostsCache.length,1);assert.equal(c.communityPostsCache[0].id,'p');
});
test('community: account switch invalidates pending results and draft state',async()=>{
  const {c,pending,nodes}=harness();
  const first=c.loadCommunityData();await delay();
  c.owner='u2';c.resetCommunitySession();
  pending[0].resolve({data:[post()],error:null});await first;
  assert.equal(c.communityPostsCache.length,0);
  assert.equal(nodes.get('community-content').innerHTML,'');
  assert.equal(c.communityFilter,'all');
});
test('community: amen requires confirmed server ID, ignores double click, and handles failure',async()=>{
  const {c,pending,toasts}=harness();
  const p=post();p.community_reactions=[];c.communityPostsCache=[p];
  const first=c.toggleAmenReaction('p');await delay();await c.toggleAmenReaction('p');assert.equal(pending.length,1);
  pending[0].resolve({data:null,error:{message:'denied'}});await first;
  assert.equal(p.community_reactions.length,0);
  const second=c.toggleAmenReaction('p');await delay();pending[1].resolve({data:{id:'real',post_id:'p',user_id:'u1',reaction_type:'amen'},error:null});await second;
  assert.equal(p.community_reactions[0].id,'real');
  const third=c.toggleAmenReaction('p');await delay();pending[2].resolve({data:{id:'real'},error:null});await third;
  assert.equal(p.community_reactions.length,0);
  assert.ok(toasts.some(t=>t[1]==='error'));
});
test('community: comment preserves text on error, ignores duplicate sends and accepts only real persisted comment',async()=>{
  const {c,nodes,pending}=harness();const p=post();p.community_comments=[];c.communityPostsCache=[p];
  const input=nodes.get('community-comment-input-p');input.value='Amém, irmãos!';
  const first=c.createCommunityComment('p');await delay();await c.createCommunityComment('p');assert.equal(pending.length,1);assert.equal(input.disabled,true);
  pending[0].resolve({data:null,error:{message:'denied'}});await first;
  assert.equal(input.value,'Amém, irmãos!');assert.equal(input.disabled,false);assert.equal(p.community_comments.length,0);
  const second=c.createCommunityComment('p');await delay();pending[1].resolve({data:{id:'real-c',post_id:'p',user_id:'u1',content:input.value,status:'published'},error:null});await second;
  assert.equal(p.community_comments[0].id,'real-c');assert.equal(input.value,'');
});
