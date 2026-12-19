async function loadProfileData() {
  const userInfo = getCurrentUserInfo();
  renderProfile(userInfo);
  if (window.ADPELJourney && typeof window.ADPELJourney.init === 'function') {
    await window.ADPELJourney.init();
  }
}

let selectedAvatarFile = null;
let selectedAvatarPreviewUrl = '';
let selectedAvatarImage = null;
let avatarSelectionGeneration = 0;
let avatarLoading = false;
let selectedAvatarCrop = {zoom:1,x:50,y:50};
let currentProfileTab = 'summary';
let currentProfileUserInfo = null;
let profileGeneration = 0;
let publicProfileRequest = 0;
let profileEditBusy = null;
let profileModalFocus = null;

function profileSessionToken(){return {generation:profileGeneration,id:getCurrentUserInfo().user?.id||null};}
function profileSessionCurrent(token){return token.generation===profileGeneration&&token.id===(getCurrentUserInfo().user?.id||null);}
function resetProfileSession(){
  ++profileGeneration;++publicProfileRequest;profileEditBusy=null;
  currentProfileUserInfo=null;currentProfileTab='summary';
  closeEditProfileModal(true);closePublicProfile(true);closeOfferingReportModal();
  window.ADPELOfferingReportData=null;
  const container=document.getElementById('profile-content');if(container)container.replaceChildren();
}
function openProfileJourney(){
  const info=getCurrentUserInfo();
  if(!info.isLoggedIn||!info.user){openModal('login-modal');return;}
  navigateTo('profile');
  if(currentProfileUserInfo?.user?.id!==info.user.id)renderProfile(info);
  setProfileTab('journey');
}
function openProfileOfferings(){
  const info=getCurrentUserInfo();
  if(!info.isLoggedIn){openModal('login-modal');return;}
  navigateTo('profile');
  if(currentProfileUserInfo?.user?.id!==info.user?.id)renderProfile(info);
  setProfileTab('offerings');
}
function openProfilePrivacy(){
  const info=getCurrentUserInfo();
  if(!info.isLoggedIn){openModal('login-modal');return;}
  navigateTo('profile');
  if(currentProfileUserInfo?.user?.id!==info.user?.id)renderProfile(info);
  setProfileTab('privacy');
}
function clearProfileAvatar(){
  if(selectedAvatarPreviewUrl.startsWith('blob:'))URL.revokeObjectURL(selectedAvatarPreviewUrl);
  ++avatarSelectionGeneration;avatarLoading=false;selectedAvatarPreviewUrl='';selectedAvatarFile=null;selectedAvatarImage=null;selectedAvatarCrop={zoom:1,x:50,y:50};
}

function normalizeInstagram(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.indexOf('instagram.com') >= 0) return raw;
  return raw.charAt(0) === '@' ? raw : '@' + raw;
}

function isProfileSchemaError(error) {
  const text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  return text.indexOf('public_name') !== -1 ||
    text.indexOf('bio') !== -1 ||
    text.indexOf('avatar_url') !== -1 ||
    text.indexOf('photo_url') !== -1 ||
    text.indexOf('favorite_verse') !== -1 ||
    text.indexOf('ministry') !== -1 ||
    text.indexOf('instagram') !== -1 ||
    text.indexOf('show_public_profile') !== -1 ||
    text.indexOf('show_in_ranking') !== -1 ||
    text.indexOf('42703') !== -1 ||
    text.indexOf('pgrst204') !== -1;
}

function renderProfile(userInfo) {
  const container = document.getElementById('profile-content');
  if (!container) return;
  if ((currentProfileUserInfo?.user?.id || null) !== (userInfo?.user?.id || null)) currentProfileTab = 'summary';
  currentProfileUserInfo = userInfo;


  if (!userInfo.isLoggedIn) {
    container.innerHTML = [
      '<div class="profile-shell">',
      '<div class="profile-section-card text-center">',
        '<div class="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">',
          '<i class="fas fa-user-circle text-5xl text-gray-400"></i>',
        '</div>',
        '<h3 class="text-xl font-bold text-gray-800">Visitante</h3>',
        '<p class="text-gray-500 mt-2">Faça login para acessar sua central pessoal.</p>',
        '<button onclick="openModal(&quot;login-modal&quot;)" class="mt-4 px-6 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition min-h-[44px]">Fazer Login</button>',
      '</div>',
      '</div>'
    ].join('');
    return;
  }

  const profile = userInfo.profile || {};
  const user = userInfo.user || {};
  const rawName = profile.public_name || profile.full_name || user.email || 'Usuario';
  const displayName = escapeHtml(rawName);
  const displayEmail = escapeHtml(user.email || '');
  const roleLabel = userInfo.isMaster ? 'Administrador' : '';
  const avatar = safeImageUrl(profile.avatar_url || profile.photo_url || profile.avatar || '');
  const initials = String(rawName || 'M').trim().charAt(0).toUpperCase();

  container.innerHTML = [
    '<div class="profile-shell">',
      '<header class="course-page-heading profile-page-heading"><button type="button" onclick="navigateTo(&quot;more&quot;)" class="learning-back" aria-label="Voltar para Mais"><i class="fas fa-arrow-left" aria-hidden="true"></i></button><h2>Meu perfil</h2></header>',
      '<section class="profile-cover">',
        '<div class="profile-cover-main">',
          '<div class="profile-avatar-xl">',
          escapeHtml(initials)+(avatar ? '<img src="' + escapeHtml(avatar) + '" alt="" class="w-full h-full object-cover" onerror="this.hidden=true">' : ''),
          '</div>',
          '<div class="profile-cover-info">',
            roleLabel?'<span class="profile-role-badge">' + escapeHtml(roleLabel) + '</span>':'',
            '<h3>' + displayName + '</h3>',
            profile.ministry ? '<p class="profile-ministry"><i class="fas fa-hands-praying"></i> Ministério informado: ' + escapeHtml(profile.ministry) + '</p>' : '<p class="profile-ministry">ADPEL Digital</p>',
            '<p id="profile-cover-level" class="profile-cover-level hidden"></p>',
            '<p class="profile-owner-email"><i class="fas fa-envelope"></i> ' + displayEmail + '</p>',
          '</div>',
        '</div>',
        '<div class="profile-cover-actions">',
          '<button onclick="openEditProfileModal()" class="profile-cover-btn primary"><i class="fas fa-pen"></i> Editar perfil</button>',
          '<button onclick="openPublicProfile(&quot;' + escapeHtml(user.id) + '&quot;)" class="profile-cover-btn ghost"><i class="fas fa-eye"></i> Ver como público</button>',
        '</div>',
      '</section>',
      '<nav class="profile-tabs" aria-label="Seções do perfil">',
        profileTabButton('summary', 'Dados', 'fa-id-card'),
        profileTabButton('journey', 'Caminhada', 'fa-seedling'),
        profileTabButton('offerings', 'Ofertas', 'fa-heart'),
        profileTabButton('certificates', 'Certificados', 'fa-certificate'),
        profileTabButton('privacy', 'Privacidade', 'fa-shield-halved'),
      '</nav>',
      '<section id="profile-tab-content"></section>',
    '</div>'
  ].join('');
  renderProfileTabContent(currentProfileTab || 'summary');
  window.ADPELJourney?.renderCurrentJourney();
}

