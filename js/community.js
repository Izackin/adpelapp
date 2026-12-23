var communityPostsCache = [];
var communityCommentsCache = {};
var communityFilter = 'all';
var openCommunityMenuId = null;
var selectedCommunityImageFile = null;
var selectedCommunityImagePreviewUrl = '';
var communityOwner = null;
var communityGeneration = 0;
var communityLoadId = 0;
var communityLoading = false;
var communityBusy = null;
var communityOpenComments = new Set();
var communityImageState = null;
var communityCategories = Object.freeze({
  comunhao:{label:'Comunhão',icon:'people-group'},
  testemunho:{label:'Testemunho',icon:'star'},
  oracao:{label:'Oração',icon:'hands-praying'},
  gratidao:{label:'Gratidão',icon:'heart'},
  reflexao:{label:'Reflexão',icon:'book-open'}
});
function communityCategory(key) {
  return Object.prototype.hasOwnProperty.call(communityCategories,key)?communityCategories[key]:null;
}
function communitySession() {
  var info=getCurrentUserInfo();
  return info.isLoggedIn&&info.user?info.user.id:null;
}
function communityToken() { return {owner:communityOwner,generation:communityGeneration}; }
function communityCurrent(token) {
  return !!token&&!!token.owner&&token.owner===communityOwner&&token.owner===communitySession()&&token.generation===communityGeneration;
}
function updateCommunityControls() {
  document.querySelectorAll('[data-community-filter],#community-refresh').forEach(button=>{
    if(button.dataset.communityFilter)button.setAttribute('aria-pressed',String(button.dataset.communityFilter===communityFilter));
    button.disabled=!!communityBusy;
  });
  document.querySelectorAll('#community-composer button,#community-composer textarea,#community-composer select,#community-composer input').forEach(el=>el.disabled=!!communityBusy);
}
function beginCommunityMutation() {
  var token=communityToken();
  if(!communityCurrent(token))return null;
  if(communityBusy||communityLoading){showToast('Aguarde a operação atual concluir.','info');return null;}
  communityBusy=token;updateCommunityControls();return token;
}
function finishCommunityMutation(token) {
  if(communityBusy===token){communityBusy=null;updateCommunityControls();}
}
function resetCommunitySession() {
  ++communityGeneration;++communityLoadId;
  communityLoading=false;communityBusy=null;communityOwner=null;communityFilter='all';communityPostsCache=[];communityCommentsCache={};communityOpenComments.clear();openCommunityMenuId=null;
  removeCommunityImage();closeCommunityImageViewer({restoreFocus:false});
  var root=document.getElementById('community-content');if(root)root.replaceChildren();
}
function communityStatsText(reactions,comments) {
  return reactions+' '+(reactions===1?'amém':'améns')+' • '+comments+' '+(comments===1?'comentário':'comentários');
}
function communityDataButton(action,id,classes,body,extra='') {
  return '<button type="button" data-community-id="'+escapeHtml(id)+'" onclick="'+action+'(this.dataset.communityId)" class="'+classes+'" '+extra+'>'+body+'</button>';
}

function isCommunitySchemaError(error) {
  var text = String(error && (error.message || error.details || error.hint || error.code) || '').toLowerCase();
  var tableError = text.indexOf('42p01') !== -1 || text.indexOf('does not exist') !== -1 || text.indexOf('could not find the table') !== -1;
  var communityTable = text.indexOf('community_posts') !== -1 || text.indexOf('community_comments') !== -1 || text.indexOf('community_reactions') !== -1;
  return tableError && communityTable;
}

function groupByPostId(items) {
  var map = {};
  (items || []).forEach(function(item) {
    if (!item || !item.post_id) return;
    if (!map[item.post_id]) map[item.post_id] = [];
    map[item.post_id].push(item);
  });
  return map;
}

function uniqueValues(values) {
  var seen = {};
  return (values || []).filter(function(value) {
    if (!value || seen[value]) return false;
    seen[value] = true;
    return true;
  });
}

function getCommunityProfileDisplay(profile, fallback) {
  var safeProfile = profile || {};
  return safeProfile.public_name || safeProfile.full_name || fallback || 'Membro';
}

function getCommunityInitials(name) {
  var parts = String(name || 'Membro').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'M';
  return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
}


function renderCommunityAvatar(profile, sizeClass, fallback) {
  var name=getCommunityProfileDisplay(profile,fallback);
  var avatar=profile&&safeImageUrl(profile.avatar_url||profile.photo_url);
  return '<span class="community-avatar '+(sizeClass||'')+'"><span aria-hidden="true">'+escapeHtml(getCommunityInitials(name))+'</span>'+
    (avatar?'<img src="'+escapeHtml(avatar)+'" alt="" loading="lazy" onerror="this.hidden=true">':'')+'</span>';
}

function formatCommunityDate(value) {
  if (!value) return '';
  var date = new Date(value);
  if (isNaN(date.getTime())) return '';
  var now = new Date();
  var diffMs = now.getTime() - date.getTime();
  var minute = 60 * 1000;
  var hour = 60 * minute;
  var day = 24 * hour;
  if (diffMs < minute) return 'agora';
  if (diffMs < hour) return 'há ' + Math.max(1, Math.floor(diffMs / minute)) + ' min';
  if (diffMs < day) return 'há ' + Math.floor(diffMs / hour) + ' h';

  var yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  var sameYesterday = date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  var time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameYesterday) return 'ontem às ' + time;

  var months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return date.getDate() + ' de ' + months[date.getMonth()] + ' às ' + time;
}

