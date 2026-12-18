// Courses module - extracted from script.js without behavior changes.

let ytPlayer = null;

let currentCourseForPlayer = null;

let currentLessonIndexForPlayer = null;

let currentOpenCourse = null;
let courseLearningState = null;
let courseModalOpener = null;
let courseLessonRenderRequest = 0;

async function loadCoursesData() {
  try {
    const courses = await ADPEL.fetch.courses();
    const published = (courses || []).filter(c => c.is_published);
    
    const userInfo = getCurrentUserInfo();
    let progressMap = {};
    if (userInfo.isLoggedIn) {
      const allProgress = await getAllLessonProgress();
      allProgress.forEach(p => {
        if (!progressMap[p.course_id]) progressMap[p.course_id] = new Set();
        progressMap[p.course_id].add(p.lesson_index);
      });
    }
    
    const coursesWithStatus = published.map(course => {
      const lessons = normalizeLessons(course.lessons);
      const total = lessons.length;
      const completedSet = progressMap[course.id] || new Set();
      const completed = completedSet.size;
      
      let status = 'not-started';
      if (total === 0) {
        status = 'completed';
      } else if (completed >= total) {
        status = 'completed';
      } else if (completed > 0) {
        status = 'in-progress';
      }
      
      return { ...course, totalLessons: total, completedLessons: completed, status };
    });
    
    renderCoursesList(coursesWithStatus);
  } catch (e) {
    console.error(e);
  }
}

function courseCarouselCard(course, actionLabel) {
  const lessonsTotal = typeof course.totalLessons === 'number'
    ? course.totalLessons
    : normalizeLessons(course.lessons).length;
  const lessonsDone = typeof course.completedLessons === 'number' ? course.completedLessons : 0;
  const progress = lessonsTotal > 0 ? Math.min(100, Math.round((lessonsDone / lessonsTotal) * 100)) : 100;
  const courseData = encodeInlineJson(course);
  const thumbnailUrl = safeImageUrl(course.thumbnail_url);

  return `
    <div class="min-w-[292px] max-w-[320px] flex-shrink-0 snap-start bg-white rounded-xl shadow-sm overflow-hidden hover:shadow-lg transition group border border-gray-100">
      <div class="relative h-40 bg-gradient-to-br from-blue-500 to-blue-700 cursor-pointer" onclick="if(!getCurrentUserInfo().isLoggedIn){openModal('login-modal');return;} openCourseModal('${courseData}')">
        ${thumbnailUrl
          ? `<img src="${escapeHtml(thumbnailUrl)}" class="w-full h-full object-cover" alt="${escapeHtml(course.title)}">`
          : `<div class="w-full h-full flex items-center justify-center text-white/50"><i class="fas fa-graduation-cap text-5xl"></i></div>`}
        <div class="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent"></div>
        <div class="absolute bottom-3 right-3 bg-white/90 px-2 py-1 rounded text-xs font-bold text-blue-700">${escapeHtml(course.category || 'Curso')}</div>
      </div>
      <div class="p-4">
        <h4 class="font-bold text-gray-800 group-hover:text-blue-600 transition cursor-pointer" onclick="if(!getCurrentUserInfo().isLoggedIn){openModal('login-modal');return;} openCourseModal('${courseData}')">${escapeHtml(course.title)}</h4>
        <p class="text-sm text-gray-500 mt-2 line-clamp-2">${escapeHtml(course.description || 'Sem descricao')}</p>
        <div class="flex items-center justify-between mt-4 text-sm text-gray-600">
          <span class="flex items-center gap-1"><i class="fas fa-user-tie text-xs"></i> ${escapeHtml(course.teacher_name || 'A definir')}</span>
          <span class="flex items-center gap-1"><i class="fas fa-clock text-xs"></i> ${course.duration ? `${course.duration}h` : 'A definir'}</span>
        </div>
        <div class="mt-4">
          <div class="flex justify-between text-xs text-gray-500 mb-1">
            <span>${lessonsDone}/${lessonsTotal} aulas</span>
            <span>${progress}%</span>
          </div>
          <div class="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
            <div class="h-1.5 bg-blue-600 rounded-full" style="width:${progress}%"></div>
          </div>
        </div>
        <button onclick="if(!getCurrentUserInfo().isLoggedIn){openModal('login-modal');return;} openCourseModal('${courseData}')" class="mt-4 w-full py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition">${escapeHtml(actionLabel || 'Assistir')}</button>
      </div>
    </div>
  `;
}

