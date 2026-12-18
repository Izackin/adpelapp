// Paid Courses V1 - catalog metadata, paywall and protected content access.

async function paidCoursesAccessMap(options) {
  var userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) return {};

  try {
    var result = await window.supabaseClient
      .from('course_access')
      .select('course_id,status,amount_cents,requested_at,approved_at')
      .eq('user_id', userInfo.user.id);

    if (result.error) throw result.error;

    var map = {};
    (result.data || []).forEach(function(item) {
      map[item.course_id] = item;
    });
    return map;
  } catch (error) {
    console.warn('Não foi possível carregar acessos aos cursos:', error);
    if(options?.strict)throw error;
    return {};
  }
}

function paidCoursesFormatBRL(cents) {
  var value = Number(cents || 0) / 100;
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function paidCourseActionLabel(course, fallback) {
  if (!course.is_paid || course.hasAccess) return fallback || 'Assistir';
  if (course.accessStatus === 'pending') return 'Em análise';
  if (course.accessStatus === 'rejected' || course.accessStatus === 'revoked') return 'Solicitar novamente';
  return 'Conhecer curso';
}

var paidCatalog = [];
var paidCatalogOwner = null;
var paidCatalogRequest = 0;
var paidCatalogPending = false;
var paidCatalogProgressDirty = false;
function catalogSearchText(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
function filterCourseCatalog() {
  var info = getCurrentUserInfo();
  if (paidCatalogOwner !== (info.isLoggedIn && info.user ? info.user.id : null) || paidCatalogPending) return;
  var search = catalogSearchText((document.getElementById('course-catalog-search') || {}).value);
  var filter = (document.getElementById('course-catalog-filter') || {}).value || '';
  var rows = paidCatalog.filter(function(course) {
    var matches = !search || catalogSearchText([course.title,course.category,course.teacher_name].join(' ')).includes(search);
    var group = course.status === 'locked' ? 'not-started' : course.status;
    return matches && (!filter || group === filter);
  });
  var count = document.getElementById('course-catalog-count');
  if (count) count.textContent = rows.length + (rows.length === 1 ? ' curso' : ' cursos');
  var title = document.getElementById('course-catalog-empty-title'), description = document.getElementById('course-catalog-empty-description');
  if(title)title.textContent=search||filter?'Nenhum curso encontrado':'Nenhum curso disponível';
  if(description)description.textContent=search||filter?'Experimente outro termo ou filtro.':'Não há cursos publicados no momento.';
  paidRenderCoursesList(rows);
}
async function paidLoadCoursesData() {
  var userInfo = getCurrentUserInfo();
  var owner = userInfo.isLoggedIn && userInfo.user ? userInfo.user.id : null;
  var request = ++paidCatalogRequest;
  var loading = document.getElementById('course-catalog-loading');
  var count = document.getElementById('course-catalog-count');
  paidCatalogPending=true;
  if(paidCatalogOwner!==owner){paidCatalog=[];paidCatalogOwner=owner;paidCatalogProgressDirty=false;}
  if(loading){loading.textContent='Carregando cursos…';loading.classList.remove('hidden');}
  if(count)count.textContent='';
  var list=document.getElementById('courses-carousels'),empty=document.getElementById('courses-empty');
  if(list)list.classList.add('hidden');if(empty)empty.classList.add('hidden');
  try {
    var results = await Promise.all([ADPEL.fetch.courses({published:true,strict:true}), owner ? getAllLessonProgress({strict:true}) : Promise.resolve([]), owner ? paidCoursesAccessMap({strict:true}) : Promise.resolve({})]);
    var latest=getCurrentUserInfo();
    if(request!==paidCatalogRequest || owner!==(latest.isLoggedIn&&latest.user?latest.user.id:null))return;
    var published = (results[0] || []).filter(function(course) { return course.is_published; });
    var progressMap = {};
    var accessMap = {};

    if (userInfo.isLoggedIn) {
      var allProgress = results[1] || [];
      accessMap = results[2] || {};

      allProgress.forEach(function(progress) {
        if (!progressMap[progress.course_id]) progressMap[progress.course_id] = new Set();
        progressMap[progress.course_id].add(progress.lesson_index);
      });
    }

    var coursesWithStatus = published.map(function(course) {
      var metrics = window.ADPELCourseLearning.progress(course.lesson_count, [...(progressMap[course.id] || new Set())]);
      var total = metrics.total;
      var completed = metrics.done;
      var access = accessMap[course.id] || null;
      var hasAccess = !course.is_paid || !!(access && access.status === 'active');
      var status = 'not-started';

      if (!hasAccess && course.is_paid) {
        status = 'locked';
      } else if (total > 0 && completed >= total) {
        status = 'completed';
      } else if (completed > 0) {
        status = 'in-progress';
      }

      return Object.assign({}, course, {
        totalLessons: total,
        completedLessons: completed,
        status: status,
        accessStatus: access ? access.status : null,
        hasAccess: hasAccess
      });
    });

    paidCatalog=coursesWithStatus;
    paidCatalogProgressDirty=false;
    paidCatalogPending=false;
    if(loading)loading.classList.add('hidden');
    filterCourseCatalog();
  } catch (error) {
    console.error('Erro ao carregar cursos:', error);
    if(request===paidCatalogRequest && owner===(getCurrentUserInfo().user?.id||null)){paidCatalog=[];paidCatalogPending=false;if(loading)loading.textContent='Não foi possível carregar os cursos. Volte à tela para tentar novamente.';}
  }
}

function paidCourseCarouselCard(course, actionLabel) {
  var metrics = window.ADPELCourseLearning.catalogProgress(course.totalLessons ?? course.lesson_count, course.completedLessons || 0);
  var lessonsTotal = metrics.total, lessonsDone = metrics.done, progress = metrics.percent;
  var courseData = encodeInlineJson(course);
  var thumbnailUrl = safeImageUrl(course.thumbnail_url);
  var locked = !!course.is_paid && !course.hasAccess;
  var buttonLabel = paidCourseActionLabel(course, actionLabel);
  var title = escapeHtml(course.title || 'Curso');
  var accessBadge = course.is_paid
    ? '<span class="course-paid-badge"><i class="fas fa-' + (locked ? 'lock' : 'lock-open') + '" aria-hidden="true"></i> ' +
      (locked ? escapeHtml(paidCoursesFormatBRL(course.price_cents)) : 'Acesso liberado') + '</span>'
    : '<span class="course-free-badge">Gratuito</span>';
  var media = thumbnailUrl
    ? '<img src="' + escapeHtml(thumbnailUrl) + '" loading="lazy" decoding="async" alt="" onerror="this.hidden=true">'
    : '';
  var progressBlock = locked
    ? '<span class="course-locked-summary"><span><i class="fas fa-video" aria-hidden="true"></i> ' + lessonsTotal + ' aula' + (lessonsTotal !== 1 ? 's' : '') + '</span><strong>' + (course.accessStatus === 'pending' ? 'Aguardando liberação' : 'Conteúdo exclusivo') + '</strong></span>'
    : lessonsTotal > 0
      ? '<span class="course-card-progress"><span><span>' + lessonsDone + ' de ' + lessonsTotal + ' aulas</span><strong>' + progress + '%</strong></span><span class="course-progress-track" aria-hidden="true"><span style="width:' + progress + '%"></span></span></span>'
      : '<span class="course-card-no-lessons">Nenhuma aula publicada</span>';
  var click = "if(!getCurrentUserInfo().isLoggedIn){openModal('login-modal');return;} openCourseModal('" + courseData + "')";
  return '<article class="course-catalog-card course-card">' +
    '<button type="button" class="course-card-hitarea" data-course-id="' + escapeHtml(course.id) + '" onclick="' + click + '">' +
      '<span class="course-card-cover">' + media + '<span class="course-catalog-card__access">' + accessBadge + '</span>' +
        '<span class="course-card-category">' + escapeHtml(course.category || 'Curso') + '</span></span>' +
      '<span class="course-card-body"><strong class="course-card-title">' + title + '</strong>' +
        (course.teacher_name ? '<span class="course-card-teacher"><i class="fas fa-user" aria-hidden="true"></i> ' + escapeHtml(course.teacher_name) + '</span>' : '') +
        '<span class="course-card-description">' + escapeHtml(course.description || 'Sem descrição disponível') + '</span>' +
        (course.duration ? '<span class="course-card-duration"><i class="fas fa-clock" aria-hidden="true"></i> ' + escapeHtml(course.duration) + 'h</span>' : '') +
        progressBlock +
        '<span class="course-card-action ' + (locked ? 'course-paid-action' : '') + '"><span>' + escapeHtml(buttonLabel) + '</span><i class="fas fa-' + (locked ? 'arrow-right' : 'play') + '" aria-hidden="true"></i></span>' +
      '</span>' +
    '</button></article>';
}

// Only update catalog metadata from confirmed progress. Never copy protected lessons.
function paidSyncCatalogProgress(course, metrics, owner) {
  if (!owner || paidCatalogOwner !== owner || paidCatalogPending) return;
  var row = paidCatalog.find(item => item.id === course.id);
  if (!row || (row.is_paid && !row.hasAccess)) return;
  var status = metrics.total > 0 && metrics.done === metrics.total ? 'completed' : metrics.done > 0 ? 'in-progress' : 'not-started';
  if (row.completedLessons === metrics.done && row.totalLessons === metrics.total && row.status === status) return;
  row.completedLessons = metrics.done;
  row.totalLessons = metrics.total;
  row.status = status;
  paidCatalogProgressDirty = true;
}

function paidRefreshCatalogAfterCourse(owner, courseId) {
  if (!paidCatalogProgressDirty || paidCatalogPending || paidCatalogOwner !== owner || getCurrentUserInfo().user?.id !== owner) return false;
  var section = document.getElementById('courses');
  if (!section || section.classList.contains('hidden')) return false;
  paidCatalogProgressDirty = false;
  filterCourseCatalog();
  var button = Array.from(section.querySelectorAll('[data-course-id]')).find(item => item.dataset.courseId === courseId);
  if (button) button.focus();
  else document.getElementById('course-catalog-search')?.focus();
  return true;
}

function paidRenderCoursesList(courses) {
  var completedContainer = document.getElementById('courses-completed');
  var inprogressContainer = document.getElementById('courses-inprogress');
  var notstartedContainer = document.getElementById('courses-notstarted');
  var completedSection = document.getElementById('courses-completed-section');
  var inprogressSection = document.getElementById('courses-inprogress-section');
  var notstartedSection = document.getElementById('courses-notstarted-section');
  var emptyState = document.getElementById('courses-empty');
  var carousels = document.getElementById('courses-carousels');

  if (!carousels) return;

  if (!courses || courses.length === 0) {
    if (completedSection) completedSection.classList.add('hidden');
    if (inprogressSection) inprogressSection.classList.add('hidden');
    if (notstartedSection) notstartedSection.classList.add('hidden');
    if (emptyState) emptyState.classList.remove('hidden');
    carousels.classList.add('hidden');
    return;
  }

  if (emptyState) emptyState.classList.add('hidden');
  carousels.classList.remove('hidden');

  var completed = courses.filter(function(course) { return course.status === 'completed'; });
  var inprogress = courses.filter(function(course) { return course.status === 'in-progress'; });
  var notstarted = courses.filter(function(course) {
    return course.status === 'not-started' || course.status === 'locked';
  });

  for (var group of [['completed', completed], ['inprogress', inprogress], ['notstarted', notstarted]]) {
    var count = document.getElementById('courses-' + group[0] + '-count');
    if (count) count.textContent = group[1].length + (group[1].length === 1 ? ' curso' : ' cursos');
  }
  if (completedSection) completedSection.classList.toggle('hidden', completed.length === 0);
  if (inprogressSection) inprogressSection.classList.toggle('hidden', inprogress.length === 0);
  if (notstartedSection) notstartedSection.classList.toggle('hidden', notstarted.length === 0);

  if (completedContainer) completedContainer.innerHTML = completed.map(function(course) {
    return paidCourseCarouselCard(course, 'Revisar');
  }).join('');

  if (inprogressContainer) inprogressContainer.innerHTML = inprogress.map(function(course) {
    return paidCourseCarouselCard(course, 'Continuar');
  }).join('');

  if (notstartedContainer) notstartedContainer.innerHTML = notstarted.map(function(course) {
    return paidCourseCarouselCard(course, 'Assistir');
  }).join('');
}

async function paidGetCurrentCourseAccess(courseId) {
  var userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) return null;

  try {
    var result = await window.supabaseClient
      .from('course_access')
      .select('id,status,amount_cents,requested_at,approved_at')
      .eq('user_id', userInfo.user.id)
      .eq('course_id', courseId)
      .maybeSingle();

    if (result.error) throw result.error;
    return result.data || null;
  } catch (error) {
    console.warn('Não foi possível consultar o acesso ao curso:', error);
    return null;
  }
}

async function paidLoadProtectedLessons(courseId) {
  var result = await window.supabaseClient
    .from('course_content')
    .select('lessons')
    .eq('course_id', courseId)
    .maybeSingle();

  if (result.error) throw result.error;
  return result.data && Array.isArray(result.data.lessons) ? result.data.lessons : [];
}

function paidSetCourseContentVisibility(visible) {
  var content = document.getElementById('course-content-area');
  var panel = document.getElementById('course-access-panel');
  if (content) content.classList.toggle('hidden', !visible);
  if (panel) panel.classList.toggle('hidden', visible);
}

function paidRenderAccessPanel(course, access) {
  var title = document.getElementById('course-access-title');
  var message = document.getElementById('course-access-message');
  var price = document.getElementById('course-access-price');
  var action = document.getElementById('course-access-action');
  var note = document.getElementById('course-access-note');
  var status = access ? access.status : null;

  if (price) price.textContent = paidCoursesFormatBRL(course.price_cents);

  if (status === 'pending') {
    if (title) title.textContent = 'Solicitação em análise';
    if (message) message.textContent = 'Sua solicitação já foi enviada. A igreja fará a conferência do pagamento e liberará o curso manualmente.';
    if (action) {
      action.disabled = true;
      action.innerHTML = '<i class="fas fa-clock"></i> Aguardando liberação';
    }
    if (note) note.textContent = 'Você não precisa solicitar novamente.';
    return;
  }

  if (status === 'rejected') {
    if (title) title.textContent = 'Solicitação não aprovada';
    if (message) message.textContent = 'Você pode enviar uma nova solicitação caso o pagamento já tenha sido regularizado.';
    if (action) {
      action.disabled = false;
      action.innerHTML = '<i class="fas fa-rotate-right"></i> Solicitar novamente';
    }
    if (note) note.textContent = 'A confirmação continua manual nesta primeira versão.';
    return;
  }

  if (status === 'revoked') {
    if (title) title.textContent = 'Acesso indisponível';
    if (message) message.textContent = 'Este acesso foi revogado. Se necessário, envie uma nova solicitação.';
    if (action) {
      action.disabled = false;
      action.innerHTML = '<i class="fas fa-paper-plane"></i> Solicitar novamente';
    }
    if (note) note.textContent = 'A administração poderá liberar o curso novamente.';
    return;
  }

  if (title) title.textContent = 'Desbloquear curso';
  if (message) message.textContent = 'Solicite o acesso. Nesta primeira versão, a confirmação do pagamento e a liberação são feitas manualmente pela igreja.';
  if (action) {
    action.disabled = false;
    action.innerHTML = '<i class="fas fa-lock-open"></i> Solicitar acesso';
  }
  if (note) note.textContent = 'Nenhum pagamento é validado automaticamente ainda.';
}

async function paidOpenCourseModal(encodedCourse) {
  var course;
  try {
    course = JSON.parse(decodeURIComponent(encodedCourse));
  } catch (error) {
    console.error('Erro ao abrir curso:', error);
    return;
  }
  var userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user) { openModal('login-modal'); return; }
  if (!course || !course.id) return;

  currentOpenCourse = course;
  var owner = userInfo.user.id;
  var current = () => currentOpenCourse === course && (getCurrentUserInfo().user?.id || null) === owner;
  // Catalog data is not authority for protected lesson URLs or access status.
  course.lessons = [];
  resetCourseLearning(course, owner);

  var modal = document.getElementById('course-modal');
  var titleEl = document.getElementById('course-modal-title');
  var teacherEl = document.getElementById('course-modal-teacher');
  var descEl = document.getElementById('course-modal-description');
  var status = document.getElementById('course-content-status');
  var certBtn = document.getElementById('course-cert-btn');

  if (titleEl) titleEl.textContent = course.title || 'Curso';
  if (teacherEl) teacherEl.textContent = course.teacher_name ? 'Professor: ' + course.teacher_name : 'Professor a definir';
  if (descEl) descEl.textContent = course.description || 'Sem descrição disponível.';
  if (certBtn) { certBtn.classList.add('hidden'); certBtn.classList.remove('flex'); certBtn.disabled = true; }

  var content = document.getElementById('course-content-area');
  var accessPanel = document.getElementById('course-access-panel');
  if (content) content.classList.add('hidden');
  if (accessPanel) accessPanel.classList.add('hidden');
  if (status) { status.textContent = 'Carregando curso…'; status.classList.remove('hidden'); }
  if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); presentCourseLearningModal(); }

  var access = null;
  if (course.is_paid) {
    access = await paidGetCurrentCourseAccess(course.id);
    if (!current()) return;
    course.accessStatus = access ? access.status : null;
    course.hasAccess = !!(access && access.status === 'active');
    if (!course.hasAccess) {
      if (status) status.classList.add('hidden');
      paidSetCourseContentVisibility(false);
      paidRenderAccessPanel(course, access);
      return;
    }
  }

  try {
    course.lessons = await paidLoadProtectedLessons(course.id);
  } catch (error) {
    if (!current()) return;
    console.error('Erro ao carregar conteúdo protegido do curso:', error);
    course.lessons = [];
    if (status) {
      status.textContent = 'Não foi possível carregar as aulas deste curso.';
      var retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'learning-secondary'; retry.textContent = 'Tentar novamente';
      retry.onclick = () => { if (current()) paidOpenCourseModal(encodedCourse); };
      status.appendChild(retry);
    }
    return;
  }
  if (!current()) return;
  if (status) status.classList.add('hidden');
  paidSetCourseContentVisibility(true);
  authorizeCourseLearning(course);
  await renderCourseLessons(course);
  if (!current()) return;
  await updateCertificateButton(course.id, normalizeLessons(course.lessons).length);
}

