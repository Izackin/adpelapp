let ofertaValorSelecionado = 0;
let ofertaTipo = null; // 'livre' ou 'destinada'
let ofertaCofreSelecionado = null; // objeto do cofre escolhido
let ofertaIdRegistrado = null; // ID da contribuiÃ§Ã£o registrada
let ofertaEtapaAtual = 1; // 1=tipo, 2=cofres, 3=valor, 4=pix, 5=sucesso

function restorePageScroll() {
  document.body.style.overflow = '';
  document.body.classList.remove('overflow-hidden');
  document.documentElement.style.overflow = '';
  document.documentElement.classList.remove('overflow-hidden');
}

let offeringGeneration=0;
let offeringModalState=null;
let offeringBusy=null;
let offeringPix=null;
let offeringUncertain=false;

function offeringOwner(){const info=getCurrentUserInfo();return info.isLoggedIn&&info.user?info.user.id:null;}
function offeringCurrent(token){return !!token&&offeringModalState===token&&token.generation===offeringGeneration&&token.owner===offeringOwner();}
function offeringDestination(){return ofertaTipo==='destinada'&&ofertaCofreSelecionado?String(ofertaCofreSelecionado.name||'Cofre')+' — ADPEL Santo André':'Oferta livre — ADPEL Santo André';}
function offeringAmountText(value){return 'R$ '+formatBRL(value);}
function parseOfferingAmount(value){
  const raw=String(value??'').trim();
  if(!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(raw))return 0;
  const amount=Number(raw.replace(',','.'));
  const cents=Math.round(amount*100);
  return Number.isSafeInteger(cents)&&cents>0&&cents<=999999999999?cents/100:0;
}
function resetOfferingSession(){
  ++offeringGeneration;offeringBusy=null;
  if(offeringModalState)closeOfertaModal(true);else resetOfertaSelecao();
}
function openOfertaModal(options){
  if(offeringBusy||offeringModalState)return;
  const modal=document.getElementById('oferta-modal');
  if(!modal)return;
  if(modal.parentElement!==document.body)document.body.appendChild(modal);
  offeringModalState={generation:++offeringGeneration,owner:offeringOwner(),opener:document.activeElement,overflow:document.body.style.overflow};
  resetOfertaSelecao();
  modal.classList.remove('hidden');modal.classList.add('flex');
  document.body.style.overflow='hidden';
  mostrarEtapa('tipo');
}
function openOfertaModalForCofre(goalId){
  if(!offeringOwner()){showToast('Faça login para contribuir.','warning');openModal('login-modal');return;}
  if(offeringBusy)return;
  openOfertaModal();
  abrirOfertaDestinadaParaCofre(goalId);
}
async function abrirOfertaDestinadaParaCofre(goalId){
  const token=offeringModalState;if(!offeringCurrent(token)||!token.owner)return;
  selecionarTipoOferta('destinada');
  if(cofresLoadState!=='ready'||cofresOwner!==token.owner)await loadCofresData();
  if(offeringCurrent(token)&&ofertaEtapaAtual===2)selecionarCofreOferta(goalId);
}
function selecionarTipoOferta(tipo){
  if(!offeringCurrent(offeringModalState)||offeringBusy||!['livre','destinada'].includes(tipo))return;
  if(tipo==='destinada'&&!offeringOwner()){
    closeOfertaModal();showToast('Entre para escolher um objetivo.','warning');openModal('login-modal');return;
  }
  ofertaTipo=tipo;ofertaCofreSelecionado=null;
  if(tipo==='destinada'){
    mostrarEtapa('cofres');renderCofresNoModal();
    if(cofresLoadState!=='ready'||cofresOwner!==offeringOwner())loadCofresData();
  }else mostrarEtapa('valor');
}
function voltarEtapaTipo(){
  if(offeringBusy||offeringUncertain)return;
  ofertaTipo=null;ofertaCofreSelecionado=null;mostrarEtapa('tipo');
}
function voltarEtapaOferta(){
  if(offeringBusy||offeringUncertain)return;
  if(ofertaEtapaAtual===4){
    if(!confirm('Altere o valor somente se ainda não realizou o PIX. Deseja voltar?'))return;
    offeringPix=null;document.getElementById('pix-codigo').value='';
    document.getElementById('pix-qrcode').removeAttribute('src');
    document.getElementById('oferta-paid-check').checked=false;
    mostrarEtapa('valor');return;
  }
  if(ofertaEtapaAtual===3&&ofertaTipo==='destinada'){ofertaCofreSelecionado=null;mostrarEtapa('cofres');renderCofresNoModal();return;}
  if(ofertaEtapaAtual===3||ofertaEtapaAtual===2)voltarEtapaTipo();
}
function renderCofresNoModal(){
  const container=document.getElementById('oferta-cofres-lista');
  if(!container)return;
  if(!offeringCurrent(offeringModalState)||!offeringOwner()){container.replaceChildren();return;}
  if(cofresOwner!==offeringOwner()||cofresLoadState==='loading'||cofresLoadState==='idle'){
    container.innerHTML='<p class="offering-note" role="status">Carregando objetivos…</p>';return;
  }
  if(cofresLoadState==='error'){container.innerHTML='<div class="offering-empty"><p>Não foi possível consultar os objetivos.</p><button type="button" onclick="loadCofresData()" class="offering-secondary">Tentar novamente</button></div>';return;}
  if(!cofresData.length){container.innerHTML='<p class="offering-note">Nenhum objetivo ativo no momento.</p>';return;}
  container.innerHTML=cofresData.map(goal=>{
    const metrics=cofreMetrics(goal);
    return '<button type="button" class="offering-goal-choice" data-goal-id="'+escapeHtml(goal.id)+'" onclick="selecionarCofreOferta(this.dataset.goalId)" '+(metrics.complete?'disabled':'')+'><span><strong>'+escapeHtml(goal.name)+'</strong><small>'+(metrics.complete?'Meta alcançada':metrics.percent!=null?metrics.percent+'% · R$ '+escapeHtml(formatBRL(metrics.current))+' de R$ '+escapeHtml(formatBRL(metrics.target)):'Progresso ainda não disponível')+'</small></span><i class="fas '+(metrics.complete?'fa-check':'fa-chevron-right')+'" aria-hidden="true"></i></button>';
  }).join('');
}
function selecionarCofreOferta(cofreId){
  if(!offeringCurrent(offeringModalState)||!offeringOwner()||offeringBusy||ofertaTipo!=='destinada'||ofertaEtapaAtual!==2)return;
  const goal=cofresOwner===offeringOwner()&&cofresLoadState==='ready'?cofresData.find(row=>row.id===cofreId):null;
  if(!goal||cofreMetrics(goal).complete){showToast('Este objetivo não está disponível para contribuição.','warning');return;}
  ofertaCofreSelecionado=goal;mostrarEtapa('valor');
}
function closeOfertaModal(force=false){
  if(offeringBusy&&!force){showToast('Aguarde o registro da oferta.','info');return;}
  const modal=document.getElementById('oferta-modal'),state=offeringModalState;
  if(!state)return;
  offeringModalState=null;++offeringGeneration;offeringBusy=null;
  if(modal){modal.classList.add('hidden');modal.classList.remove('flex');}
  document.body.style.overflow=state.overflow;
  resetOfertaSelecao();
  if(!force&&state.opener?.isConnected)state.opener.focus({preventScroll:true});
}
function mostrarEtapa(etapa){
  const etapas={tipo:'oferta-etapa-tipo',cofres:'oferta-etapa-cofres',valor:'oferta-etapa-valor',pix:'oferta-pix-container',sucesso:'oferta-sucesso'};
  if(!etapas[etapa])return;
  Object.entries(etapas).forEach(([key,id])=>document.getElementById(id)?.classList.toggle('hidden',key!==etapa));
  ofertaEtapaAtual=['tipo','cofres','valor','pix','sucesso'].indexOf(etapa)+1;
  const labels={tipo:'Escolha o tipo',cofres:'Escolha o objetivo',valor:'Valor da oferta',pix:'Pagamento via PIX',sucesso:'Registro concluído'};
  const step=document.getElementById('oferta-step');
  if(step){step.textContent=labels[etapa];step.setAttribute('tabindex','-1');}
  document.getElementById('oferta-back')?.classList.toggle('hidden',etapa==='tipo'||etapa==='sucesso'||offeringUncertain);
  if(etapa==='valor'){
    document.getElementById('oferta-destino-label').textContent=offeringDestination();
    document.getElementById('oferta-guest-note').classList.toggle('hidden',!!offeringOwner());
    atualizarBotaoOferta();
  }
  const body=document.querySelector('.offering-modal-body');
  if(body)body.scrollTop=0;
  if(offeringModalState)step?.focus({preventScroll:true});
}
function resetOfertaSelecao(){
  ofertaValorSelecionado=0;ofertaTipo=null;ofertaCofreSelecionado=null;ofertaIdRegistrado=null;ofertaEtapaAtual=1;
  offeringPix=null;offeringUncertain=false;
  document.querySelectorAll('.oferta-valor-btn').forEach(btn=>btn.setAttribute('aria-pressed','false'));
  const input=document.getElementById('oferta-personalizado');if(input){input.value='';input.removeAttribute('aria-invalid');}
  const check=document.getElementById('oferta-paid-check');if(check){check.checked=false;check.disabled=false;}
  const img=document.getElementById('pix-qrcode');if(img){img.onload=null;img.onerror=null;img.removeAttribute('src');img.hidden=false;}
  const code=document.getElementById('pix-codigo');if(code)code.value='';
  ['oferta-confirm-status','oferta-sucesso-msg','oferta-sucesso-valor','oferta-id-registrado'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent='';});
  document.getElementById('oferta-cofres-lista')?.replaceChildren();
  document.getElementById('oferta-valor-selecionado')?.classList.add('hidden');
  atualizarBotaoOferta();atualizarConfirmacaoOferta();
}
function selectOfertaValor(valor){
  if(offeringBusy||!offeringCurrent(offeringModalState)||ofertaEtapaAtual!==3)return;
  ofertaValorSelecionado=parseOfferingAmount(valor);
  const input=document.getElementById('oferta-personalizado');input.value='';input.removeAttribute('aria-invalid');
  document.querySelectorAll('.oferta-valor-btn').forEach(btn=>btn.setAttribute('aria-pressed',String(Number(btn.dataset.valor)===ofertaValorSelecionado)));
  mostrarValorSelecionado();atualizarBotaoOferta();
}
function onOfertaPersonalizadoChange(){
  if(offeringBusy||!offeringCurrent(offeringModalState)||ofertaEtapaAtual!==3)return;
  const input=document.getElementById('oferta-personalizado');
  ofertaValorSelecionado=parseOfferingAmount(input.value);
  input.setAttribute('aria-invalid',String(!!input.value&&!ofertaValorSelecionado));
  document.querySelectorAll('.oferta-valor-btn').forEach(btn=>btn.setAttribute('aria-pressed','false'));
  mostrarValorSelecionado();atualizarBotaoOferta();
}
function mostrarValorSelecionado(){
  const display=document.getElementById('oferta-valor-display'),container=document.getElementById('oferta-valor-selecionado');
  if(display&&container){display.textContent=offeringAmountText(ofertaValorSelecionado);container.classList.toggle('hidden',!ofertaValorSelecionado);}
}
function atualizarBotaoOferta(){
  const button=document.getElementById('oferta-pagar-btn');if(button)button.disabled=!parseOfferingAmount(ofertaValorSelecionado)||!!offeringBusy;
}
function atualizarConfirmacaoOferta(){
  const button=document.getElementById('oferta-confirm-btn'),check=document.getElementById('oferta-paid-check');
  if(button)button.disabled=!check?.checked||!offeringPix||!offeringOwner()||!!offeringBusy||offeringUncertain||!!ofertaIdRegistrado;
  if(check)check.disabled=!!offeringBusy||offeringUncertain||!!ofertaIdRegistrado;
}
async function processarOferta(){
  const token=offeringModalState;
  if(!offeringCurrent(token)||ofertaEtapaAtual!==3||offeringBusy)return;
  const amount=parseOfferingAmount(ofertaValorSelecionado);
  if(!amount){showToast('Informe um valor válido.','warning');return;}
  if(ofertaTipo==='destinada'){
    const goal=cofresLoadState==='ready'&&cofresOwner===token.owner&&cofresData.find(row=>row.id===ofertaCofreSelecionado?.id);
    if(!token.owner||!goal||cofreMetrics(goal).complete){showToast('O objetivo não está disponível. Volte e escolha outro.','warning');return;}
  }else if(ofertaTipo!=='livre')return;
  const pixPayload=gerarPixPayload(amount,ofertaTipo==='destinada'?'OFERTA '+ofertaCofreSelecionado.name:'OFERTA ADPEL');
  offeringPix=Object.freeze({owner:token.owner,amount,goalId:ofertaTipo==='destinada'?ofertaCofreSelecionado.id:null,destination:offeringDestination(),goalName:ofertaTipo==='destinada'?ofertaCofreSelecionado.name:'',payload:pixPayload,receipt:gerarCodigoReciboOferta()});
  const snapshot=offeringPix;
  document.getElementById('pix-codigo').value=pixPayload;
  document.getElementById('pix-valor-display').textContent=offeringAmountText(amount);
  document.getElementById('pix-destino-label').textContent=snapshot.destination;
  document.getElementById('oferta-confirm-panel').classList.toggle('hidden',!token.owner);
  document.getElementById('oferta-guest-pix-note').classList.toggle('hidden',!!token.owner);
  document.getElementById('oferta-paid-check').checked=false;
  document.getElementById('oferta-confirm-status').textContent='';
  const img=document.getElementById('pix-qrcode'),qrStatus=document.getElementById('pix-qr-status');
  img.hidden=false;qrStatus.textContent='Carregando QR Code…';
  img.onload=()=>{if(offeringCurrent(token)&&offeringPix===snapshot)qrStatus.textContent='';};
  img.onerror=()=>{if(offeringCurrent(token)&&offeringPix===snapshot){img.hidden=true;qrStatus.textContent='QR Code indisponível. Utilize o código Copia e Cola abaixo.';}};
  img.src='https://api.qrserver.com/v1/create-qr-code/?size=250x250&data='+encodeURIComponent(pixPayload)+'&margin=10';
  mostrarEtapa('pix');atualizarConfirmacaoOferta();
}

