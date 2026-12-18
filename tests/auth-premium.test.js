const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function harness(){
  const nodes=new Map(),indicators=[],steps=[],requests=[],closed=[],nav=[];
  const byId=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id)};
  function node(id=''){
    const classes=new Set(),attrs={};
    return {id,value:'',textContent:'',checked:false,disabled:false,isConnected:true,dataset:{},attributes:attrs,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(x,v){if(v)classes.add(x);else classes.delete(x)}},setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]},querySelectorAll(){return []},focus(){doc.activeElement=this},reset(){},addEventListener(){},getClientRects(){return [{}]}};
  }
  const doc={getElementById:byId,querySelectorAll:q=>q==='[data-register-indicator]'?indicators:[],addEventListener(){},activeElement:null};
  for(let i=1;i<=3;i++){const st=node(),ind=node();st.dataset.registerStep=String(i);ind.dataset.registerIndicator=String(i);steps.push(st);indicators.push(ind);}
  byId('register-form').querySelectorAll=q=>q==='[data-register-step]'?steps:[];
  doc.activeElement=byId('opener');
  const c={document:doc,console,window:{location:{href:'https://example.invalid/'},supabaseClient:{auth:{resetPasswordForEmail(email,options){return new Promise(resolve=>requests.push({email,options,resolve}))}}}},Date,authLoginBusy:false,loggedIn:false,getCurrentUserInfo(){return {isLoggedIn:c.loggedIn}},navigateTo:id=>nav.push(id)};
  c.window.closeModal=(id,opts)=>{closed.push(id);c.window.ADPELAuthPresentation.closed(id,opts)};
  vm.createContext(c);
  const auth=read('auth.js');
  vm.runInContext(auth.slice(auth.indexOf('function buildRegistrationDetails'),auth.indexOf('function bindAuthForms')),c);
  vm.runInContext(auth.slice(auth.indexOf('// Password Reset')),c);
  vm.runInContext(read('js/auth-presentation.js'),c);
  const ui=c.window.ADPELAuthPresentation;
  const set=(id,v)=>byId(id).value=v;
  const setAccount=()=>{set('register-name','Pessoa de teste');set('register-email','teste@example.invalid');set('register-password','null literal ');set('register-confirm','null literal ');};
  const setDetails=()=>{set('register-congregation','adpel-santo-andre');set('register-kind','membro');set('register-whatsapp','(62) 99999-9999');};
  return {c,ui,byId,indicators,steps,requests,closed,nav,set,setAccount,setDetails};
}
test('guided registration validates each step before submit, preserves values on Back and requires consent',()=>{
  const {ui,byId,steps,indicators,setAccount,setDetails,set}=harness();
  ui.opened('register-modal');
  assert.equal(ui.handleRegisterSubmit(),false);assert.match(byId('register-message-area').textContent,/nome/);
  setAccount();set('register-confirm','wrong');assert.equal(ui.handleRegisterSubmit(),false);assert.match(byId('register-message-area').textContent,/não coincidem/);
  setAccount();assert.equal(ui.handleRegisterSubmit(),false);assert.equal(indicators[1].attributes['aria-current'],'step');assert.equal(steps[0].classList.contains('hidden'),true);
  assert.equal(ui.handleRegisterSubmit(),false);assert.match(byId('register-message-area').textContent,/congregação/);
  setDetails();set('register-whatsapp','123');assert.equal(ui.handleRegisterSubmit(),false);assert.match(byId('register-message-area').textContent,/WhatsApp/);
  setDetails();assert.equal(ui.handleRegisterSubmit(),false);assert.equal(indicators[2].attributes['aria-current'],'step');
  ui.back();assert.equal(byId('register-whatsapp').value,'(62) 99999-9999');assert.equal(ui.handleRegisterSubmit(),false);
  assert.equal(ui.handleRegisterSubmit(),false);assert.match(byId('register-message-area').textContent,/finalidade/);
  byId('register-privacy-ack').checked=true;assert.equal(ui.handleRegisterSubmit(),true);
});
test('optional contact choice is available only for declared adult; no birth date required',()=>{
  const {ui,byId,setAccount,setDetails,set}=harness();ui.opened('register-modal');
  setAccount();ui.handleRegisterSubmit();setDetails();set('register-birth-date','2000-01-01');ui.handleRegisterSubmit();
  assert.equal(byId('register-contact-allowed').disabled,false);byId('register-contact-allowed').checked=true;
  ui.back();set('register-birth-date','2015-01-01');ui.handleRegisterSubmit();
  assert.equal(byId('register-contact-allowed').disabled,true);assert.equal(byId('register-contact-allowed').checked,false);
  ui.back();set('register-birth-date','');ui.handleRegisterSubmit();assert.equal(byId('register-contact-allowed').disabled,true);byId('register-privacy-ack').checked=true;
  assert.equal(ui.handleRegisterSubmit(),true);
});
test('registration result distinguishes pending confirmation, uncertain session, and authenticated welcome',()=>{
  const {c,ui,byId,nav}=harness();ui.opened('register-modal');
  ui.registrationResult('pending');assert.match(byId('register-modal-title').textContent,/Confirme/);assert.equal(byId('register-result-connected').classList.contains('hidden'),true);
  ui.explore('word');assert.equal(nav.length,0);
  ui.registrationResult('session-unavailable');assert.match(byId('register-result-copy').textContent,/sem criar outra conta/);
  ui.registrationResult('connected');assert.equal(byId('register-result-connected').classList.contains('hidden'),false);
  c.loggedIn=true;ui.explore('word');assert.deepEqual(nav,['word']);
});
test('registration welcome is closed and cleared on another session',()=>{
  const {ui,closed}=harness();ui.opened('register-modal');ui.registrationResult('connected');
  ui.sessionChanged();assert.deepEqual(closed,['register-modal']);assert.equal(ui.isActive('register-modal'),false);
});
test('reset request is separate from login, suppresses repeat request, does not claim account existence',async()=>{
  const {c,ui,byId,requests,set}=harness();ui.opened('login-modal');set('login-email','teste@example.invalid');ui.toggleReset(true);
  assert.equal(byId('reset-email').value,'teste@example.invalid');assert.equal(byId('login-form').classList.contains('hidden'),true);
  const first=c.sendPasswordReset();await c.sendPasswordReset();assert.equal(requests.length,1);
  ui.toggleReset(false);assert.equal(ui.isResetMode(),true);
  requests[0].resolve({error:null});await first;
  assert.match(byId('reset-message-area').textContent,/Se este e-mail estiver cadastrado/);assert.equal(byId('reset-password-box').dataset.submitting,'false');
  ui.toggleReset(false);assert.equal(byId('reset-email').value,'');
});
test('reset reports rate limit without exposing returned technical message',async()=>{
  const {c,ui,byId,requests,set}=harness();ui.opened('login-modal');ui.toggleReset(true);set('reset-email','teste@example.invalid');
  const pending=c.sendPasswordReset();requests[0].resolve({error:{status:429,message:'fixture internal error'}});await pending;
  assert.match(byId('reset-message-area').textContent,/Muitas solicitações/);assert.doesNotMatch(byId('reset-message-area').textContent,/fixture internal/);
});
test('auth modal markup retains existing ids and explicit non-nested reset form',()=>{
  const html=read('index.html');
  for(const id of ['login-email','login-password','register-name','register-email','register-password','register-confirm','register-congregation','register-kind','register-whatsapp','register-birth-date','register-privacy-ack','register-contact-allowed','reset-email'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
  assert.ok(html.indexOf('</form>',html.indexOf('id="login-form"'))<html.indexOf('id="reset-password-box"'));
  assert.match(html,/href="auth-premium.css"/);assert.match(html,/src="js\/auth-presentation.js"/);
});
