/* Presentation only: no account, scripture, hymn or progression data is stored here. */
(function () {
  'use strict';

  const storageKey = kind => 'adpel_reader_theme_v1_' + kind;
  const validTheme = value => value === 'paper' ? 'paper' : 'dark';

  function readTheme(storage, kind) {
    try { return validTheme(storage.getItem(storageKey(kind))); }
    catch (_) { return 'dark'; }
  }

  function writeTheme(storage, kind, value) {
    const theme = validTheme(value);
    try { storage.setItem(storageKey(kind), theme); } catch (_) { /* presentation still works */ }
    return theme;
  }

  function init() {
    const body = document.body;
    const kind = body.dataset.readerKind;
    if (kind !== 'bible' && kind !== 'harpa') return;
    let storage;
    try { storage = window.localStorage; } catch (_) { /* storage blocked */ }

    const renderTheme = value => {
      body.dataset.readerTheme = value;
      document.querySelectorAll('button[data-reader-theme]').forEach(button => {
        button.setAttribute('aria-pressed', String(value === 'paper'));
        button.querySelector('span').textContent = value === 'paper' ? 'Tema escuro' : 'Tema papel';
        button.querySelector('i').className = value === 'paper' ? 'fas fa-moon' : 'fas fa-sun';
      });
    };

    const setFocus = enabled => {
      body.classList.toggle('reader-focus', Boolean(enabled));
      document.querySelectorAll('[data-reader-focus]').forEach(button => {
        button.setAttribute('aria-pressed', String(Boolean(enabled)));
        button.querySelector('span').textContent = enabled ? 'Sair do foco' : 'Modo foco';
        button.querySelector('i').className = enabled ? 'fas fa-compress' : 'fas fa-book-open';
      });
    };

    renderTheme(readTheme(storage, kind));
    setFocus(false);
    document.addEventListener('click', event => {
      if (event.target.closest('button[data-reader-theme]')) {
        renderTheme(writeTheme(storage, kind, body.dataset.readerTheme === 'paper' ? 'dark' : 'paper'));
      }
      if (event.target.closest('[data-reader-focus]')) {
        setFocus(!body.classList.contains('reader-focus'));
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !document.querySelector('.bible-modal:not(.hidden)')) setFocus(false);
    });
    window.ADPELReaderPresentation = { setFocus };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { readTheme, writeTheme };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
})();
