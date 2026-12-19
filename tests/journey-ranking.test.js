const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function script(path) {
  return readFileSync(join(__dirname, '..', path), 'utf8');
}

function harness(initialUser = null) {
  const attributes = () => ({
    values: {},
    setAttribute(name, value) { this.values[name] = value; }
  });
  const buttons = ['week', 'month', 'all'].map((period) => ({
    ...attributes(), dataset: { rankingPeriod: period }
  }));
  const content = {
    ...attributes(),
    innerHTML: '',
    querySelectorAll: () => [],
    replaceChildren() { this.innerHTML = ''; }
  };
  const elements = {
    ranking: {
      classList: { contains: () => false },
      querySelectorAll: () => buttons,
      addEventListener(_name, activate) { this.activate = activate; }
    },
    'journey-rank-content': content,
    'journey-rank-status': {},
    'journey-rank-dates': {},
    'journey-rank-countdown': {}
  };
  const requests = [];
  let user = initialUser;
  const window = {
    location: { origin: 'https://adpel.example.invalid' },
    setTimeout: () => 1,
    clearTimeout() {},
    supabaseClient: {
      rpc(endpoint, params) {
        return new Promise((resolve) => requests.push({ endpoint, period: params.p_period, resolve }));
      }
    }
  };
  const context = vm.createContext({
    window,
    URL,
    document: { getElementById: (id) => elements[id] },
    navigator: { onLine: true },
    performance: { now: () => 0 },
    getCurrentUserInfo: () => ({ user: user ? { id: user } : null, isLoggedIn: Boolean(user) })
  });
  for (const name of ['js/permissions.js', 'spiritual-progress.js', 'js/journey-ranking.js']) {
    vm.runInContext(script(name), context, { filename: name });
    if (name === 'js/permissions.js') Object.assign(context, window);
  }
  const { ADPELRanking: ranking } = window;
  return {
    content, elements, buttons, requests, ranking, journey: window.ADPELJourney,
    changeAccount(id) { user = id; ranking.sessionChanged(); },
    click(button) { elements.ranking.activate({ target: { closest: () => button } }); },
    reply(index, overrides = {}) {
      const { period, resolve } = requests[index];
      resolve({
        data: {
          period, members: [], mine: null, partial: false,
          starts_on: '2026-12-07', ends_on: '2026-12-14',
          ends_at: '2026-12-14T03:00:00Z', server_now: '2026-12-09T00:00:00Z',
          ...overrides
        }
      });
    },
    settled: () => new Promise(setImmediate)
  };
}

test('seletor envia o período, atualiza o estado e descarta respostas anteriores', async () => {
  const ui = harness();
  ui.ranking.activate();
  assert.equal(ui.elements['journey-rank-status'].textContent, 'Carregando ranking…');
  ui.click(ui.buttons[0]);
  ui.click(ui.buttons[1]);
  assert.deepEqual(ui.requests.map(({ endpoint, period }) => [endpoint, period]), [
    ['get_journey_ranking', 'all'], ['get_journey_ranking', 'week'], ['get_journey_ranking', 'month']
  ]);
  ui.reply(2, { partial: true, coverage_at: '2026-12-09T00:00:00Z' });
  ui.reply(1);
  ui.reply(0);
  await ui.settled();
  assert.equal(ui.buttons[1].values['aria-pressed'], 'true');
  assert.equal(ui.buttons[0].values['aria-pressed'], 'false');
  assert.equal(ui.elements['journey-rank-dates'].textContent, 'dezembro de 2026');
  assert.match(ui.elements['journey-rank-countdown'].textContent, /Encerra em/);
  assert.match(ui.content.innerHTML, /Cobertura parcial/);
  assert.equal(ui.content.values['aria-busy'], 'false');
});

test('renderiza posição pessoal fora da lista e usa posições empatadas do servidor', async () => {
  const ui = harness('member-52');
  const pending = ui.ranking.activate();
  ui.reply(0, {
    members: [
      { user_id: 'a', user_name: '<Ana>', points: 100, position: 1, career_level: 2 },
      { user_id: 'b', user_name: 'Beto', points: 100, position: 1, career_level: 2 },
      { user_id: 'c', user_name: 'Caio', points: 90, position: 3, career_level: 1 }
    ],
    mine: { visible: true, points: 8, position: 52, points_to_advance: 4, career_level: 1 }
  });
  await pending;
  assert.match(ui.content.innerHTML, /52º lugar/);
  assert.match(ui.content.innerHTML, /\+4 para superar/);
  assert.equal((ui.content.innerHTML.match(/>1º<\/span>/g) || []).length, 4);
  assert.doesNotMatch(ui.content.innerHTML, />2º<\/span>/);
  assert.match(ui.content.innerHTML, /&lt;Ana&gt;/);
});

test('visibilidade privada mantém apenas o cartão pessoal sem posição pública', async () => {
  const ui = harness('private-id');
  const pending = ui.ranking.activate();
  ui.reply(0, { mine: { visible: false, points: 40, position: null, career_level: 1 } });
  await pending;
  assert.match(ui.content.innerHTML, /Sem posição/);
  assert.match(ui.content.innerHTML, /40 pontos/);
  assert.match(ui.content.innerHTML, /configurações de privacidade/);
  assert.doesNotMatch(ui.content.innerHTML, /private-id|journey-rank-standings/);
});

