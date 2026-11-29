'use strict';

/* Puente con la parte nativa de Android (plugin QuakeBg). En el navegador no hace nada:
   QuakeNative.available es false y la app usa solo las funciones web. */
(function () {
  const cap = window.Capacitor;
  const available = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  function call(method, args) {
    if (!available) return Promise.reject(new Error('Solo disponible en la app de Android'));
    const plugin = cap.Plugins && cap.Plugins.QuakeBg;
    if (plugin && typeof plugin[method] === 'function') return plugin[method](args || {});
    return cap.nativePromise('QuakeBg', method, args || {});
  }

  window.QuakeNative = { available, call };
})();