async function loadCommunityProfiles(userIds, isCurrent = () => true) {
  var profilesById = {};
  var ids = uniqueValues(userIds);
  if (!ids.length) return profilesById;

  try {
    var result = await window.supabaseClient
      .from('public_profiles')
      .select('id, full_name, public_name, avatar_url, bio, ministry, show_public_profile')
      .in('id', ids);
    if (result.error) throw result.error;
    (result.data || []).forEach(function(profile) {
      profilesById[profile.id] = profile;
    });
  } catch (error) {
    console.warn('Comunidade carregada, mas houve erro ao buscar perfis:', error);
    if (isCurrent() && typeof showToast === 'function') {
      showToast('Comunidade carregada, mas houve erro ao buscar perfis. Tente novamente.', 'warning');
    }
  }

  return profilesById;
}


function renderCommunityShell() {
  var root=document.getElementById('community-content');
  if(!root)return;
  var profile=getCurrentUserInfo().profile||{};
  var filters=[['all',{label:'Todas',icon:'layer-group'}],...Object.entries(communityCategories)];
  root.innerHTML=[
    '<div class="community-shell">',
      '<header class="course-page-heading community-feed-header"><button type="button" onclick="navigateTo(\'community-hub\')" class="learning-back" aria-label="Voltar para Comunidade"><i class="fas fa-arrow-left" aria-hidden="true"></i></button><h2>Mural da igreja</h2><button id="community-refresh" type="button" onclick="loadCommunityData()" class="learning-back" aria-label="Atualizar mural"><i class="fas fa-rotate-right" aria-hidden="true"></i></button></header>',
      '<section class="community-composer-card">',
        '<button id="community-composer-trigger" type="button" onclick="openCommunityComposer()" class="community-composer-trigger" aria-expanded="false" aria-controls="community-composer">',
          renderCommunityAvatar(profile,'community-avatar-lg','Membro'),
          '<span class="community-composer-placeholder"><strong>Compartilhe algo</strong><small>Uma palavra, testemunho ou oração</small></span>',
          '<span class="community-composer-plus"><i class="fas fa-pen" aria-hidden="true"></i></span>',
        '</button>',
        '<div id="community-composer" class="hidden community-composer"></div>',
      '</section>',
      '<section class="community-feed" aria-label="Publicações">',
        '<div class="community-feed-heading"><h3>Publicações</h3><span id="community-feed-count" role="status"></span></div>',
        '<div class="community-filters" role="group" aria-label="Filtrar publicações">'+filters.map(([id,c])=>'<button type="button" data-community-filter="'+id+'" aria-pressed="'+(id===communityFilter)+'" onclick="setCommunityFilter(this.dataset.communityFilter)"><i class="fas fa-'+c.icon+'" aria-hidden="true"></i> '+c.label+'</button>').join('')+'</div>',
        '<div id="community-posts-list" class="community-posts-list"></div>',
      '</section>',
    '</div>'
  ].join('');
}
function renderCommunityComposerForm() {
  return [
    '<form class="community-composer-expanded" onsubmit="event.preventDefault();createCommunityPost()">',
      '<label for="community-post-category" class="community-form-label">Tipo de publicação</label>',
      '<select id="community-post-category" class="community-category-select">'+Object.entries(communityCategories).map(([id,c])=>'<option value="'+id+'" '+(id===(communityFilter==="all"?"comunhao":communityFilter)?'selected':'')+'>'+c.label+'</option>').join('')+'</select>',
      '<label for="community-post-content" class="sr-only">Sua mensagem</label>',
      '<textarea id="community-post-content" maxlength="800" rows="4" oninput="updateCommunityCounter()" placeholder="Escreva sua mensagem..." class="community-composer-textarea" required></textarea>',
      '<p class="community-audience"><i class="fas fa-people-group" aria-hidden="true"></i> A publicação é visível aos membros da comunidade. Evite dados pessoais ou sensíveis.</p>',
      '<div class="community-image-picker">',
        '<button type="button" onclick="document.getElementById(&quot;community-post-image&quot;).click()" class="community-image-picker-btn"><i class="fas fa-image" aria-hidden="true"></i> Adicionar imagem</button>',
        '<input id="community-post-image" type="file" accept="image/jpeg,image/jpg,image/png,image/webp" onchange="handleCommunityImageChange(event)" class="hidden">',
        '<div id="community-image-preview" class="hidden community-image-preview"></div>',
      '</div>',
      '<div class="community-composer-toolbar"><span id="community-char-counter" class="community-char-counter">0/800</span>',
        '<div class="community-composer-actions"><button type="button" onclick="closeCommunityComposer()" class="community-secondary-btn">Cancelar</button><button id="community-publish" type="submit" class="community-primary-btn"><i class="fas fa-paper-plane" aria-hidden="true"></i> Publicar</button></div>',
      '</div>',
    '</form>'
  ].join('');
}