function profileTabButton(tab, label, icon) {
  const active = currentProfileTab === tab;
  return '<button type="button" data-profile-tab="' + tab + '" aria-pressed="' + active + '" onclick="setProfileTab(&quot;' + tab + '&quot;)" class="profile-tab-btn ' + (active ? 'is-active' : '') + '"><i class="fas ' + icon + '"></i><span>' + escapeHtml(label) + '</span></button>';
}

function setProfileTab(tabName) {
  if (!['summary','journey','offerings','certificates','privacy'].includes(tabName)) return;
  const userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user || userInfo.user.id !== currentProfileUserInfo?.user?.id) { renderProfile(userInfo); return; }
  if (currentProfileTab === tabName) return;
  currentProfileTab = tabName;
  document.querySelectorAll('#profile-content [data-profile-tab]').forEach(button => {
    const active = button.dataset.profileTab === tabName;
    button.classList.toggle('is-active',active);
    button.setAttribute('aria-pressed',String(active));
  });
  renderProfileTabContent(tabName);
}

function renderProfileTabContent(tabName) {
  const previous = document.getElementById('profile-tab-content');
  const userInfo = currentProfileUserInfo || getCurrentUserInfo();
  if (!previous || !userInfo || !userInfo.isLoggedIn) return;
  // Detach the old panel so outstanding tab reads cannot overwrite a newer tab.
  const container = document.createElement('section');
  container.id = 'profile-tab-content';
  previous.replaceWith(container);
  const tab = tabName || currentProfileTab || 'summary';
  const shell=container.closest?.('.profile-shell');if(shell)shell.dataset.profileView=tab;
  if(typeof window!=='undefined')window.ADPELOfferingReportData=null;
  if (tab === 'journey') { renderProfileJourneyTab(container, userInfo); return; }
  if (tab === 'offerings') {
    container.innerHTML = '<div id="profile-offerings-content"></div>';
    renderProfileOfferings(userInfo);
    return;
  }
  if (tab === 'certificates') { renderProfileCertificatesTab(container, userInfo); return; }
  if (tab === 'privacy') { renderProfilePrivacyTab(container, userInfo); return; }
  renderProfileSummaryTab(container, userInfo);
}

function profileVisibility(profile){
  if(!profile)return {public:null,ranking:null,phone:null};
  const isPublic=profile.show_public_profile!==false;
  return {public:isPublic,ranking:isPublic&&profile.show_in_ranking!==false,phone:isPublic&&profile.show_phone===true};
}
function renderProfileSummaryTab(container, userInfo) {
  const profile = userInfo.profile || {};
  const instagram = normalizeInstagram(profile.instagram || '');
  const visibility=profileVisibility(userInfo.profile);
  const phoneState = profile.phone
    ? (visibility.phone === true ? 'Visível no perfil público' : 'Oculto no perfil público')
    : 'Telefone não informado';
  container.innerHTML = [
    '<div class="profile-section-grid">',
      '<article class="profile-section-card">',
        '<div class="profile-section-head"><div><h3>Sobre mim</h3></div><i class="fas fa-id-card"></i></div>',
        profile.bio ? '<p class="profile-bio-text">' + escapeHtml(profile.bio) + '</p>' : '<p class="profile-muted-box">Adicione uma bio curta para apresentar sua caminhada à igreja.</p>',
        '<div class="profile-info-list">',
          profile.favorite_verse ? profileInfoItem('Versículo favorito', profile.favorite_verse, 'fa-book-bible') : '',
          profile.ministry ? profileInfoItem('Ministério/função', profile.ministry, 'fa-hands-praying') : '',
          instagram ? profileInfoItem('Instagram', instagram, 'fa-instagram', true) : '',
          profile.phone ? profileInfoItem('Telefone privado', profile.phone + ' · ' + phoneState, 'fa-phone') : profileInfoItem('Telefone', phoneState, 'fa-phone'),
        '</div>',
      '</article>',
      '<article class="profile-section-card">',
        '<div class="profile-section-head"><div><h3>Como você aparece</h3></div><i class="fas fa-users"></i></div>',
        '<div class="profile-privacy-stack">',
          privacyStatusLine('Perfil público', visibility.public, 'Ativo', 'Inativo'),
          privacyStatusLine('Ranking', visibility.ranking, 'Aparece', 'Oculto'),
          privacyStatusLine('Telefone', visibility.phone, 'Público', 'Oculto'),
        '</div>',
        '<button onclick="openEditProfileModal()" class="profile-inline-action"><i class="fas fa-sliders"></i> Editar preferências</button>',
      '</article>',
    '</div>'
  ].join('');
}

function profileInfoItem(label, value, icon, brand) {
  return '<div class="profile-info-item"><i class="' + (brand ? 'fab' : 'fas') + ' ' + icon + '"></i><div><span>' + escapeHtml(label) + '</span><strong>' + escapeHtml(value) + '</strong></div></div>';
}

function privacyStatusLine(label, active, activeText, inactiveText) {
  return '<div class="profile-privacy-card"><span>' + escapeHtml(label) + '</span><strong class="' + (active ? 'is-on' : 'is-off') + '">' + escapeHtml(active===null?'Não confirmado':active ? activeText : inactiveText) + '</strong></div>';
}

function renderProfileJourneyTab(container, userInfo) {
  container.innerHTML='<div id="profile-journey-dashboard"><p class="journey-empty-note" role="status">Carregando sua caminhada...</p></div>';
  if(window.ADPELJourney){
    window.ADPELJourney.renderCurrentJourney?.();
    window.ADPELJourney.init();
  }
}