function renderCoursesList(courses) {
  const completedContainer = document.getElementById('courses-completed');
  const inprogressContainer = document.getElementById('courses-inprogress');
  const notstartedContainer = document.getElementById('courses-notstarted');
  const completedSection = document.getElementById('courses-completed-section');
  const inprogressSection = document.getElementById('courses-inprogress-section');
  const notstartedSection = document.getElementById('courses-notstarted-section');
  const emptyState = document.getElementById('courses-empty');
  const carousels = document.getElementById('courses-carousels');

  if (!carousels) return;

  if (!courses || courses.length === 0) {
    if (completedSection) completedSection.classList.add('hidden');
    if (inprogressSection) inprogressSection.classList.add('hidden');
    if (notstartedSection) notstartedSection.classList.add('hidden');
    if (emptyState) emptyState.classList.remove('hidden');
    if (carousels) carousels.classList.add('hidden');
    return;
  }

  if (emptyState) emptyState.classList.add('hidden');
  if (carousels) carousels.classList.remove('hidden');

  const completed = courses.filter(c => c.status === 'completed');
  const inprogress = courses.filter(c => c.status === 'in-progress');
  const notstarted = courses.filter(c => c.status === 'not-started');

  if (completedSection) completedSection.classList.toggle('hidden', completed.length === 0);
  if (inprogressSection) inprogressSection.classList.toggle('hidden', inprogress.length === 0);
  if (notstartedSection) notstartedSection.classList.toggle('hidden', notstarted.length === 0);

  if (completedContainer) completedContainer.innerHTML = completed.map(c => courseCarouselCard(c, 'Revisar')).join('');
  if (inprogressContainer) inprogressContainer.innerHTML = inprogress.map(c => courseCarouselCard(c, 'Continuar')).join('');
  if (notstartedContainer) notstartedContainer.innerHTML = notstarted.map(c => courseCarouselCard(c, 'Assistir')).join('');
}

function normalizeLessons(lessons) {
  if (!lessons) return [];
  if (Array.isArray(lessons)) {
    return lessons.map(normalizeLesson).filter(function(lesson) { return lesson.url; });
  }
  if (typeof lessons === 'string') {
    try {
      return normalizeLessons(JSON.parse(lessons));
    } catch (e) {
      const url = lessons.trim();
      return url ? [{ title: '', url: url }] : [];
    }
  }
  return [];
}

function normalizeLesson(lesson) {
  if (!lesson) return { title: '', url: '' };
  if (typeof lesson === 'string') return { title: '', url: lesson.trim() };
  if (typeof lesson === 'object') {
    return {
      title: String(lesson.title || lesson.name || '').trim(),
      url: String(lesson.url || lesson.video_url || lesson.youtube_url || lesson.link || '').trim()
    };
  }
  return { title: '', url: '' };
}

function parseYouTubeStartTime(value) {
  if (!value) return 0;
  const text = String(value).trim().toLowerCase();
  if (/^\d+$/.test(text)) return Number(text);
  const match = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return 0;
  return (Number(match[1]) || 0) * 3600 + (Number(match[2]) || 0) * 60 + (Number(match[3]) || 0);
}

function normalizeYouTubeUrl(url) {
  if (!url) return null;
  const rawUrl = String(url).trim();
  if (!rawUrl) return null;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathParts = parsed.pathname.split('/').filter(Boolean);
  let videoId = '';

  if (hostname === 'youtu.be') {
    videoId = pathParts[0] || '';
  } else if (hostname === 'youtube.com' || hostname === 'm.youtube.com' || hostname === 'music.youtube.com') {
    if (pathParts[0] === 'watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (['embed', 'shorts', 'live', 'v'].includes(pathParts[0])) {
      videoId = pathParts[1] || '';
    }
  }

  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  const startSeconds = parseYouTubeStartTime(parsed.searchParams.get('t') || parsed.searchParams.get('start'));
  const watchUrl = new URL('https://www.youtube.com/watch');
  watchUrl.searchParams.set('v', videoId);
  if (startSeconds > 0) watchUrl.searchParams.set('t', String(startSeconds));

  return {
    videoId,
    startSeconds,
    watchUrl: watchUrl.toString(),
    embedUrl: `https://www.youtube.com/embed/${videoId}`
  };
}

function extractYouTubeID(url) {
  const normalized = normalizeYouTubeUrl(url);
  return normalized ? normalized.videoId : null;
}

function getYouTubePlayerOrigin() {
  if (!window.location || !/^https?:$/.test(window.location.protocol)) return '';
  return window.location.origin;
}

function buildYouTubeEmbedUrl(video) {
  const embedUrl = new URL(video.embedUrl);
  embedUrl.searchParams.set('enablejsapi', '1');
  embedUrl.searchParams.set('autoplay', '1');
  embedUrl.searchParams.set('rel', '0');
  embedUrl.searchParams.set('playsinline', '1');
  if (video.startSeconds > 0) embedUrl.searchParams.set('start', String(video.startSeconds));
  const origin = getYouTubePlayerOrigin();
  if (origin) embedUrl.searchParams.set('origin', origin);
  return embedUrl.toString();
}