async function loadCommunityData() {
  var owner=communitySession();
  if(owner!==communityOwner){resetCommunitySession();communityOwner=owner;}
  if(!owner||communityBusy)return;
  var token=communityToken(), request=++communityLoadId;
  var isCurrent=()=>communityCurrent(token)&&request===communityLoadId;
  if(!document.getElementById('community-posts-list'))renderCommunityShell();
  var list=document.getElementById('community-posts-list');
  if(!list)return;
  communityLoading=true;communityPostsCache=[];communityOpenComments.clear();openCommunityMenuId=null;
  updateCommunityControls();
  var count=document.getElementById('community-feed-count');if(count)count.textContent='';
  list.innerHTML='<div class="community-loading" role="status"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i><span>Carregando publicações…</span></div>';
  try {
    if(!window.supabaseClient)throw new Error('Serviço indisponível');
    var query=window.supabaseClient.from('community_posts').select('*').eq('status','published')
      .order('is_pinned',{ascending:false}).order('created_at',{ascending:false}).limit(50);
    if(communityFilter!=='all')query=query.eq('category',communityFilter);
    var postsResult=await query;
    if(!isCurrent())return;
    if(postsResult.error)throw postsResult.error;
    var posts=(postsResult.data||[]).filter(p=>p&&p.status==='published');
    var postIds=posts.map(p=>p.id).filter(Boolean),reactions=[],comments=[];
    if(postIds.length){
      var results=await Promise.all([
        window.supabaseClient.from('community_reactions').select('id, post_id, user_id, reaction_type, created_at').in('post_id',postIds),
        window.supabaseClient.from('community_comments').select('id, post_id, user_id, content, status, created_at').in('post_id',postIds).eq('status','published').order('created_at',{ascending:true})
      ]);
      if(!isCurrent())return;
      if(results[0].error||results[1].error)throw results[0].error||results[1].error;
      reactions=results[0].data||[];comments=results[1].data||[];
    }
    var profilesById=await loadCommunityProfiles(posts.map(p=>p.user_id).concat(comments.map(c=>c.user_id)),isCurrent);
    if(!isCurrent())return;
    var reactionsByPost=groupByPostId(reactions),commentsByPost=groupByPostId(comments);
    communityPostsCache=posts.map(post=>({...post,profiles:profilesById[post.user_id]||{},community_reactions:reactionsByPost[post.id]||[],community_comments:(commentsByPost[post.id]||[]).map(c=>({...c,profiles:profilesById[c.user_id]||{}}))}));
    communityLoading=false;renderCommunityPosts();
  }catch(error){
    if(!isCurrent())return;
    communityLoading=false;console.error('Erro ao carregar comunidade:',error);
    list.innerHTML='<div class="community-empty" role="status"><div class="community-empty-icon"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i></div><h3>Não foi possível carregar o mural</h3><p>'+ (isCommunitySchemaError(error)?'A comunidade ainda não está disponível.':'Tente novamente em instantes.')+'</p><button type="button" class="learning-secondary" onclick="loadCommunityData()">Tentar novamente</button></div>';
  }
}
function setCommunityFilter(filter) {
  if(filter!=='all'&&!communityCategory(filter))return;
  if(communityBusy||!communitySession())return;
  if(filter===communityFilter&&document.getElementById('community-posts-list'))return;
  communityFilter=filter;loadCommunityData();
}

function openCommunityComposer() {
  var userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn) {
    showToast('Faça login para publicar na comunidade.', 'warning');
    openModal('login-modal');
    return;
  }
  var composer = document.getElementById('community-composer');
  if (!composer || communityBusy) return;
  if(composer.classList.contains('hidden'))composer.innerHTML=renderCommunityComposerForm();
  composer.classList.remove('hidden');
  document.getElementById('community-composer-trigger')?.setAttribute('aria-expanded','true');
  var input = document.getElementById('community-post-content');
  if (input) input.focus();
}

function closeCommunityComposer(force=false) {
  if(communityBusy&&!force)return;
  removeCommunityImage();
  document.getElementById('community-composer-trigger')?.setAttribute('aria-expanded','false');
  var composer = document.getElementById('community-composer');
  if (composer) {
    composer.classList.add('hidden');
    composer.innerHTML = '';
  }
  if(!force)document.getElementById('community-composer-trigger')?.focus({preventScroll:true});
}

function handleCommunityImageChange(event) {
  var input = event && event.target ? event.target : null;
  var file = input && input.files && input.files[0] ? input.files[0] : null;
  if (!file || communityBusy || !communityCurrent(communityToken())) return;

  var allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  var name = String(file.name || '').toLowerCase();
  var validExtension = /\.(jpg|jpeg|png|webp)$/.test(name);
  if (allowedTypes.indexOf(file.type) === -1 || !validExtension) {
    input.value = '';
    removeCommunityImage();
    showToast('Envie apenas imagens JPG, PNG ou WEBP.', 'warning');
    return;
  }

  if (file.size > 5 * 1024 * 1024) {
    input.value = '';
    removeCommunityImage();
    showToast('A imagem deve ter no máximo 5MB.', 'warning');
    return;
  }

  removeCommunityImage(false);
  selectedCommunityImageFile = file;
  selectedCommunityImagePreviewUrl = URL.createObjectURL(file);
  var preview = document.getElementById('community-image-preview');
  if (preview) {
    var previewUrl = safeImageUrl(selectedCommunityImagePreviewUrl, { allowBlob: true });
    preview.classList.remove('hidden');
    preview.innerHTML = [
      previewUrl ? '<img src="' + escapeHtml(previewUrl) + '" alt="Preview da imagem">' : '',
      '<button type="button" onclick="removeCommunityImage()" class="community-image-remove"><i class="fas fa-times"></i><span>Remover imagem</span></button>'
    ].join('');
  }
}