function profileStatCard(label, value, icon) {
  return '<div><i class="fas ' + icon + '"></i><strong>' + escapeHtml(value) + '</strong><span>' + escapeHtml(label) + '</span></div>';
}

async function renderProfileCertificatesTab(container, userInfo) {
  container.innerHTML = '<div class="profile-section-card"><p class="text-sm text-gray-500">Carregando certificados...</p></div>';
  const token=profileSessionToken();
  try {
    const certificates = typeof ADPEL !== 'undefined' && ADPEL.fetch && ADPEL.fetch.certificates
      ? await ADPEL.fetch.certificates()
      : [];
    if(!profileSessionCurrent(token)||!container.isConnected)return;
    if (!certificates || !certificates.length) {
      container.innerHTML = '<div class="profile-section-card text-center"><div class="profile-empty-icon"><i class="fas fa-certificate"></i></div><h3>Seus certificados aparecerão aqui.</h3><p class="text-sm text-gray-500 mt-2">Ao concluir cursos, seus certificados ficam reunidos nesta aba.</p></div>';
      return;
    }
    container.innerHTML = '<div class="profile-section-card"><div class="profile-section-head"><div><p class="app-eyebrow">Conquistas acadêmicas</p><h3>Certificados</h3></div><i class="fas fa-certificate"></i></div><div class="profile-certificate-list">' + certificates.map(profileCertificateItem).join('') + '</div></div>';
  } catch (error) {
    if(!profileSessionCurrent(token)||!container.isConnected)return;
    container.innerHTML = '<div class="profile-section-card text-center"><div class="profile-empty-icon"><i class="fas fa-certificate"></i></div><h3>Seus certificados aparecerão aqui.</h3><p class="text-sm text-gray-500 mt-2">Não foi possível carregar agora.</p></div>';
  }
}

function profileCertificateItem(cert) {
  const title = cert.title || 'Certificado';
  const date = formatDate(cert.completed_at || cert.issued_at || cert.created_at || '');
  return [
    '<div class="profile-certificate-item">',
      '<div><strong>' + escapeHtml(title) + '</strong><span>' + escapeHtml(date || 'Data não informada') + '</span></div>',
      '<a href="certificate-print.html?id=' + encodeURIComponent(cert.id) + '" target="_blank" rel="noopener"><i class="fas fa-print"></i> Visualizar</a>',
    '</div>'
  ].join('');
}

function renderProfilePrivacyTab(container, userInfo) {
  const visibility=profileVisibility(userInfo.profile);
  container.innerHTML = [
    '<div class="profile-section-card">',
      '<div class="profile-section-head"><div><h3>Preferências de privacidade</h3></div><i class="fas fa-shield-halved"></i></div>',
      '<div class="profile-privacy-stack">',
        privacyStatusLine('Perfil público', visibility.public, 'Ativo', 'Inativo'),
        privacyStatusLine('Aparecer no ranking', visibility.ranking, 'Ativo', 'Oculto'),
        privacyStatusLine('Telefone no perfil público', visibility.phone, 'Visível', 'Oculto'),
      '</div>',
      '<p class="profile-muted-box">Seu e-mail não aparece no perfil público. Desativar o perfil público também oculta sua participação no ranking e seu telefone.</p>',
      '<button onclick="openEditProfileModal()" class="profile-inline-action"><i class="fas fa-pen"></i> Editar preferências</button>',
    '</div>'
  ].join('');
}

function ensureProfileModal(id) {
  let modal = document.getElementById(id);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = id;
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');
    modal.setAttribute('aria-label',id==='edit-profile-modal'?'Editar perfil':'Perfil público');
    modal.className = 'hidden fixed inset-0 z-[80] items-start sm:items-center justify-center bg-black/60 backdrop-blur-sm overflow-y-auto p-4';
    document.body.appendChild(modal);
  }
  return modal;
}

function checkedAttr(value, fallback) {
  const resolved = value == null ? fallback : value;
  return resolved !== false ? 'checked' : '';
}

function profileField(id, label, value, type) {
  return '<div><label for="'+id+'" class="block text-sm font-bold text-gray-700 mb-1">' + escapeHtml(label) + '</label><input id="' + id + '" type="' + type + '" value="' + escapeHtml(value) + '" class="w-full px-3 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"></div>';
}

function profileTextarea(id, label, value, rows) {
  return '<label for="'+id+'" class="block text-sm font-bold text-gray-700 mb-1">' + escapeHtml(label) + '</label><textarea id="' + id + '" rows="' + rows + '" maxlength="320" class="w-full px-3 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-y">' + escapeHtml(value) + '</textarea><p class="text-xs text-gray-500 mt-1">Até 320 caracteres.</p>';
}

function profileCheckbox(id, label, checked) {
  return '<label class="flex items-start gap-3 rounded-xl bg-gray-50 border border-gray-100 p-3 text-sm text-gray-700"><input id="' + id + '" type="checkbox" ' + checked + ' class="mt-1 rounded text-blue-600 focus:ring-blue-500"><span>' + escapeHtml(label) + '</span></label>';
}