document.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||!offeringModalState)return;
  const modal=document.getElementById('oferta-modal');
  const controls=[...modal.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled])')].filter(el=>el.getClientRects().length);
  if(!controls.length){event.preventDefault();return;}
  const first=controls[0],last=controls[controls.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});

// ==========================
// FUNÃ‡Ã•ES PIX - BR Code EMV
// ==========================

// ==========================
// CONSTANTES PIX (configure aqui)
// ==========================
const PIX_KEY  = 'adpel.ssantoandre@gmail.com';  // Chave PIX da igreja (email)
const PIX_NAME = 'ADPEL ASSEMBLEIA DE DEUS';     // MÃ¡ximo 25 caracteres, sem acentos
const PIX_CITY = 'GOIANIA';                      // Sem acentos, mÃ¡ximo 15 caracteres

function emv(id, value) {
   value = String(value)
       .normalize('NFC')
       .trim();
   const length = [...value].length;
   return (
       id +
       String(length).padStart(2, '0') +
       value
   );
}

function gerarPixPayload(valor, descricao) {

  const pixKey = PIX_KEY;

  const merchantNameClean = String(PIX_NAME)
    .normalize('NFC')
    .trim()
    .toUpperCase()
    .substring(0, 25);

  const cityClean = String(PIX_CITY)
    .normalize('NFC')
    .trim()
    .toUpperCase()
    .substring(0, 15);

  let payload =

    emv('00', '01') +

    emv(
      '26',
      emv('00', 'BR.GOV.BCB.PIX') +
      emv('01', pixKey)
    ) +

    emv('52', '0000') +
    emv('53', '986') +
    emv('54', Number(valor).toFixed(2)) +
    emv('58', 'BR') +
    emv('59', merchantNameClean) +
    emv('60', cityClean) +

    // TXID obrigatÃ³rio para maior compatibilidade
    emv(
      '62',
      emv('05', '***')
    );

  payload += '6304';

  payload += calcularCRC16(payload)
    .toUpperCase()
    .padStart(4, '0');

  return payload;
}

