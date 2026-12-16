const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');

test('divulgação do primeiro nome é separada dos parabéns particulares e não aceita respostas de outra conta', async () => {
  let user = {id:'a'}, state = 'off', pending, defer = false, failed = false;
  const calls = [];
  const context = {
    document:{getElementById:()=>null,addEventListener(){}},
    window:{supabaseClient:{
      rpc(name, args){
        assert.equal(name,'my_birthday_name_consent');
        assert.deepEqual(Object.keys(args),['p_allow']);
        calls.push(args.p_allow);
        if (defer) return new Promise(resolve=>{pending=resolve;});
        if (failed) return Promise.resolve({error:new Error('offline')});
        if (typeof args.p_allow==='boolean') state=args.p_allow?'on':'off';
        return Promise.resolve({data:state});
      }
    }},
    getCurrentUserInfo:()=>({isLoggedIn:true,user}), clearInterval(){},clearTimeout(){}
  };
  vm.createContext(context);
  vm.runInContext(read('js/app-notifications.js'),context);
  context.resetAppNotificationSession('a');
  await context.birthdayNameConsent(true);
  assert.equal(calls.length,0);
  await context.birthdayNameConsent();
  assert.match(context.renderBirthdayNameConsent(), /Autorizar meu primeiro nome/);
  await Promise.all([context.birthdayNameConsent(true),context.birthdayNameConsent(true)]);
  assert.match(context.renderBirthdayNameConsent(), /Retirar autorização/);
  assert.equal(context.birthdayPreference,null);
  await context.birthdayNameConsent(false);
  assert.deepEqual(calls,[null,true,false]);
  failed=true;await context.birthdayNameConsent();
  assert.match(context.renderBirthdayNameConsent(), /Tentar novamente/);
  failed=false;defer=true;
  const old=context.birthdayNameConsent();
  user={id:'b'};context.resetAppNotificationSession('b');
  state='unlinked';defer=false;
  await context.birthdayNameConsent();
  pending({data:'on'});await old;
  assert.equal(context.birthdayNameState,'unlinked');
  assert.match(context.renderBirthdayNameConsent(),/secretaria/);
  assert.doesNotMatch(context.renderBirthdayNameConsent(), /<button/);
  assert.equal(context.getNotificationIcon('birthday_today').icon,'fa-cake-candles');
  assert.equal(context.getNotificationIcon('birthday_week_admin').icon,'fa-calendar-days');
});

test('aviso semanal abre somente depois do gate e lista segunda a domingo, inclusive virada de ano', () => {
  const source=read('admin/church-management.js');
  const ctx={};
  vm.runInNewContext(source.slice(source.indexOf('function isBirthdayWeekStart'),source.indexOf('function renderBirthdayWeek')),ctx);
  assert.equal(ctx.isBirthdayWeekStart('2026-12-28'),true);
  for (const value of [null, '2026-12-29', '2026-02-30','2026-12-28<script>']) assert.equal(ctx.isBirthdayWeekStart(value),false);
  assert.match(read('admin.html'),/if \(!isMaster\)[\s\S]*?adminAccessReady = true;[\s\S]*?isBirthdayWeekStart\(week\)[\s\S]*?adminNavigateTo\('church'\)/);
  const groups=[{id:1,slug:'adpel-santo-andre',active:true}];
  const person={full_name:'Exemplo',birth_date:'1999-12-28',status:'ativo',role:'membro',congregation_id:1};
  const people=[{...person,birth_date:'2000-01-03',congregation_id:null},person,
    {...person,role:'visitante'},{...person,status:'removido'},{...person,status:'pendente'},
    {...person,birth_date:'2000-01-04'}, {...person,congregation_id:3}];
  const week=()=>Array.from(ctx.birthdayWeekItems('2026-12-28',groups,people),p=>p.day);
  assert.deepEqual(week(),['2026-12-28','2027-01-03']);
  groups.push({id:3,slug:'outra',active:true});
  assert.deepEqual(week(),['2026-12-28']);
  const leap=[{...person,birth_date:'2000-02-29'}];
  assert.equal(ctx.birthdayWeekItems('2027-02-22',groups,leap)[0].day,'2027-02-28');
  assert.equal(ctx.birthdayWeekItems('2028-02-28',groups,leap)[0].day,'2028-02-29');
});