function openEditProfileModal() {
  const userInfo = getCurrentUserInfo();
  if (!userInfo || !userInfo.isLoggedIn || !userInfo.user) {
    showToast('Faça login para editar seu perfil.', 'warning');
    return;
  }
  if(!userInfo.profile||userInfo.profile.id!==userInfo.user.id){showToast('Não foi possível carregar seu perfil. Tente novamente.','warning');return;}
  const profile = userInfo.profile;
  if(profileEditBusy)return;
  clearProfileAvatar();
  selectedAvatarPreviewUrl = profile.avatar_url || '';
  profileModalFocus=document.activeElement;
  const currentAvatarUrl = safeImageUrl(profile.avatar_url || '');
  const modal = ensureProfileModal('edit-profile-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  modal.innerHTML = [
    '<div class="profile-edit-modal bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden my-4">',
      '<div class="profile-edit-header">',
        '<div class="flex items-start justify-between gap-4">',
          '<div><h3 class="text-2xl font-bold">Editar perfil</h3><p class="text-blue-100 text-sm mt-1">Atualize sua bio pública e preferências de privacidade.</p></div>',
          '<button type="button" aria-label="Fechar edição" onclick="closeEditProfileModal()" class="w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 min-h-[44px]"><i class="fas fa-times"></i></button>',
        '</div>',
      '</div>',
      '<form onsubmit="handleProfileSubmit(event)" class="profile-edit-form">',
        '<section class="profile-edit-block">',
          '<h4>Foto e nome</h4>',
          '<div class="grid grid-cols-1 md:grid-cols-2 gap-4">',
            profileField('profile-public-name', 'Nome público', profile.public_name || profile.full_name || '', 'text'),
          '</div>',
          '<div class="avatar-edit-layout">',
            '<div id="avatar-preview" class="profile-crop-preview" role="img" aria-label="Prévia circular da foto">',
              '<i class="fas fa-user" aria-hidden="true"></i>',
              currentAvatarUrl ? '<img src="' + escapeHtml(currentAvatarUrl) + '" alt="" onerror="this.hidden=true">' : '',
            '</div>',
            '<div class="avatar-upload-controls">',
              '<label for="profile-avatar-file" class="block text-sm font-bold mb-2">Foto do perfil</label>',
              '<input id="profile-avatar-file" type="file" accept="image/jpeg,image/jpg,image/png,image/webp" onchange="handleAvatarFileChange(event)" class="w-full px-3 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none">',
              '<p class="avatar-note">JPG, PNG ou WEBP até 2 MB. Para reenquadrar a foto atual, selecione o arquivo novamente.</p>',
              '<p id="avatar-crop-status" role="status" class="avatar-note"></p>',
            '</div>',
          '<div id="avatar-crop-controls" class="avatar-crop-controls hidden">',
            '<h5>Ajustar enquadramento</h5><p>Veja na prévia como sua foto ficará no perfil e no ranking.</p>',
            '<label for="avatar-crop-zoom">Zoom</label><input id="avatar-crop-zoom" type="range" min="1" max="3" step="0.05" value="1" oninput="updateAvatarCrop()">',
            '<label for="avatar-crop-x">Posição horizontal</label><input id="avatar-crop-x" type="range" min="0" max="100" step="1" value="50" oninput="updateAvatarCrop()">',
            '<label for="avatar-crop-y">Posição vertical</label><input id="avatar-crop-y" type="range" min="0" max="100" step="1" value="50" oninput="updateAvatarCrop()">',
            '<button type="button" class="avatar-reset-btn" onclick="resetAvatarCrop()">Centralizar foto</button>',
          '</div>',
          '</div>',
        '</section>',
        '<section class="profile-edit-block">',
          '<h4>Sobre mim</h4>',
          profileTextarea('profile-bio', 'Bio curta', profile.bio || '', 3),
          '<div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">',
            profileField('profile-favorite-verse', 'Versículo favorito', profile.favorite_verse || '', 'text'),
            profileField('profile-ministry', 'Ministério/função', profile.ministry || '', 'text'),
          '</div>',
        '</section>',
        '<section class="profile-edit-block">',
          '<h4>Contato</h4>',
          '<div class="grid grid-cols-1 md:grid-cols-2 gap-4">',
            profileField('profile-phone', 'Telefone', profile.phone || '', 'tel'),
            profileField('profile-instagram', 'Instagram', profile.instagram || '', 'text'),
          '</div>',
        '</section>',
        '<section class="profile-edit-block">',
          '<h4>Privacidade</h4>',
          '<div class="grid grid-cols-1 gap-3">',
            profileCheckbox('profile-show-phone', 'Mostrar telefone no perfil público', checkedAttr(profile.show_phone, false)),
            profileCheckbox('profile-show-public', 'Mostrar meu perfil público', checkedAttr(profile.show_public_profile, true)),
            profileCheckbox('profile-show-ranking', 'Aparecer no ranking', checkedAttr(profile.show_in_ranking, true)),
          '</div>',
        '</section>',
        '<div class="profile-edit-actions">',
          '<button type="button" onclick="closeEditProfileModal()" class="px-5 py-3 border border-gray-300 rounded-xl font-bold text-gray-700 hover:bg-gray-50 min-h-[44px]">Cancelar</button>',
          '<button type="submit" class="px-5 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 min-h-[44px]"><i class="fas fa-save mr-2"></i>Salvar perfil</button>',
        '</div>',
      '</form>',
    '</div>'
  ].join('');
  modal.querySelector('button')?.focus({preventScroll:true});
}

