'use strict';

/* =========================================================
   Vista global ("ojo de Dios")
   - Se abre con el planeta del logo, con el botón "Abrir el globo" del panel
     o con cualquier elemento que tenga el atributo data-open-globe
   - Globo 3D que el usuario gira arrastrando (rueda = zoom)
   - Muestra todos los sismos de las últimas 24 h; los de la
     última hora tienen ondas pulsantes
   - Cuando llega una alerta nueva con el globo abierto, la cámara
     viaja a esa ubicación y muestra la alerta
   - Respeta el filtro de país o territorio del panel de configuración
   Usa globe.gl, que se descarga solo la primera vez que abres el globo.
   El HTML de la ventana del globo se crea desde aquí, así que funciona
   aunque tu index.html no lo incluya.
   ========================================================= */
(function () {
  // Carpeta donde vive este archivo: de ahí se cargan globe.css y vendor/ (así no dependen de la ruta de la página)
  const BASE = (() => {
    try {
      return new URL('.', document.currentScript.src).href;
    } catch {
      return 'globe/';
    }
  })();

  // Orden de búsqueda de la librería: copia local (funciona sin internet) y luego CDN con versión fija
  const LIB_URLS = [BASE + 'vendor/globe.gl.min.js'];
  const TEXTURE_EARTH = BASE + 'vendor/earth-night.jpg';
  const TEXTURE_BUMP = BASE + 'vendor/earth-topology.png';

  const RECENT_MS = 60 * 60 * 1000; // ondas pulsantes: última hora
  const TOAST_MS = 9000; // cuánto dura la alerta en pantalla
  const DWELL_MS = 8000; // tiempo en cada alerta si llegan varias seguidas
  const MAX_QUEUE = 5;
  const FLY_MS = 2400;
  const SPIN_RESUME_MS = 12000;

  const $ = (id) => document.getElementById(id);

  const state = {
    open: false,
    globe: null,
    loading: null,
    events: [],
    extra: [], // alertas simuladas (no están en la lista del USGS)
    settings: null,
    region: null, // entrada de QuakeRegions elegida en el filtro
    selectedId: null,
    focusRing: null,
    autoSpin: true,
    spinTimer: null,
    queue: [],
    busy: false,
    lastFocus: null,
  };

  /* ---------- Ventana del globo (se crea si no existe) ---------- */
  const OVERLAY_HTML = `
    <div id="globeOverlay" class="globe" style="position:fixed;inset:0;z-index:100;overflow:hidden;background:#02061a;color:#fff" role="dialog" aria-modal="true" aria-label="Vista global de sismos" hidden>
      <div id="globeCanvas" class="globe__canvas"></div>
      <div class="globe__hud">
        <div>
          <p class="globe__title">Vista global</p>
          <p id="globeStats" class="globe__stats"></p>
        </div>
        <div class="globe__actions">
          <button id="globeRegion" type="button" class="btn btn--outline btn--small" hidden></button>
          <button id="globeHome" type="button" class="btn btn--outline btn--small">Mi ubicación</button>
          <button id="globeSpin" type="button" class="btn btn--outline btn--small" aria-pressed="true">Rotación automática</button>
          <button id="globeClose" type="button" class="btn btn--small">Cerrar ✕</button>
        </div>
      </div>
      <div id="globeStatus" class="globe__status" role="status" hidden></div>
      <div id="globeAlerts" class="globe__alerts" role="alert" aria-live="assertive"></div>
      <aside id="globeInfo" class="globe__info" aria-live="polite" hidden></aside>
      <div class="globe__legend">
        <p><b>Arrastra</b> para girar y usa la rueda o pellizca para acercar.</p>
        <p><span class="legend-dot"></span>Cada columna es un sismo: más alta, más fuerte.</p>
        <p><span class="legend-dot"></span>Las ondas marcan los de la última hora.</p>
        <p><span class="legend-dot legend-dot--me"></span>Tu ubicación.</p>
      </div>
    </div>`;

  function ensureStyles() {
    const has = Array.from(document.styleSheets).some((ss) => ss.href && /globe\.css/.test(ss.href));
    const linked = document.querySelector('link[href*="globe.css"]');
    if (has || linked) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = BASE + 'globe.css';
    document.head.appendChild(link);
  }

  function ensureMarkup() {
    if (!$('globeOverlay')) document.body.insertAdjacentHTML('beforeend', OVERLAY_HTML);
    ensureStyles();

    // Si la página no tiene ningún acceso al globo, se agrega un botón flotante
    if (!document.querySelector('[data-open-globe], #planetBtn')) {
      const fab = document.createElement('button');
      fab.type = 'button';
      fab.className = 'btn globe-fab';
      fab.id = 'planetBtn';
      fab.textContent = 'Abrir el globo';
      document.body.appendChild(fab);
    }
  }

  ensureMarkup();

  // Datos de respaldo: si app.js no envió sismos, el globo los consulta por su cuenta
  const FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
  const DEFAULT_SETTINGS = {
    minMagnitude: 4.5, radiusKm: 500, latitude: 6.2442, longitude: -75.5812, locationName: 'Medellín, Colombia',
  };

  function savedSettings() {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('alertaSismica.settings') || '{}') };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async function fetchFallbackEvents() {
    const res = await fetch(FEED_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('No se pudieron consultar los sismos.');
    const data = await res.json();
    return (data.features || [])
      .map((f) => {
        const [lon, lat, depth] = f.geometry?.coordinates || [];
        const p = f.properties || {};
        if (typeof f.id !== 'string' || !Number.isFinite(p.mag) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return {
          id: f.id,
          magnitude: p.mag,
          place: typeof p.place === 'string' && p.place ? p.place : 'Ubicación desconocida',
          depthKm: Number.isFinite(depth) ? depth : null,
          latitude: lat,
          longitude: lon,
          time: p.time,
        };
      })
      .filter(Boolean);
  }

  /* ---------- Utilidades ---------- */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function timeAgo(ms) {
    const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (s < 5) return 'ahora';
    if (s < 60) return `hace ${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `hace ${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `hace ${h} h ${m % 60} min`;
    return `hace ${Math.floor(h / 24)} d`;
  }

  const distanceToUser = (eq) =>
    eq.distanceKm !== undefined
      ? eq.distanceKm
      : Math.round(
          QuakeGeo.haversineKm(state.settings.latitude, state.settings.longitude, eq.latitude, eq.longitude) * 10
        ) / 10;

  const isRecent = (eq) => Date.now() - eq.time < RECENT_MS;

  /* ---------- Carga de la librería ---------- */
  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = url;
      el.async = true;
      el.onload = () => (typeof window.Globe === 'function' ? resolve() : (el.remove(), reject(new Error(url))));
      el.onerror = () => {
        el.remove();
        reject(new Error(url));
      };
      document.head.appendChild(el);
    });
  }

  // Prueba las direcciones en orden; si una tarda más de 8 s empieza la siguiente SIN cancelar la anterior
  // (la primera que termine gana). Así una conexión lenta no hace fallar la carga.
  let libPromise = null;
  const STAGGER_MS = 8000;
  const GIVE_UP_MS = 90000;

  function ensureLibrary() {
    if (typeof window.Globe === 'function') return Promise.resolve();
    if (libPromise) return libPromise;
    libPromise = new Promise((resolve, reject) => {
      let i = 0;
      let pending = 0;
      let settled = false;
      let stagger = null;
      const giveUp = setTimeout(() => finish(false), GIVE_UP_MS);

      function finish(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(stagger);
        clearTimeout(giveUp);
        if (ok) return resolve();
        libPromise = null; // permite reintentar
        reject(new Error('No se pudo descargar la librería del globo. Revisa tu conexión a internet y toca Reintentar.'));
      }

      function next() {
        if (settled) return;
        clearTimeout(stagger);
        if (i >= LIB_URLS.length) {
          if (!pending) finish(false);
          return;
        }
        pending++;
        stagger = setTimeout(next, STAGGER_MS);
        loadScript(LIB_URLS[i++]).then(
          () => finish(true),
          () => {
            pending--;
            next();
          }
        );
      }
      next();
    });
    return libPromise;
  }

  // Descarga la librería en segundo plano cuando la página está tranquila, para que el globo abra al instante
  function preloadLibrary() {
    if (navigator.connection && navigator.connection.saveData) return;
    ensureLibrary().catch(() => {});
  }
  if ('requestIdleCallback' in window) setTimeout(() => requestIdleCallback(preloadLibrary, { timeout: 15000 }), 4000);
  else setTimeout(preloadLibrary, 8000);

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return false;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  /* ---------- Creación del globo ---------- */
  function pointColor(d) {
    if (d.kind === 'me') return '#9fe8ff';
    const m = d.eq.magnitude;
    if (m >= 5) return '#ff1744';
    if (m >= 3) return '#ff4d6d';
    return '#ff8fa3';
  }

  function createGlobe() {
    const host = $('globeCanvas');

    const g = window
      .Globe({ waitForGlobeReady: false })(host)
      .backgroundColor('rgba(0,0,0,0)')
      .globeImageUrl(TEXTURE_EARTH)
      .bumpImageUrl(TEXTURE_BUMP)
      .showAtmosphere(true)
      .atmosphereColor('#3d8bff')
      .atmosphereAltitude(0.22)
      // Sismos como columnas: más altas y gruesas = mayor magnitud
      .pointLat('lat')
      .pointLng('lng')
      .pointColor(pointColor)
      .pointAltitude((d) => (d.kind === 'me' ? 0.02 : Math.max(0.012, d.eq.magnitude / 26)))
      .pointRadius((d) => (d.kind === 'me' ? 0.55 : Math.max(0.14, 0.12 + d.eq.magnitude * 0.05)))
      .pointResolution(10)
      .pointLabel((d) =>
        d.kind === 'me'
          ? `<div class="globe-tip"><b>Tu ubicación</b><br>${esc(state.settings.locationName)}</div>`
          : `<div class="globe-tip"><b>M ${d.eq.magnitude.toFixed(1)}</b><br>${esc(d.eq.place)}</div>`
      )
      .onPointClick((d) => {
        if (d.kind === 'quake') selectQuake(d.eq);
      })
      .onPointHover((d) => {
        host.style.cursor = d ? 'pointer' : 'grab';
      })
      .onGlobeClick(() => clearSelection())
      // Ondas pulsantes en los sismos de la última hora
      .ringLat('lat')
      .ringLng('lng')
      .ringColor((d) => (t) => `rgba(255, ${d.big ? 90 : 23}, ${d.big ? 110 : 68}, ${Math.max(0, 1 - t)})`)
      .ringMaxRadius((d) => (d.big ? 9 : Math.max(2, d.mag * 1.3)))
      .ringPropagationSpeed((d) => (d.big ? 4 : 2))
      .ringRepeatPeriod((d) => (d.big ? 700 : 1200));

    const controls = g.controls();
    controls.autoRotate = state.autoSpin;
    controls.autoRotateSpeed = 0.45;
    controls.enableDamping = true;
    controls.minDistance = 125;
    controls.maxDistance = 520;
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
      scheduleSpinResume(SPIN_RESUME_MS / 2);
    });

    host.style.cursor = 'grab';

    const fit = () => g.width(host.clientWidth).height(host.clientHeight);
    new ResizeObserver(fit).observe(host);
    fit();

    return g;
  }

  async function ensureGlobe() {
    if (state.globe) return;
    if (!state.loading) {
      state.loading = ensureLibrary()
        .then(() => {
          if (!hasWebGL()) {
            throw new Error('Tu navegador o dispositivo no tiene WebGL activado, que el globo 3D necesita. Activa la aceleración por hardware o prueba otro navegador.');
          }
          state.globe = createGlobe();
        })
        .finally(() => {
          state.loading = null;
        });
    }
    await state.loading;
  }

  /* ---------- Datos en el globo ---------- */
  function render() {
    if (!state.globe || !state.settings) return;
    const s = state.settings;

    const known = new Set(state.events.map((e) => e.id));
    const all = [...state.events, ...state.extra.filter((e) => !known.has(e.id))];
    const quakes = state.region ? all.filter((eq) => QuakeRegions.matches(eq, state.region)) : all;

    const points = quakes.map((eq) => ({ kind: 'quake', lat: eq.latitude, lng: eq.longitude, eq }));
    points.push({ kind: 'me', lat: s.latitude, lng: s.longitude });
    state.globe.pointsData(points);

    const rings = quakes
      .filter(isRecent)
      .map((eq) => ({ lat: eq.latitude, lng: eq.longitude, mag: eq.magnitude }));
    if (state.focusRing) rings.push(state.focusRing);
    state.globe.ringsData(rings);

    const recent = quakes.filter(isRecent).length;
    const strongest = quakes.reduce((m, e) => Math.max(m, e.magnitude), -Infinity);
    const where = state.region ? ` en ${state.region.label}` : '';
    $('globeStats').textContent = quakes.length
      ? `${quakes.length} sismos${where} en 24 h · ${recent} en la última hora · mayor M ${strongest.toFixed(1)}`
      : state.region
        ? `Sin sismos registrados en ${state.region.label} en las últimas 24 h`
        : 'Sin datos todavía';

    const chip = $('globeRegion');
    chip.hidden = !state.region;
    if (state.region) chip.textContent = `Filtro: ${state.region.label} ✕`;
  }

  // Punto medio de los sismos mostrados y qué tan abierta debe ser la cámara
  function regionView() {
    const known = new Set(state.events.map((e) => e.id));
    const quakes = [...state.events, ...state.extra.filter((e) => !known.has(e.id))].filter((eq) =>
      QuakeRegions.matches(eq, state.region)
    );
    if (!quakes.length) return null;
    let x = 0, y = 0, z = 0;
    for (const q of quakes) {
      const la = (q.latitude * Math.PI) / 180;
      const lo = (q.longitude * Math.PI) / 180;
      x += Math.cos(la) * Math.cos(lo);
      y += Math.cos(la) * Math.sin(lo);
      z += Math.sin(la);
    }
    const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
    const lng = (Math.atan2(y, x) * 180) / Math.PI;
    const spread = quakes.reduce((m, q) => Math.max(m, QuakeGeo.haversineKm(lat, lng, q.latitude, q.longitude) / 111.19), 0);
    return { lat, lng, altitude: Math.min(2.2, Math.max(0.5, 0.4 + spread / 35)) };
  }

  function showRegionOrHome(ms) {
    if (state.region) {
      const v = regionView();
      if (v) return flyTo(v.lat, v.lng, v.altitude, ms);
    }
    if (state.settings) flyTo(state.settings.latitude, state.settings.longitude, 2.2, ms);
  }

  /* ---------- Cámara ---------- */
  function stopSpin() {
    if (!state.globe) return;
    state.globe.controls().autoRotate = false;
    clearTimeout(state.spinTimer);
  }

  function scheduleSpinResume(ms) {
    clearTimeout(state.spinTimer);
    if (!state.autoSpin) return;
    state.spinTimer = setTimeout(() => {
      if (state.globe && state.open) state.globe.controls().autoRotate = true;
    }, ms);
  }

  function flyTo(lat, lng, altitude, ms) {
    if (!state.globe) return;
    stopSpin();
    state.globe.pointOfView({ lat, lng, altitude }, ms);
    scheduleSpinResume(SPIN_RESUME_MS);
  }

  function warp() {
    const box = $('globeOverlay');
    box.classList.remove('globe--warp');
    void box.offsetWidth; // reinicia la animación
    box.classList.add('globe--warp');
  }

  /* ---------- Detalle de un sismo ---------- */
  function clearSelection() {
    state.selectedId = null;
    $('globeInfo').hidden = true;
  }

  function infoRow(label, value) {
    const wrap = el('div');
    wrap.append(el('dt', null, label), el('dd', null, value));
    return wrap;
  }

  function selectQuake(eq) {
    state.selectedId = eq.id;
    flyTo(eq.latitude, eq.longitude, 0.7, 1200);

    const panel = $('globeInfo');
    panel.replaceChildren();

    const head = el('div', 'globe-info__head');
    head.appendChild(el('div', 'globe-info__mag', `M ${eq.magnitude.toFixed(1)}`));
    const close = el('button', 'globe-info__close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar detalle');
    close.addEventListener('click', clearSelection);
    head.appendChild(close);
    panel.appendChild(head);

    panel.appendChild(el('h3', 'globe-info__place', eq.place));

    const country = QuakeGeo.countryOfPlace(eq.place);
    const dl = el('dl', 'globe-info__list');
    dl.appendChild(infoRow('Distancia a ti', `${distanceToUser(eq)} km · ${state.settings.locationName}`));
    dl.appendChild(infoRow('Hora', `${new Date(eq.time).toLocaleString('es-CO')} (${timeAgo(eq.time)})`));
    dl.appendChild(infoRow('Profundidad', eq.depthKm === null ? 'N/D' : `${eq.depthKm.toFixed(1)} km`));
    dl.appendChild(infoRow('Coordenadas', `${eq.latitude.toFixed(3)}, ${eq.longitude.toFixed(3)}`));
    if (country) dl.appendChild(infoRow('País', country.label));
    panel.appendChild(dl);

    if (QuakeGeo.sameCountry(eq.place, state.settings.locationName)) {
      panel.appendChild(el('p', 'globe-warn', 'Ocurre en tu país: es posible que puedas sentirlo.'));
    }
    panel.hidden = false;
  }

  /* ---------- Alertas dentro del globo ---------- */
  function showToast(a) {
    const box = $('globeAlerts');
    while (box.children.length >= 2) box.firstChild.remove();

    const toast = el('article', 'globe-toast');
    toast.appendChild(el('div', 'globe-toast__mag', `M ${a.magnitude.toFixed(1)}`));

    const body = el('div', 'globe-toast__body');
    body.appendChild(el('p', 'globe-toast__title', a.simulated ? 'Alerta simulada · viajando al sismo' : 'Sismo ocurriendo ahora · viajando al sismo'));
    body.appendChild(el('p', 'globe-toast__place', a.place));

    const country = a.country || QuakeGeo.countryOfPlace(a.place)?.label;
    body.appendChild(
      el('p', 'globe-toast__meta', `A ${distanceToUser(a)} km de ${state.settings.locationName}${country ? ` · ${country}` : ''}`)
    );
    if (a.sameCountry) {
      body.appendChild(el('p', 'globe-warn', 'Ocurre en tu país: es posible que puedas sentirlo.'));
    }
    toast.appendChild(body);

    const close = el('button', 'globe-toast__close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar alerta');
    close.addEventListener('click', () => toast.remove());
    toast.appendChild(close);

    box.appendChild(toast);
    setTimeout(() => toast.remove(), TOAST_MS);
  }

  function nextAlert() {
    const a = state.queue.shift();
    if (!a || !state.open) {
      state.busy = false;
      return;
    }
    state.busy = true;

    if (a.simulated && !state.extra.some((e) => e.id === a.id)) state.extra.push(a);
    state.focusRing = { lat: a.latitude, lng: a.longitude, mag: a.magnitude, big: true };
    render();

    clearSelection();
    warp();
    showToast(a);
    flyTo(a.latitude, a.longitude, 0.55, FLY_MS);

    setTimeout(() => {
      state.focusRing = null;
      render();
      nextAlert();
    }, DWELL_MS);
  }

  // Lo llama app.js cada vez que se genera una alerta
  function pushAlert(a) {
    if (!state.open || !state.globe) return; // con el globo cerrado, solo avisa el banner
    state.queue.push(a);
    state.queue = state.queue.slice(-MAX_QUEUE);
    if (!state.busy) nextAlert();
  }

  /* ---------- Abrir / cerrar ---------- */
  function setStatus(message, retry) {
    const box = $('globeStatus');
    box.replaceChildren();
    box.hidden = !message;
    if (!message) return;
    box.appendChild(el('p', null, message));
    if (retry) {
      const b = el('button', 'btn btn--small', 'Reintentar');
      b.type = 'button';
      b.addEventListener('click', retry);
      box.appendChild(b);
    }
  }

  async function load() {
    setStatus('Cargando el globo…');
    try {
      if (!state.settings) state.settings = savedSettings();
      await ensureGlobe();
      if (!state.events.length) {
        try {
          state.events = (await fetchFallbackEvents()).sort((a, b) => b.time - a.time);
        } catch (err) {
          console.warn('[globo] sin datos de respaldo', err);
        }
      }
      setStatus('');
      state.globe.resumeAnimation();
      render();
      showRegionOrHome(0);
    } catch (err) {
      console.error('[globo]', err);
      setStatus(err.message, load);
    }
  }

  function open() {
    if (state.open) return;
    state.open = true;
    state.lastFocus = document.activeElement;

    $('globeOverlay').hidden = false;
    ensureStyles();
    const app = document.querySelector('.app');
    if (app) app.inert = true;
    document.body.style.overflow = 'hidden';
    try { $('globeClose').focus(); } catch { /* sin foco */ }
    load();
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    state.queue = [];
    state.busy = false;
    state.focusRing = null;
    clearTimeout(state.spinTimer);
    clearSelection();
    $('globeAlerts').replaceChildren();
    if (state.globe) state.globe.pauseAnimation();

    $('globeOverlay').hidden = true;
    const app = document.querySelector('.app');
    if (app) app.inert = false;
    document.body.style.overflow = '';
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') state.lastFocus.focus();
  }

  // Lo llama app.js después de cada consulta o cambio de configuración
  function update(events, settings) {
    state.events = events;
    state.settings = settings;
    if (state.open) render();
  }

  // Lo llama app.js cuando cambia el filtro de país o territorio
  function setRegion(entry) {
    state.region = entry || null;
    if (!state.open || !state.globe) return;
    clearSelection();
    render();
    showRegionOrHome(1600);
  }

  /* ---------- Controles ---------- */
  document.addEventListener('click', (ev) => {
    if (ev.target.closest && ev.target.closest('[data-open-globe], #planetBtn')) open();
  });
  $('globeRegion').addEventListener('click', () => document.dispatchEvent(new CustomEvent('quake:clear-region')));
  $('globeClose').addEventListener('click', close);

  $('globeHome').addEventListener('click', () => {
    if (!state.settings) return;
    clearSelection();
    flyTo(state.settings.latitude, state.settings.longitude, 1.3, 1600);
  });

  $('globeSpin').addEventListener('click', () => {
    state.autoSpin = !state.autoSpin;
    $('globeSpin').setAttribute('aria-pressed', String(state.autoSpin));
    if (state.globe) state.globe.controls().autoRotate = state.autoSpin;
    if (!state.autoSpin) clearTimeout(state.spinTimer);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.open) close();
  });

  window.QuakeGlobe = { open, close, update, pushAlert, setRegion };
})();
