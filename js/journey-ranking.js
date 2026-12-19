(function () {
  'use strict';

  const zone = 'America/Sao_Paulo';
  const calendar = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' });
  const month = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const localTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: zone });
  const numbers = new Intl.NumberFormat('pt-BR');
  const validPeriods = ['week', 'month', 'all'];
  let selected = 'all';
  let requestId = 0;
  let timer;
  let section;

  function positionChange(change) {
    if (change == null) return '';
    if (change === 0) return 'Manteve a posição';
    const places = Math.abs(change);
    return (change > 0 ? 'Subiu ' : 'Desceu ') + numbers.format(places) + (places === 1 ? ' posição' : ' posições');
  }

  function participant(member, userId, podium) {
    const name = String(member.user_name || 'Membro').trim() || 'Membro';
    const avatar = safeImageUrl(member.avatar_url);
    const current = member.user_id === userId;
    return `<li class="journey-rank-member place-${Number(member.position)||0}${current ? ' is-current-user' : ''}" data-rank-name="${escapeHtml(name)}">
      <button type="button" data-ranking-profile="${escapeHtml(member.user_id)}">
        <span class="journey-rank-position">${numbers.format(member.position)}º</span>
        <span class="journey-rank-avatar" aria-hidden="true">
          ${escapeHtml(name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase())}
          ${avatar ? `<img alt="" src="${escapeHtml(avatar)}" loading="lazy">` : ''}
        </span>
        <span class="journey-rank-name">
          <strong>${escapeHtml(name)}${current ? ' <small class="journey-rank-you">Você</small>' : ''}</strong>
          ${window.ADPELJourney.levelBadge(member.career_level,true)}
          ${!podium && member.position_change != null ? `<small>${positionChange(member.position_change)}</small>` : ''}
        </span>
        <span class="journey-rank-score"><strong>${numbers.format(member.points)}</strong><small> pontos</small></span>
      </button>
    </li>`;
  }

  function personal(mine) {
    const heading = '<h3>Minha classificação</h3>';
    if (!mine) {
      return `<section class="journey-rank-personal">${heading}
        <p>Entre na sua conta para acompanhar sua posição.</p>
        <button type="button" data-ranking-login class="journey-secondary-action">Entrar</button>
      </section>`;
    }
    const position = mine.position == null ? 'Sem posição' : numbers.format(mine.position) + 'º lugar';
    const notice = !mine.visible
      ? 'Sua participação está oculta pelas configurações de privacidade do perfil.'
      : mine.position == null ? 'Você ainda não tem pontos neste período.' : '';
    return `<section class="journey-rank-personal">${heading}
      <div class="journey-rank-personal-stats">
        <strong>${position}</strong>
        <span class="journey-personal-points">${numbers.format(mine.points)} pontos</span>
        ${window.ADPELJourney.levelBadge(mine.career_level,true)}
      </div>
      ${notice ? `<p>${notice}</p>` : ''}
      ${mine.points_to_advance != null || mine.best_position != null || mine.position_change != null ? `<details class="journey-rank-details"><summary>Detalhes da classificação</summary>
        ${mine.points_to_advance != null ? `<p>+${numbers.format(mine.points_to_advance)} para superar a pontuação imediatamente acima.</p>` : ''}
        ${mine.best_position != null ? `<p>Melhor posição em períodos completos encerrados · ${numbers.format(mine.best_position)}º</p>` : ''}
        ${mine.position_change != null ? `<p>${positionChange(mine.position_change)} desde o período anterior.</p>` : ''}
      </details>` : ''}
      <div class="journey-rank-links"><button type="button" onclick="openProfileJourney()" class="journey-secondary-action">Minha caminhada</button><button type="button" onclick="openProfilePrivacy()" class="journey-secondary-action">Privacidade</button></div>
    </section>`;
  }

  function render(payload, userId, container) {
    const members = payload.members;
    const podium = members.slice(0, 3);
    const uniqueLeader=podium.length>1&&Number(podium[0].position)===1&&Number(podium[1].position)!==1;
    const tiedBeyond=podium.length===3&&members.slice(3).some(member=>Number(member.position)===Number(podium[2].position));
    const notes = [];
    if (payload.partial) {
      notes.push('Cobertura parcial neste período. Pontos verificados desde ' + localTime.format(new Date(payload.coverage_at)) + '.');
    }
    if (!members.length) notes.push('Nenhum participante pontuou neste período.');
    container.innerHTML = notes.map((note) => `<p class="journey-rank-note">${escapeHtml(note)}</p>`).join('')
      + personal(payload.mine)
      + (podium.length ? `<details class="journey-rank-leaders" aria-labelledby="journey-rank-leaders-title" open>
          <summary id="journey-rank-leaders-title">Pódio</summary>
          <ol class="journey-rank-podium${uniqueLeader?' has-unique-leader':''}">${podium.map((member) => participant(member, userId, true)).join('')}</ol>
          ${tiedBeyond ? '<p class="journey-rank-note">Há outros participantes empatados na classificação.</p>' : ''}
        </details>` : '')
      + (members.length ? `<section aria-labelledby="journey-rank-standings-title">
          <div class="journey-standings-header"><h3 id="journey-rank-standings-title">Classificação</h3><span>${numbers.format(members.length)} exibidos</span></div>
          <label class="journey-rank-search"><i class="fas fa-search" aria-hidden="true"></i><input id="journey-rank-search" type="search" placeholder="Buscar na lista" aria-label="Buscar participante na lista exibida"></label>
          <p class="journey-rank-search-empty" hidden role="status">Nenhum nome encontrado na lista exibida.</p>
          <ol class="journey-rank-standings">${members.map((member) => participant(member, userId, false)).join('')}</ol>
        </section>` : '');

    const search=container.querySelector?.('#journey-rank-search');
    if(search){
      search.addEventListener('input',()=>{
        const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
        const term=normalize(search.value);
        let count=0;
        container.querySelectorAll('.journey-rank-standings .journey-rank-member').forEach(row=>{
          row.hidden=!normalize(row.dataset.rankName).includes(term);
          if(!row.hidden)count++;
        });
        const empty=container.querySelector('.journey-rank-search-empty');if(empty)empty.hidden=count!==0;
      });
    }
    container.querySelectorAll('.journey-rank-avatar img').forEach((img) => {
      const fallback = () => { img.hidden = true; };
      img.addEventListener('error', fallback, { once: true });
      if (img.complete && !img.naturalWidth) fallback();
    });
  }

  function renderPeriod(payload, receivedAt) {
    const dates = document.getElementById('journey-rank-dates');
    const clock = document.getElementById('journey-rank-countdown');
    if (payload.period === 'all') {
      dates.textContent = 'Pontuação acumulada';
      return;
    }

    const start = new Date(payload.starts_on + 'T00:00:00Z');
    const last = new Date(Date.parse(payload.ends_on + 'T00:00:00Z') - 86400000);
    dates.textContent = payload.period === 'month'
      ? month.format(start)
      : calendar.format(start) + ' – ' + calendar.format(last);
    const remaining = Date.parse(payload.ends_at) - Date.parse(payload.server_now);

    function tick() {
      if (section.classList.contains('hidden')) return;
      const left = remaining - (performance.now() - receivedAt);
      if (left <= 0) {
        activate();
        return;
      }
      const minutes = Math.ceil(left / 60000);
      const days = Math.floor(minutes / 1440);
      const hours = Math.floor(minutes % 1440 / 60);
      clock.textContent = 'Encerra em ' + (days ? days + ' d ' : '') + (hours ? hours + ' h ' : '')
        + (minutes % 60) + ' min';
      timer = window.setTimeout(tick, Math.min(left, 15000));
    }

    if (remaining > 0) tick();
  }

  function connectionError(error) {
    return navigator.onLine === false
      || /failed to fetch|networkerror|load failed|network request failed/i.test(error?.message || '');
  }

  async function activate(period = selected) {
    const target = document.getElementById('ranking');
    if (!target || !validPeriods.includes(period)) return;
    if (section !== target) {
      section = target;
      section.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.rankingPeriod) activate(button.dataset.rankingPeriod);
        else if (button.dataset.rankingProfile) openPublicProfile(button.dataset.rankingProfile);
        else if (button.hasAttribute('data-ranking-login')) openModal('login-modal');
        else if (button.hasAttribute('data-ranking-retry')) activate();
      });
    }

    selected = period;
    const id = ++requestId;
    window.clearTimeout(timer);
    const userId = getCurrentUserInfo().user?.id || null;
    const isCurrent = () => id === requestId && userId === (getCurrentUserInfo().user?.id || null);
    const container = document.getElementById('journey-rank-content');
    const status = document.getElementById('journey-rank-status');
    section.querySelectorAll('[data-ranking-period]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.rankingPeriod === period));
    });
    document.getElementById('journey-rank-dates').textContent = '';
    document.getElementById('journey-rank-countdown').textContent = '';
    container.replaceChildren();
    container.setAttribute('aria-busy', 'true');
    status.textContent = 'Carregando ranking…';

    try {
      if (navigator.onLine === false) throw new Error('offline');
      if (!window.supabaseClient) throw new Error('Ranking indisponível');
      const { data, error } = await window.supabaseClient.rpc('get_journey_ranking', { p_period: period });
      const receivedAt = performance.now();
      if (!isCurrent()) return;
      if (error) throw error;
      if (!data || data.period !== period || !Array.isArray(data.members) || Boolean(data.mine) !== Boolean(userId)) {
        throw new Error('Resposta do ranking inválida');
      }
      render(data, userId, container);
      status.textContent = '';
      renderPeriod(data, receivedAt);
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = connectionError(error)
        ? 'Sem conexão com o ranking. Verifique sua internet.'
        : 'Não foi possível consultar o ranking agora.';
      container.innerHTML = '<button type="button" data-ranking-retry class="journey-secondary-action">Tentar novamente</button>';
    } finally {
      if (isCurrent()) container.setAttribute('aria-busy', 'false');
    }
  }

  function sessionChanged() {
    ++requestId;
    window.clearTimeout(timer);
    if (!section) return;
    document.getElementById('journey-rank-content').replaceChildren();
    if (!section.classList.contains('hidden')) activate();
  }

  window.ADPELRanking = { activate, sessionChanged };
})();