// A square crop shared by preview and saved image; normalized controls
// never sample outside the source, even for wide/portrait photographs.
function computeAvatarCrop(width,height,crop={}) {
  const w=Number(width),h=Number(height);
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1)throw new Error('Imagem inválida.');
  const clamp=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.max(min,Math.min(max,Number(n))):fallback;
  const zoom=clamp(crop.zoom,1,3,1),x=clamp(crop.x,0,100,50),y=clamp(crop.y,0,100,50);
  const size=Math.min(w,h)/zoom;
  return {x:(w-size)*x/100,y:(h-size)*y/100,size};
}
function drawAvatarCrop(canvas,image,crop){
  const area=computeAvatarCrop(image.naturalWidth||image.width,image.naturalHeight||image.height,crop);
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Não foi possível processar a foto.');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,area.x,area.y,area.size,area.size,0,0,canvas.width,canvas.height);
}
function renderOriginalAvatar(){
  const preview=document.getElementById('avatar-preview');
  const avatar=safeImageUrl(getCurrentUserInfo().profile?.avatar_url||'');
  if(preview)preview.innerHTML='<i class="fas fa-user" aria-hidden="true"></i>'+(avatar?'<img src="'+escapeHtml(avatar)+'" alt="" onerror="this.hidden=true">':'');
  document.getElementById('avatar-crop-controls')?.classList.add('hidden');
}
function avatarStatus(message){
  const status=document.getElementById('avatar-crop-status');
  if(status)status.textContent=message;
  const button=document.querySelector('#edit-profile-modal button[type=submit]');
  if(button&&!profileEditBusy)button.disabled=avatarLoading;
}
function resetAvatarCrop(){
  if(profileEditBusy||!selectedAvatarImage)return;
  for(const [id,value] of [['avatar-crop-zoom','1'],['avatar-crop-x','50'],['avatar-crop-y','50']]){
    const field=document.getElementById(id);if(field)field.value=value;
  }
  updateAvatarCrop();
}
function updateAvatarCrop(){
  if(profileEditBusy||!selectedAvatarImage)return;
  selectedAvatarCrop={zoom:Number(document.getElementById('avatar-crop-zoom')?.value||1),x:Number(document.getElementById('avatar-crop-x')?.value??50),y:Number(document.getElementById('avatar-crop-y')?.value??50)};
  const canvas=document.getElementById('avatar-crop-preview');
  if(canvas)drawAvatarCrop(canvas,selectedAvatarImage,selectedAvatarCrop);
}
function handleAvatarFileChange(event) {
  if(profileEditBusy)return;
  const input=event.target,file=input?.files?.[0];
  clearProfileAvatar();renderOriginalAvatar();avatarStatus('');
  if(!file)return;
  if(!['image/jpeg','image/jpg','image/png','image/webp'].includes(file.type)||!/\.(jpg|jpeg|png|webp)$/i.test(file.name||'')){
    input.value='';avatarStatus('Envie apenas imagens JPG, PNG ou WEBP.');return;
  }
  if(file.size>2*1024*1024){input.value='';avatarStatus('A imagem deve ter no máximo 2 MB.');return;}
  const token=profileSessionToken(),generation=avatarSelectionGeneration;
  avatarLoading=true;avatarStatus('Preparando sua foto…');
  const url=URL.createObjectURL(file);selectedAvatarPreviewUrl=url;
  const image=new Image();
  const stillCurrent=()=>generation===avatarSelectionGeneration&&profileSessionCurrent(token);
  const failure=()=>{
    if(!stillCurrent())return;
    clearProfileAvatar();input.value='';renderOriginalAvatar();avatarStatus('Não foi possível ler esta imagem. Selecione outra foto.');
  };
  image.onload=()=>{
    if(!stillCurrent())return;
    try{
      if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40_000_000)throw new Error('Imagem inválida');
      selectedAvatarFile=file;selectedAvatarImage=image;avatarLoading=false;
      const preview=document.getElementById('avatar-preview');
      if(!preview)throw new Error('Prévia indisponível');
      preview.innerHTML='<canvas id="avatar-crop-preview" width="256" height="256" role="img" aria-label="Foto ajustada"></canvas>';
      document.getElementById('avatar-crop-controls')?.classList.remove('hidden');
      resetAvatarCrop();avatarStatus('Ajuste a foto e salve o perfil.');
      preview.scrollIntoView?.({block:'nearest'});
    }catch(error){failure();}
  };
  image.onerror=failure;image.src=url;
}
function resizeAvatarImage(file,crop={zoom:1,x:50,y:50}) {
  return new Promise((resolve,reject)=>{
    const encode=image=>{
      try{
        const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
        drawAvatarCrop(canvas,image,crop);
        canvas.toBlob(blob=>{
          if(!blob||blob.type!=='image/webp'){reject(new Error('Não foi possível processar a imagem em WEBP.'));return;}
          resolve({blob,extension:'webp',contentType:'image/webp'});
        },'image/webp',0.85);
      }catch(error){reject(error);}
    };
    if(file===selectedAvatarFile&&selectedAvatarImage){encode(selectedAvatarImage);return;}
    const image=new Image(),url=URL.createObjectURL(file);
    image.onload=()=>{URL.revokeObjectURL(url);encode(image);};
    image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Não foi possível ler a imagem selecionada.'));};
    image.src=url;
  });
}

async function uploadProfileAvatar(file, userId, token) {
  if (!window.supabaseClient || !window.supabaseClient.storage) {
    throw new Error('Supabase Storage indisponível.');
  }
  const crop = file===selectedAvatarFile?{...selectedAvatarCrop}:{zoom:1,x:50,y:50};
  const resized = await resizeAvatarImage(file,crop);
  if(token&&!profileSessionCurrent(token))throw new Error("Sessão alterada");
  if (resized.blob.size > 2 * 1024 * 1024) {
    throw new Error('A imagem processada ficou acima de 2MB.');
  }
  const path = userId + '/avatar.webp';
  const result = await window.supabaseClient.storage
    .from('avatars')
    .upload(path, resized.blob, {
      cacheControl: '3600',
      upsert: true,
      contentType: resized.contentType
    });

  if (result.error) {
    throw result.error;
  }

  return getAvatarPublicUrl(path) + '?v=' + Date.now();
}

function getAvatarPublicUrl(path) {
  const result = window.supabaseClient.storage
    .from('avatars')
    .getPublicUrl(path);
  return result && result.data ? result.data.publicUrl : '';
}

function isAvatarUploadError(error) {
  const text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  return text.indexOf('bucket') !== -1 ||
    text.indexOf('storage') !== -1 ||
    text.indexOf('avatars') !== -1 ||
    text.indexOf('not found') !== -1 ||
    text.indexOf('row-level security') !== -1 ||
    text.indexOf('permission') !== -1 ||
    text.indexOf('unauthorized') !== -1;
}

function closeEditProfileModal(force=false) {
  if(profileEditBusy&&!force)return;
  const modal=document.getElementById('edit-profile-modal');
  if(modal){modal.classList.add('hidden');modal.classList.remove('flex');modal.replaceChildren();}
  clearProfileAvatar();
  if(!force&&profileModalFocus?.isConnected)profileModalFocus.focus({preventScroll:true});
  profileModalFocus=null;
}

