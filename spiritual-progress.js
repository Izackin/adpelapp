// ============================================================
// Minha Caminhada - progresso espiritual gamificado da ADPEL.
// Mantem a pontuacao no Supabase e falha de forma silenciosa
// quando a tabela ainda nao foi criada, para preservar o app.
// ============================================================

(function () {
  'use strict';

  var LEVELS = [
    { level: 1, title: 'Discípulo', minXp: 0, icon: 'fa-seedling', tone: 'copper' },
    { level: 2, title: 'Aprendiz da Palavra', minXp: 100, icon: 'fa-book-open', tone: 'copper' },
    { level: 3, title: 'Semeador', minXp: 250, icon: 'fa-leaf', tone: 'silver' },
    { level: 4, title: 'Caminhante', minXp: 500, icon: 'fa-route', tone: 'silver' },
    { level: 5, title: 'Perseverante', minXp: 850, icon: 'fa-fire', tone: 'gold' },
    { level: 6, title: 'Edificador', minXp: 1300, icon: 'fa-hammer', tone: 'gold' },
    { level: 7, title: 'Guardião da Palavra', minXp: 1850, icon: 'fa-shield-halved', tone: 'sapphire' },
    { level: 8, title: 'Inspirador', minXp: 2500, icon: 'fa-lightbulb', tone: 'sapphire' },
    { level: 9, title: 'Farol da Jornada', minXp: 3300, icon: 'fa-star', tone: 'royal' },
    { level: 10, title: 'Embaixador da Jornada', minXp: 4300, icon: 'fa-crown', tone: 'royal' }
  ];

  var MEDALS = [
    { id: 'first_read', title: 'Primeira Leitura', icon: 'fa-book-bible', earned: function (p) { return p.bible_reads >= 1 || p.bible_chapters >= 1; } },
    { id: 'chapters_10', title: '10 capítulos', icon: 'fa-list-ol', earned: function (p) { return p.bible_chapters >= 10; }, target: 10, field: 'bible_chapters' },
    { id: 'chapters_100', title: '100 capítulos', icon: 'fa-book-open-reader', earned: function (p) { return p.bible_chapters >= 100; }, target: 100, field: 'bible_chapters' },
    { id: 'first_course', title: 'Primeiro Curso', icon: 'fa-graduation-cap', earned: function (p) { return p.courses_completed >= 1; } },
    { id: 'streak_7', title: '7 dias consecutivos', icon: 'fa-fire', earned: function (p) { return p.longest_streak >= 7 || p.streak_days >= 7; }, target: 7, field: 'streak_days' },
    { id: 'streak_30', title: '30 dias consecutivos', icon: 'fa-fire-flame-curved', earned: function (p) { return p.longest_streak >= 30 || p.streak_days >= 30; }, target: 30, field: 'streak_days' },
    { id: 'streak_100', title: '100 dias consecutivos', icon: 'fa-award', earned: function (p) { return p.longest_streak >= 100 || p.streak_days >= 100; }, target: 100, field: 'streak_days' }
  ];

  var currentProgressCache = null;
  var journeySession = null;
  var JOURNEY_REFRESH_MS = 60000;

  function journeyDay() {
    var parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    var values = {};
    parts.forEach(function(part){values[part.type]=part.value;});
    return values.year + '-' + values.month + '-' + values.day;
  }

  function resetJourneySession() {
    journeySession = null;
    currentProgressCache = null;
    dailyChallengesCache = [];
    dailySummaryCache = {completed_count:0,total_count:0,day_completed:false,completion_xp:0};
    dailyChallengesLoadError = null;
    progressTableUnavailable = false;
    challengeTableUnavailable = false;
  }

  function getJourneySession(uid) {
    if (!journeySession || journeySession.uid !== uid) {
      var hadPreviousSession=!!journeySession;
      resetJourneySession();
      journeySession = {uid:uid,tail:Promise.resolve(),initPending:null,visitDay:'',loadedAt:0,profile:null,profileAt:0};
      if (hadPreviousSession) renderJourneyWidgets(null);
    }
    return journeySession;
  }

  function isCurrentJourneySession(state) {
    if (journeySession !== state) return false;
    if (typeof getCurrentUserInfo !== 'function') return true;
    var info = getUserInfo();
    return !!(info.isLoggedIn && info.user && info.user.id === state.uid);
  }

  async function verifyJourneySession(state) {
    if (!isCurrentJourneySession(state)) return false;
    if (typeof getCurrentUserInfo === 'function') return true;
    var info = await resolveUserInfo();
    return journeySession === state && !!(info.isLoggedIn && info.user && info.user.id === state.uid);
  }

  function enqueueJourney(state, fn) {
    var task = state.tail.then(async function(){
      if (!(await verifyJourneySession(state))) return null;
      return fn();
    });
    state.tail = task.catch(function(){});
    return task;
  }
  var rankingCache = [];
  var progressTableUnavailable = false;
  var challengeTableUnavailable = false;
  var dailyChallengesCache = [];
  var dailyChallengesLoadError = null;
  var dailySummaryCache = {
    completed_count: 0,
    total_count: 0,
    day_completed: false,
    completion_xp: 0
  };

  function getUserInfo() {
    if (typeof getCurrentUserInfo !== 'function') return { isLoggedIn: false };
    return getCurrentUserInfo();
  }

  async function resolveUserInfo() {
    var existing = getUserInfo();
    if (typeof getCurrentUserInfo === 'function') return existing;
    if (existing.isLoggedIn && existing.user) return existing;
    if (!window.ADPEL || !window.ADPEL.auth || typeof window.ADPEL.auth.getSession !== 'function') {
      return existing;
    }

    try {
      var session = await window.ADPEL.auth.getSession();
      if (!session || !session.user) return existing;
      return {
        isLoggedIn: true,
        user: session.user,
        profile: {
          full_name: session.user.user_metadata && session.user.user_metadata.full_name
        },
        isMaster: false
      };
    } catch (error) {
      return existing;
    }
  }

  function defaultProgress(userInfo) {
    var profile = userInfo.profile || {};
    var user = userInfo.user || {};
    return {
      user_id: user.id,
      user_name: profile.full_name || user.email || 'Membro',
      avatar: profile.avatar_url || profile.avatar || '',
      church_id: profile.church_id || null,
      total_points: 0,
      streak_days: 0,
      longest_streak: 0,
      bible_reads: 0,
      bible_chapters: 0,
      bible_books: 0,
      hymns_opened: 0,
      courses_completed: 0,
      prayers_made: 0,
      offerings: 0,
      missions_completed: 0,
      level: 1,
      xp: 0,
      last_activity: null
    };
  }

  async function loadJourneyProfile(userId) {
    if (!userId || !window.supabaseClient) return null;
    var profileColumns = 'id, full_name, public_name, avatar_url';
    try {
      var result = await window.supabaseClient
        .from('profiles')
        .select(profileColumns)
        .eq('id', userId)
        .maybeSingle();
      if (result.error) throw result.error;
      return result.data || null;
    } catch (error) {
      console.warn('[Minha Caminhada] Nao foi possivel carregar o perfil:', error);
      return null;
    }
  }

  function applyJourneyProfile(progress, profile) {
    if (!progress || !profile) return progress;
    var avatar = profile.avatar_url || profile.photo_url || '';
    if (avatar) progress.avatar = avatar;
    progress.user_name = profile.public_name || profile.full_name || progress.user_name || 'Membro';
    return progress;
  }

  function normalizeProgress(progress) {
    var userInfo = getUserInfo();
    var base = defaultProgress(userInfo);
    return Object.assign(base, progress || {});
  }

  function getLevelInfo(xp) {
    var safeXp = Math.max(0,Number(xp) || 0);
    var current = LEVELS[0];
    for (var i = 0; i < LEVELS.length; i++) {
      if (safeXp >= LEVELS[i].minXp) current = LEVELS[i];
    }
    var next = LEVELS.find(function (item) { return item.minXp > safeXp; }) || null;
    return {
      level: current.level,
      title: current.title,
      next: next,
      progressPercent: next ? Math.min(99, Math.floor(((safeXp - current.minXp) / (next.minXp - current.minXp)) * 100)) : 100,
      remainingXp: next ? Math.max(0, next.minXp - safeXp) : 0
    };
  }

  // The icon and title are presentation only; the canonical level and XP remain unchanged.
  function levelBadge(number,compact=false){
    var entry=LEVELS.find(function(item){return item.level===Number(number);});
    if(!entry)return '<span class="journey-level-badge">Nível indisponível</span>';
    return '<span class="journey-level-badge tone-'+entry.tone+(compact?' is-compact':'')+'"><span class="journey-level-emblem" aria-hidden="true"><i class="fas '+entry.icon+'" aria-hidden="true"></i><b>'+entry.level+'</b></span><span class="journey-level-copy"><small>Nível '+entry.level+'</small><strong>'+escapeHtml(entry.title)+'</strong></span></span>';
  }
  function levelRoadmap(xp,expanded){
    var current=getLevelInfo(xp);
    return '<details class="journey-level-roadmap" '+(expanded?'open':'')+'><summary><span>Todos os níveis</span><strong>'+current.level+' de '+LEVELS.length+'</strong></summary><p>Os títulos são conquistas de participação no app, não cargos oficiais da igreja.</p><ol>'+LEVELS.map(function(entry){
      var state=entry.level===current.level?'atual':entry.level<current.level?'conquistado':'bloqueado';
      return '<li class="journey-level-item '+state+'"><div>'+levelBadge(entry.level,true)+'</div><span class="journey-level-threshold">'+entry.minXp.toLocaleString('pt-BR')+' XP</span><span class="journey-level-state">'+(state==='atual'?'Atual':state==='conquistado'?'Conquistado':'A alcançar')+'</span></li>';
    }).join('')+'</ol></details>';
  }

  function isMissingTableError(error) {
    var message = String(error && (error.message || error.details || error.code) || '').toLowerCase();
    return message.indexOf('spiritual_progress') !== -1 || message.indexOf('42p01') !== -1 || message.indexOf('does not exist') !== -1;
  }

  function isMissingChallengeTableError(error) {
    var message = String(error && (error.message || error.details || error.code) || '').toLowerCase();
    return message.indexOf('daily_challenges') !== -1 || message.indexOf('user_daily_challenges') !== -1 || message.indexOf('42p01') !== -1 || message.indexOf('does not exist') !== -1;
  }

  function getChallengeMeta(activityType) {
    var map = {
      daily_visit: { label: 'Concluída', icon: 'fa-fire' },
      verse_of_day_read: { label: 'Ver versículo', icon: 'fa-scroll' },
      bible_chapter_read: { label: 'Abrir Bíblia', icon: 'fa-book-bible' },
      hymn_opened: { label: 'Ir para Harpa', icon: 'fa-music' },
      lesson_watched: { label: 'Ver cursos', icon: 'fa-graduation-cap' },
      offering_made: { label: 'Ir para Ofertas', icon: 'fa-hand-holding-heart' }
    };
    return map[activityType] || { label: 'Ir para', icon: 'fa-arrow-right' };
  }

  function normalizeChallenge(row) {
    var challenge = row && (row.daily_challenges || row.challenge || row);
    challenge = challenge || {};
    return {
      id: row.id,
      challenge_id: row.challenge_id || challenge.id,
      title: challenge.title || 'Desafio diario',
      description: challenge.description || '',
      activity_type: challenge.activity_type || row.activity_type || '',
      icon: challenge.icon || getChallengeMeta(challenge.activity_type || row.activity_type).icon,
      xp_reward: Number(challenge.xp_reward) || 0,
      current_count: Number(row.current_count) || 0,
      target_count: Number(row.target_count || challenge.target_count) || 1,
      completed: !!row.completed,
      reward_claimed: !!row.reward_claimed
    };
  }

  function getDailyChallengesErrorCategory(error, fallbackCategory) {
    var code = String(error && error.code || '').toLowerCase();
    var message = String(error && error.message || '').toLowerCase();
    var details = String(error && error.details || '').toLowerCase();
    var combined = code + ' ' + message + ' ' + details;

    if (Number(error && error.status) === 401 || Number(error && error.status) === 403 || code === '42501' || combined.indexOf('permission') !== -1 || combined.indexOf('not authorized') !== -1 || combined.indexOf('row-level security') !== -1 || combined.indexOf('rls') !== -1) {
      return 'RLS/permissão';
    }
    if (combined.indexOf('relationship') !== -1 || combined.indexOf('relation between') !== -1 || code === 'pgrst200' || code === 'pgrst201') {
      return 'relacionamento daily_challenges';
    }
    if (Number(error && error.status) === 0 || error && (error.name === 'TypeError' || combined.indexOf('failed to fetch') !== -1 || combined.indexOf('network') !== -1 || combined.indexOf('load failed') !== -1)) {
      return 'rede';
    }
    return fallbackCategory;
  }

  function handleDailyChallengesLoadError(stage, error, fallbackCategory) {
    var category = getDailyChallengesErrorCategory(error, fallbackCategory);
    dailyChallengesLoadError = { stage: stage, category: category };
    console.error('[Minha Caminhada] Falha nas missões diárias', {
      etapa: stage,
      categoria: category,
      code: error && error.code,
      message: error && error.message,
      details: error && error.details,
      hint: error && error.hint
    });
    return [];
  }

  async function applyMissionSnapshot(snapshot, userInfo, state) {
    var payload = snapshot || {};
    var progress = payload.progress || null;
    if (!progress || String(progress.user_id) !== String(state.uid) || !(await verifyJourneySession(state))) return null;
    // The authenticated main app already loaded the user's profile. Reuse it.
    var profile = typeof getCurrentUserInfo === 'function' ? getUserInfo().profile : null;
    if (!profile) {
      if (state.profile && Date.now()-state.profileAt < JOURNEY_REFRESH_MS) profile=state.profile;
      else {
        profile=await loadJourneyProfile(state.uid);
        if (profile) {state.profile=profile;state.profileAt=Date.now();}
      }
    }
    if (!(await verifyJourneySession(state))) return null;
    dailyChallengesCache = (payload.missions || []).map(normalizeChallenge);
    dailySummaryCache = {
      completed_count: Number(payload.completed_count) || 0,
      total_count: Number(payload.total_count) || dailyChallengesCache.length,
      day_completed: !!payload.day_completed,
      completion_xp: Number(payload.completion_xp) || 0
    };
    dailyChallengesLoadError = null;
    challengeTableUnavailable = false;
    currentProgressCache = applyJourneyProfile(normalizeProgress(progress),profile);
    state.loadedAt=Date.now();
    state.snapshotDay=String(payload.mission_date||'');
    return currentProgressCache;
  }

  async function getOrCreateProgressInternal(userInfo,state) {
    try {
      var result = await window.supabaseClient.rpc('get_daily_missions');
      if (result.error) throw result.error;
      return await applyMissionSnapshot(result.data,userInfo,state);
    } catch (error) {
      if (!(await verifyJourneySession(state))) return null;
      handleDailyChallengesLoadError('carregar missões',error,'RPC get_daily_missions');
      return null;
    }
  }

  async function executeJourneyAction(activityType,sourceKey,options,userInfo,state) {
    var actionOptions=options||{};
    try {
      var result = await window.supabaseClient.rpc('record_journey_action', {
        action_type: activityType,
        source_key: sourceKey == null ? null : String(sourceKey)
      });
      if (result.error) throw result.error;
      var progress=await applyMissionSnapshot(result.data,userInfo,state);
      if (!progress || !(await verifyJourneySession(state))) return null;
      renderJourneyWidgets(progress);
      var reward=Number(result.data && result.data.xp_awarded)||0;
      if (result.data && result.data.day_completed_now && typeof showToast === 'function') {
        showToast('Caminhada de hoje concluída! +' + Number(result.data.completion_xp || 0) + ' XP','success');
      } else if (reward>0 && !actionOptions.silent && typeof showToast === 'function') {
        showToast('Missão concluída! +' + reward + ' XP','success');
      }
      return progress;
    } catch (error) {
      if (!(await verifyJourneySession(state))) return null;
      console.error('[Minha Caminhada] Não foi possível registrar a ação:',{activityType:activityType,code:error&&error.code,message:error&&error.message});
      if (activityType==='daily_visit') handleDailyChallengesLoadError('registrar visita',error,'RPC record_journey_action');
      return null;
    }
  }

  async function recordJourneyAction(activityType, sourceKey, options) {
    var userInfo = await resolveUserInfo();
    if (!userInfo.isLoggedIn || !userInfo.user || !window.supabaseClient) return null;
    if (typeof getCurrentUserInfo === 'function' && getUserInfo().user?.id !== userInfo.user.id) return null;
    var state=getJourneySession(userInfo.user.id);
    return enqueueJourney(state,function(){
      return executeJourneyAction(activityType,sourceKey,options,userInfo,state);
    });
  }

  function registerDailyVisit() {
    return recordJourneyAction('daily_visit', null, { silent: true });
  }

  function registerVerseOfDayRead() {
    return recordJourneyAction('verse_of_day_read');
  }

  function registerBibleRead() {
    return recordJourneyAction('bible_open', null, { silent: true });
  }

  function registerChapterRead(bookId, chapter) {
    return recordJourneyAction('bible_chapter_read', String(bookId || '') + ':' + String(chapter || ''));
  }

  function registerBookCompleted(bookId) {
    return recordJourneyAction('bible_book_completed', String(bookId || ''));
  }

  function registerHymnOpened() {
    return recordJourneyAction('hymn_opened');
  }

  function registerCourseCompleted(courseId) {
    return recordJourneyAction('course_completed', String(courseId || ''));
  }

  function registerLessonWatched(courseId, lessonIndex) {
    return recordJourneyAction('lesson_watched', String(courseId || '') + ':' + String(lessonIndex));
  }

  function registerOffering() {
    return recordJourneyAction('offering_made');
  }

  function registerSpiritualActivity(activityType) {
    if (activityType === 'offering_made') return registerOffering();
    return currentProgressCache;
  }

  async function getRanking() {
    if (!window.supabaseClient) return [];
    try {
      var result = await window.supabaseClient
        .from('public_spiritual_ranking')
        .select('user_id, user_name, avatar_url, xp, total_points, streak_days')
        .order('total_points', { ascending: false })
        .order('user_id', { ascending: true })
        .limit(50);
      if (result.error) throw result.error;
      rankingCache = result.data || [];
      return rankingCache;
    } catch (error) {
      rankingCache = [];
      console.error('[Minha Caminhada] Erro ao carregar ranking:', error);
      return [];
    }
  }

  function getEarnedMedals(progress) {
    var safeProgress = normalizeProgress(progress || currentProgressCache || {});
    return MEDALS.map(function (medal) {
      var earned = medal.earned(safeProgress);
      var current = medal.field ? Number(safeProgress[medal.field]) || 0 : earned ? 1 : 0;
      if(medal.field==='streak_days')current=Math.max(current,Number(safeProgress.longest_streak)||0);
      return Object.assign({}, medal, {
        earned: earned,
        current: current,
        percent: medal.target ? Math.min(100, Math.round((current / medal.target) * 100)) : earned ? 100 : 0
      });
    });
  }

  function getNextMedal(progress) {
    return getEarnedMedals(progress).find(function (medal) { return !medal.earned; }) || null;
  }

  function renderJourneyUnavailable() {
    var card = document.getElementById('journey-card-content');
    if (card) {
      card.innerHTML = '<div class="journey-empty-note text-center">Sua caminhada espiritual estará disponível em breve.</div>';
    }
  }

  function renderJourneyWidgets(progress) {
    var info=getUserInfo();
    var confirmed=progress&&info.isLoggedIn&&info.user&&String(progress.user_id)===String(info.user.id)?progress:null;
    renderJourneyCardPremium(confirmed);
    renderJourneyProfilePremium(confirmed);
    renderDailyChallengesPremium(confirmed ? dailyChallengesCache : []);
    var levelEl=document.getElementById('profile-cover-level');
    if(levelEl){
      levelEl.classList.toggle('hidden',!confirmed);
      if(confirmed){var level=getLevelInfo(confirmed.xp);levelEl.innerHTML=levelBadge(level.level,true);}
      else levelEl.textContent='';
    }
  }

  function renderCurrentJourney(){
    var info=getUserInfo();
    var confirmed=journeySession&&info.user&&journeySession.uid===info.user.id&&journeySession.snapshotDay===journeyDay()?currentProgressCache:null;
    if(confirmed)renderJourneyWidgets(confirmed);
  }

  function goToChallengeTarget(activityType) {
    if (activityType === 'verse_of_day_read') {
      if (typeof navigateTo === 'function') {
        navigateTo('home');
        setTimeout(function () {
          var verse = document.querySelector('.app-verse-card');
          if (verse) verse.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      } else {
        window.location.href = 'index.html#home';
      }
      return;
    }
    if (activityType === 'bible_chapter_read') {
      if (typeof navigateTo === 'function') {
        navigateTo('bible');
        if (typeof abrirBiblia === 'function') setTimeout(abrirBiblia, 150);
        return;
      }
      window.location.href = 'index.html#bible';
      return;
    }
    if (activityType === 'hymn_opened') {
      window.location.href = 'harpa.html';
      return;
    }
    if (activityType === 'lesson_watched') {
      if (typeof navigateTo === 'function') navigateTo('courses');
      else window.location.href = 'index.html#courses';
      return;
    }
    if (activityType === 'offering_made') {
      if (typeof openOfertaModal === 'function') openOfertaModal();
      else window.location.href = 'index.html#home';
    }
  }

  function renderJourneyProfile(progress) {
    var container = document.getElementById('profile-journey-content');
    if (!container) return;
    var userInfo = getUserInfo();
    if (!userInfo.isLoggedIn) {
      container.innerHTML = '';
      return;
    }
    var safeProgress = normalizeProgress(progress || currentProgressCache);
    var level = getLevelInfo(safeProgress.xp);
    container.innerHTML = [
      '<div class="grid grid-cols-2 md:grid-cols-4 gap-4">',
        metricCard('Nível', level.level + ' - ' + level.title),
        metricCard('XP', safeProgress.xp),
        metricCard('Sequência', (Number(safeProgress.streak_days)||0) + ' dia' + (safeProgress.streak_days !== 1 ? 's' : '')),
        metricCard('Pontos', safeProgress.total_points),
      '</div>'
    ].join('');
  }

  function metricCard(label, value) {
    return '<div class="text-center p-4 bg-gray-50 rounded-xl"><p class="text-xl font-bold text-gray-800">' + escapeHtml(value) + '</p><p class="text-xs text-gray-500">' + escapeHtml(label) + '</p></div>';
  }

  function renderMedals(progress) {
    var container = document.getElementById('medals-grid');
    if (!container) return;
    if (!getUserInfo().isLoggedIn) {
      container.innerHTML = '';
      return;
    }
    var medals = getEarnedMedals(progress || currentProgressCache || {});
    container.innerHTML = medals.map(function (medal) {
      return [
        '<div class="bg-white rounded-xl border ' + (medal.earned ? 'border-emerald-200' : 'border-gray-100 opacity-70') + ' p-4">',
          '<div class="w-10 h-10 rounded-full ' + (medal.earned ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-400') + ' flex items-center justify-center mb-3">',
            '<i class="fas ' + medal.icon + '"></i>',
          '</div>',
          '<h4 class="font-bold text-gray-800 text-sm">' + escapeHtml(medal.title) + '</h4>',
          '<p class="text-xs text-gray-500 mt-1">' + (medal.earned ? 'Conquistada' : 'Em andamento') + '</p>',
        '</div>'
      ].join('');
    }).join('');
  }

  function renderDailyChallengesPremium(challenges) {
    var container = document.getElementById('daily-challenges-content');
    if (!container) return;
    if (dailyChallengesLoadError) {
      container.innerHTML = '<div class="journey-empty-note">Não foi possível carregar suas missões agora.<button type="button" onclick="ADPELJourney.init()" class="journey-secondary-action mt-3">Tentar novamente</button></div>';
      return;
    }
    if (challengeTableUnavailable) {
      container.innerHTML = '<div class="journey-empty-note">Suas missões diárias estarão disponíveis em breve.</div>';
      return;
    }
    if (challenges === null) {
      container.innerHTML = '<div class="journey-empty-note">Suas missões diárias estarão disponíveis em breve.</div>';
      return;
    }
    var sourceList = challenges || dailyChallengesCache || [];
    var list = sourceList.filter(function(m){return !m.completed;}).concat(sourceList.filter(function(m){return m.completed;}));
    if (!list.length) {
      container.innerHTML = '<div class="journey-empty-note">Nenhuma missão ativa para seu nível hoje.</div>';
      return;
    }

    container.innerHTML = list.map(function (challenge) {
      var percent = challenge.target_count > 0 ? Math.max(0, Math.min(100, Math.round((challenge.current_count / challenge.target_count) * 100))) : 0;
      var meta = getChallengeMeta(challenge.activity_type);
      var button = challenge.completed
        ? '<button disabled class="journey-challenge-action is-done"><i class="fas fa-check"></i> Concluída</button>'
        : '<button onclick="ADPELJourney.goToChallengeTarget(&quot;' + escapeHtml(challenge.activity_type) + '&quot;)" class="journey-challenge-action"><i class="fas fa-arrow-right"></i> ' + escapeHtml(meta.label) + '</button>';
      return [
        '<article class="journey-challenge-card ' + (challenge.completed ? 'is-completed' : '') + '">',
          '<div class="journey-challenge-icon"><i class="fas ' + escapeHtml(challenge.icon || meta.icon) + '"></i></div>',
          '<div class="journey-challenge-main">',
            '<div class="journey-challenge-head">',
              '<div class="min-w-0">',
                '<h4>' + escapeHtml(challenge.title) + '</h4>',
                challenge.description ? '<p>' + escapeHtml(challenge.description) + '</p>' : '',
              '</div>',
              button,
            '</div>',
            '<div class="journey-challenge-progress" role="progressbar" aria-label="Progresso da missão" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent + '">',
              '<div class="journey-progress-track"><div class="journey-progress-fill" style="width:' + percent + '%"></div></div>',
              '<span>' + (Number(challenge.current_count)||0) + '/' + (Number(challenge.target_count)||0) + '</span>',
            '</div>',
            '<div class="journey-challenge-reward"><i class="fas fa-star"></i> +' + (Number(challenge.xp_reward)||0) + ' XP</div>',
          '</div>',
        '</article>'
      ].join('');
    }).join('');
  }

  function renderJourneyCardPremium(progress) {
    var container=document.getElementById('journey-card-content');
    if(!container)return;
    var info=getUserInfo();
    var today=progress?Number(dailySummaryCache.completed_count)||0:0;
    var total=progress?Number(dailySummaryCache.total_count)||dailyChallengesCache.length:0;
    var status=progress&&total?today+' de '+total+' missões hoje': 'Missões e conquistas';
    container.innerHTML='<button type="button" onclick="openProfileJourney()" class="journey-more-entry"><span><strong>Minha caminhada</strong><small>'+escapeHtml(status)+'</small></span><i class="fas fa-arrow-right" aria-hidden="true"></i></button>';
  }

  function renderJourneyProfilePremium(progress) {
    var container = document.getElementById('profile-journey-dashboard');
    if (!container) return;
    var userInfo = getUserInfo();
    if (!userInfo.isLoggedIn) {
      container.innerHTML = '<div class="journey-empty-note text-center"><p>Entre para acompanhar sua caminhada espiritual.</p><button onclick="openModal(&quot;login-modal&quot;)" class="journey-challenge-action mt-3">Entrar</button></div>';
      return;
    }

    if(!progress){
      container.innerHTML='<div class="journey-empty-note" role="status">Não foi possível consultar sua caminhada agora.<button type="button" class="journey-secondary-action" onclick="ADPELJourney.init()">Atualizar caminhada</button></div>';
      return;
    }
    var safeProgress = normalizeProgress(progress);
    var level = getLevelInfo(safeProgress.xp);
    var nextMedal = getNextMedal(safeProgress);
    var medals = getEarnedMedals(safeProgress);
    var earnedCount = medals.filter(function(medal){return medal.earned;}).length;
    var currentXp = Number(safeProgress.xp) || 0;
    var progressPoints = level.next ? currentXp + ' de ' + level.next.minXp + ' XP' : currentXp + ' XP';
    var progressStatus = level.next ? level.remainingXp + ' XP para o nível '+level.next.level+' · '+level.next.title : 'Nível máximo alcançado';
    var completedCount = Number(dailySummaryCache.completed_count) || 0;
    var totalCount = Number(dailySummaryCache.total_count) || dailyChallengesCache.length;
    var dailyPercent = totalCount ? Math.min(100, Math.round((completedCount / totalCount) * 100)) : 0;
    var remaining = Math.max(0, totalCount - completedCount);
    var dailyMessage = dailySummaryCache.day_completed
      ? 'Você concluiu as missões de hoje.'
      : remaining === 1
        ? 'Falta uma missão para concluir o dia no app.'
        : remaining > 1
          ? 'Faltam ' + remaining + ' missões para concluir o dia no app.'
          : 'Suas missões estão sendo preparadas.';
    var completionPanel = dailySummaryCache.day_completed
      ? [
          '<div class="journey-completion-card">',
            '<div class="journey-completion-icon"><i class="fas fa-check"></i></div>',
            '<div><p class="app-eyebrow">Dia concluído</p><h4>Caminhada de hoje concluída</h4><span>+' + dailySummaryCache.completion_xp + ' XP recebidos · ' + (Number(safeProgress.streak_days)||0) + ' dia' + (Number(safeProgress.streak_days) === 1 ? '' : 's') + ' de sequência</span></div>',
          '</div>'
        ].join('')
      : '';

    var medalsExpanded=container.querySelector?.('.journey-medal-details')?.open===true;
    var levelsExpanded=container.querySelector?.('.journey-level-roadmap')?.open===true;
    container.innerHTML = [
      '<div class="journey-shell">',
        '<section class="journey-hero-card journey-personal-hero"><div><h3>Minha caminhada</h3><p>Maior sequência: '+Math.max(Number(safeProgress.longest_streak)||0,Number(safeProgress.streak_days)||0)+' dias</p>'+levelBadge(level.level)+'</div></section>',
        '<section class="journey-daily-section journey-daily-section--primary">',
          '<div class="journey-section-head">',
            '<div><h3>Sua caminhada de hoje</h3></div>',
            '<strong class="journey-today-count">' + completedCount + ' de ' + totalCount + '</strong>',
          '</div>',
          '<div class="journey-today-progress" role="progressbar" aria-label="Missões concluídas" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + dailyPercent + '">',
            '<div class="journey-progress-track"><div class="journey-progress-fill" style="width:' + dailyPercent + '%"></div></div>',
            '<span>' + dailyPercent + '%</span>',
          '</div>',
          '<p class="journey-today-message">' + escapeHtml(dailyMessage) + '</p>',
          completionPanel,
          '<div id="daily-challenges-content" class="journey-challenges-list">',
            '<div class="journey-empty-note">Carregando missões diárias...</div>',
          '</div>',
        '</section>',
        '<div class="journey-stats-grid">',
          '<div class="journey-stat-card"><i class="fas fa-fire"></i><strong>' + (Number(safeProgress.streak_days)||0) + '</strong><span>Sequência</span><small>dias concluídos</small></div>',
          '<div class="journey-stat-card"><i class="fas fa-seedling"></i><strong>' + (Number(safeProgress.xp)||0) + '</strong><span>XP</span><small>ações validadas</small></div>',
          '<div class="journey-stat-card"><i class="fas fa-book-bible"></i><strong>' + (Number(safeProgress.bible_chapters)||0) + '</strong><span>Capítulos</span><small>registrados</small></div>',
          '<div class="journey-stat-card"><i class="fas fa-chart-simple"></i><strong>' + (Number(safeProgress.total_points)||0) + '</strong><span>Pontos</span><small>acumulados</small></div>',
        '</div>',
        '<section class="journey-progress-card">',
          '<div class="journey-progress-summary"><strong>' + escapeHtml(progressPoints) + '</strong><span>' + escapeHtml(progressStatus) + '</span></div>',
          '<div class="journey-progress-track" role="progressbar" aria-label="Progresso para o próximo nível" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+level.progressPercent+'"><div class="journey-progress-fill" style="width:' + level.progressPercent + '%"></div></div>',
          '<div class="journey-next-medal"><span>Próxima medalha</span><strong>' + escapeHtml(nextMedal ? nextMedal.title : 'Todas conquistadas') + '</strong></div>',
        '</section>',
        levelRoadmap(currentXp,levelsExpanded),
        '<details class="journey-medal-details" '+(medalsExpanded?'open':'')+'><summary><span>Medalhas</span><strong>' + earnedCount + ' de ' + medals.length + '</strong></summary><div class="journey-medal-summary-grid">' + medals.map(function(medal){return '<div class="journey-medal-summary ' + (medal.earned ? 'is-earned' : '') + '"><i class="fas ' + escapeHtml(medal.icon) + '" aria-hidden="true"></i><div><strong>' + escapeHtml(medal.title) + '</strong><small>' + (medal.earned ? 'Conquistada' : 'Em andamento') + '</small></div></div>';}).join('') + '</div></details>',
        '<button onclick="navigateTo(&quot;ranking&quot;)" class="journey-secondary-action"><i class="fas fa-ranking-star" aria-hidden="true"></i> Consultar ranking</button>',
      '</div>'
    ].join('');
  }

  function renderMedalsPremium(progress) {
    var container = document.getElementById('medals-grid');
    if (!container) return;
    if (!getUserInfo().isLoggedIn) {
      container.innerHTML = '';
      return;
    }
    var medals = getEarnedMedals(progress || currentProgressCache || {});
    container.innerHTML = medals.map(function (medal) {
      return [
        '<article class="journey-medal-card ' + (medal.earned ? 'is-earned' : '') + '">',
          '<div class="journey-medal-icon"><i class="fas ' + medal.icon + '"></i></div>',
          '<h4>' + escapeHtml(medal.title) + '</h4>',
          '<p>' + (medal.earned ? 'Conquistada' : 'Em andamento') + '</p>',
          medal.target ? '<div class="journey-progress-track"><div class="journey-progress-fill" style="width:' + medal.percent + '%"></div></div>' : '',
        '</article>'
      ].join('');
    }).join('');
  }

  function renderRankingPremium() {
    return window.ADPELRanking?.activate();
  }

  async function initJourney() {
    var info=await resolveUserInfo();
    if (typeof getCurrentUserInfo === 'function' && (getUserInfo().user?.id || null) !== (info.user?.id || null)) return null;
    if (!info.isLoggedIn || !info.user || !window.supabaseClient) {
      resetJourneySession();
      renderJourneyWidgets(null);
      return null;
    }
    var state=getJourneySession(info.user.id);
    if (state.initPending) return state.initPending;
    var day=journeyDay();
    if (state.visitDay===day && state.snapshotDay===day && currentProgressCache && Date.now()-state.loadedAt<JOURNEY_REFRESH_MS) {
      renderJourneyWidgets(currentProgressCache);
      return currentProgressCache;
    }
    var pending=enqueueJourney(state,async function(){
      var currentDay=journeyDay();
      var progress;
      if (state.visitDay!==currentDay) {
        // record_journey_action already prepares and returns today's mission snapshot.
        progress=await executeJourneyAction('daily_visit',null,{silent:true},info,state);
        if (progress && state.snapshotDay===currentDay) state.visitDay=currentDay;
      } else {
        progress=await getOrCreateProgressInternal(info,state);
        if (progress && isCurrentJourneySession(state)) renderJourneyWidgets(progress);
      }
      if (!progress && isCurrentJourneySession(state)) renderJourneyWidgets(null);
      return progress;
    }).finally(function(){if(state.initPending===pending)state.initPending=null;});
    state.initPending=pending;
    return pending;
  }

  window.ADPELJourney = {
    LEVELS: LEVELS,
    levelBadge: levelBadge,
    MEDALS: MEDALS,
    init: initJourney,
    resetSession: resetJourneySession,
    renderJourneyWidgets: renderJourneyWidgets,
    renderCurrentJourney: renderCurrentJourney,
    renderRanking: renderRankingPremium,
    renderDailyChallenges: renderDailyChallengesPremium,
    goToChallengeTarget: goToChallengeTarget,
    recordAction: recordJourneyAction,
    registerDailyVisit: registerDailyVisit,
    registerVerseOfDayRead: registerVerseOfDayRead,
    registerBibleRead: registerBibleRead,
    registerChapterRead: registerChapterRead,
    registerBookCompleted: registerBookCompleted,
    registerCourseCompleted: registerCourseCompleted,
    registerLessonWatched: registerLessonWatched,
    registerOffering: registerOffering,
    registerSpiritualActivity: registerSpiritualActivity,
    registerHymnOpened: registerHymnOpened,
    getRanking: getRanking,
    getLevelInfo: getLevelInfo,
    getEarnedMedals: getEarnedMedals
  };

  window.registerVerseOfDayRead = registerVerseOfDayRead;
  window.registerBibleRead = registerBibleRead;
  window.registerChapterRead = registerChapterRead;
  window.registerBookCompleted = registerBookCompleted;
  window.registerCourseCompleted = registerCourseCompleted;
  window.registerLessonWatched = registerLessonWatched;
  window.registerOffering = registerOffering;
  window.registerSpiritualActivity = registerSpiritualActivity;
  window.getRanking = getRanking;
})();