function removeCommunityImage(clearInput) {
  if (selectedCommunityImagePreviewUrl && selectedCommunityImagePreviewUrl.indexOf('blob:') === 0) {
    URL.revokeObjectURL(selectedCommunityImagePreviewUrl);
  }
  selectedCommunityImageFile = null;
  selectedCommunityImagePreviewUrl = '';
  var input = document.getElementById('community-post-image');
  if (input && clearInput !== false) input.value = '';
  var preview = document.getElementById('community-image-preview');
  if (preview) {
    preview.classList.add('hidden');
    preview.innerHTML = '';
  }
}

function resizeCommunityImage(file) {
  return new Promise(function(resolve, reject) {
    var image = new Image();
    var url = URL.createObjectURL(file);
    image.onload = function() {
      URL.revokeObjectURL(url);
      var maxSize = 1200;
      var width = image.width;
      var height = image.height;
      if (width > height && width > maxSize) {
        height = Math.round((height * maxSize) / width);
        width = maxSize;
      } else if (height >= width && height > maxSize) {
        width = Math.round((width * maxSize) / height);
        height = maxSize;
      }

      var canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, width, height);

      canvas.toBlob(function(blob) {
        if (!blob) {
          reject(new Error('Não foi possível processar a imagem.'));
          return;
        }
        resolve({ blob: blob, contentType: 'image/webp' });
      }, 'image/webp', 0.82);
    };
    image.onerror = function() {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a imagem selecionada.'));
    };
    image.src = url;
  });
}

async function uploadCommunityImage(file, userId, token) {
  if (!window.supabaseClient || !window.supabaseClient.storage) {
    throw new Error('Supabase Storage indisponível.');
  }
  var resized = await resizeCommunityImage(file);
  if(communitySession()!==userId||(token&&!communityCurrent(token)))throw new Error('Sessão alterada');
  var path = userId + '/' + Date.now() + '.webp';
  var result = await window.supabaseClient.storage
    .from('community-media')
    .upload(path, resized.blob, {
      cacheControl: '3600',
      upsert: false,
      contentType: resized.contentType
    });
  if (result.error) throw result.error;

  var publicResult = window.supabaseClient.storage
    .from('community-media')
    .getPublicUrl(path);
  var publicUrl = publicResult && publicResult.data ? publicResult.data.publicUrl : '';
  if (!publicUrl) throw new Error('Não foi possível obter a URL pública da imagem.');
  return publicUrl + '?v=' + Date.now();
}

function updateCommunityCounter() {
  var input = document.getElementById('community-post-content');
  var counter = document.getElementById('community-char-counter');
  if (input && counter) counter.textContent = input.value.length + '/800';
}


async function createCommunityPost() {
  var userInfo=getCurrentUserInfo();
  if(!userInfo.isLoggedIn||!userInfo.user)return;
  var content=(document.getElementById('community-post-content')?.value||'').trim().slice(0,800);
  var category=document.getElementById('community-post-category')?.value||'comunhao';
  if(!content){showToast('Escreva uma mensagem antes de publicar.','warning');return;}
  if(!communityCategory(category)){showToast('Escolha um tipo de publicação válido.','warning');return;}
  var token=beginCommunityMutation();if(!token)return;
  var button=document.getElementById('community-publish');if(button)button.textContent='Publicando…';
  var file=selectedCommunityImageFile;
  try{
    var imageUrl=file?await uploadCommunityImage(file,token.owner,token):null;
    if(!communityCurrent(token))return;
    var result=await window.supabaseClient.from('community_posts').insert([{user_id:token.owner,content,category,status:'published',image_url:imageUrl||null}]).select('*').single();
    if(!communityCurrent(token))return;
    if(result.error||!result.data?.id)throw result.error||new Error('Publicação não confirmada');
    var post={...result.data,profiles:getCommunityCurrentUserProfile(),community_reactions:[],community_comments:[]};
    closeCommunityComposer(true);
    if(communityFilter==='all'||communityFilter===post.category){
      // Preserve pinned posts before the newly created unpinned post.
      var first=communityPostsCache.findIndex(p=>!p.is_pinned);
      communityPostsCache.splice(first<0?communityPostsCache.length:first,0,post);
      if(communityPostsCache.length>50)communityPostsCache.pop();
      renderCommunityPosts();
      if(!document.getElementById('community')?.classList.contains('hidden')){
        document.getElementById('community-post-'+post.id)?.scrollIntoView({block:'nearest',behavior:'smooth'});
        document.getElementById('community-post-'+post.id)?.querySelector('.community-author-name')?.focus({preventScroll:true});
      }
    }else{
      communityFilter='all';finishCommunityMutation(token);await loadCommunityData();
    }
    if(communityCurrent(token))showToast('Publicação enviada para a Comunidade Amenfy!','success');
  }catch(error){
    if(communityCurrent(token)){console.error('Erro ao publicar:',error);showToast('Não foi possível publicar agora. Seu texto foi mantido.','error');}
  }finally{
    if(communityCurrent(token)&&button?.isConnected)button.innerHTML='<i class="fas fa-paper-plane" aria-hidden="true"></i> Publicar';
    finishCommunityMutation(token);
  }
}