async function handleProfileSubmit(event) {
  event.preventDefault();
  const userInfo = getCurrentUserInfo();
  if (!userInfo || !userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) return;

  if(profileEditBusy||avatarLoading)return;
  const token=profileSessionToken();
  const form=event.currentTarget||event.target;
  const updates = {
    public_name: document.getElementById('profile-public-name').value.trim() || null,
    bio: document.getElementById('profile-bio').value.trim().slice(0, 320) || null,
    avatar_url: (userInfo.profile && userInfo.profile.avatar_url) || null,
    favorite_verse: document.getElementById('profile-favorite-verse').value.trim() || null,
    ministry: document.getElementById('profile-ministry').value.trim() || null,
    phone: document.getElementById('profile-phone').value.trim() || null,
    instagram: document.getElementById('profile-instagram').value.trim() || null,
    show_phone: document.getElementById('profile-show-phone').checked,
    show_public_profile: document.getElementById('profile-show-public').checked,
    show_in_ranking: document.getElementById('profile-show-ranking').checked,
    updated_at: new Date().toISOString()
  };

  profileEditBusy=token;
  form?.querySelectorAll('input,textarea,button').forEach(el=>el.disabled=true);
  try {
    if (selectedAvatarFile) {
      showToast('Enviando foto do perfil...', 'info');
      updates.avatar_url = await uploadProfileAvatar(selectedAvatarFile, userInfo.user.id,token);
      if(!profileSessionCurrent(token))return;
      if (!updates.avatar_url) throw new Error('Não foi possível obter a URL pública do avatar.');
    }

    const result = await window.supabaseClient
      .from('profiles')
      .update(updates)
      .eq('id', userInfo.user.id)
      .select('*')
      .single();
    if(!profileSessionCurrent(token))return;
    if(result.error||result.data?.id!==token.id)throw result.error||new Error('Atualização não confirmada');

    try {
      if (window.supabaseClient.auth && typeof window.supabaseClient.auth.updateUser === 'function') {
        await window.supabaseClient.auth.updateUser({ data: { full_name: updates.public_name || (userInfo.profile && userInfo.profile.full_name) || '' } });
      }
    } catch (metadataError) {
      console.warn('Não foi possível atualizar metadata do usuário:', metadataError);
    }

    if(!profileSessionCurrent(token))return;
    userInfo.profile = Object.assign({}, userInfo.profile || {}, result.data || updates);
    if (typeof currentProfile !== 'undefined') currentProfile = userInfo.profile;
    if(typeof _profileCache!=='undefined'){_profileCache=userInfo.profile;_profileCacheTime=Date.now();}
    window.ADPELRanking?.sessionChanged();
    if(typeof updateBannerWelcome==='function')updateBannerWelcome();
    closeEditProfileModal(true);
    renderProfile(userInfo);
    document.querySelector('#profile-content .profile-cover-btn.primary')?.focus({preventScroll:true});
    showToast('Perfil atualizado com sucesso!', 'success');
  } catch (error) {
    if(!profileSessionCurrent(token))return;
    console.error('Erro ao salvar perfil:', error);
    if (isProfileSchemaError(error)) {
      showToast('Execute o SQL de perfil público no Supabase antes de salvar estes campos.', 'warning');
    } else if (isAvatarUploadError(error)) {
      showToast('Não foi possível enviar a foto. Crie o bucket público "avatars" no Supabase Storage e confira as permissões.', 'warning');
    } else {
      showToast('Erro ao salvar perfil. Tente novamente.', 'error');
    }
  } finally {if(profileEditBusy===token){profileEditBusy=null;form?.querySelectorAll('input,textarea,button').forEach(el=>el.disabled=false);}}
}

function publicProfileLevelInfo(xp) {
  const levels = window.ADPELJourney && window.ADPELJourney.LEVELS ? window.ADPELJourney.LEVELS : [
    { level: 1, title: 'Discípulo', minXp: 0 }
  ];
  const safeXp = Number(xp) || 0;
  let current = levels[0];
  for (let i = 0; i < levels.length; i++) {
    if (safeXp >= levels[i].minXp) current = levels[i];
  }
  return current;
}

function publicProfileMedals(progress) {
  const medals = window.ADPELJourney && window.ADPELJourney.MEDALS ? window.ADPELJourney.MEDALS : [];
  return medals.filter(function(medal) {
    try { return medal.earned(progress || {}); } catch (e) { return false; }
  }).slice(0, 4);
}