function renderYouTubeFallback(wrapper, video) {
  if (!wrapper) return;
  wrapper.replaceChildren();

  const content = document.createElement('div');
  content.className = 'course-video-fallback';

  const icon = document.createElement('i');
  icon.className = 'fab fa-youtube text-4xl text-red-500';
  const message = document.createElement('p');
  message.className = 'font-medium';
  message.textContent = 'Não foi possível reproduzir este vídeo aqui.';
  content.append(icon, message);

  if (video && video.watchUrl) {
    const link = document.createElement('a');
    link.href = video.watchUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'learning-secondary';
    link.textContent = 'Assistir no YouTube';
    content.appendChild(link);
  }

  wrapper.appendChild(content);
}

function createYouTubeIframe(wrapper, iframeId, video, title) {
  wrapper.replaceChildren();
  const iframe = document.createElement('iframe');
  iframe.id = iframeId;
  iframe.src = buildYouTubeEmbedUrl(video);
  iframe.title = title;
  iframe.className = 'w-full h-full border-0';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
  iframe.allowFullscreen = true;
  wrapper.appendChild(iframe);
  return iframe;
}

async function getLessonProgress(courseId,options) {
  const userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user) return [];
  try {
    const { data, error } = await window.supabaseClient
      .from('user_lesson_progress')
      .select('lesson_index')
      .eq('completed', true)
      .eq('user_id', userInfo.user.id)
      .eq('course_id', courseId);
    if (error) throw error;
    return data ? data.map(d => d.lesson_index) : [];
  } catch (e) {
    console.error('Erro ao buscar progresso:', e);
    if(options?.strict)throw e;
    return [];
  }
}

function isLessonCompleted(completedIndexes, index) {
  return completedIndexes.includes(index);
}

async function getAllLessonProgress(options) {
  const userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user) return [];
  try {
    const { data, error } = await window.supabaseClient
      .from('user_lesson_progress')
      .select('course_id, lesson_index')
      .eq('completed', true)
      .eq('user_id', userInfo.user.id);
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.error('Erro ao buscar progresso geral:', e);
    if(options?.strict)throw e;
    return [];
  }
}

// Automatic completion is idempotent; manual toggle remains available.
const lessonProgressPending=new Map();
async function toggleLessonComplete(courseId,index,options={}) {
  const userInfo=getCurrentUserInfo();
  if(!userInfo.isLoggedIn||!userInfo.user){showToast('Faça login para salvar seu progresso.','warning');return;}
  const uid=userInfo.user.id,course=currentOpenCourse;
  const totalLessons=course?.id===courseId?normalizeLessons(course.lessons).length:0;
  if(!Number.isInteger(index)||index<0||index>=totalLessons)return;
  const key=JSON.stringify([uid,courseId,index]);
  if(lessonProgressPending.has(key))return lessonProgressPending.get(key);
  const sameUser=()=>getCurrentUserInfo().user?.id===uid;
  const sameCourse=()=>sameUser()&&currentOpenCourse===course;
  const completeOnly=options.completeOnly===true;
  const task=(async()=>{
    try{
      const client=window.supabaseClient;
      const {data:existing,error:fetchError}=await client.from('user_lesson_progress').select('id,completed')
        .eq('user_id',uid).eq('course_id',courseId).eq('lesson_index',index).maybeSingle();
      if(fetchError)throw fetchError;
      if(!sameCourse())return;
      if(existing?.completed===true){
        if(completeOnly)return;
        const {error}=await client.from('user_lesson_progress').delete().eq('id',existing.id).eq('user_id',uid);
        if(error)throw error;
        if(sameUser())showToast('Aula marcada como pendente.','info');
      }else{
        const before=await getLessonProgress(courseId,{strict:true});
        if(!sameCourse())return;
        const payload={user_id:uid,course_id:courseId,lesson_index:index,completed:true,completed_at:new Date().toISOString()};
        const result=existing
          ? await client.from('user_lesson_progress').update({completed:true,completed_at:payload.completed_at}).eq('id',existing.id).eq('user_id',uid)
          : await client.from('user_lesson_progress').insert([payload]);
        if(result.error)throw result.error;
        if(!sameUser())return;
        const done=new Set(before.filter(i=>Number.isInteger(i)&&i>=0&&i<totalLessons));
        done.add(index);
        if(window.ADPELJourney?.registerLessonWatched)window.ADPELJourney.registerLessonWatched(courseId,index);
        if(done.size===totalLessons&&window.ADPELJourney?.registerCourseCompleted)window.ADPELJourney.registerCourseCompleted(courseId);
        showToast('Aula concluída!','success');
      }
      if(sameCourse()){
        await renderCourseLessons(course);
        if(sameCourse())await updateCertificateButton(courseId,totalLessons);
      }
    }catch(error){
      console.error('Erro ao atualizar progresso:',error);
      if(sameUser())showToast('Erro ao salvar progresso. Tente novamente.','error');
    }
  })().finally(()=>{if(lessonProgressPending.get(key)===task)lessonProgressPending.delete(key);});
  lessonProgressPending.set(key,task);
  return task;
}