function renderCommunityPosts() {
  var list=document.getElementById('community-posts-list');
  if(!list||!communityCurrent(communityToken()))return;
  var count=document.getElementById('community-feed-count');
  if(count)count.textContent=communityPostsCache.length+' '+(communityPostsCache.length===1?'publicação exibida':'publicações exibidas');
  if(!communityPostsCache.length){
    list.innerHTML='<div class="community-empty"><div class="community-empty-icon"><i class="fas fa-comments" aria-hidden="true"></i></div><h3>'+(communityFilter==='all'?'Nenhuma publicação ainda':'Nenhuma publicação nesta categoria')+'</h3><p>Compartilhe uma palavra de edificação com a igreja.</p><button type="button" class="learning-primary" onclick="openCommunityComposer()">Escrever publicação</button></div>';
    return;
  }
  var userInfo=getCurrentUserInfo(), drafts=new Map();
  list.querySelectorAll('[data-community-comment-input]').forEach(input=>drafts.set(input.dataset.communityCommentInput,input.value));
  openCommunityMenuId=null;
  list.innerHTML=communityPostsCache.map(post=>{
    var author=post.profiles||{},authorName=getCommunityProfileDisplay(author,'Membro'),authorMeta=author.ministry||'';
    var reactions=(post.community_reactions||[]).filter(r=>r.reaction_type==='amen');
    var reacted=!!userInfo.user&&reactions.some(r=>r.user_id===userInfo.user.id);
    var comments=(post.community_comments||[]).filter(c=>c.status==='published');
    var postImageUrl=safeImageUrl(post.image_url),category=communityCategory(post.category),open=communityOpenComments.has(post.id);
    var id=escapeHtml(post.id),name=escapeHtml(authorName);
    return [
      '<article id="community-post-'+id+'" class="community-post'+(post.is_pinned?' is-pinned':'')+'">',
        (post.is_pinned?'<div class="community-pinned"><i class="fas fa-thumbtack" aria-hidden="true"></i> Publicação fixada</div>':''),
        '<div class="community-post-header">',
          communityDataButton('openCommunityAuthorProfile',post.user_id,'community-author-btn',renderCommunityAvatar(author,'',authorName),'aria-label="Ver perfil de '+name+'"'),
          '<div class="community-author-meta">',
            communityDataButton('openCommunityAuthorProfile',post.user_id,'community-author-name',name),
            '<div class="community-meta">'+(authorMeta?'<span>'+escapeHtml(authorMeta)+'</span><span class="community-dot">•</span>':'')+'<time>'+escapeHtml(formatCommunityDate(post.created_at))+'</time></div>',
          '</div>',
          renderCommunityPostMenu(post,userInfo),
        '</div>',
        (category?'<div class="community-category-badge" data-category="'+escapeHtml(post.category)+'"><i class="fas fa-'+category.icon+'" aria-hidden="true"></i> '+category.label+'</div>':''),
        '<div class="community-post-body"><p>'+escapeHtml(post.content)+'</p></div>',
        postImageUrl?'<div class="community-post-image-wrap"><button type="button" data-community-image="'+escapeHtml(postImageUrl)+'" onclick="openCommunityImageViewer(this.dataset.communityImage)" class="community-post-image-button" aria-label="Abrir imagem da publicação"><img src="'+escapeHtml(postImageUrl)+'" alt="Imagem da publicação" class="community-post-image" loading="lazy" decoding="async"><span class="community-post-image-open"><i class="fas fa-up-right-and-down-left-from-center" aria-hidden="true"></i></span></button></div>':'',
        '<div id="community-post-stats-'+id+'" class="community-post-stats" aria-live="polite">'+communityStatsText(reactions.length,comments.length)+'</div>',
        '<div class="community-post-footer">',
          communityDataButton('toggleAmenReaction',post.id,'community-action-btn '+(reacted?'is-active':''),'<i class="fas fa-hands-praying" aria-hidden="true"></i><span>Amém</span>','id="community-amen-btn-'+id+'" aria-pressed="'+reacted+'"'),
          communityDataButton('toggleCommunityComments',post.id,'community-action-btn','<i class="fas fa-comment" aria-hidden="true"></i><span>Comentar</span>','id="community-comment-btn-'+id+'" aria-expanded="'+open+'" aria-controls="community-comments-'+id+'"'),
        '</div>',
        '<div id="community-comments-'+id+'" class="'+(open?'':'hidden ')+'community-comments">'+(open?renderCommunityComments(post,comments):'')+'</div>',
      '</article>'
    ].join('');
  }).join('');
  list.querySelectorAll('[data-community-comment-input]').forEach(input=>{if(drafts.has(input.dataset.communityCommentInput))input.value=drafts.get(input.dataset.communityCommentInput);});
}
function renderCommunityPostMenu(post,userInfo) {
  userInfo=userInfo||{};
  var isAuthor=!!(userInfo.user&&String(userInfo.user.id)===String(post.user_id)),isMaster=!!userInfo.isMaster;
  var items=[
    communityDataButton('openCommunityAuthorProfile',post.user_id,'','<i class="fas fa-user" aria-hidden="true"></i> Ver perfil'),
    communityDataButton('copyCommunityPostText',post.id,'','<i class="fas fa-copy" aria-hidden="true"></i> Copiar texto')
  ];
  if(isMaster&&!isAuthor)items.push(communityDataButton('hideCommunityPost',post.id,'','<i class="fas fa-eye-slash" aria-hidden="true"></i> Ocultar publicação'));
  if(isAuthor||isMaster)items.push(communityDataButton('deleteCommunityPost',post.id,'danger','<i class="fas fa-trash" aria-hidden="true"></i> Excluir publicação'));
  return '<div class="community-menu-wrap">'+communityDataButton('toggleCommunityMenu',post.id,'community-menu-trigger','<i class="fas fa-ellipsis" aria-hidden="true"></i>','id="community-menu-trigger-'+escapeHtml(post.id)+'" aria-label="Mais opções" aria-expanded="false" aria-controls="community-menu-'+escapeHtml(post.id)+'"')+'<div id="community-menu-'+escapeHtml(post.id)+'" class="community-menu hidden">'+items.join('')+'</div></div>';
}
function renderCommunityComments(post,comments) {
  var html=comments.length?comments.map(comment=>{
    var author=comment.profiles||{},name=getCommunityProfileDisplay(author,'Membro');
    return '<div class="community-comment">'+renderCommunityAvatar(author,'community-avatar-sm',name)+'<div class="community-comment-bubble"><div class="community-comment-head"><strong>'+escapeHtml(name)+'</strong><span>'+escapeHtml(formatCommunityDate(comment.created_at))+'</span></div><p>'+escapeHtml(comment.content)+'</p></div></div>';
  }).join(''):'<p class="community-no-comments">Nenhum comentário ainda.</p>';
  var id=escapeHtml(post.id);
  return html+'<form class="community-comment-input-row" data-community-id="'+id+'" onsubmit="event.preventDefault();createCommunityComment(this.dataset.communityId)"><input id="community-comment-input-'+id+'" data-community-comment-input="'+id+'" maxlength="300" aria-label="Escreva um comentário" placeholder="Escreva um comentário..." class="community-comment-input" required><button type="submit" class="community-comment-submit" aria-label="Enviar comentário"><i class="fas fa-paper-plane" aria-hidden="true"></i><span>Enviar</span></button></form>';
}
function toggleCommunityComments(postId) {
  var el=document.getElementById('community-comments-'+postId),post=getCommunityPostById(postId);
  if(!el||!post)return;
  var open=el.classList.contains('hidden');
  if(open){
    communityOpenComments.add(postId);
    if(!el.innerHTML)el.innerHTML=renderCommunityComments(post,(post.community_comments||[]).filter(c=>c.status==='published'));
  }else communityOpenComments.delete(postId);
  el.classList.toggle('hidden',!open);
  document.getElementById('community-comment-btn-'+postId)?.setAttribute('aria-expanded',String(open));
}
function getCommunityCurrentUserProfile() {
  var profile=getCurrentUserInfo().profile||{};
  // Match the public projection. Never fall back to email or a private profile.
  if(profile.show_public_profile!==true)return {};
  return {id:profile.id,public_name:profile.public_name,full_name:profile.full_name,avatar_url:profile.avatar_url,ministry:profile.ministry,show_public_profile:true};
}

