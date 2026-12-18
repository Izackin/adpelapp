// ============================================================
// fundraising.js - Cofres de Objetivos (Oferta Destinada)
// ADPEL Digital Platform - Módulo Separado
// ============================================================

let cofresData = [];
let cofresStats = {};
let currentContributionGoalId = null;
let userCofreContributions = {};

// ==========================
// LOAD DATA
// ==========================

let cofresOwner = null;
let cofresGeneration = 0;
let cofresPending = null;
let cofresLoadState = 'idle';

function currentCofresOwner(){
  const info=getCurrentUserInfo();
  return info.isLoggedIn&&info.user?info.user.id:null;
}
function clearCofresData(){
  cofresData=[];cofresStats=Object.create(null);userCofreContributions=Object.create(null);
}
function resetCofresSession(){
  ++cofresGeneration;cofresOwner=null;cofresPending=null;cofresLoadState='idle';clearCofresData();
  renderCofresSection();
}
function renderCofresViews(){
  renderCofresSection();
  if(typeof renderCofresNoModal==='function')renderCofresNoModal();
}
function loadCofresData(){
  const owner=currentCofresOwner();
  if(owner!==cofresOwner){
    ++cofresGeneration;cofresOwner=owner;cofresPending=null;clearCofresData();
  }
  if(!owner){cofresLoadState='idle';renderCofresViews();return Promise.resolve();}
  if(cofresPending)return cofresPending;
  const generation=++cofresGeneration;
  const isCurrent=()=>cofresGeneration===generation&&cofresOwner===owner&&currentCofresOwner()===owner;
  cofresLoadState='loading';renderCofresViews();
  const pending=(async()=>{
    try{
      if(!window.supabaseClient)throw new Error('Serviço indisponível');
      const result=await window.supabaseClient.from('fundraising_goals').select('*').eq('is_active',true).order('created_at',{ascending:false});
      if(!isCurrent())return;
      if(result.error)throw result.error;
      const goals=(result.data||[]).filter(g=>g&&g.id&&g.is_active===true&&g.name&&g.name!=='undefined'&&g.name!=='null');
      const statsResult=await window.supabaseClient.from('fundraising_stats').select('*');
      if(!isCurrent())return;
      if(statsResult.error)throw statsResult.error;
      const stats=Object.create(null);
      (statsResult.data||[]).forEach(row=>{if(row?.goal_id)stats[row.goal_id]=row;});
      const contributions=Object.create(null);
      let history=await window.supabaseClient.from('fundraising_contributions').select('goal_id, amount, created_at, paid_at, status').eq('user_id',owner).not('goal_id','is',null).eq('status','confirmed').order('created_at',{ascending:false}).limit(200);
      if(!isCurrent())return;
      let legacy=false;
      if(history.error&&typeof isOfferingSchemaError==='function'&&isOfferingSchemaError(history.error)){
        legacy=true;
        history=await window.supabaseClient.from('fundraising_contributions').select('goal_id, amount, created_at').eq('user_id',owner).not('goal_id','is',null).order('created_at',{ascending:false}).limit(200);
      }
      if(!isCurrent())return;
      if(!history.error&&Array.isArray(history.data)){
        history.data.forEach(item=>{
          if(!item?.goal_id||(!legacy&&item.status!=='confirmed'))return;
          const amount=Number(item.amount);
          if(!Number.isFinite(amount)||amount<=0)return;
          if(!contributions[item.goal_id])contributions[item.goal_id]={total:0,count:0};
          contributions[item.goal_id].total+=amount;contributions[item.goal_id].count++;
        });
      }
      cofresData=goals;cofresStats=stats;userCofreContributions=contributions;cofresLoadState='ready';
      renderCofresViews();
    }catch(error){
      if(!isCurrent())return;
      console.warn('[Cofres] Não foi possível consultar objetivos:',error);
      clearCofresData();cofresLoadState='error';renderCofresViews();
    }
  })().finally(()=>{if(cofresPending===pending)cofresPending=null;});
  cofresPending=pending;return pending;
}

function cofreMetrics(goal){
  const stats=cofresStats[goal.id];
  const target=Number(goal.target_amount);
  const current=stats&&stats.current_amount!=null?Number(stats.current_amount):NaN;
  const available=Number.isFinite(current)&&current>=0;
  const validTarget=Number.isFinite(target)&&target>0;
  const complete=available&&validTarget&&current>=target;
  const percent=available&&validTarget?(complete?100:Math.max(0,Math.min(99,Math.floor(current/target*100)))):null;
  const people=stats&&stats.contributor_count!=null?Number(stats.contributor_count):NaN;
  return {target:validTarget?target:null,current:available?current:null,percent,complete,remaining:available&&validTarget?Math.max(0,target-current):null,people:Number.isInteger(people)&&people>=0?people:null};
}
function cofreProgressMarkup(metrics){
  const target=metrics.target!=null?'R$ '+formatBRL(metrics.target):'Meta não informada';
  if(metrics.current==null||metrics.percent==null){
    return '<div class="offering-progress-unavailable"><span>Meta: '+escapeHtml(target)+'</span><p>Progresso ainda não disponível.</p></div>';
  }
  return '<div class="offering-goal-progress"><div class="offering-goal-values"><div><small>Valor registrado</small><strong>R$ '+escapeHtml(formatBRL(metrics.current))+'</strong></div><div><small>Meta</small><strong>'+escapeHtml(target)+'</strong></div></div><div class="offering-progress-track" role="progressbar" aria-label="Progresso do objetivo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+metrics.percent+'"><span style="width:'+metrics.percent+'%"></span></div><div class="offering-progress-meta"><strong>'+metrics.percent+'%</strong><span>'+(metrics.complete?'Meta alcançada':'Faltam R$ '+escapeHtml(formatBRL(metrics.remaining)))+'</span></div></div>';
}