// Presentation state is scoped to the actual authorized course and signed-in account.
function courseLearningCurrent(course) {
  return courseLearningState && courseLearningState.course === course &&
    currentOpenCourse === course && getCurrentUserInfo().user?.id === courseLearningState.owner;
}

function courseLearningStorage() {
  try { return window.localStorage; } catch (_) { return null; }
}

function resetCourseLearning(course, owner) {
  const modal = document.getElementById('course-modal');
  if (modal?.classList.contains('hidden')) courseModalOpener = document.activeElement;
  ++courseLessonRenderRequest;
  invalidateCoursePlayer();
  courseLearningState = { course, owner, authorized: false, activeIndex: null, completed: [], progressKnown: false };
  const wrapper = document.getElementById('course-video-wrapper');
  if (wrapper) { wrapper.classList.add('hidden'); wrapper.replaceChildren(); }
  document.getElementById('course-playing-panel')?.classList.add('hidden');
  document.getElementById('course-overview')?.classList.remove('hidden');
  document.getElementById('course-resume-action')?.classList.add('hidden');
  document.getElementById('course-lessons-container')?.replaceChildren();
  document.getElementById('course-no-lessons')?.classList.add('hidden');
  document.getElementById('course-lessons-status')?.classList.add('hidden');
  const description = document.getElementById('course-description-panel');
  if (description) description.open = true;
  const cover = document.getElementById('course-overview-image');
  if (cover) {
    cover.classList.add('hidden');
    cover.removeAttribute('src');
    const imageUrl = safeImageUrl(course.thumbnail_url);
    if (imageUrl) {
      cover.onerror = () => cover.classList.add('hidden');
      cover.onload = () => { if (courseLearningCurrent(course) && cover.getAttribute('src') === imageUrl) cover.classList.remove('hidden'); };
      cover.src = imageUrl;
    }
  }
  const percent = document.getElementById('course-progress-percent');
  const ring = document.getElementById('course-progress-ring');
  const detail = document.getElementById('course-progress-detail');
  if (percent) percent.textContent = '—';
  if (ring) ring.style.setProperty('--course-percent', '0%');
  if (detail) detail.textContent = 'Carregando progresso…';
}

function presentCourseLearningModal() {
  restorePageScroll();
  document.body.style.overflow = 'hidden';
  const dialog = document.querySelector('#course-modal > .course-learning-dialog');
  if (dialog) dialog.scrollTop = 0;
  document.getElementById('course-modal-close')?.focus({ preventScroll: true });
}

function authorizeCourseLearning(course) {
  if (courseLearningCurrent(course)) courseLearningState.authorized = true;
}

function updateCoursePlayingInfo(course) {
  if (!courseLearningCurrent(course) || !courseLearningState.authorized) return;
  const index = courseLearningState.activeIndex;
  const lessons = normalizeLessons(course.lessons);
  if (!Number.isInteger(index) || !lessons[index]) return;
  const title = document.getElementById('course-player-title');
  const position = document.getElementById('course-player-position');
  const status = document.getElementById('course-player-status');
  if (title) title.textContent = lessons[index].title || `Aula ${index + 1}`;
  if (position) position.textContent = `Aula ${index + 1} de ${lessons.length}`;
  const finished = courseLearningState.completed.includes(index);
  if (status) {
    status.textContent = !courseLearningState.progressKnown ? 'Progresso indisponível' : finished ? 'Aula concluída' : 'A conclusão é registrada ao terminar o vídeo no aplicativo.';
    status.classList.toggle('is-completed', finished && courseLearningState.progressKnown);
  }
  const previous = document.getElementById('course-player-prev');
  const next = document.getElementById('course-player-next');
  if (previous) { previous.disabled = index === 0; previous.onclick = () => showCourseLesson(course, index - 1); }
  if (next) { next.disabled = index >= lessons.length - 1; next.onclick = () => showCourseLesson(course, index + 1); }
  const overview = document.getElementById('course-player-overview');
  if (overview) overview.onclick = () => showCourseOverview(course);

  document.querySelectorAll('#course-lessons-container [data-lesson-index]').forEach(button => {
    const active = Number(button.dataset.lessonIndex) === index;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    const label = button.querySelector('small');
    if (label) label.textContent = courseLearningState.completed.includes(Number(button.dataset.lessonIndex)) ? 'Concluída' : active ? 'Aula selecionada' : 'Assistir aula';
  });
}