async function requestCurrentCourseAccess() {
  if (!currentOpenCourse || !currentOpenCourse.is_paid) return;

  var userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user) {
    closeCourseModal();
    openModal('login-modal');
    return;
  }

  var course = currentOpenCourse;
  var current = () => currentOpenCourse === course && getCurrentUserInfo().user?.id === userInfo.user.id;
  var action = document.getElementById('course-access-action');
  if (action) {
    action.disabled = true;
    action.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando...';
  }

  try {
    var existing = await paidGetCurrentCourseAccess(course.id);
    if (!current()) return;
    var payload = {
      course_id: currentOpenCourse.id,
      user_id: userInfo.user.id,
      status: 'pending',
      amount_cents: Number(currentOpenCourse.price_cents || 0),
      access_source: 'manual_request',
      approved_at: null,
      approved_by: null,
      updated_at: new Date().toISOString()
    };

    var result;
    if (existing && (existing.status === 'rejected' || existing.status === 'revoked')) {
      result = await window.supabaseClient
        .from('course_access')
        .update(payload)
        .eq('id', existing.id);
    } else if (existing) {
      paidRenderAccessPanel(currentOpenCourse, existing);
      return;
    } else {
      delete payload.updated_at;
      result = await window.supabaseClient.from('course_access').insert(payload);
    }

    if (result.error) throw result.error;
    if (!current()) return;

    var refreshed = await paidGetCurrentCourseAccess(course.id);
    if (!current()) return;
    currentOpenCourse.accessStatus = refreshed ? refreshed.status : 'pending';
    paidRenderAccessPanel(currentOpenCourse, refreshed || { status: 'pending' });

    if (typeof showToast === 'function') {
      showToast('Solicitação enviada! A liberação será feita pela administração.', 'success');
    }

    await paidLoadCoursesData();
  } catch (error) {
    if (!current()) return;
    console.error('Erro ao solicitar acesso ao curso:', error);
    if (action) action.disabled = false;
    if (typeof showToast === 'function') {
      showToast('Não foi possível enviar a solicitação de acesso.', 'error');
    }
    var refreshed = await paidGetCurrentCourseAccess(course.id);
    if (current()) paidRenderAccessPanel(course, refreshed);
  }
}