function openPublicProfile(userId) {
  if(profileEditBusy)return;
  profileModalFocus=document.activeElement;
  const modal = ensureProfileModal('public-profile-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  modal.innerHTML = '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 my-4 text-center"><button type="button" onclick="closePublicProfile()" aria-label="Fechar perfil" class="learning-back"><i class="fas fa-xmark"></i></button><p class="text-gray-500" role="status">Carregando perfil...</p></div>';
  modal.querySelector('button')?.focus({preventScroll:true});
  loadPublicProfile(userId);
}

function closePublicProfile(force=false) {
  ++publicProfileRequest;
  const modal=document.getElementById('public-profile-modal');
  if(modal){modal.classList.add('hidden');modal.classList.remove('flex');modal.replaceChildren();}
  if(!force&&profileModalFocus?.isConnected)profileModalFocus.focus({preventScroll:true});
  profileModalFocus=null;
}

async function loadPublicProfile(userId) {
  const modal = ensureProfileModal('public-profile-modal');
  const token=profileSessionToken(),request=++publicProfileRequest;
  const isCurrent=()=>request===publicProfileRequest&&profileSessionCurrent(token)&&!modal.classList.contains('hidden');
  if (!userId || !window.supabaseClient) {
    modal.innerHTML = publicProfileMessage('Perfil indisponível', 'Não foi possível identificar este membro.');
    return;
  }

  try {
    const profileResult = await window.supabaseClient
      .from('public_profiles')
      .select('id, full_name, public_name, bio, avatar_url, favorite_verse, ministry, phone, instagram, show_phone, show_public_profile')
      .eq('id', userId)
      .single();
    if(!isCurrent())return;
    if(profileResult.error||profileResult.data?.id!==userId)throw profileResult.error||new Error('Perfil não encontrado');

    const progressResult = await window.supabaseClient
      .from('public_spiritual_ranking')
      .select('user_id, user_name, avatar_url, xp, total_points, streak_days')
      .eq('user_id', userId)
      .maybeSingle();

    if(!isCurrent())return;
    renderPublicProfile(profileResult.data || {}, progressResult.error ? null : progressResult.data);
    modal.querySelector('button')?.focus({preventScroll:true});
  } catch (error) {
    if(!isCurrent())return;
    console.error('Erro ao carregar perfil público:', error);
    modal.innerHTML = publicProfileMessage('Perfil não encontrado', 'Não foi possível carregar os dados deste membro.');
    modal.querySelector('button')?.focus({preventScroll:true});
  }
}

function publicProfileMessage(title, message) {
  return [
    '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden my-4">',
      '<div class="p-6 text-right"><button type="button" aria-label="Fechar perfil" onclick="closePublicProfile()" class="w-11 h-11 rounded-xl bg-gray-100 text-gray-700 min-h-[44px]"><i class="fas fa-times"></i></button></div>',
      '<div class="px-6 pb-8 text-center">',
        '<div class="w-16 h-16 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-4"><i class="fas fa-lock text-2xl"></i></div>',
        '<h3 class="text-xl font-bold text-gray-900">' + escapeHtml(title) + '</h3>',
        '<p class="text-gray-500 mt-2">' + escapeHtml(message) + '</p>',
      '</div>',
    '</div>'
  ].join('');
}

function renderPublicProfile(profile, progress) {
  const modal = ensureProfileModal('public-profile-modal');
  if (profile.show_public_profile === false) {
    modal.innerHTML = publicProfileMessage('Perfil privado', 'Este membro optou por manter o perfil privado.');
    return;
  }

  const safeProgress = progress || {};
  const name = profile.public_name || profile.full_name || safeProgress.user_name || 'Membro';
  const avatar = safeImageUrl(profile.avatar_url || profile.photo_url || safeProgress.avatar_url || safeProgress.avatar || '');
  const level = publicProfileLevelInfo(safeProgress.xp);
  const hasPublicProgress = Boolean(progress);
  const initials = String(name).trim().charAt(0).toUpperCase();
  const instagram = normalizeInstagram(profile.instagram || '');

  modal.innerHTML = [
    '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden my-4 max-h-[92vh] overflow-y-auto">',
      '<div class="bg-gradient-to-r from-blue-800 via-blue-700 to-emerald-600 p-6 text-white relative">',
        '<button type="button" aria-label="Fechar perfil" onclick="closePublicProfile()" class="absolute top-4 right-4 w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 min-h-[44px]"><i class="fas fa-times"></i></button>',
        '<div class="flex flex-col items-center text-center pt-4">',
          '<div class="public-profile-avatar">',
            escapeHtml(initials)+(avatar ? '<img src="' + escapeHtml(avatar) + '" alt="" onerror="this.hidden=true">' : ''),
          '</div>',
          '<h3 class="text-2xl font-bold mt-4">' + escapeHtml(name) + '</h3>',
          hasPublicProgress ? '<div class="public-profile-level">'+(window.ADPELJourney?.levelBadge?.(level.level)||('Nível '+level.level+' · '+escapeHtml(level.title)))+'</div><p class="public-profile-level-note">Título da jornada no app</p>' : '',
        '</div>',
      '</div>',
      '<div class="p-6 space-y-4">',
        hasPublicProgress ? '<div class="grid grid-cols-3 gap-3 text-center">' +
          publicStat('XP', safeProgress.xp || 0) +
          publicStat('Pontos', safeProgress.total_points || 0) +
          publicStat('Sequência', (safeProgress.streak_days || 0) + 'd') +
        '</div>' : '',
        profile.bio ? '<div class="bg-gray-50 rounded-xl p-4"><p class="text-sm text-gray-700 leading-relaxed">' + escapeHtml(profile.bio) + '</p></div>' : '',
        profile.favorite_verse ? '<div class="bg-blue-50 border border-blue-100 rounded-xl p-4"><p class="text-xs font-bold text-blue-700 uppercase mb-1">Versiculo favorito</p><p class="font-semibold text-gray-800">' + escapeHtml(profile.favorite_verse) + '</p></div>' : '',
        '<div class="flex flex-wrap gap-2">',
          profile.ministry ? '<span class="px-3 py-1 rounded-full bg-green-50 text-green-700 text-sm font-bold"><i class="fas fa-hands-praying mr-1"></i>' + 'Ministério informado: ' + escapeHtml(profile.ministry) + '</span>' : '',
          instagram ? '<span class="px-3 py-1 rounded-full bg-pink-50 text-pink-700 text-sm font-bold"><i class="fab fa-instagram mr-1"></i>' + escapeHtml(instagram) + '</span>' : '',
          profile.show_phone === true && profile.phone ? '<span class="px-3 py-1 rounded-full bg-gray-50 text-gray-700 text-sm font-bold"><i class="fas fa-phone mr-1"></i>' + escapeHtml(profile.phone) + '</span>' : '',
        '</div>',
      '</div>',
    '</div>'
  ].join('');
}

function publicStat(label, value) {
  return '<div class="bg-gray-50 rounded-xl p-3"><p class="text-xl font-bold text-gray-900">' + escapeHtml(value) + '</p><p class="text-xs text-gray-500">' + escapeHtml(label) + '</p></div>';
}

async function renderProfileOfferings(userInfo) {
  const container = document.getElementById('profile-offerings-content');
  if (!container) return;
  if (!userInfo || !userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) {
    container.innerHTML = '';
    return;
  }

  const token=profileSessionToken();
  container.innerHTML = '<div class="profile-section-card"><p class="text-sm text-gray-500">Carregando contribuições...</p></div>';
  try {
    let result = await window.supabaseClient
      .from('fundraising_contributions')
      .select('*, fundraising_goals(name)')
      .eq('user_id', userInfo.user.id)
      .eq('status', 'confirmed')
      .order('created_at', { ascending: false })
      .limit(100);
    if(!profileSessionCurrent(token)||!container.isConnected)return;
    if (result.error && isOfferingSchemaError(result.error)) {
      result = await window.supabaseClient
        .from('fundraising_contributions')
        .select('*, fundraising_goals(name)')
        .eq('user_id', userInfo.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
    }
    if(!profileSessionCurrent(token)||!container.isConnected)return;
    if (result.error) throw result.error;

    const offerings = result.data || [];
    const now = new Date();
    const startWeek = new Date(now);
    startWeek.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    startWeek.setHours(0, 0, 0, 0);
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startYear = new Date(now.getFullYear(), 0, 1);
    const sumSince = (date) => offerings.reduce((total, item) => {
      const created = new Date(item.paid_at || item.created_at || 0);
      return created >= date ? total + Number(item.amount || 0) : total;
    }, 0);
    const total = offerings.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const goalNames = Array.from(new Set(offerings
      .filter(item => item.goal_id)
      .map(item => item.fundraising_goals && item.fundraising_goals.name ? item.fundraising_goals.name : 'Cofre')));
    const latest = offerings.slice(0, 5);

    container.innerHTML = [
      '<div class="profile-section-card profile-offering-card">',
        '<div class="profile-offering-head">',
          '<div>',
            '<p class="app-eyebrow">Contribuições</p>',
            '<h3><i class="fas fa-heart"></i> Minhas ofertas</h3>',
            '<p>Até 100 registros mais recentes. A confirmação bancária deve ser conferida separadamente.</p>',
          '</div>',
          '<button onclick="openOfferingReportModal()" class="profile-inline-action"><i class="fas fa-file-lines"></i> Relatório</button>',
        '</div>',
        '<div class="profile-offering-metrics">',
          offeringMetricCard('Esta semana', sumSince(startWeek), 'fa-heart'),
          offeringMetricCard('Este mês', sumSince(startMonth), 'fa-calendar-days'),
          offeringMetricCard('Este ano', sumSince(startYear), 'fa-seedling'),
          offeringMetricCard('Total exibido', total, 'fa-hands-praying'),
        '</div>',
        '<div class="profile-stat-grid mt-4">',
          profileStatCard('Ofertas', offerings.length, 'fa-receipt'),
          profileStatCard('Cofres ajudados', goalNames.length, 'fa-vault'),
          profileStatCard('Total exibido', 'R$ ' + formatBRL(total), 'fa-hand-holding-heart'),
        '</div>',
        '<div class="profile-offering-list">',
          '<h4>Últimas ofertas</h4>',
          latest.length ? latest.map(offeringHistoryItem).join('') : '<p class="profile-muted-box">Nenhuma oferta registrada ainda.</p>',
        '</div>',
        '<div class="profile-offering-list">',
          '<h4>Cofres ajudados</h4>',
          goalNames.length ? '<div class="profile-chip-row">' + goalNames.map(name => '<span>' + escapeHtml(name) + '</span>').join('') + '</div>' : '<p class="profile-muted-box">Nenhum cofre ajudado ainda.</p>',
        '</div>',
      '</div>'
    ].join('');

    window.ADPELOfferingReportData = { userInfo: userInfo, offerings: offerings, total: total, goalNames: goalNames };
  } catch (error) {
    if(!profileSessionCurrent(token)||!container.isConnected)return;
    console.error('Erro ao carregar ofertas do perfil:', error);
    container.innerHTML = '<div class="profile-section-card"><p class="profile-muted-box">Não foi possível carregar suas ofertas agora.</p></div>';
  }
}

function offeringMetricCard(label, value, icon) {
  return '<div class="profile-offering-metric"><div><i class="fas ' + icon + '"></i>' + escapeHtml(label) + '</div><strong>R$ ' + formatBRL(value) + '</strong></div>';
}

function offeringHistoryItem(item) {
  const goal = item.fundraising_goals && item.fundraising_goals.name ? item.fundraising_goals.name : 'Oferta Livre';
  const date = formatDate(item.paid_at || item.created_at || '');
  return '<div class="profile-offering-row"><div><strong>' + escapeHtml(goal) + '</strong><span>' + escapeHtml(date) + '</span></div><p>R$ ' + formatBRL(item.amount) + '</p></div>';
}

function openOfferingReportModal() {
  const data = window.ADPELOfferingReportData;
  if (!data||data.userInfo?.user?.id!==getCurrentUserInfo().user?.id||currentProfileTab!=='offerings') return;
  const name = escapeHtml((data.userInfo.profile && (data.userInfo.profile.public_name || data.userInfo.profile.full_name)) || (data.userInfo.user && data.userInfo.user.email) || 'Membro');
  const modalId = 'offering-report-modal';
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = modalId;
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4';
    document.body.appendChild(modal);
  }
  modal.innerHTML = [
    '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">',
      '<div class="bg-gradient-to-r from-green-700 to-emerald-500 p-6 text-white">',
        '<h3 class="text-2xl font-bold flex items-center gap-2"><i class="fas fa-file-lines"></i> Relatório de ofertas</h3>',
        '<p class="text-green-100 text-sm mt-1">Resumo de até 100 registros disponíveis, não um comprovante bancário.</p>',
      '</div>',
      '<div class="p-6 space-y-4" id="offering-report-print-area">',
        '<div><p class="text-xs text-gray-500">Nome</p><p class="font-bold text-gray-900">' + name + '</p></div>',
        '<div><p class="text-xs text-gray-500">Periodo</p><p class="font-bold text-gray-900">Historico disponivel</p></div>',
        '<div class="grid grid-cols-2 gap-3">',
          '<div class="bg-gray-50 rounded-xl p-4"><p class="text-xs text-gray-500">Total ofertado</p><p class="text-xl font-bold text-green-700">R$ ' + formatBRL(data.total) + '</p></div>',
          '<div class="bg-gray-50 rounded-xl p-4"><p class="text-xs text-gray-500">Quantidade</p><p class="text-xl font-bold text-gray-900">' + data.offerings.length + '</p></div>',
        '</div>',
        '<div><p class="text-xs text-gray-500">Cofres ajudados</p><p class="font-bold text-gray-900">' + (data.goalNames.length ? escapeHtml(data.goalNames.join(', ')) : 'Nenhum cofre destinado') + '</p></div>',
        '<p class="text-sm text-gray-600 bg-green-50 border border-green-100 rounded-xl p-4">Suas contribuições ajudam a manter a obra, fortalecer famílias e expandir o Reino de Deus.</p>',
      '</div>',
      '<div class="px-6 pb-6 grid grid-cols-1 sm:grid-cols-2 gap-3">',
        '<button onclick="printOfferingReport()" class="py-3 bg-green-600 text-white rounded-xl font-bold hover:bg-green-700 transition min-h-[44px]"><i class="fas fa-print mr-2"></i>Imprimir / Salvar PDF</button>',
        '<button onclick="closeOfferingReportModal()" class="py-3 border border-gray-300 text-gray-700 rounded-xl font-bold hover:bg-gray-50 transition min-h-[44px]">Fechar</button>',
      '</div>',
    '</div>'
  ].join('');
  restorePageScroll();
}

function closeOfferingReportModal() {
  const modal = document.getElementById('offering-report-modal');
  if (modal) {modal.remove();restorePageScroll();}
}

function printOfferingReport() {
  window.print();
}

Object.assign(window, {
  openProfileJourney,
  openProfilePrivacy,
  openProfileOfferings,
  resetProfileSession,
  loadProfileData,
  renderProfile,
  setProfileTab,
  renderProfileTabContent,
  renderProfileOfferings,
  offeringMetricCard,
  offeringHistoryItem,
  openOfferingReportModal,
  closeOfferingReportModal,
  printOfferingReport,
  openEditProfileModal,
  closeEditProfileModal,
  handleAvatarFileChange,
  computeAvatarCrop,
  updateAvatarCrop,
  resetAvatarCrop,
  resizeAvatarImage,
  uploadProfileAvatar,
  getAvatarPublicUrl,
  handleProfileSubmit,
  openPublicProfile,
  closePublicProfile,
  loadPublicProfile,
  renderPublicProfile
});

document.addEventListener('keydown',event=>{
  const modal=['edit-profile-modal','public-profile-modal'].map(id=>document.getElementById(id)).find(el=>el&&!el.classList.contains('hidden'));
  if(!modal)return;
  if(event.key==='Escape'){event.preventDefault();if(modal.id==='edit-profile-modal')closeEditProfileModal();else closePublicProfile();}
  if(event.key==='Tab'){
    const items=[...modal.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),a[href],select:not([disabled])')].filter(el=>el.getClientRects().length);
    const first=items[0],last=items[items.length-1];
    if(!first){event.preventDefault();return;}
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
});