function showCourseOverview(course) {
  if (!courseLearningCurrent(course) || !courseLearningState.authorized) return;
  invalidateCoursePlayer();
  courseLearningState.activeIndex = null;
  const wrapper = document.getElementById('course-video-wrapper');
  if (wrapper) { wrapper.classList.add('hidden'); wrapper.replaceChildren(); }
  document.getElementById('course-playing-panel')?.classList.add('hidden');
  document.getElementById('course-overview')?.classList.remove('hidden');
  document.querySelectorAll('#course-lessons-container [data-lesson-index]').forEach(button => {
    button.classList.remove('is-active'); button.removeAttribute('aria-current');
    const label = button.querySelector('small');
    if (label) label.textContent = courseLearningState.completed.includes(Number(button.dataset.lessonIndex)) ? 'Concluída' : 'Assistir aula';
  });
  refreshCourseLearningSummary(course);
  document.getElementById('course-resume-action')?.focus({ preventScroll: true });
  document.getElementById('course-overview')?.scrollIntoView({ block: 'start', behavior: 'auto' });
}

function showCourseLesson(course, index) {
  if (!courseLearningCurrent(course) || !courseLearningState.authorized) return;
  const lessons = normalizeLessons(course.lessons);
  if (!Number.isInteger(index) || index < 0 || index >= lessons.length) return;
  const lesson = lessons[index];
  courseLearningState.activeIndex = index;
  const video = normalizeYouTubeUrl(lesson.url);
  // Record only a deliberate opening of a valid supported video, and only after access.
  if (video) window.ADPELCourseLearning.recordLesson(courseLearningStorage(), courseLearningState.owner, String(course.id), index);
  document.getElementById('course-overview')?.classList.add('hidden');
  const player = document.getElementById('course-playing-panel');
  player?.classList.remove('hidden');
  const description = document.getElementById('course-description-panel');
  if (description) description.open = false;
  const wrapper = document.getElementById('course-video-wrapper');
  if (wrapper) {
    wrapper.classList.remove('hidden');
    if (video) loadYouTubePlayer(video, course.id, index, lesson.title || `Aula ${index + 1}`);
    else { invalidateCoursePlayer(); renderYouTubeFallback(wrapper, null); }
  }
  updateCoursePlayingInfo(course);
  player?.scrollIntoView({ block: 'start', behavior: 'auto' });
  const title = document.getElementById('course-player-title');
  title?.setAttribute('tabindex', '-1');
  title?.focus({ preventScroll: true });
}

function refreshCourseLearningSummary(course) {
  if (!courseLearningCurrent(course) || !courseLearningState.authorized) return;
  const state = courseLearningState;
  const lessons = normalizeLessons(course.lessons);
  const metrics = window.ADPELCourseLearning.progress(lessons.length, state.completed);
  const percent = document.getElementById('course-progress-percent');
  const ring = document.getElementById('course-progress-ring');
  const detail = document.getElementById('course-progress-detail');
  const resume = document.getElementById('course-resume-action');
  const resumeLabel = document.getElementById('course-resume-label');
  const count = document.getElementById('course-lessons-count');
  if (percent) percent.textContent = state.progressKnown && metrics.total ? metrics.percent + '%' : '—';
  if (ring) ring.style.setProperty('--course-percent', (state.progressKnown ? metrics.percent : 0) + '%');
  if (detail) detail.textContent = !metrics.total ? 'Nenhuma aula publicada' : state.progressKnown ? metrics.done + ' de ' + metrics.total + ' aulas concluídas' : 'Progresso indisponível. Você ainda pode assistir às aulas.';
  if (count) count.textContent = metrics.total + (metrics.total === 1 ? ' aula' : ' aulas');
  const last = window.ADPELCourseLearning.lastLesson(courseLearningStorage(), state.owner, String(course.id), lessons.length);
  const recommended = window.ADPELCourseLearning.recommendation(lessons.length, state.completed, last);
  if (resume) {
    resume.classList.toggle('hidden', recommended === null);
    resume.onclick = recommended === null ? null : () => showCourseLesson(course, recommended);
    if (resumeLabel && recommended !== null) {
      const action = metrics.total > 0 && state.progressKnown && metrics.done === metrics.total ? 'Rever' : metrics.done || last !== null ? 'Continuar na' : 'Começar';
      resumeLabel.textContent = action + ' aula ' + (recommended + 1);
    }
  }
  if (state.progressKnown && typeof paidSyncCatalogProgress === 'function') paidSyncCatalogProgress(course, metrics, state.owner);
  updateCoursePlayingInfo(course);
}

