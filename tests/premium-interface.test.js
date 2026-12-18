const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

function fakeElement() {
  return {
    children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
    replaceChildren() { this.children = []; },
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this[key] = value; },
    innerHTML: '',
    textContent: ''
  };
}

function setup(prefs = '{}') {
  const elements = Object.fromEntries(['word-continue-reading', 'continue-section', 'continue-grid',
    'continue-all-action', 'home-events-section', 'home-events-container', 'community-agenda-container'].map(id => [id, fakeElement()]));
  const context = {
    URL, URLSearchParams, console,
    location: { origin: 'https://adpel.example' },
    localStorage: { getItem: () => prefs },
    document: {
      getElementById: id => elements[id] || null,
      createElement: fakeElement,
      addEventListener() {}
    },
    getCurrentUserInfo: () => ({ isLoggedIn: false }),
    setTimeout() {}
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ['js/permissions.js', 'js/bible-references.js', 'js/home.js', 'js/agenda.js']) {
    vm.runInContext(read(file), context, { filename: file });
  }
  return { context, elements };
}

test('retomada de curso usa contagem real, mantém ação de abertura e escapa conteúdo', () => {
  const { context, elements } = setup();
  const course = { id: 'test', title: "Fé <script> d'Água", totalLessons: 5, completedLessons: 3 };
  context.renderContinueSection([course]);
  const html = elements['continue-grid'].innerHTML;
  assert.match(html, /--course-progress:60%/);
  assert.match(html, /60% concluído · 3\/5 aulas/);
  assert.match(html, /Fé &lt;script&gt; d&#039;Água/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /openCourseModal\('/);
  assert.match(html, /getCurrentUserInfo\(\).isLoggedIn/);
  assert.equal(JSON.parse(decodeURIComponent(html.match(/openCourseModal\('([^']+)'\)/)[1])).id, course.id);
  assert.match(context.renderHomeCourseContinuation({ ...course, completedLessons: 12 }), /--course-progress:100%/);
  assert.match(context.renderHomeCourseContinuation({ ...course, totalLessons: 0 }), /--course-progress:0%/);
});

test('Palavra oferece Bíblia mesmo sem histórico e retoma uma referência válida', () => {
  for (const preferences of ['{}', '{invalid', JSON.stringify({ last_book: 'JHN', last_chapter: 15, last_verse: 2 })]) {
    const { context, elements } = setup(preferences);
    context.renderReadingContinuation();
    const [link] = elements['word-continue-reading'].children;
    if (preferences.includes('last_book')) {
      assert.match(link.href, /bible\.html\?book=JHN&chapter=15&verse=2/);
      assert.match(link.textContent, /Continuar em João 15/);
    } else {
      assert.equal(link.href, 'bible.html');
      assert.equal(link.textContent, 'Abrir Bíblia');
    }
  }
});

test('Agenda usa imagem publicada segura, data real e mantém o fluxo de presença', () => {
  const { context, elements } = setup();
  const event = { id: 'event-1', title: 'Culto <domingo>', event_date: '2026-12-20',
    event_time: '19:00:00', location: 'Igreja', image_url: 'https://example.invalid/evento.webp', agenda_type: 'event' };
  context.renderCommunityAgenda([event]);
  const container = elements['community-agenda-container'];
  assert.match(container.innerHTML, /<img src="https:\/\/example\.invalid\/evento\.webp"/);
  assert.match(container.innerHTML, /Culto &lt;domingo&gt;/);
  assert.match(container.innerHTML, /domingo, 20 de dezembro de 2026/);
  assert.match(container.innerHTML, /openCommunityEventDetails\('event-1'\)/);
  assert.match(container.innerHTML, /setCommunityAgendaMonth\('2026-12'\)/);
  for (const image_url of ['', 'javascript:alert(1)', 'data:image/svg+xml,x']) {
    context.renderCommunityAgenda([{ ...event, image_url }]);
    assert.doesNotMatch(container.innerHTML, /<img src=/);
    assert.match(container.innerHTML, /Ver detalhes e presença/);
  }
  context.renderCommunityAgenda([]);
  assert.match(container.innerHTML, /Nenhum evento programado/);
});

test('sistema visual compartilhado preserva acessos e arquivos locais', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('id="continue-section"') < html.indexOf('id="home-events-section"'));
  assert.match(html, /href="release-polish\.css" data-adpel-release-polish="true"/);
  assert.match(html, /href="bible\.html"/);
  assert.match(html, /href="harpa\.html"/);
  assert.match(html, /navigateTo\('tutor'\)/);
  assert.match(html, /navigateTo\('pulpito'\)/);
  for (const file of ['index.html','bible.html','harpa.html']) {
    assert.match(read(file), /href="app-premium\.css"/);
    assert.doesNotMatch(read(file), /user-scalable=no|maximum-scale=1\.0/);
  }
  const css = read('app-premium.css');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /app-keyboard-open/);
  for (const name of ['daily-verse-sunrise.webp', 'bible-reading.webp']) {
    assert.match(css, new RegExp(name.replace('.', '\\.')));
    const image = fs.readFileSync(path.resolve(__dirname, '..', 'images/premium', name));
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.ok(image.byteLength < 100_000);
  }
});
