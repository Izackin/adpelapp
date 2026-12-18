const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readTheme, writeTheme } = require('../js/reader-presentation.js');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const block = (source, start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a + 1);
  assert.ok(a >= 0 && b > a);
  return source.slice(a, b);
};

test('temas independentes, padrão escuro e armazenamento opcional', () => {
  const store = new Map();
  const storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  assert.equal(readTheme(storage, 'bible'), 'dark');
  assert.equal(writeTheme(storage, 'bible', 'paper'), 'paper');
  assert.equal(readTheme(storage, 'harpa'), 'dark');
  assert.equal(readTheme(storage, 'bible'), 'paper');
  assert.equal(writeTheme(storage, 'bible', 'unknown'), 'dark');
  assert.equal(readTheme(undefined, 'harpa'), 'dark');
  assert.equal(writeTheme(undefined, 'harpa', 'paper'), 'paper');
});

test('seletor de capítulos compacto conserva capítulo ativo, progresso e foco', () => {
  const attrs = {}, summary = {}, grid = { hidden: true, classList: { toggle: (_, hide) => { grid.hidden = hide; } } };
  let focused = false;
  const toggle = { setAttribute: (attr, value) => { attrs[attr] = value; }, focus: () => { focused = true; } };
  const ctx = { state: { book: { id: 'JHN', chapter_count: 3 }, chapter: 2, progress: new Map([['JHN:1', {is_read: true}]]) }, $: id => ({'bible-chapter-selector':grid,'bible-chapter-summary':summary,'bible-chapter-toggle':toggle})[id] };
  vm.createContext(ctx);
  vm.runInContext(block(read('js/bible.js'), '  function renderChapterButtons()', '  function renderContinueCard()'), ctx);
  ctx.renderChapterButtons();
  assert.equal(summary.textContent, '2');
  assert.match(grid.innerHTML, /chapter-btn read[^>]+Capítulo 1, lido/);
  assert.match(grid.innerHTML, /chapter-btn active[^>]+data-chapter="2"[^>]+aria-current="true"/);
  ctx.setChapterPicker(true);
  assert.equal(grid.hidden, false);
  assert.equal(attrs['aria-expanded'], 'true');
  ctx.setChapterPicker(false, true);
  assert.equal(grid.hidden, true);
  assert.equal(attrs['aria-expanded'], 'false');
  assert.equal(focused, true);
  // The shared embedded reader has no compact picker.
  ctx.$ = id => id === 'bible-chapter-selector' ? grid : null;
  assert.doesNotThrow(() => ctx.setChapterPicker(true));
  assert.doesNotThrow(() => ctx.renderChapterButtons());
});

test('Harpa retoma apenas hino válido e mantém fonte local dentro dos limites', () => {
  let stored = JSON.stringify({ font: 1.4, last: '2' }), hidden = true;
  const label = {}, title = {}, sheet = { style: { setProperty: (_, value) => { sheet.font = value; } } };
  const card = { classList: { toggle: (_, value) => { hidden = value; } } };
  const ctx = {
    HARPA_READER_PREFS_KEY: 'reader', escalaFonteHino: 1, lastHarpHymn: null,
    allHymns: [{ id:'2', hino:'<Teste>' }], harpFilter:'all', currentHymnId:null,
    sanitizeHymnText: value => value,
    localStorage: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
    document: { querySelector: () => sheet, getElementById: id => ({ 'harpa-font-size-label':label, 'harpa-recent':card, 'harpa-recent-title':title })[id] }
  };
  vm.createContext(ctx);
  vm.runInContext(block(read('harpa.html'), '    function loadHarpReaderPreferences()', '    function escapeHtml('), ctx);
  ctx.loadHarpReaderPreferences();
  assert.equal(label.textContent, '140%');
  ctx.ajustarFonte(0.5);
  assert.equal(label.textContent, '150%');
  assert.equal(JSON.parse(stored).font, 1.5);
  ctx.renderHarpRecent();
  assert.equal(hidden, false);
  assert.equal(title.textContent, '2 · <Teste>');
  ctx.renderHarpRecent('busca');
  assert.equal(hidden, true);
  ctx.harpFilter = 'favorites';
  ctx.renderHarpRecent();
  assert.equal(hidden, true);
  ctx.harpFilter = 'all';
  ctx.currentHymnId = '2';
  ctx.renderHarpRecent();
  assert.equal(hidden, true);
  ctx.currentHymnId = null;
  stored = '{invalid';
  ctx.loadHarpReaderPreferences();
  assert.equal(label.textContent, '100%');
  ctx.renderHarpRecent();
  assert.equal(hidden, true);
});

test('leitores usam estilos próprios, controles preservados e ativo WebP leve', () => {
  for (const page of ['bible.html', 'harpa.html']) {
    const html = read(page);
    assert.match(html, /href="reader-premium\.css"/);
    assert.match(html, /src="js\/reader-presentation\.js"/);
    assert.match(html, /data-reader-focus/);
    assert.match(html, /data-reader-theme/);
    assert.match(html, /id="mobile-nav"/);
  }
  const css = read('reader-premium.css');
  assert.match(css, /reader-focus #mobile-nav/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /harpa-louvor\.webp/);
  const image = fs.readFileSync(path.join(root, 'images/premium/harpa-louvor.webp'));
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  assert.ok(image.byteLength < 100000);
});