async function renderCourseLessons(course) {
  const lessonsContainer = document.getElementById('course-lessons-container');
  const noLessonsEl = document.getElementById('course-no-lessons');
  const lessonStatus = document.getElementById('course-lessons-status');
  if (!lessonsContainer || !courseLearningCurrent(course) || !courseLearningState.authorized) return;

  const request = ++courseLessonRenderRequest;
  const lessons = normalizeLessons(course.lessons);
  if (noLessonsEl) noLessonsEl.classList.toggle('hidden', lessons.length > 0);
  if (lessonStatus && !lessonsContainer.children.length && lessons.length) {
    lessonStatus.textContent = 'Carregando progresso…';
    lessonStatus.classList.remove('hidden');
  }

  let completedIndexes = [], known = true;
  try { if (lessons.length) completedIndexes = await getLessonProgress(course.id, { strict: true }); }
  catch (_) { known = false; }
  if (request !== courseLessonRenderRequest || !courseLearningCurrent(course)) return;

  const metrics = window.ADPELCourseLearning.progress(lessons.length, completedIndexes);
  courseLearningState.completed = [...metrics.completed];
  courseLearningState.progressKnown = known;
  if (lessonStatus) {
    lessonStatus.classList.toggle('hidden', known || !lessons.length);
    if (!known) {
      lessonStatus.textContent = 'Progresso indisponível.';
      const retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = 'Tentar novamente'; retry.className = 'learning-secondary';
      retry.onclick = () => renderCourseLessons(course).then(() => {
        if (courseLearningCurrent(course)) updateCertificateButton(course.id, lessons.length);
      });
      lessonStatus.appendChild(retry);
    }
  }
  lessonsContainer.replaceChildren();
  lessons.forEach((lesson, index) => {
    const completed = metrics.completed.has(index);
    const active = courseLearningState.activeIndex === index;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'course-lesson-row' + (completed ? ' is-completed' : '') + (active ? ' is-active' : '');
    item.dataset.lessonIndex = String(index);
    if (active) item.setAttribute('aria-current', 'step');
    item.innerHTML = '<span class="course-lesson-number">' + (completed ? '<i class="fas fa-check" aria-hidden="true"></i>' : String(index + 1).padStart(2,'0')) + '</span>' +
      '<span class="course-lesson-text"><strong>' + escapeHtml(lesson.title || `Aula ${index + 1}`) + '</strong><small>' +
      (completed ? 'Concluída' : active ? 'Aula selecionada' : 'Assistir aula') + '</small></span>' +
      '<i class="fas fa-play course-lesson-play" aria-hidden="true"></i>';
    item.addEventListener('click', () => showCourseLesson(course, index));
    lessonsContainer.appendChild(item);
  });
  refreshCourseLearningSummary(course);
}

async function openCourseModal(encodedCourse) {
  let course;
  try {
    course = JSON.parse(decodeURIComponent(encodedCourse));
  } catch (e) {
    console.error('Erro ao abrir curso:', e);
    return;
  }

  const info = getCurrentUserInfo();
  if (!info.isLoggedIn || !info.user) { openModal('login-modal'); return; }
  currentOpenCourse = course;
  resetCourseLearning(course, info.user.id);
  authorizeCourseLearning(course);
  document.getElementById('course-content-area')?.classList.remove('hidden');

  const modal = document.getElementById('course-modal');
  const titleEl = document.getElementById('course-modal-title');
  const teacherEl = document.getElementById('course-modal-teacher');
  const descEl = document.getElementById('course-modal-description');
  const videoWrapper = document.getElementById('course-video-wrapper');

  if (titleEl) titleEl.textContent = course.title || 'Curso';
  if (teacherEl) teacherEl.textContent = course.teacher_name ? `Professor: ${course.teacher_name}` : 'Professor: A definir';
  if (descEl) descEl.textContent = course.description || 'Sem descrição disponível.';

  // Reset video
  if (videoWrapper) videoWrapper.classList.add('hidden');
  invalidateCoursePlayer();

  await renderCourseLessons(course);
  await updateCertificateButton(course.id, normalizeLessons(course.lessons).length);

  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    presentCourseLearningModal();
  }
}

function closeCourseModal() {
  const modal = document.getElementById('course-modal');
  const wrapper = document.getElementById('course-video-wrapper');
  const state = courseLearningState;
  const opener = courseModalOpener;
  ++courseLessonRenderRequest;
  invalidateCoursePlayer();
  if (wrapper) { wrapper.classList.add('hidden'); wrapper.replaceChildren(); }
  document.getElementById('course-lessons-container')?.replaceChildren();
  document.getElementById('course-content-area')?.classList.add('hidden');
  document.getElementById('course-access-panel')?.classList.add('hidden');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.body.style.overflow = '';
  }
  currentOpenCourse = null;
  courseLearningState = null;
  courseModalOpener = null;
  if (state && getCurrentUserInfo().user?.id === state.owner) {
    const refreshed = typeof paidRefreshCatalogAfterCourse === 'function' && paidRefreshCatalogAfterCourse(state.owner, state.course.id);
    if (!refreshed && opener?.isConnected) opener.focus({ preventScroll: true });
  }
}