var paidCoursesOriginalDownloadCertificate = window.downloadCertificate;

async function paidCoursesDownloadCertificate() {
  var course = currentOpenCourse;
  var owner = getCurrentUserInfo().user?.id;
  if (course && course.is_paid) {
    var access = await paidGetCurrentCourseAccess(course.id);
    if (currentOpenCourse !== course || getCurrentUserInfo().user?.id !== owner) return;
    if (!access || access.status !== 'active') {
      if (typeof showToast === 'function') {
        showToast('Este certificado só fica disponível após a liberação do curso.', 'warning');
      }
      return;
    }
  }

  if (typeof paidCoursesOriginalDownloadCertificate === 'function') {
    return paidCoursesOriginalDownloadCertificate();
  }
}

// Replace the original public course entry points without changing
// progress, player or certificate code.
loadCoursesData = paidLoadCoursesData;
courseCarouselCard = paidCourseCarouselCard;
renderCoursesList = paidRenderCoursesList;
openCourseModal = paidOpenCourseModal;
downloadCertificate = paidCoursesDownloadCertificate;

window.loadCoursesData = paidLoadCoursesData;
window.courseCarouselCard = paidCourseCarouselCard;
window.renderCoursesList = paidRenderCoursesList;
window.openCourseModal = paidOpenCourseModal;
window.downloadCertificate = paidCoursesDownloadCertificate;
window.requestCurrentCourseAccess = requestCurrentCourseAccess;
window.formatCoursePrice = paidCoursesFormatBRL;