// FunÃ§Ã£o auxiliar para remover acentos
function removerAcentos(str) {
  if (!str) return '';
  return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function sanitizarTxId(descricao) {
   if (!descricao) return '';
   let limpo = removerAcentos(descricao);
   // Remove tudo que nÃ£o for letra, nÃºmero ou espaÃ§o
   limpo = limpo.replace(/[^A-Za-z0-9 ]/g, '');
   // Remove espaÃ§os extras
   limpo = limpo.replace(/\s+/g, ' ').trim();
   // Limita a 25 caracteres
   limpo = limpo.substring(0, 25);
   // Se ficou vazio, usa fallback
   if (limpo.length === 0) limpo = 'OFERTA' + Date.now().toString(36).substring(0, 10);
   return limpo.toUpperCase();
}

function calcularCRC16(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return crc.toString(16)
    .padStart(4, '0')
    .toUpperCase();
}

async function copiarPix(){
  const token=offeringModalState,snapshot=offeringPix,textarea=document.getElementById('pix-codigo');
  if(!offeringCurrent(token)||!snapshot||ofertaEtapaAtual!==4||textarea?.value!==snapshot.payload)return;
  let copied=false;
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(snapshot.payload);copied=true;}}catch(error){}
  if(!offeringCurrent(token)||offeringPix!==snapshot)return;
  if(!copied){try{textarea.focus();textarea.select();textarea.setSelectionRange(0,textarea.value.length);copied=document.execCommand('copy')===true;}catch(error){}}
  if(copied)showToast('Código PIX copiado. Confira os dados no seu banco.','success');
  else showToast('Não foi possível copiar automaticamente. Selecione e copie o código.','warning');
}