let coursePlayerRequest = 0;
function invalidateCoursePlayer() {
  ++coursePlayerRequest;
  currentCourseForPlayer=null;
  currentLessonIndexForPlayer=null;
  if (ytPlayer && ytPlayer.destroy) ytPlayer.destroy();
  ytPlayer=null;
}
async function loadYouTubePlayer(video, courseId, lessonIndex, lessonTitle) {
  const normalizedVideo = typeof video === 'string'
    ? normalizeYouTubeUrl(/^[A-Za-z0-9_-]{11}$/.test(video) ? `https://youtu.be/${video}` : video)
    : video;
  const wrapper = document.getElementById('course-video-wrapper');
  const course=currentOpenCourse;
  if (!course || course.id!==courseId || !wrapper) return;
  invalidateCoursePlayer();
  const request=coursePlayerRequest;
  const owner=getCurrentUserInfo().user?.id || null;
  const current=()=>request===coursePlayerRequest && currentOpenCourse===course && (getCurrentUserInfo().user?.id||null)===owner;
  if (!normalizedVideo) {renderYouTubeFallback(wrapper,null);return;}
  wrapper.replaceChildren();
  const status=document.createElement('p');
  status.className='p-6 text-center text-white';
  status.setAttribute('role','status');
  status.textContent='Carregando vídeo…';
  wrapper.appendChild(status);
  try {
    await window.ADPELOptional.load('youtube');
    if (!current()) return;
    currentCourseForPlayer=courseId;
    currentLessonIndexForPlayer=lessonIndex;
    const iframe=createYouTubeIframe(wrapper,'yt-player',normalizedVideo,`Aula em vídeo: ${lessonTitle || 'Curso'}`);
    ytPlayer = new window.YT.Player(iframe,{
      events:{
        onStateChange:event=>{if(current())onPlayerStateChange(event);},
        onError:event=>{
          if (!current()) return;
          console.warn('Falha no player do YouTube:',{code:event.data,videoId:normalizedVideo.videoId});
          invalidateCoursePlayer();
          renderYouTubeFallback(wrapper,normalizedVideo);
        }
      }
    });
  } catch(error) {
    if (!current()) return;
    invalidateCoursePlayer();
    renderYouTubeFallback(wrapper,normalizedVideo);
    const retry=document.createElement('button');
    retry.type='button';retry.className='mt-3 px-4 py-3 rounded-lg bg-blue-700 text-white';
    retry.textContent='Tentar novamente';
    retry.onclick=()=>{if(currentOpenCourse===course && (getCurrentUserInfo().user?.id||null)===owner)loadYouTubePlayer(normalizedVideo,courseId,lessonIndex,lessonTitle);};
    (wrapper.firstElementChild || wrapper).appendChild(retry);
  }
}

function onPlayerStateChange(event) {
  if (event.data === YT.PlayerState.ENDED) {
    if (currentCourseForPlayer !== null && currentLessonIndexForPlayer !== null) {
      toggleLessonComplete(currentCourseForPlayer,currentLessonIndexForPlayer,{completeOnly:true});
    }
  }
}

async function updateCertificateButton(courseId, totalLessons) {
  const btn = document.getElementById('course-cert-btn');
  const course = currentOpenCourse;
  const owner = getCurrentUserInfo().user?.id;
  if (!btn || course?.id !== courseId || !owner) return;
  if (totalLessons < 1) { btn.classList.add('hidden'); btn.disabled = true; return; }
  let completedIndexes;
  try { completedIndexes = await getLessonProgress(courseId, { strict: true }); }
  catch (_) {
    if (currentOpenCourse === course && getCurrentUserInfo().user?.id === owner) {
      btn.classList.remove('hidden');
      btn.disabled = true;
      btn.classList.remove('is-earned');
      btn.innerHTML = '<i class="fas fa-circle-info" aria-hidden="true"></i> <span>Progresso indisponível</span>';
    }
    return;
  }
  if (currentOpenCourse !== course || getCurrentUserInfo().user?.id !== owner) return;
  const metrics = window.ADPELCourseLearning.progress(totalLessons, completedIndexes);
  const allCompleted = metrics.total > 0 && metrics.done === metrics.total;
  btn.classList.remove('hidden');
  btn.disabled = !allCompleted;
  btn.classList.toggle('is-earned', allCompleted);
  if (allCompleted) btn.innerHTML = '<i class="fas fa-award" aria-hidden="true"></i> <span>Baixar certificado</span>';
  else {
    const remaining = metrics.total - metrics.done;
    btn.innerHTML = `<i class="fas fa-lock" aria-hidden="true"></i> <span>Certificado · faltam ${remaining} aula${remaining !== 1 ? 's' : ''}</span>`;
  }
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const modal = document.getElementById('course-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  if (['certificate-view-modal','login-modal','register-modal','oferta-modal','contribution-modal'].some(id => {
    const other = document.getElementById(id); return other && !other.classList.contains('hidden');
  })) return;
  const controls = [...modal.querySelectorAll('button, summary, iframe, a[href], select, input')]
    .filter(control => !control.disabled && control.getClientRects().length > 0);
  if (!controls.length) return;
  if (event.shiftKey && (document.activeElement === controls[0] || !modal.contains(document.activeElement))) {
    event.preventDefault(); controls[controls.length - 1].focus();
  } else if (!event.shiftKey && (document.activeElement === controls[controls.length - 1] || !modal.contains(document.activeElement))) {
    event.preventDefault(); controls[0].focus();
  }
});

