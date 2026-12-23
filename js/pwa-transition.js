/* Transição de marca: somente recursos públicos da PWA, sem migrar armazenamento. */
(function (root) {
  'use strict';

  const SEEN = 'amenfy-transition-v1-seen';
  const LEGACY_HOST = 'adpelsantoandre.netlify.app';
  const TIMEOUT = 12000;

  function shouldAnnounce({ hostname, standalone, hadController, cacheNames, seen, home }) {
    if (seen || !home) return false;
    const names = Array.isArray(cacheNames) ? cacheNames : [];
    const oldBrand = names.some(name =>
      name === 'adpel-pwa-precache' || name === 'adpel-pwa-runtime' ||
      /^adpel-pwa-v[0-9]/.test(name));
    const priorRelease = names.some(name =>
      name === 'adpel-pwa-precache-amenfy-1' || name === 'adpel-pwa-runtime-amenfy-1');
    return oldBrand || (standalone && (priorRelease || (hostname === LEGACY_HOST && hadController)));
  }

  // Não usar clear(), unregister() ou chaves de autenticação.
  function readSeen(storage) {
    try { return storage?.getItem(SEEN) === '1'; } catch (_) { return false; }
  }
  function markSeen(storage) {
    try { storage?.setItem(SEEN, '1'); } catch (_) { /* armazenamento indisponível */ }
  }

  function bounded(promise, ms = TIMEOUT) {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('UPDATE_TIMEOUT')), ms);
    });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
  }

  function waitForInstall(worker, ms = TIMEOUT) {
    if (!worker || ['installed', 'activated', 'redundant'].includes(worker.state)) {
      return worker?.state === 'redundant' ? Promise.reject(new Error('UPDATE_FAILED')) : Promise.resolve();
    }
    let timer;
    let listener;
    return new Promise((resolve, reject) => {
      listener = () => {
        if (worker.state === 'redundant') reject(new Error('UPDATE_FAILED'));
        else if (worker.state === 'installed' || worker.state === 'activated') resolve();
      };
      worker.addEventListener('statechange', listener);
      timer = setTimeout(() => reject(new Error('UPDATE_TIMEOUT')), ms);
      listener();
    }).finally(() => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', listener);
    });
  }

  function activateWaiting(serviceWorker, worker, ms = TIMEOUT) {
    let timer;
    let listener;
    return new Promise((resolve, reject) => {
      listener = () => resolve();
      serviceWorker.addEventListener('controllerchange', listener);
      timer = setTimeout(() => reject(new Error('UPDATE_TIMEOUT')), ms);
      try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (err) { reject(err); }
    }).finally(() => {
      clearTimeout(timer);
      serviceWorker.removeEventListener('controllerchange', listener);
    });
  }

  function createUpdater(serviceWorker, timeout = TIMEOUT) {
    let registrationPromise;
    let checking;
    let refreshing;
    function register() {
      if (!serviceWorker) return Promise.reject(new Error('SW_UNSUPPORTED'));
      if (!registrationPromise) {
        registrationPromise = Promise.resolve().then(() => serviceWorker.register('./sw.js', {
          scope: './',
          updateViaCache: 'none'
        })).catch(err => { registrationPromise = null; throw err; });
      }
      return registrationPromise;
    }
    async function check() {
      if (!checking) {
        const work = register().then(async registration => {
          if (!registration.waiting && !registration.installing) await bounded(registration.update(), timeout);
          if (registration.installing) await waitForInstall(registration.installing, timeout);
          return registration;
        });
        checking = bounded(work, timeout * 2).finally(() => { checking = null; });
      }
      return checking;
    }
    function refresh() {
      if (refreshing) return refreshing;
      refreshing = check().then(async registration => {
        if (registration.waiting) await activateWaiting(serviceWorker, registration.waiting, timeout);
        else if (!registration.active && !serviceWorker.controller) throw new Error('UPDATE_NOT_READY');
      }).finally(() => { refreshing = null; });
      return refreshing;
    }
    return { register, check, refresh };
  }

  const api = { SEEN, shouldAnnounce, readSeen, markSeen, createUpdater };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root || !root.document) return;

  const doc = root.document;
  const nav = root.navigator;
  const safeStorage = name => { try { return root[name]; } catch (_) { return null; } };
  let serviceWorker;
  try { serviceWorker = nav.serviceWorker; } catch (_) { serviceWorker = null; }
  const updater = createUpdater(serviceWorker);
  // Snapshot antes de registrar/verificar: a ativação elimina caches públicos anteriores.
  const hadController = !!serviceWorker?.controller;
  const publicCaches = safeStorage('caches');
  const cacheSnapshot = publicCaches
    ? bounded(Promise.resolve().then(() => publicCaches.keys()), 1200).catch(() => [])
    : Promise.resolve([]);
  const standalone = !!root.matchMedia?.('(display-mode: standalone)')?.matches || nav.standalone === true;
  const readDismissed = () => readSeen(safeStorage('localStorage')) || readSeen(safeStorage('sessionStorage'));
  const remember = () => { markSeen(safeStorage('localStorage')); markSeen(safeStorage('sessionStorage')); };
  let interacted = false;
  let busy = false;
  let opener;
  let pendingReload = false;
  const noteInteraction = () => { interacted = true; };
  root.addEventListener('pointerdown', noteInteraction, { capture: true, once: true });
  root.addEventListener('keydown', noteInteraction, { capture: true, once: true });

  function freshHome() {
    return (!root.location.hash || root.location.hash === '#home') && !root.location.search &&
      doc.visibilityState !== 'hidden';
  }

  function init() {
    const dialog = doc.getElementById('amenfy-transition');
    const primary = doc.getElementById('amenfy-transition-update');
    const later = doc.getElementById('amenfy-transition-later');
    const status = doc.getElementById('amenfy-transition-status');
    const entry = doc.getElementById('amenfy-transition-open');
    if (!dialog || !primary || !later || !status || !entry) return;

    function open() {
      if (dialog.open || busy || typeof dialog.showModal !== 'function') return;
      opener = doc.activeElement;
      status.textContent = '';
      try { dialog.showModal(); primary.focus(); } catch (_) { /* fallback: não bloquear app */ }
    }
    function dismiss() {
      if (busy) return;
      remember();
      dialog.close();
    }
    entry.addEventListener('click', open);
    later.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    dialog.addEventListener('close', () => { if (opener?.isConnected) opener.focus(); });
    root.addEventListener('appinstalled', remember);

    primary.addEventListener('click', async () => {
      if (busy || pendingReload) return;
      if (!serviceWorker) {
        status.textContent = 'Este navegador não permite atualizar a instalação por aqui. Abra amenfy.com.br no navegador e siga as orientações abaixo.';
        return;
      }
      if (nav.onLine === false) {
        status.textContent = 'Você está sem internet. Conecte-se para tentar atualizar novamente.';
        return;
      }
      busy = true;
      primary.disabled = later.disabled = true;
      dialog.setAttribute('aria-busy', 'true');
      status.textContent = 'Conferindo os novos arquivos do aplicativo…';
      try {
        await updater.refresh();
        // Somente ação explícita recarrega. Não apagar dados nem forçar outros clientes.
        remember();
        pendingReload = true;
        status.textContent = 'Verificação concluída. Reabrindo a Amenfy…';
        root.location.reload();
        // Se o navegador cancelar o recarregamento, restabelecer os controles.
        setTimeout(() => {
          pendingReload = false;
          primary.disabled = later.disabled = false;
          dialog.removeAttribute('aria-busy');
          status.textContent = 'Se a tela não reabrir, salve suas alterações e tente novamente.';
        }, 4000);
      } catch (_) {
        pendingReload = false;
        status.textContent = 'Não foi possível confirmar a atualização agora. Você pode tentar de novo ou continuar utilizando o aplicativo.';
      } finally {
        busy = false;
        if (!pendingReload) {
          primary.disabled = later.disabled = false;
          dialog.removeAttribute('aria-busy');
        }
      }
    });

    cacheSnapshot.then(cacheNames => {
      if (!interacted && shouldAnnounce({
        hostname: root.location.hostname, standalone, hadController,
        cacheNames, seen: readDismissed(), home: freshHome()
      })) open();
    });
  }

  // A verificação é passiva: não recarrega automaticamente durante uso/edição.
  const startCheck = () => { if (serviceWorker) updater.check().catch(() => {}); };
  if (doc.readyState === 'complete') startCheck();
  else root.addEventListener('load', startCheck, { once: true });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})(typeof window === 'undefined' ? null : window);