function canManageCommunityPostLocal(post, userInfo) {
  return !!(post && userInfo && (userInfo.isMaster || (userInfo.user && String(userInfo.user.id) === String(post.user_id))));
}

function updateCommunityPostStats(postId) {
  var post = getCommunityPostById(postId);
  if (!post) return;
  var userInfo = getCurrentUserInfo();
  var reactions = (post.community_reactions || []).filter(function(r) { return r.reaction_type === 'amen'; });
  var comments = (post.community_comments || []).filter(function(c) { return c.status === 'published'; });
  var stats = document.getElementById('community-post-stats-' + postId);
  if (stats) stats.textContent=communityStatsText(reactions.length,comments.length);
  var amenBtn = document.getElementById('community-amen-btn-' + postId);
  if (amenBtn && userInfo.user) {
    var reacted = reactions.some(function(r) { return r.user_id === userInfo.user.id; });
    amenBtn.classList.toggle('is-active', reacted);
    amenBtn.setAttribute('aria-pressed',String(reacted));
  }
}

function rerenderCommunityComments(postId) {
  var post = getCommunityPostById(postId);
  var container = document.getElementById('community-comments-' + postId);
  if (!post || !container) return;
  var comments = (post.community_comments || []).filter(function(c) { return c.status === 'published'; });
  container.innerHTML = renderCommunityComments(post, comments);
  container.classList.remove('hidden');
  communityOpenComments.add(postId);
  document.getElementById('community-comment-btn-'+postId)?.setAttribute('aria-expanded','true');
}


function removeCommunityPostFromDom(postId) {
  communityPostsCache=communityPostsCache.filter(item=>item.id!==postId);
  communityOpenComments.delete(postId);
  renderCommunityPosts();
  if(!document.getElementById('community')?.classList.contains('hidden'))document.getElementById('community-refresh')?.focus({preventScroll:true});
}

async function preserveScrollDuring(callback) {
  var scrollY = window.scrollY || window.pageYOffset || 0;
  await callback();
  requestAnimationFrame(function() {
    window.scrollTo({ top: scrollY, behavior: 'auto' });
  });
}