let certificateIssueBusy = false;
async function downloadCertificate() {
  if (!currentOpenCourse || certificateIssueBusy) return;
  const courseId = currentOpenCourse.id;
  const userInfo = getCurrentUserInfo();
  if (!userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) {
    showToast('Entre na sua conta para emitir o certificado.', 'warning');
    return;
  }
  const uid = userInfo.user.id;
  const button = document.getElementById('course-cert-btn');
  certificateIssueBusy = true;
  if (button) button.disabled = true;
  try {
    const client = window.supabaseClient;
    const readIssued = () => client.from('certificates').select('*').eq('user_id',uid).eq('course_id',courseId).order('created_at',{ascending:true}).limit(1).maybeSingle();
    let result = await readIssued();
    if (result.error) throw result.error;
    if (!result.data) {
      // Keep master users' own learning flow consistent with ordinary users.
      const course = currentOpenCourse;
      if (course?.id !== courseId || getCurrentUserInfo().user?.id !== uid) return;
      const total = normalizeLessons(course.lessons).length;
      const done = new Set((await getLessonProgress(courseId)).filter(i => Number.isInteger(i) && i >= 0 && i < total));
      if (getCurrentUserInfo().user?.id !== uid || currentOpenCourse?.id !== courseId) return;
      if (total < 1 || done.size !== total) {
        showToast('Complete todas as aulas para baixar o certificado.','warning');
        return;
      }
      const title = course.certificate_title || course.title || 'Certificado de conclusão';
      const description = course.certificate_description || 'Concluiu o curso "' + course.title + '" com êxito.';
      const issued = await client.from('certificates').insert({
        user_id:uid, course_id:courseId, title, description, certificate_type:'curso',
        certificate_data:{user_name:userInfo.profile?.full_name || userInfo.user.email || 'Estudante',course_title:course.title,course_duration:course.duration,description}
      }).select('*').single();
      if (issued.error && issued.error.code === '23505') result = await readIssued();
      else result = issued;
    }
    if (result.error || !result.data || !result.data.id) throw result.error || new Error('Emissão não confirmada.');
    if (getCurrentUserInfo().user?.id !== uid || currentOpenCourse?.id !== courseId) return;
    // Render exclusively from the persisted certificate; never print a client-generated fallback.
    renderIssuedCertificate(result.data);
    showToast('Certificado disponível no seu histórico.', 'success');
  } catch (error) {
    console.warn('Emissão do certificado não confirmada:',error);
    showToast(error && error.code === '42501' ? 'Conclua todas as aulas e confira seu acesso e nome no perfil.' : 'Não foi possível emitir o certificado. Tente novamente.','warning');
  } finally {
    certificateIssueBusy=false;
    if (button && currentOpenCourse?.id === courseId) {
      try { await updateCertificateButton(courseId,normalizeLessons(currentOpenCourse.lessons).length); } catch (error) { button.disabled=false; }
    }
  }
}

// Bloquear orientação para landscape quando vídeo entrar em tela cheia
['fullscreenchange', 'webkitfullscreenchange'].forEach(eventName => {
  document.addEventListener(eventName, async () => {
    const fsElement = document.fullscreenElement || document.webkitFullscreenElement;
    const isCourseModalOpen = document.getElementById('course-modal') && !document.getElementById('course-modal').classList.contains('hidden');
    if (fsElement && isCourseModalOpen) {
      if (screen.orientation && screen.orientation.lock) {
        try { await screen.orientation.lock('landscape'); } catch (e) { console.log('Orientação não pôde ser travada.'); }
      }
    } else if (!fsElement) {
      if (screen.orientation && screen.orientation.unlock) {
        try { await screen.orientation.unlock(); } catch (e) {}
      }
    }
  });
});

Object.assign(window, {
  loadCoursesData,
  courseCarouselCard,
  renderCoursesList,
  normalizeLessons,
  normalizeLesson,
  normalizeYouTubeUrl,
  extractYouTubeID,
  buildYouTubeEmbedUrl,
  getLessonProgress,
  isLessonCompleted,
  getAllLessonProgress,
  toggleLessonComplete,
  renderCourseLessons,
  openCourseModal,
  closeCourseModal,
  loadYouTubePlayer,
  onPlayerStateChange,
  updateCertificateButton,
  downloadCertificate
});