function gerarCodigoReciboOferta() {
  return 'ADPEL-' + Date.now().toString(36).toUpperCase();
}

function isOfferingSchemaError(error) {
  const text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  return text.indexOf('contribution_type') !== -1 ||
    text.indexOf('receipt_code') !== -1 ||
    text.indexOf('paid_at') !== -1 ||
    text.indexOf('status') !== -1 ||
    text.indexOf('42703') !== -1 ||
    text.indexOf('pgrst204') !== -1;
}

function isCashSourceSchemaError(error) {
  const text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  return text.indexOf('source') !== -1 ||
    text.indexOf('source_id') !== -1 ||
    text.indexOf('payer_name') !== -1 ||
    text.indexOf('payer_email') !== -1 ||
    text.indexOf('payer_phone') !== -1 ||
    text.indexOf('status') !== -1 ||
    text.indexOf('42703') !== -1 ||
    text.indexOf('pgrst204') !== -1;
}

function isDuplicateCashMovementError(error) {
  const text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  return text.indexOf('23505') !== -1 || text.indexOf('duplicate key') !== -1;
}

async function getOfferingPayerInfo(userId) {
  var info = { name: '', email: '', phone: '' };
  try {
    var sessionResult = await window.supabaseClient.auth.getSession();
    var user = sessionResult && sessionResult.data && sessionResult.data.session ? sessionResult.data.session.user : null;
    if (user && user.id===userId) {
      info.email = user.email || '';
      info.name = user.user_metadata && user.user_metadata.full_name ? user.user_metadata.full_name : '';
    }
  } catch (error) {
    console.warn('Nao foi possivel ler sessao para oferta:', error);
  }

  if (userId&&userId===offeringOwner()) {
    try {
      var profileResult = await window.supabaseClient
        .from('profiles')
        .select('full_name, name, email, phone')
        .eq('id', userId)
        .single();
      if (!profileResult.error && profileResult.data) {
        info.name = profileResult.data.full_name || profileResult.data.name || info.name;
        info.email = profileResult.data.email || info.email;
        info.phone = profileResult.data.phone || info.phone;
      }
    } catch (error) {
      console.warn('Nao foi possivel carregar perfil para oferta:', error);
    }
  }

  return info;
}