async function createCommunityComment(postId) {
  var info=getCurrentUserInfo();
  if(!info.isLoggedIn||!info.user){showToast('Faça login para comentar.','warning');openModal('login-modal');return;}
  var input=document.getElementById('community-comment-input-'+postId),content=input?.value.trim().slice(0,300)||'',post=getCommunityPostById(postId);
  if(!post)return;
  if(!content){showToast('Escreva um comentário.','warning');return;}
  var token=beginCommunityMutation();if(!token)return;
  var button=input?.parentElement?.querySelector('button');
  if(button)button.disabled=true;
  if(input)input.disabled=true;
  try {
    var result=await window.supabaseClient.from('community_comments').insert([{post_id:postId,user_id:token.owner,content,status:'published'}]).select('*').single();
    if(!communityCurrent(token)||getCommunityPostById(postId)!==post)return;
    if(result.error||!result.data?.id)throw result.error||new Error('Comentário não confirmado');
    post.community_comments=post.community_comments||[];
    post.community_comments.push({...result.data,profiles:getCommunityCurrentUserProfile()});
    if(input)input.value='';
    rerenderCommunityComments(postId);updateCommunityPostStats(postId);
    if(!document.getElementById('community')?.classList.contains('hidden'))document.getElementById('community-comment-input-'+postId)?.focus({preventScroll:true});
  }catch(error){if(communityCurrent(token))showToast('Não foi possível comentar agora. Seu texto foi mantido.','error');}
  finally {if(button?.isConnected)button.disabled=false;if(input?.isConnected)input.disabled=false;finishCommunityMutation(token);}
}
async function toggleAmenReaction(postId) {
  var info=getCurrentUserInfo();
  if(!info.isLoggedIn||!info.user){showToast('Faça login para reagir.','warning');openModal('login-modal');return;}
  var post=getCommunityPostById(postId);
  if(!post)return;
  var token=beginCommunityMutation();if(!token)return;
  var button=document.getElementById('community-amen-btn-'+postId);if(button)button.disabled=true;
  var reactions=post.community_reactions||[],existing=reactions.find(r=>r.user_id===token.owner&&r.reaction_type==='amen');
  try{
    if(existing){
      var result=await window.supabaseClient.from('community_reactions').delete().eq('id',existing.id).eq('user_id',token.owner).select('id').maybeSingle();
      if(!communityCurrent(token)||getCommunityPostById(postId)!==post)return;
      if(result.error||!result.data?.id)throw result.error||new Error('Remoção não confirmada');
      post.community_reactions=reactions.filter(r=>r.id!==existing.id);
    }else{
      var result=await window.supabaseClient.from('community_reactions').insert([{post_id:postId,user_id:token.owner,reaction_type:'amen'}]).select('id, post_id, user_id, reaction_type, created_at').single();
      if(!communityCurrent(token)||getCommunityPostById(postId)!==post)return;
      if(result.error||!result.data?.id)throw result.error||new Error('Reação não confirmada');
      post.community_reactions=[...reactions,result.data];
      if(typeof loadUserNotifications==='function')setTimeout(()=>{if(communityCurrent(token))loadUserNotifications();},800);
    }
    updateCommunityPostStats(postId);
  }catch(error){if(communityCurrent(token))showToast('Não foi possível atualizar o Amém.','error');}
  finally{if(button?.isConnected)button.disabled=false;finishCommunityMutation(token);}
}

function openCommunityAuthorProfile(userId) {
  if (!communityCurrent(communityToken()))return;
  closeCommunityMenus();
  if (typeof openPublicProfile === 'function') openPublicProfile(userId);
}


function closeCommunityMenus(restoreFocus=false) {
  var prior=openCommunityMenuId;
  document.querySelectorAll('.community-menu').forEach(menu=>menu.classList.add('hidden'));
  document.querySelectorAll('.community-menu-trigger').forEach(button=>button.setAttribute('aria-expanded','false'));
  openCommunityMenuId=null;
  if(restoreFocus&&prior)document.getElementById('community-menu-trigger-'+prior)?.focus({preventScroll:true});
}
function toggleCommunityMenu(postId) {
  var current=document.getElementById('community-menu-'+postId);
  if(!current)return;
  var wasOpen=!current.classList.contains('hidden');
  closeCommunityMenus();
  if(!wasOpen){
    current.classList.remove('hidden');openCommunityMenuId=postId;
    document.getElementById('community-menu-trigger-'+postId)?.setAttribute('aria-expanded','true');
  }
}

function getCommunityPostById(postId) {
  return communityPostsCache.find(function(item) { return item.id === postId; });
}

function ensureCommunityImageViewer() {
  var viewer = document.getElementById('community-image-viewer');
  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'community-image-viewer';
    viewer.className = 'community-image-viewer hidden';
    viewer.setAttribute('role','dialog'); viewer.setAttribute('aria-modal','true');viewer.setAttribute('aria-label','Imagem da publicação');
    document.body.appendChild(viewer);
  }
  return viewer;
}

function openCommunityImageViewer(imageUrl) {
  var validatedUrl = safeImageUrl(imageUrl);
  if (!validatedUrl || !communityCurrent(communityToken())) return;
  closeCommunityImageViewer({restoreFocus:false});
  communityImageState={opener:document.activeElement,overflow:document.body.style.overflow};
  document.body.style.overflow='hidden';
  var safeUrl = escapeHtml(validatedUrl);
  var viewer = ensureCommunityImageViewer();
  viewer.className = 'community-image-viewer';
  viewer.innerHTML = [
    '<button type="button" onclick="closeCommunityImageViewer()" class="community-image-viewer-close" aria-label="Fechar imagem"><i class="fas fa-times"></i></button>',
    '<div class="community-image-viewer-stage" onclick="if(event.target === this) closeCommunityImageViewer()">',
      '<img src="' + safeUrl + '" alt="Imagem da publicação" class="community-image-viewer-img">',
    '</div>',
    '<a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" class="community-image-viewer-open"><i class="fas fa-arrow-up-right-from-square"></i> Abrir em nova aba</a>'
  ].join('');
  viewer.querySelector('button')?.focus({preventScroll:true});
}

