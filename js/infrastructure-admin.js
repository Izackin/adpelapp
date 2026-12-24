(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  let client;const workspace=$('infra-workspace');
  let epoch=0, busy=false, pending=null, userId=null, last=null;
  const say=text=>{$('infra-message').textContent=text;};
  const buttons=()=>{$('infra-request').disabled=busy||!last?.configured||!!(pending&&pending.kind!=='backup');$('infra-verify').disabled=busy||!last?.configured||!!(pending&&pending.kind!=='verify');$('infra-refresh').disabled=busy;};
  function clear(){epoch++;busy=false;last=null;pending=null;userId=null;workspace.hidden=true;$('infra-setup').hidden=true;$('infra-history').replaceChildren();for(const id of ['infra-agent','infra-heartbeat','infra-last','infra-last-detail','infra-auto'])$(id).textContent='—';buttons();}
  function date(value){const d=new Date(value||'');return Number.isFinite(d.getTime())?d.toLocaleString('pt-BR'):'—';}
  async function master(){const {data,error}=await client.auth.getUser();if(error||!data?.user)return null;const {data:profile,error:err}=await client.from('profiles').select('role').eq('id',data.user.id).maybeSingle();return !err&&profile?.role==='master'?data.user.id:null;}
  function render(data){
    last=data;const jobs=Array.isArray(data.jobs)?data.jobs:[];
    const heartbeat=Date.parse(data.heartbeat), age=Date.now()-heartbeat;
    $('infra-agent').textContent=!data.configured?'Não configurado':!Number.isFinite(heartbeat)?'Aguardando primeiro contato':age>=0&&age<20*60*1000?'Contato recente':'Sem contato recente';
    $('infra-heartbeat').textContent=data.heartbeat?'Último contato: '+date(data.heartbeat):'Configure o agente local após a homologação.';
    $('infra-auto').textContent=data.automatic?'Ativado pelo agente':'Desativado';
    const latest=jobs.find(j=>j.kind==='backup'&&j.state==='succeeded');
    $('infra-last').textContent=latest?date(latest.finished_at):'Nenhuma comprovada';
    $('infra-last-detail').textContent=latest?'Agente reportou snapshot e verificação; restauração ainda exige ensaio.':'Aguardando exportação e verificação.';
    const list=$('infra-history');list.replaceChildren();
    const states={queued:'Na fila',running:'Em execução (aguardando conclusão)',succeeded:'Verificação reportada',failed:'Falhou'};
    const errors={local_failure:'Falha local',expired:'Prazo excedido',quota:'Limite local de transferência',configuration:'Configuração incompleta'};
    for(const j of jobs){const item=document.createElement('li'),head=document.createElement('strong'),body=document.createElement('span');head.textContent=(j.kind==='backup'?'Backup':'Integridade')+' · '+(states[j.state]||'Estado desconhecido');body.textContent=date(j.created_at)+(j.state==='succeeded'&&j.kind==='backup'?' · '+Math.round(Number(j.bytes)/1048576)+' MiB de arquivos de exportação · '+Number(j.objects)+' objetos':'')+(j.error_code?' · '+(errors[j.error_code]||'Falha'):'');item.append(head,body);list.append(item);}
    $('infra-empty').hidden=jobs.length>0;workspace.hidden=false;buttons();
  }
  async function load(){
    if(busy)return;const current=++epoch;busy=true;buttons();
    try{
      const id=await master();if(current!==epoch)return;
      if(!id){clear();say('Acesso restrito à administração Master.');return;}
      if(userId&&userId!==id){clear();say('Sessão alterada. Atualize para continuar.');return;}userId=id;
      const {data,error}=await client.rpc('amenfy_infra_master',{p_action:'status'});
      const verified=await master();if(current!==epoch)return;
      if(verified!==id){clear();say('Sessão alterada ou acesso revogado.');return;}
      $('infra-setup').hidden=false;
      if(error||!data||!Array.isArray(data.jobs)){last=null;workspace.hidden=true;say('Central ainda não habilitada ou consulta indisponível. A migração e a configuração dependem de backup validado e autorização.');return;}
      render(data);say(pending?'Pedido anterior com resposta incerta. Repetir a mesma ação reutiliza o identificador; confira o histórico.':'Informações reportadas pelo agente. Nenhum dado sensível é exibido.');
    }catch{if(current===epoch){last=null;workspace.hidden=true;$('infra-setup').hidden=true;say('Falha ao verificar a sessão ou consultar a infraestrutura.');}}
    finally{if(current===epoch){busy=false;buttons();}}
  }
  async function request(kind){
    if(busy||!last?.configured||pending&&pending.kind!==kind)return;
    if(!pending&&!window.confirm(kind==='backup'?'Solicitar uma exportação ao notebook? A rotina depende das franquias e da configuração local.':'Solicitar uma verificação do repositório cifrado?'))return;
    if(!pending)pending={kind,id:crypto.randomUUID()};
    const current=++epoch, id=userId, payload=pending;busy=true;buttons();
    try{
      if(await master()!==id||current!==epoch){if(current===epoch){clear();say('Acesso revogado.');}return;}
      const {data,error}=await client.rpc('amenfy_infra_master',{p_action:'request',p_kind:kind,p_request:payload.id});
      if(current!==epoch)return;
      if(await master()!==id){clear();say('Sessão alterada. Confira o histórico após entrar.');return;}
      if(current!==epoch)return;
      if(error||!data?.id){say('Pedido não confirmado. Confira o histórico e repita a mesma ação se necessário; pode haver uma operação pendente ou limite de frequência.');return;}
      pending=null;say('Pedido registrado. Aguarde o agente local.');
    }catch{if(current===epoch)say('Resposta incerta. Repetir a mesma ação não cria outro pedido.');}
    finally{if(current===epoch){busy=false;buttons();if(!pending)void load();}}
  }
  $('infra-request').addEventListener('click',()=>request('backup'));$('infra-verify').addEventListener('click',()=>request('verify'));$('infra-refresh').addEventListener('click',load);
  // Preview/local pages never contact real Auth/RPC, including direct route access.
  if(location.origin!=='https://amenfy.com.br'){say('Ambiente de prévia: operações desativadas. Nenhum acesso ao banco de produção.');return;}
  function script(src){return new Promise((resolve,reject)=>{const el=document.createElement('script');el.src=src;el.onload=resolve;el.onerror=reject;document.head.append(el);});}
  async function init(){
  try{if(!window.supabaseClient){await script('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js');await script('/supabase.js');}client=window.supabaseClient;if(!client)throw Error();}
  catch{say('Cliente de autenticação indisponível.');return;}
  client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED'){clear();say('Sessão alterada. Verificando acesso…');setTimeout(load,0);}});
  window.addEventListener('pageshow',()=>{if(!busy)void load();});
  window.addEventListener('pagehide',clear);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();else void load();});
  setInterval(()=>{if(!document.hidden&&!busy)void load();},60000);
  void load();
  }
  void init();
})();
