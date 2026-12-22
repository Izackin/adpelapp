import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const {ADPEL_AGENDA_AUTH_URL:AUTH,ADPEL_AGENDA_REST_URL:REST,ADPEL_AGENDA_DB_CONTAINER:DB}=process.env;
for(const value of [AUTH,REST]){
  const u=new URL(value);
  assert.equal(u.hostname,'127.0.0.1','Somente servidor de teste local');
  assert.equal(u.protocol,'http:');assert.equal(u.pathname,'/');assert.ok(u.port);
}
assert.match(DB,/^adpel-agenda-http-\d+-\d+-db$/);
const A='8ba1cae0-d8b2-4b5f-9502-9042437f3047',B='22222222-2222-4222-8222-222222222222',
  B_UNIT='33333333-3333-4333-8333-333333333333';
const password='Only-for-the-local-agenda-test#12';
const statusesDenied=[401,403];
function sql(statement,vars={}){
  return execFileSync('docker',['--host','unix:///var/run/docker.sock','exec','-i',DB,
    'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','adpel_agenda_http',
    ...Object.entries(vars).flatMap(([k,v])=>['-v',k+'='+v])],
  {input:statement,encoding:'utf8',stdio:['pipe','pipe','inherit']}).trim();
}
async function http(origin,path,{method='POST',body,token,status=200,prefer}={}){
  const r=await fetch(origin+path,{method,headers:{
    'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),
    ...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const raw=await r.text();let data=null;
  if(raw){try{data=JSON.parse(raw);}catch{data=raw;}}
  assert.ok([status].flat().includes(r.status),method+' '+path+' → '+r.status+' (esperado '+status+'): '+JSON.stringify(data).slice(0,350));
  return {status:r.status,data};
}
const rpc=async(name,body,token,status=200)=>(await http(REST,'/rpc/'+name,{body,token,status})).data;
const select=async(table,params,token,status=200)=>(await http(REST,'/'+table+'?'+new URLSearchParams(params),{method:'GET',token,status})).data;
const write=async(table,params,body,token,method='POST',status=method==='POST'?201:200)=>
  http(REST,'/'+table+'?'+new URLSearchParams(params),{method,body,token,prefer:'return=representation',status});
async function account(name){
  const email=name+'@example.com';
  await http(AUTH,'/signup',{body:{email,password,data:{full_name:'Synthetic '+name}}});
  const {data:s}=await http(AUTH,'/token?grant_type=password',{body:{email,password}});
  assert.ok(s.access_token&&s.user?.id);
  return {id:s.user.id,token:s.access_token};
}
const admin=await account('admin-a'),local=await account('local-admin-a'),member=await account('member-a'),
  otherAdmin=await account('admin-b'),other=await account('member-b'),unlinked=await account('unlinked');
const unitA=sql("select id from public.congregations where slug='adpel-santo-andre';");
assert.match(unitA,/^[0-9a-f-]{36}$/);
const rootA={church_id:A,congregation_id:null},localA={church_id:A,congregation_id:unitA},
  rootB={church_id:B,congregation_id:null},localB={church_id:B,congregation_id:B_UNIT};
// Signup never confers a church membership, even for legitimate Auth sessions.
for(const u of [admin,member,unlinked])assert.deepEqual(await rpc('get_my_church_scopes',{},u.token),[]);
await rpc('get_my_church_scopes',{},undefined,statusesDenied);
sql(String.raw`
insert into public.churches(id,slug,name) values (:'b','igreja-b','Igreja B sintética');
insert into public.congregations(id,church_id,slug,name,active) values (:'bu',:'b','unidade-b','Unidade B sintética',false);
insert into public.church_memberships(church_id,user_id,role,status) values
 (:'a',:'admin','church_admin','active'),(:'a',:'local','participant','active'),(:'a',:'member','participant','active'),
 (:'b',:'other_admin','church_admin','active'),(:'b',:'other','participant','active');
insert into public.congregation_memberships(church_id,congregation_id,user_id,role,status) values
 (:'a',:'au',:'local','congregation_admin','active'),(:'a',:'au',:'member','member','active'),
 (:'b',:'bu',:'other','member','active');
`,{a:A,b:B,au:unitA,bu:B_UNIT,admin:admin.id,local:local.id,member:member.id,other_admin:otherAdmin.id,other:other.id});
assert.deepEqual(await rpc('get_my_church_scopes',{},otherAdmin.token),[]);
assert.deepEqual(await rpc('resolve_my_church_scope',{p_church_id:B,p_congregation_id:null},admin.token),[]);
assert.deepEqual(await rpc('get_my_church_scopes',{},unlinked.token),[]);
const today=sql("select (now() at time zone 'America/Sao_Paulo')::date;");
const next=sql("select (now() at time zone 'America/Sao_Paulo')::date+30;");
const yesterday=sql("select (now() at time zone 'America/Sao_Paulo')::date-1;");
const dayAfter=sql("select (now() at time zone 'America/Sao_Paulo')::date+1;");
const publicEvents=(slug,unit)=>rpc('list_public_church_events',{p_church_slug:slug,p_congregation_slug:unit,p_from:today,p_through:next});
const publicNotices=(slug,unit)=>rpc('list_public_church_announcements',{p_church_slug:slug,p_congregation_slug:unit});
assert.deepEqual(await publicEvents('igreja-b',null),[]);
await write('church_agenda_events',{select:'id'},{...rootB,title:'Bloqueado',event_date:today},otherAdmin.token,'POST',statusesDenied);
console.log('PASS Auth real, nenhum auto-vínculo e igreja em rascunho bloqueada');

// Simulate a future release ONLY inside the fresh Docker database. The
// production migrations and their temporary constraints are not changed.
sql(String.raw`
alter table public.churches drop constraint churches_phase1_state;
alter table public.congregations drop constraint congregations_phase1_guard;
alter policy congregations_active_read on public.congregations using (active is true);
update public.churches set state='legacy' where id=:'b';
update public.congregations set active=true where id=:'bu';
`,{b:B,bu:B_UNIT});
const scopes=await rpc('get_my_church_scopes',{},local.token);
assert.equal(scopes.length,2);
assert.equal(scopes.find(s=>s.congregation_id===null).can_manage_church,false);
assert.equal(scopes.find(s=>s.congregation_id===unitA).can_manage_congregation,true);
assert.equal((await rpc('get_my_church_scopes',{},admin.token)).length,2);
assert.equal((await rpc('get_my_church_scopes',{},otherAdmin.token)).length,2);
// Same JWT is denied against another tenant even if the client changes scope.
assert.deepEqual(await rpc('resolve_my_church_scope',{p_church_id:B,p_congregation_id:B_UNIT},member.token),[]);
assert.deepEqual(await rpc('resolve_my_church_scope',{p_church_id:A,p_congregation_id:B_UNIT},admin.token),[]);
const events='church_agenda_events',notices='church_agenda_announcements',presences='church_agenda_attendances';
const eventColumns='id,church_id,congregation_id,title,description,location,category,event_date,event_time,end_date,end_time,image_url,maps_url,is_featured,is_active,is_published,visibility,display_order,created_at,updated_at';
const noticeColumns='id,church_id,congregation_id,title,message,image_url,link,start_date,end_date,priority,is_active,is_published,visibility,display_order,created_at,updated_at';
const scopeParams=s=>({church_id:'eq.'+s.church_id,congregation_id:s.congregation_id===null?'is.null':'eq.'+s.congregation_id});
function eventParams(s,drafts=false){
  return {select:eventColumns,...scopeParams(s),event_date:'lte.'+next,
    or:'(end_date.gte.'+today+',and(end_date.is.null,event_date.gte.'+today+'))',
    ...(!drafts?{is_active:'eq.true',is_published:'eq.true'}:{}),order:'event_date.asc,id.asc',limit:100};
}
function noticeParams(s,drafts=false){
  const p=new URLSearchParams({select:noticeColumns,...scopeParams(s),...(!drafts?{is_active:'eq.true',is_published:'eq.true'}:{}),order:'display_order.asc,id.asc',limit:100});
  if(!drafts){p.append('or','(start_date.is.null,start_date.lte.'+today+')');p.append('or','(end_date.is.null,end_date.gte.'+today+')');}
  return p;
}
async function createEvent(s,title,actor,extra={}){
  const r=await write(events,{select:'id'},{...s,title,event_date:today,...extra},actor.token);
  assert.equal(r.data.length,1);return r.data[0].id;
}
async function createNotice(s,title,actor,extra={}){
  const r=await write(notices,{select:'id'},{...s,title,...extra},actor.token);
  assert.equal(r.data.length,1);return r.data[0].id;
}
const published={is_published:true,visibility:'public'};
const aRoot=await createEvent(rootA,'A matriz',admin,published);
const aPublic=await createEvent(localA,'A unidade público',local,published);
const aMembers=await createEvent(localA,'A unidade membros',local,{is_published:true});
const aDraft=await createEvent(localA,'A unidade rascunho',admin);
const aPast=await createEvent(localA,'A antigo',admin,{...published,event_date:yesterday});
const aSpanning=await createEvent(localA,'A período',admin,{...published,event_date:yesterday,end_date:dayAfter});
const bRoot=await createEvent(rootB,'B matriz',otherAdmin,published);
const bPublic=await createEvent(localB,'B unidade público',otherAdmin,published);
const bDraft=await createEvent(localB,'B rascunho',otherAdmin);
await createNotice(localA,'A aviso público',local,published);
await createNotice(localA,'A aviso membros',admin,{is_published:true});
await createNotice(localA,'A aviso rascunho',admin);
await createNotice(localA,'A aviso expirado',admin,{...published,end_date:yesterday});
await createNotice(localA,'A aviso futuro',admin,{...published,start_date:dayAfter});
await createNotice(localB,'B aviso público',otherAdmin,published);
await select(events,{select:'id'},undefined,statusesDenied);
await select(notices,{select:'id'},undefined,statusesDenied);
await select(presences,{select:'event_id'},undefined,statusesDenied);
await select(events,{select:'created_by',id:'eq.'+aPublic},admin.token,statusesDenied);
const ids=rows=>rows.map(x=>x.id).sort();
assert.deepEqual(ids(await publicEvents('adpel',null)),[aRoot]);
assert.deepEqual(ids(await publicEvents('adpel','adpel-santo-andre')),[aPublic,aSpanning].sort());
assert.deepEqual(ids(await publicEvents('igreja-b',null)),[bRoot]);
assert.deepEqual(ids(await publicEvents('igreja-b','unidade-b')),[bPublic]);
assert.deepEqual(await publicEvents('adpel','unidade-b'),[]);
assert.deepEqual(await publicEvents('igreja-b','adpel-santo-andre'),[]);
assert.deepEqual((await publicNotices('adpel','adpel-santo-andre')).map(x=>x.title),['A aviso público']);
assert.deepEqual((await publicNotices('igreja-b','unidade-b')).map(x=>x.title),['B aviso público']);
assert.ok((await publicEvents('adpel','adpel-santo-andre')).every(x=>!('church_id'in x)&&!('created_by'in x)));
assert.deepEqual(ids(await select(events,eventParams(localA),member.token)),[aPublic,aMembers,aSpanning].sort());
assert.deepEqual(ids(await select(events,eventParams(localA,true),admin.token)),[aPublic,aMembers,aDraft,aSpanning].sort());
assert.deepEqual(ids(await select(events,eventParams(localB,true),otherAdmin.token)),[bPublic,bDraft].sort());
assert.deepEqual(await select(events,eventParams(localB,true),admin.token),[]);
assert.deepEqual(await select(events,eventParams(localA,true),other.token),[]);
assert.deepEqual(await select(events,{select:eventColumns},unlinked.token),[]);
assert.deepEqual(ids(await select(events,{select:'id'},admin.token)),[aRoot,aPublic,aMembers,aDraft,aPast,aSpanning].sort());
assert.deepEqual((await select(notices,noticeParams(localA),member.token)).map(x=>x.title).sort(),['A aviso membros','A aviso público'].sort());
assert.deepEqual((await select(notices,noticeParams(localA,true),admin.token)).map(x=>x.title).sort(),['A aviso público','A aviso membros','A aviso rascunho','A aviso expirado','A aviso futuro'].sort());
console.log('PASS PostgREST real: filtros, escopo exato, rascunhos, validade e projeções públicas');

// Test direct API bypass attempts, not just legitimate adapter operations.
await write(events,{select:'id'},{...rootA,title:'Local não cria matriz',event_date:today},local.token,'POST',statusesDenied);
await write(events,{select:'id'},{...localA,title:'Membro não cria',event_date:today},member.token,'POST',statusesDenied);
await write(events,{select:'id'},{...localB,title:'Admin A não cria B',event_date:today},admin.token,'POST',statusesDenied);
await write(events,{select:'id'},{church_id:A,congregation_id:B_UNIT,title:'FK cruzada',event_date:today},admin.token,'POST',[400,403,409]);
const edited=await write(events,{select:'id',...scopeParams(localA),id:'eq.'+aPublic},{title:'Editado em A'},local.token,'PATCH');
assert.deepEqual(edited.data,[{id:aPublic}]);
const rejected=await write(events,{select:'id',id:'eq.'+bPublic},{title:'Invadido'},admin.token,'PATCH');
assert.deepEqual(rejected.data,[]);
const rejectedDelete=await write(events,{select:'id',id:'eq.'+bDraft},undefined,admin.token,'DELETE');
assert.deepEqual(rejectedDelete.data,[]);
assert.equal((await select(events,{select:'title',id:'eq.'+bPublic},otherAdmin.token))[0].title,'B unidade público');
await write(events,{select:'id',id:'eq.'+aPublic},{church_id:B},admin.token,'PATCH',statusesDenied);
await write(notices,{select:'id'},{...localB,title:'Não permitido'},local.token,'POST',statusesDenied);
console.log('PASS API: CRUD no escopo e tentativas diretas de acesso cruzado bloqueadas');

const presenceBody={church_id:A,event_id:aPublic};
const attempts=await Promise.all([1,2].map(()=>write(presences,{select:'event_id'},presenceBody,member.token,'POST',[201,409])));
assert.deepEqual(attempts.map(x=>x.status).sort(),[201,409]);
await write(presences,{select:'event_id'},{...presenceBody,event_id:bPublic},member.token,'POST',[400,403,409]);
await write(presences,{select:'event_id'},{church_id:B,event_id:bPublic},member.token,'POST',statusesDenied);
await write(presences,{select:'event_id'},{...presenceBody,user_id:local.id},member.token,'POST',statusesDenied);
await write(presences,{select:'event_id'},{...presenceBody,event_id:aDraft},member.token,'POST',statusesDenied);
await write(presences,{select:'event_id'},{...presenceBody,event_id:aPast},member.token,'POST',statusesDenied);
assert.deepEqual(await select(presences,{select:'event_id',church_id:'eq.'+A,user_id:'eq.'+member.id,event_id:'in.('+aPublic+','+aMembers+')',limit:100},member.token),[{event_id:aPublic}]);
assert.deepEqual(await select(presences,{select:'event_id'},otherAdmin.token),[]);
assert.deepEqual(await select(presences,{select:'event_id,user_id'},admin.token),[{event_id:aPublic,user_id:member.id}]);
assert.deepEqual((await write(presences,{select:'event_id',event_id:'eq.'+aPublic,user_id:'eq.'+member.id},undefined,admin.token,'DELETE')).data,[]);
sql("update public.church_memberships set status='suspended' where church_id=:'a' and user_id=:'u';",{a:A,u:member.id});
// The same real access token, not a fabricated new token.
assert.deepEqual(await rpc('get_my_church_scopes',{},member.token),[]);
assert.deepEqual(await select(events,eventParams(localA),member.token),[]);
await write(presences,{select:'event_id'},{church_id:A,event_id:aMembers},member.token,'POST',statusesDenied);
assert.deepEqual((await write(presences,{select:'event_id',church_id:'eq.'+A,event_id:'eq.'+aPublic,user_id:'eq.'+member.id},undefined,member.token,'DELETE')).data,[{event_id:aPublic}]);
assert.deepEqual(await select(presences,{select:'event_id'},admin.token),[]);
console.log('PASS presença, duplicidade concorrente, revogação com o mesmo JWT e cancelamento próprio');
console.log('PASS Supabase Auth + PostgREST + PostgreSQL: piloto multi-igrejas');

// Phase 6: isolated administrative member directory. Reuse the real Auth
// sessions and simulated tenants above; no real account or legacy record.
const A_DEST='44444444-4444-4444-8444-444444444444',REQ='77777777-7777-4777-8777-777777777777',REQ2='88888888-8888-4888-8888-888888888888';
const destScope={church_id:A,congregation_id:A_DEST};
const rolesTable='church_member_roles',recordsTable='church_member_records',transferTable='church_member_transfers';
const roleCols='id,church_id,name,is_active,created_at,updated_at';
const memberCols='id,church_id,congregation_id,member_number,full_name,birth_date,phone,email,entry_date,ecclesiastical_role_id,status,baptized,baptism_date,created_at,updated_at';
const transferCols='id,church_id,member_id,from_congregation_id,to_congregation_id,request_id,created_at';
sql("insert into public.congregations(id,church_id,slug,name,active) values (:'dest',:'a','a-segunda','Unidade destino sintética',true);",{dest:A_DEST,a:A});
for(const table of [rolesTable,recordsTable,transferTable])await select(table,{select:'id'},undefined,statusesDenied);
assert.deepEqual(await select(recordsTable,{select:memberCols},unlinked.token),[]);
assert.deepEqual(await select(recordsTable,{select:memberCols},other.token),[]);
const roleA=(await write(rolesTable,{select:'id'},{church_id:A,name:'Pastor'},admin.token)).data[0].id;
const roleB=(await write(rolesTable,{select:'id'},{church_id:B,name:'Pastor'},otherAdmin.token)).data[0].id;
await write(rolesTable,{select:'id'},{church_id:A,name:' pastor '},admin.token,'POST',409);
await write(rolesTable,{select:'id'},{church_id:A,name:'Admin'},local.token,'POST',statusesDenied);
assert.deepEqual(ids(await select(rolesTable,{select:roleCols},local.token)),[roleA]);
assert.deepEqual(await select(rolesTable,{select:roleCols},unlinked.token),[]);
const recA=(await write(recordsTable,{select:'id'},{...localA,full_name:'Ficha A HTTP',status:'ativo',ecclesiastical_role_id:roleA,email:'sintetico-a@example.com'},local.token)).data[0].id;
await write(recordsTable,{select:'id',id:'eq.'+recA},{member_number:'100'},admin.token,'PATCH');
await write(recordsTable,{select:'id',id:'eq.'+recA},{member_number:'200'},local.token,'PATCH',statusesDenied);
await write(recordsTable,{select:'id'},{...localA,full_name:'Sondagem',member_number:'100'},local.token,'POST',statusesDenied);
const recB=(await write(recordsTable,{select:'id'},{...localB,full_name:'Ficha B HTTP',member_number:'100',status:'ativo',ecclesiastical_role_id:roleB},otherAdmin.token)).data[0].id;
const pending=(await write(recordsTable,{select:'id'},{...localA,full_name:'Pendente HTTP'},admin.token)).data[0].id;
assert.deepEqual(ids(await select(recordsTable,{select:memberCols,...scopeParams(localA)},local.token)),[recA,pending].sort());
assert.deepEqual(ids(await select(recordsTable,{select:'id',...scopeParams(localA),full_name:'ilike.%Ficha A%',status:'eq.ativo',ecclesiastical_role_id:'eq.'+roleA},local.token)),[recA]);
assert.deepEqual(ids(await select(recordsTable,{select:'id',...scopeParams(localA),ecclesiastical_role_id:'is.null'},local.token)),[pending]);
assert.deepEqual(await select(recordsTable,{select:memberCols,...scopeParams(localB)},admin.token),[]);
assert.deepEqual(await select(recordsTable,{select:memberCols},other.token),[]);
assert.deepEqual(ids(await select(recordsTable,{select:memberCols},otherAdmin.token)),[recB]);
await select(recordsTable,{select:'created_by',id:'eq.'+recA},admin.token,statusesDenied);
await write(recordsTable,{select:'id'},{...destScope,full_name:'Não permitido'},local.token,'POST',statusesDenied);
await write(recordsTable,{select:'id'},{...localA,full_name:'Cargo cruzado',ecclesiastical_role_id:roleB},admin.token,'POST',[400,409]);
await write(recordsTable,{select:'id'},{...localA,full_name:'Cadastro duplicado',member_number:' 100 '},admin.token,'POST',409);
await write(recordsTable,{select:'id',id:'eq.'+recA},{congregation_id:A_DEST},admin.token,'PATCH',statusesDenied);
await write(recordsTable,{select:'id',id:'eq.'+recA},undefined,admin.token,'DELETE',statusesDenied);
await write(rolesTable,{select:'id',id:'eq.'+roleA},{is_active:false},admin.token,'PATCH');
await write(recordsTable,{select:'id',id:'eq.'+recA},{phone:'(62) 90000-0000'},local.token,'PATCH');
await write(recordsTable,{select:'id',id:'eq.'+pending},{ecclesiastical_role_id:roleA},local.token,'PATCH',400);
const tx=(memberId,from,to,req,actor,status=200)=>rpc('transfer_church_member',{
  p_church_id:A,p_member_id:memberId,p_from_congregation_id:from,p_to_congregation_id:to,p_request_id:req
},actor.token,status);
await tx(recA,unitA,A_DEST,REQ,local,statusesDenied);
await tx(recA,unitA,B_UNIT,REQ,admin,statusesDenied);
await tx(pending,unitA,A_DEST,REQ,admin,400);
await write(transferTable,{select:'id'},{church_id:A,member_id:recA,from_congregation_id:unitA,to_congregation_id:A_DEST,request_id:REQ},admin.token,'POST',statusesDenied);
sql(String.raw`
insert into public.church_memberships(church_id,user_id,role,status) values (:'a',:'u','participant','active');
insert into public.congregation_memberships(church_id,congregation_id,user_id,role,status) values (:'a',:'dest',:'u','congregation_admin','active');
`,{a:A,dest:A_DEST,u:unlinked.id});
const moves=await Promise.all([1,2].map(()=>tx(recA,unitA,A_DEST,REQ,admin)));
assert.equal(moves[0],moves[1]);
assert.match(moves[0],/^[0-9a-f-]{36}$/);
assert.deepEqual(ids(await select(transferTable,{select:'id',church_id:'eq.'+A,member_id:'eq.'+recA,request_id:'eq.'+REQ},admin.token)),[moves[0]]);
assert.equal((await select(transferTable,{select:transferCols},admin.token)).length,1);
assert.deepEqual(await select(recordsTable,{select:memberCols,id:'eq.'+recA},local.token),[]);
assert.deepEqual(await select(transferTable,{select:transferCols},local.token),[]);
assert.deepEqual(ids(await select(recordsTable,{select:memberCols,id:'eq.'+recA},unlinked.token)),[recA]);
assert.deepEqual(await select(transferTable,{select:transferCols},unlinked.token),[]);
assert.deepEqual(await select(transferTable,{select:transferCols},otherAdmin.token),[]);
await tx(recA,A_DEST,unitA,REQ2,admin);
await tx(recA,unitA,A_DEST,REQ,admin);
assert.equal((await select(recordsTable,{select:'congregation_id',id:'eq.'+recA},local.token))[0].congregation_id,unitA);
assert.equal((await select(transferTable,{select:transferCols},admin.token)).length,2);
sql("update public.church_memberships set status='suspended' where church_id=:'a' and user_id=:'u';",{a:A,u:admin.id});
assert.deepEqual(await select(recordsTable,{select:memberCols},admin.token),[]);
await tx(recA,unitA,A_DEST,REQ,admin,statusesDenied);
assert.equal(sql('select count(*) from public.members;'),'1');
assert.equal(sql('select count(*) from public.member_account_links;'),'0');
console.log('PASS gestão de membros HTTP: cargos por igreja, fichas privadas, transferências concorrentes idempotentes e revogação');


// Central onboarding only prepares draft records; it does not grant memberships.
const platform=await account('platform-admin'),candidate=await account('candidate'),draft=randomUUID(),draftUnit=randomUUID(),request=randomUUID();
sql("select adpel_private.bootstrap_first_platform_admin(:'p'::uuid);",{p:platform.id});
assert.equal(sql("select count(*) from adpel_private.platform_admin_bootstrap_audit where user_id=:'p';",{p:platform.id}),'1');
const central=(kind,church=null,actor=platform,status=200)=>rpc('platform_onboarding_catalog',{p_kind:kind,p_church_id:church,p_page:0},actor?.token,status);
const command=(action,payload,church=draft,req=randomUUID(),actor=platform,status=200)=>rpc('platform_onboarding_command',{
  p_request_id:req,p_action:action,p_church_id:church,p_payload:payload
},actor?.token,status);
await rpc('platform_onboarding_catalog',{p_kind:'churches'},undefined,statusesDenied);
await central('churches',null,local,statusesDenied);
await command('create_church',{name:'Bloqueado',slug:'bloqueado-http'},draft,request,local,statusesDenied);
const payload={name:'Rascunho HTTP',slug:'rascunho-http'};
const created=await Promise.all([1,2].map(()=>command('create_church',payload,draft,request)));
assert.deepEqual(created,[{church_id:draft,state:'draft'},{church_id:draft,state:'draft'}]);
await command('create_church',{...payload,name:'Divergente'},draft,request,platform,400);
const configured=await command('configure_church',{name:'Igreja em preparação',primary_color:'#123abc',secondary_color:'#001122',desired_modules:['agenda','members'],expected_revision:0});
assert.equal(configured.revision,1);
await command('create_unit',{unit_id:draftUnit,name:'Centro HTTP',slug:'rascunho-http-centro'});
await command('propose_admin',{user_id:candidate.id});
assert.deepEqual(await central('candidates',draft),[{church_id:draft,user_id:candidate.id,state:'proposed'}]);
assert.equal((await central('units',draft))[0].active,false);
assert.equal((await central('churches')).find(c=>c.id===draft).state,'draft');
assert.deepEqual(await rpc('get_my_church_scopes',{},candidate.token),[]);
assert.deepEqual(await select('churches',{select:'id',id:'eq.'+draft},candidate.token),[]);
assert.deepEqual(await select('congregations',{select:'id',id:'eq.'+draftUnit},candidate.token),[]);
assert.deepEqual(await publicEvents('rascunho-http','rascunho-http-centro'),[]);
assert.deepEqual(await select(recordsTable,{select:memberCols},platform.token),[]);
assert.equal((await central('audit',draft)).length,4);
await command('configure_church',{name:'Proibido',primary_color:'#112233',secondary_color:'#445566',desired_modules:[],expected_revision:0},A,randomUUID(),platform,statusesDenied);
await command('cancel_admin',{user_id:candidate.id});
assert.equal((await central('candidates',draft))[0].state,'cancelled');
sql("update public.platform_admins set active=false where user_id=:'p';",{p:platform.id});
await central('churches',null,platform,statusesDenied);
await command('create_church',payload,draft,request,platform,statusesDenied);
assert.equal(sql("select count(*) from public.church_memberships where church_id=:'c';",{c:draft}),'0');
console.log('PASS administração central HTTP: replay concorrente, rascunhos privados, indicação sem concessão e revogação');

if(process.env.ADPEL_BROWSER_E2E==='1'){
  const {runPlatformBrowser}=await import('./platform-browser.mjs');
  await runPlatformBrowser({AUTH,REST,sql,account,password});
}