test('diferencia falha de consulta, rede, resposta vazia e nova tentativa', async () => {
  const ui = harness();
  let pending = ui.ranking.activate();
  ui.requests[0].resolve({ error: { message: 'permission denied' } });
  await pending;
  assert.match(ui.elements['journey-rank-status'].textContent, /Não foi possível consultar/);
  assert.match(ui.content.innerHTML, /Tentar novamente/);
  assert.doesNotMatch(ui.content.innerHTML, /Nenhum participante/);
  ui.click({ dataset: {}, hasAttribute: (key) => key === 'data-ranking-retry' });
  ui.requests[1].resolve({ error: { message: 'Failed to fetch' } });
  await ui.settled();
  assert.match(ui.elements['journey-rank-status'].textContent, /Sem conexão/);
  pending = ui.ranking.activate();
  ui.reply(2);
  await pending;
  assert.match(ui.content.innerHTML, /Nenhum participante/);
  assert.equal(ui.elements['journey-rank-status'].textContent, '');
});

test('troca de conta e logout descartam pontuações privadas de respostas em trânsito', async () => {
  const ui = harness('first');
  ui.ranking.activate();
  ui.changeAccount('second');
  ui.reply(0, { mine: { visible: true, points: 987, position: 95, career_level: 1 } });
  ui.reply(1, { mine: { visible: true, points: 48, position: 5, career_level: 1 } });
  await ui.settled();
  assert.match(ui.content.innerHTML, /5º lugar/);
  assert.doesNotMatch(ui.content.innerHTML, /95º lugar/);

  ui.ranking.activate();
  ui.changeAccount(null);
  assert.doesNotMatch(ui.content.innerHTML, /5º lugar/);
  ui.reply(3);
  ui.reply(2, { mine: { visible: true, points: 48, position: 5, career_level: 1 } });
  await ui.settled();
  assert.match(ui.content.innerHTML, /Entre na sua conta/);
  assert.doesNotMatch(ui.content.innerHTML, /48 pontos/);
});

test('progresso legado mantém os dez níveis e as sete medalhas calculadas', () => {
  const { journey } = harness();
  assert.deepEqual(Array.from(journey.LEVELS, (level) => level.minXp), [0, 100, 250, 500, 850, 1300, 1850, 2500, 3300, 4300]);
  const legacy = { xp: 270, total_points: 745, bible_reads: 2, bible_chapters: 100,
    courses_completed: 1, streak_days: 35, longest_streak: 101 };
  const migrated = { ...legacy, xp: 282, total_points: 757, bible_reads: 3, hymns_opened: 3, offerings: 2 };
  assert.deepEqual(Array.from(journey.getEarnedMedals(legacy), (medal) => medal.id), [
    'first_read', 'chapters_10', 'chapters_100', 'first_course', 'streak_7', 'streak_30', 'streak_100'
  ]);
  for (const progress of [legacy, migrated]) {
    assert.equal(journey.getLevelInfo(progress.xp).level, 3);
    assert.equal(journey.getEarnedMedals(progress).filter((medal) => medal.earned).length, 7);
  }
});

test('títulos próprios da jornada preservam dez níveis e limites históricos de XP', () => {
  const { journey } = harness();
  const thresholds = [0,100,250,500,850,1300,1850,2500,3300,4300];
  const titles = ['Discípulo','Aprendiz da Palavra','Semeador','Caminhante','Perseverante','Edificador','Guardião da Palavra','Inspirador','Farol da Jornada','Embaixador da Jornada'];
  assert.deepEqual(Array.from(journey.LEVELS, level => level.minXp), thresholds);
  assert.deepEqual(Array.from(journey.LEVELS, level => level.title), titles);
  thresholds.forEach((xp, i) => {
    assert.equal(journey.getLevelInfo(xp).level, i+1);
    if (i) {
      assert.equal(journey.getLevelInfo(xp-1).level, i);
      assert.ok(journey.getLevelInfo(xp-1).progressPercent < 100);
    }
    assert.match(journey.levelBadge(i+1), new RegExp(titles[i]));
  });
  assert.match(journey.levelBadge(11), /Nível indisponível/);
  assert.equal(journey.getLevelInfo(4300).progressPercent, 100);
});

test('pódio aberto não inventa desempate e avisa quando há empate além dos cartões', async () => {
  const ui = harness();
  const pending = ui.ranking.activate();
  ui.reply(0, {members: [
    {user_id:'a', user_name:'Ana', points:100, position:1, career_level:10},
    {user_id:'b', user_name:'Beto', points:100, position:1, career_level:7},
    {user_id:'c', user_name:'Caio', points:100, position:1, career_level:4},
    {user_id:'d', user_name:'Dora', points:100, position:1, career_level:2}
  ]});
  await pending;
  assert.match(ui.content.innerHTML, /journey-rank-leaders"[^>]* open>/);
  assert.doesNotMatch(ui.content.innerHTML, /has-unique-leader/);
  assert.match(ui.content.innerHTML, /outros participantes empatados/);
  assert.match(ui.content.innerHTML, /Embaixador da Jornada/);
  assert.match(ui.content.innerHTML, /Buscar participante na lista exibida/);
  assert.equal(ui.requests.length, 1);
});