function renderCofresSection(){
  const container=document.getElementById('cofres-list'),count=document.getElementById('cofres-count');
  if(!container)return;
  container.classList.remove('blur-overlay');
  if(count)count.textContent='';
  if(!currentCofresOwner()){
    container.innerHTML='<div class="offering-empty"><i class="fas fa-lock" aria-hidden="true"></i><h3>Entre para acompanhar os objetivos</h3><p>Os detalhes dos cofres são exibidos aos membros conectados.</p><button type="button" onclick="openModal(&quot;login-modal&quot;)" class="offering-primary">Entrar</button></div>';
    return;
  }
  if(cofresOwner!==currentCofresOwner()||cofresLoadState==='loading'||cofresLoadState==='idle'){
    container.innerHTML='<div class="offering-empty" role="status"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i><p>Carregando objetivos…</p></div>';return;
  }
  if(cofresLoadState==='error'){
    container.innerHTML='<div class="offering-empty" role="status"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><h3>Não foi possível consultar os cofres</h3><button type="button" class="offering-secondary" onclick="loadCofresData()">Tentar novamente</button></div>';return;
  }
  if(count)count.textContent=cofresData.length+' '+(cofresData.length===1?'objetivo':'objetivos');
  if(!cofresData.length){
    container.innerHTML='<div class="offering-empty"><i class="fas fa-bullseye" aria-hidden="true"></i><h3>Nenhum objetivo ativo no momento</h3><button type="button" onclick="openOfertaModal()" class="offering-secondary">Oferta livre</button></div>';return;
  }
  container.innerHTML=cofresData.map(goal=>{
    const name=goal.name,description=String(goal.description||'').trim(),image=safeImageUrl(goal.image_url,{allowRelative:true}),metrics=cofreMetrics(goal),mine=userCofreContributions[goal.id];
    const date=formatCofreDate(goal.end_date);
    return '<article class="offering-goal-card">'+(image?'<div class="offering-goal-image"><img src="'+escapeHtml(image)+'" alt="" loading="lazy" onerror="this.parentElement.hidden=true"></div>':'')+'<div class="offering-goal-content"><div class="offering-goal-title"><h3>'+escapeHtml(name)+'</h3>'+(metrics.complete?'<span class="offering-complete"><i class="fas fa-check" aria-hidden="true"></i> Alcançada</span>':'')+'</div>'+
      (description&&!['undefined','null'].includes(description)?'<p class="offering-goal-desc">'+escapeHtml(description)+'</p>':'')+cofreProgressMarkup(metrics)+
      '<div class="offering-goal-details">'+(metrics.people!=null?'<span><i class="fas fa-users" aria-hidden="true"></i> '+metrics.people+' '+(metrics.people===1?'pessoa':'pessoas')+'</span>':'')+(date?'<span><i class="fas fa-calendar" aria-hidden="true"></i> Até '+escapeHtml(date)+'</span>':'')+'</div>'+
      (mine&&mine.total>0?'<div class="offering-personal"><span>Suas ofertas no histórico disponível</span><strong>R$ '+escapeHtml(formatBRL(mine.total))+'</strong><button type="button" onclick="openProfileOfferings()" class="offering-text-button">Ver minhas ofertas</button></div>':'')+
      (metrics.complete?'<p class="offering-goal-complete-note"><i class="fas fa-check-circle" aria-hidden="true"></i> Meta alcançada</p>':'<button type="button" class="offering-primary" data-goal-id="'+escapeHtml(goal.id)+'" onclick="openOfertaModalForCofre(this.dataset.goalId)">Contribuir <i class="fas fa-arrow-right" aria-hidden="true"></i></button>')+'</div></article>';
  }).join('');
}

// ==========================
// CONTRIBUTION MODAL
// ==========================

function openContributionModal(goalId, goalName, targetAmount) {
  if(typeof openOfertaModalForCofre==='function'){openOfertaModalForCofre(goalId);return;}
  showToast('O fluxo de PIX não está disponível. Tente novamente.','warning');
}

function closeContributionModal() {
  var modal = document.getElementById('contribution-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.body.style.overflow = '';
  }
  currentContributionGoalId = null;
}

async function handleContribution(event){
  event.preventDefault();
  const goalId=currentContributionGoalId;
  closeContributionModal();
  if(goalId&&typeof openOfertaModalForCofre==='function')openOfertaModalForCofre(goalId);
  else showToast('Abra um objetivo para contribuir via PIX.','warning');
}

function formatBRL(value) {
  return Number(value || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatCofreDate(dateString) {
  if (!dateString || dateString === 'undefined' || dateString === 'null') return '';
  var s = String(dateString).trim();
  if (s === '' || s === 'undefined' || s === 'null') return '';
  var parts = s.split('-');
  if (parts.length !== 3) return s;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

// ==========================
// INIT
// ==========================

document.addEventListener('DOMContentLoaded', function() {
  var form = document.getElementById('contribution-form');
  if (form) {
    form.addEventListener('submit', handleContribution);
  }
});

// Fechar modal ao clicar fora
document.addEventListener('click', function(e) {
  var modal = document.getElementById('contribution-modal');
  if (modal && !modal.classList.contains('hidden') && e.target === modal) {
    closeContributionModal();
  }
});

// ==========================
// FALLBACK: Se a tabela fundraising_goals não existir,
// renderiza estado vazio sem erro
// ==========================
window.addEventListener('error', function(e) {
  if (e.message && e.message.indexOf('fundraising') !== -1) {
    console.warn('[Cofres] Erro capturado, usando fallback vazio');
    cofresData = [];
    cofresStats = {};
    renderCofresSection();
  }
});

console.log('✅ fundraising.js carregado');