async function createCashMovementFromOffering(offering, token) {
  const isCurrent=()=>offering&&offering.user_id===offeringOwner()&&(!token||offeringCurrent(token));
  if (!window.supabaseClient || !isCurrent()) return { success: false, skipped: true };

  var amount = Number(offering.amount || 0);
  if (!amount || amount <= 0) return { success: false, skipped: true };

  var source = offering.source || 'offering_app';
  var sourceId = offering.id || offering.source_id || null;
  var isGoal = !!(offering.goal_id || offering.goal_name);
  var goalName = offering.goal_name || '';
  var payer = await getOfferingPayerInfo(offering.user_id);
  if(!isCurrent())return {success:false,skipped:true};
  var movementDate = String(offering.paid_at || offering.created_at || new Date().toISOString()).slice(0, 10);
  var category = isGoal ? 'Campanha/Cofre' : 'Oferta';
  var description = isGoal
    ? 'Contribuicao para cofre: ' + (goalName || 'Cofre')
    : 'Oferta registrada pelo app';

  var fullData = {
    type: 'entrada',
    category: category,
    amount: amount,
    movement_date: movementDate,
    payment_method: offering.payment_method || 'Pix',
    description: description,
    responsible: payer.name || payer.email || 'Usuario do app',
    created_by: offering.user_id || null,
    receipt_url: offering.receipt_url || null,
    source: source,
    source_id: sourceId,
    payer_name: payer.name || null,
    payer_email: payer.email || null,
    payer_phone: payer.phone || null,
    status: offering.status || 'confirmado'
  };

  if (sourceId) {
    var existing = await window.supabaseClient
      .from('cash_movements')
      .select('id')
      .eq('source', source)
      .eq('source_id', sourceId)
      .maybeSingle();
    if (!existing.error && existing.data) return { success: true, skipped: true, id: existing.data.id };
    if (existing.error && !isCashSourceSchemaError(existing.error)) throw existing.error;
  }

  if(!isCurrent())return {success:false,skipped:true};
  var result = await window.supabaseClient
    .from('cash_movements')
    .insert([fullData]);

  if (result.error && isDuplicateCashMovementError(result.error)) {
    return { success: true, skipped: true };
  }

  if (result.error && isCashSourceSchemaError(result.error)) {
    var fallbackExisting = await window.supabaseClient
      .from('cash_movements')
      .select('id')
      .eq('type', 'entrada')
      .eq('amount', amount)
      .eq('movement_date', movementDate)
      .eq('created_by', offering.user_id)
      .eq('description', description)
      .maybeSingle();
    if (!fallbackExisting.error && fallbackExisting.data) {
      return { success: true, skipped: true, id: fallbackExisting.data.id };
    }

    if(!isCurrent())return {success:false,skipped:true};
    result = await window.supabaseClient
      .from('cash_movements')
      .insert([{
        type: fullData.type,
        category: fullData.category,
        amount: fullData.amount,
        movement_date: fullData.movement_date,
        payment_method: fullData.payment_method,
        description: fullData.description + (sourceId ? ' | Ref: ' + sourceId : ''),
        responsible: fullData.responsible,
        created_by: fullData.created_by,
        receipt_url: fullData.receipt_url
      }]);
  }

  if (result.error) throw result.error;
  return { success: true, skipped: false };
}

