/* ANTOO · Registra el Service Worker (solo en HTTPS o localhost) y guarda el aviso de instalación. */
(function () {
  'use strict';
  // El navegador lanza este evento una sola vez y pronto: se guarda para ofrecer «Instalar» más tarde.
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__antooInstallEvent = e;
    document.dispatchEvent(new Event('antoo:install-ready'));
  });
  window.addEventListener('appinstalled', function () {
    window.__antooInstallEvent = null;
    document.dispatchEvent(new Event('antoo:installed'));
  });
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
  });
})();