function closeCommunityImageViewer(options={}) {
  var viewer = document.getElementById('community-image-viewer');
  if (viewer) {
    viewer.classList.add('hidden');
    viewer.innerHTML = '';
  }
  var state=communityImageState;communityImageState=null;
  if(state){document.body.style.overflow=state.overflow;if(options.restoreFocus!==false&&state.opener?.isConnected)state.opener.focus({preventScroll:true});}
}

async function copyCommunityPostText(postId) {
  var token=communityToken(),post=getCommunityPostById(postId);
  if(!communityCurrent(token)||!post)return;
  closeCommunityMenus();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(post.content || '');
    } else {
      var temp = document.createElement('textarea');
      temp.value = post.content || '';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
    }
    if(communityCurrent(token))showToast('Texto copiado.', 'success');
  } catch (error) {
    if(communityCurrent(token))showToast('Não foi possível copiar o texto.', 'error');
  }
}


async function hideCommunityPost(postId) {
  var userInfo=getCurrentUserInfo();
  if(!userInfo.isMaster||!getCommunityPostById(postId))return;
  var token=beginCommunityMutation();if(!token)return;
  closeCommunityMenus();
  try{
    var result=await window.supabaseClient.from('community_posts').update({status:'hidden',updated_at:new Date().toISOString()}).eq('id',postId).select('id').single();
    if(!communityCurrent(token))return;
    if(result.error||result.data?.id!==postId)throw result.error||new Error('Ocultação não confirmada');
    showToast('Publicação ocultada.','success');removeCommunityPostFromDom(postId);
  }catch(error){if(communityCurrent(token))showToast('Não foi possível ocultar a publicação.','error');}
  finally{finishCommunityMutation(token);}
}
async function deleteCommunityPost(postId) {
  var userInfo=getCurrentUserInfo(),post=getCommunityPostById(postId);
  if(!postId||!post||!userInfo.isLoggedIn||!userInfo.user)return;
  var token=beginCommunityMutation();if(!token)return;
  closeCommunityMenus();
  try{
    var check=await window.supabaseClient.from('community_posts').select('id, user_id, status').eq('id',postId).single();
    if(!communityCurrent(token))return;
    if(check.error||!check.data)throw check.error||new Error('Publicação não encontrada');
    post=check.data;
    var currentInfo=getCurrentUserInfo();
    var canManage=typeof window.canManageCommunityPost==='function'?window.canManageCommunityPost(post,currentInfo):canManageCommunityPostLocal(post,currentInfo);
    if(!canManage){showToast('Você só pode excluir suas próprias publicações.','warning');return;}
    if(!confirm('Excluir permanentemente esta publicação? Comentários e reações vinculados também serão excluídos.'))return;
    if(!communityCurrent(token))return;
    var query=window.supabaseClient.from('community_posts')
      .delete().eq('id',postId);
    if(!currentInfo.isMaster)query=query.eq('user_id',token.owner);
    var result=await query.select('id').maybeSingle();
    if(!communityCurrent(token))return;
    if(result.error||result.data?.id!==postId)throw result.error||new Error('O Supabase não confirmou a exclusão da publicação.');
    showToast('Publicação excluída permanentemente.','success');removeCommunityPostFromDom(postId);
  }catch(error){if(communityCurrent(token)){console.error('Erro ao excluir publicação:',error);showToast('Não foi possível excluir a publicação.','error');}}
  finally{finishCommunityMutation(token);}
}


document.addEventListener('click',function(event){
  if(openCommunityMenuId&&!event.target?.closest?.('.community-menu-wrap'))closeCommunityMenus();
});
document.addEventListener('keydown',function(event){
  if(event.key==='Escape'){
    if(communityImageState){closeCommunityImageViewer();return;}
    if(openCommunityMenuId)closeCommunityMenus(true);
  }
  if(event.key==='Tab'&&communityImageState){
    var viewer=document.getElementById('community-image-viewer'),first=viewer?.querySelector('button'),last=viewer?.querySelector('a[href]');
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
});

Object.assign(window, {
  resetCommunitySession,
  loadCommunityData,
  setCommunityFilter,
  openCommunityComposer,
  closeCommunityComposer,
  handleCommunityImageChange,
  removeCommunityImage,
  resizeCommunityImage,
  uploadCommunityImage,
  updateCommunityCounter,
  getCommunityCurrentUserProfile,
  updateCommunityPostStats,
  rerenderCommunityComments,
  removeCommunityPostFromDom,
  preserveScrollDuring,
  createCommunityPost,
  renderCommunityPosts,
  toggleCommunityComments,
  createCommunityComment,
  toggleAmenReaction,
  openCommunityAuthorProfile,
  toggleCommunityMenu,
  openCommunityImageViewer,
  closeCommunityImageViewer,
  copyCommunityPostText,
  hideCommunityPost,
  deleteCommunityPost
});