function offeringRejected(error){
  return /^(22|23|42)/.test(String(error?.code||''))||error?.code==='PGRST204';
}
async function registrarOfertaConfirmada(snapshot,token){
  if(!offeringCurrent(token)||offeringBusy!==token||snapshot!==offeringPix||!snapshot.owner)return null;
  if(ofertaIdRegistrado)return ofertaIdRegistrado;
  const payload={goal_id:snapshot.goalId,user_id:snapshot.owner,amount:snapshot.amount,anonymous:false,contribution_type:snapshot.goalId?'destinada':'livre',status:'confirmed',receipt_code:snapshot.receipt,paid_at:new Date().toISOString()};
  let result=await window.supabaseClient.from('fundraising_contributions').insert([payload]).select('*').single();
  if(!offeringCurrent(token))return null;
  // Legacy schema compatibility only on an explicitly rejected missing-column request.
  if(result.error&&['42703','PGRST204'].includes(String(result.error.code))&&isOfferingSchemaError(result.error)){
    result=await window.supabaseClient.from('fundraising_contributions').insert([{goal_id:payload.goal_id,user_id:payload.user_id,amount:payload.amount,anonymous:false}]).select('*').single();
  }
  if(!offeringCurrent(token))return null;
  if(result.error){const error=new Error('Registro não confirmado');error.knownRejected=offeringRejected(result.error);throw error;}
  const contribution=result.data;
  if(!contribution?.id||contribution.user_id!==snapshot.owner||Number(contribution.amount)!==snapshot.amount||(contribution.goal_id??null)!==snapshot.goalId)throw new Error('Resposta sem registro confirmado');
  ofertaIdRegistrado=contribution.id;
  // This remains manual declaration, not verification by the bank.
  try{
    await createCashMovementFromOffering({
      id:contribution.id,source_id:contribution.id,source:'fundraising_contribution',
      goal_id:snapshot.goalId,goal_name:snapshot.goalName,user_id:snapshot.owner,amount:snapshot.amount,status:'confirmado',payment_method:'Pix',
      paid_at:contribution.paid_at||payload.paid_at,created_at:contribution.created_at||payload.paid_at
    },token);
  }catch(error){console.warn('Oferta registrada, mas não entrou no caixa automaticamente:',error);}
  if(!offeringCurrent(token))return null;
  if(snapshot.goalId&&typeof loadCofresData==='function')loadCofresData();
  return contribution.id;
}
async function atualizarEstatisticasCofre(goalId,amount){
  if(goalId&&typeof loadCofresData==='function')await loadCofresData();
}
async function confirmarPagamento(){
  const token=offeringModalState,snapshot=offeringPix;
  if(!offeringCurrent(token)||!token.owner||ofertaEtapaAtual!==4||!snapshot||offeringBusy||offeringUncertain||ofertaIdRegistrado||!document.getElementById('oferta-paid-check')?.checked)return;
  offeringBusy=token;atualizarConfirmacaoOferta();
  const status=document.getElementById('oferta-confirm-status');
  status.textContent='Registrando sua declaração…';
  try{
    if(!window.supabaseClient){const error=new Error('Serviço indisponível');error.knownRejected=true;throw error;}
    const id=await registrarOfertaConfirmada(snapshot,token);
    if(!offeringCurrent(token)||!id)return;
    document.getElementById('oferta-sucesso-msg').textContent=snapshot.goalId?'Destino: '+snapshot.destination:'Oferta livre — ADPEL Santo André';
    document.getElementById('oferta-sucesso-valor').textContent=offeringAmountText(snapshot.amount);
    document.getElementById('oferta-id-registrado').textContent='Referência do registro: '+id;
    status.textContent='';
    mostrarEtapa('sucesso');showToast('Oferta registrada no aplicativo.','success');
    try{
      const activity=window.ADPELJourney?.registerSpiritualActivity?window.ADPELJourney.registerSpiritualActivity('offering_made'):window.ADPELJourney?.registerOffering?.();
      Promise.resolve(activity).catch(error=>console.warn('Não foi possível registrar atividade da jornada:',error));
    }catch(error){console.warn('Não foi possível registrar atividade da jornada:',error);}
  }catch(error){
    if(!offeringCurrent(token))return;
    offeringUncertain=!error.knownRejected;
    status.textContent=offeringUncertain?'Não foi possível confirmar se o registro foi salvo. Não repita o PIX ou o registro. Confira seu histórico ou fale com a administração.':'Não foi possível salvar o registro. Se o PIX já foi realizado, não pague novamente; tente apenas registrar.';
    if(offeringUncertain)document.getElementById('oferta-back')?.classList.add('hidden');
    showToast('Não foi possível confirmar o registro no aplicativo.','warning');
  }finally{
    if(offeringBusy===token){offeringBusy=null;atualizarConfirmacaoOferta();}
  }
}

Object.assign(window, {
  restorePageScroll,
  openOfertaModal,
  resetOfferingSession,
  voltarEtapaOferta,
  atualizarConfirmacaoOferta,
  openOfertaModalForCofre,
  abrirOfertaDestinadaParaCofre,
  selecionarTipoOferta,
  voltarEtapaTipo,
  renderCofresNoModal,
  selecionarCofreOferta,
  closeOfertaModal,
  mostrarEtapa,
  resetOfertaSelecao,
  selectOfertaValor,
  onOfertaPersonalizadoChange,
  mostrarValorSelecionado,
  atualizarBotaoOferta,
  processarOferta,
  emv,
  gerarPixPayload,
  removerAcentos,
  sanitizarTxId,
  calcularCRC16,
  copiarPix,
  gerarCodigoReciboOferta,
  isOfferingSchemaError,
  isCashSourceSchemaError,
  isDuplicateCashMovementError,
  createCashMovementFromOffering,
  registrarOfertaConfirmada,
  atualizarEstatisticasCofre,
  confirmarPagamento
});
