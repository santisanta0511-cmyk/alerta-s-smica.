'use strict';

/* =========================================================
   Alerta Sísmica (versión simple, sin servidor)
   Consulta el GeoJSON público del USGS desde el navegador
   cada 30 segundos y actualiza la pantalla en vivo.
   La configuración se guarda en el navegador (localStorage).

   Vista global: globe/globe.js (se abre con el planeta del logo)
   País y distancia: globe/geo.js
   ========================================================= */

const FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
const POLL_MS = 30 * 1000; // consulta cada 30 s
const RETRY_MS = 15 * 1000; // si falla, reintenta a los 15 s
const FETCH_TIMEOUT_MS = 15000;
const FRESH_MS = 8000; // tiempo que un evento nuevo se muestra resaltado
const ALERT_MAX_AGE_MIN = 60; // solo alerta por eventos de la última hora
const MAX_ITEMS = 200;
const MAX_ALERTS_ON_SCREEN = 3;
const BASE_TITLE = 'Alerta Sísmica';

const KEY_SETTINGS = 'alertaSismica.settings';
const KEY_SEEN = 'alertaSismica.seen';
const KEY_REGION = 'alertaSismica.region';
const KEY_PREFS = 'alertaSismica.prefs';
const SOUND_MAX_AGE_MIN = 15; // la sirena solo suena por sismos muy recientes
const ALERT_FELT_MMI = 3.5; // también alerta si se espera intensidad "Leve" o más en tu ubicación

const PREF_DEFAULTS = {
  sound: true,
  soundMode: 'reach', // 'reach' = solo si puede sentirse en tu ubicación, 'all' = toda alerta
  volume: 0.8,
  notify: true,
  notifMode: 'reach',
  situation: 'high',
  follow: false,
};

const DEFAULTS = {
  minMagnitude: 4.5,
  radiusKm: 500,
  latitude: 6.2442,
  longitude: -75.5812,
  locationName: 'Medellín, Colombia',
};

// Si geo.js / countries.js no cargan, la lista de sismos sigue funcionando (solo se pierden país y filtro)
window.QuakeGeo = window.QuakeGeo || {
  countryOfPlace: () => null,
  countryOfUser: () => null,
  sameCountry: () => false,
  haversineKm: (a, b, c, d) => haversineKm(a, b, c, d),
};
window.QuakeRegions = window.QuakeRegions || { list: [], find: () => null, matches: () => true };

/* ---------- Utilidades ---------- */
const $ = (id) => document.getElementById(id);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => (isNum(v) ? v : null);
const strOrNull = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const orNA = (v, suffix = '') => (v === null || v === undefined ? 'N/D' : `${v}${suffix}`);

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* el navegador no permite guardar: la app sigue funcionando */
  }
}

// Crea un elemento con texto seguro (textContent evita inyección de HTML)
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const rad = (d) => (d * Math.PI) / 180;

function haversineKm(lat1, lon1, lat2, lon2) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Dirección del sismo respecto a tu ubicación (norte, noreste, este...)
function directionFrom(lat1, lon1, lat2, lon2) {
  const dLon = rad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(rad(lat2));
  const x =
    Math.cos(rad(lat1)) * Math.sin(rad(lat2)) -
    Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(dLon);
  const deg = (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
  return ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(deg / 45) % 8];
}

const formatDate = (ms) => new Date(ms).toLocaleString('es-CO');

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

// Span cuyo texto "hace X" se actualiza cada segundo
function relSpan(ms) {
  const span = el('span', 'rel', timeAgo(ms));
  span.dataset.time = String(ms);
  return span;
}

/* ---------- Estado ---------- */
function sanitizeSettings(s) {
  const out = { ...DEFAULTS };
  if (isNum(s.minMagnitude) && s.minMagnitude >= -2 && s.minMagnitude <= 10) out.minMagnitude = s.minMagnitude;
  if (isNum(s.radiusKm) && s.radiusKm > 0 && s.radiusKm <= 20000) out.radiusKm = s.radiusKm;
  if (isNum(s.latitude) && s.latitude >= -90 && s.latitude <= 90) out.latitude = s.latitude;
  if (isNum(s.longitude) && s.longitude >= -180 && s.longitude <= 180) out.longitude = s.longitude;
  if (typeof s.locationName === 'string' && s.locationName.trim()) out.locationName = s.locationName.trim().slice(0, 100);
  return out;
}

let settings = sanitizeSettings(loadJSON(KEY_SETTINGS, {}));

function sanitizePrefs(p) {
  const out = { ...PREF_DEFAULTS };
  if (!p || typeof p !== 'object') return out;
  if (typeof p.sound === 'boolean') out.sound = p.sound;
  if (p.soundMode === 'reach' || p.soundMode === 'all') out.soundMode = p.soundMode;
  if (isNum(p.volume) && p.volume >= 0.1 && p.volume <= 1) out.volume = p.volume;
  if (typeof p.notify === 'boolean') out.notify = p.notify;
  if (p.notifMode === 'reach' || p.notifMode === 'all') out.notifMode = p.notifMode;
  if (QuakeSafety.GUIDE.some((g) => g.key === p.situation)) out.situation = p.situation;
  if (typeof p.follow === 'boolean') out.follow = p.follow;
  return out;
}
let prefs = sanitizePrefs(loadJSON(KEY_PREFS, {}));
const savePrefs = () => {
  saveJSON(KEY_PREFS, prefs);
  try { scheduleBgSync(); } catch { /* el servicio nativo aún no está inicializado */ }
};
const impactOf = (eq) => QuakeSafety.impactAt(eq, settings.latitude, settings.longitude);
let earthquakes = []; // ordenados del más reciente al más antiguo
let alerts = [];
const seen = new Set(loadJSON(KEY_SEEN, []));
const loadedIds = new Set(); // todos los ids ya recibidos (la lista se recorta a MAX_ITEMS)
const fresh = new Map(); // id -> instante hasta el que se resalta como "nuevo"
const expanded = new Set(); // ids de las tarjetas con detalles abiertos

let regionFilter = null; // país o territorio elegido (entrada de QuakeRegions)
let firstLoad = true;
let polling = false;
let nextPollAt = Date.now();

/* ---------- Validación y evaluación ---------- */
function parseFeature(feature) {
  if (!feature || typeof feature !== 'object') return null;
  const { id, properties: p, geometry: g } = feature;
  if (typeof id !== 'string' || !id || !p || !g || !Array.isArray(g.coordinates)) return null;

  const [lon, lat, depth] = g.coordinates;
  if (!isNum(p.mag) || p.mag < -2 || p.mag > 10) return null;
  if (!isNum(p.time)) return null;
  if (!isNum(lat) || lat < -90 || lat > 90) return null;
  if (!isNum(lon) || lon < -180 || lon > 180) return null;

  return {
    id,
    magnitude: p.mag,
    place: strOrNull(p.place) || 'Ubicación desconocida',
    depthKm: isNum(depth) ? depth : null,
    latitude: lat,
    longitude: lon,
    time: p.time,
    tsunami: p.tsunami === 1,
    simulated: false,
    // Datos extra que se muestran en "Ver más detalles"
    magType: strOrNull(p.magType),
    status: strOrNull(p.status),
    eventType: strOrNull(p.type),
    felt: numOrNull(p.felt),
    cdi: numOrNull(p.cdi),
    mmi: numOrNull(p.mmi),
    pager: strOrNull(p.alert),
    sig: numOrNull(p.sig),
    net: strOrNull(p.net),
    nst: numOrNull(p.nst),
    gap: numOrNull(p.gap),
    updated: numOrNull(p.updated),
  };
}

// Un evento genera aviso si supera la magnitud mínima; "zona de alerta" si además está dentro del radio
function evaluate(eq) {
  const distanceKm =
    Math.round(haversineKm(settings.latitude, settings.longitude, eq.latitude, eq.longitude) * 10) / 10;
  const meetsMagnitude = eq.magnitude >= settings.minMagnitude;
  return {
    distanceKm,
    meetsMagnitude, // genera aviso en cualquier parte del mundo
    isAlert: meetsMagnitude && distanceKm <= settings.radiusKm, // además está dentro de tu zona
  };
}

/* ---------- Estado de conexión ---------- */
function setApiStatus(state, errorMessage) {
  $('apiPill').className = `pill pill--${state === 'ok' ? 'ok' : state === 'error' ? 'error' : 'wait'}`;
  $('apiText').textContent =
    state === 'ok' ? 'En vivo · API conectada' : state === 'error' ? 'API con error' : 'Conectando…';

  const err = $('apiError');
  err.hidden = state !== 'error';
  err.textContent = state === 'error' ? errorMessage : '';

  if (state === 'ok') {
    $('lastUpdate').textContent = `Actualizado ${new Date().toLocaleTimeString('es-CO')}`;
  }
}

function updateCountdown() {
  const box = $('nextCheck');
  if (polling) {
    box.textContent = 'Consultando…';
  } else {
    const s = Math.max(0, Math.ceil((nextPollAt - Date.now()) / 1000));
    box.textContent = `Próxima consulta en ${s} s`;
  }
}

/* ---------- Consulta a la API ---------- */
async function fetchFeed() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let response;
  try {
    // index.html inicia la consulta antes de descargar los scripts: se aprovecha una sola vez
    const early = window.__earlyFeed;
    window.__earlyFeed = null;
    const aborted = new Promise((resolve) => controller.signal.addEventListener('abort', () => resolve(null)));
    response = early ? await Promise.race([early.catch(() => null), aborted]) : null;
    if (!response || !response.ok) {
      response = await fetch(FEED_URL, { signal: controller.signal, cache: 'no-store' });
    }
  } catch (err) {
    throw new Error(
      err.name === 'AbortError'
        ? 'La API sísmica tardó demasiado en responder.'
        : 'No se pudo contactar la API sísmica. Revisa tu conexión a internet.'
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw new Error(`La API sísmica respondió con el estado HTTP ${response.status}.`);

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('La API sísmica devolvió una respuesta que no es JSON válido.');
  }
  if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('La respuesta de la API sísmica no tiene el formato GeoJSON esperado.');
  }
  return data.features.map(parseFeature).filter(Boolean);
}

async function poll() {
  if (polling) return;
  polling = true;
  updateCountdown();
  let ok = false;

  try {
    const events = await fetchFeed();
    const known = loadedIds;

    // Del más antiguo al más reciente para procesar las alertas en orden
    events.sort((a, b) => a.time - b.time);
    for (const eq of events) {
      if (known.has(eq.id)) continue;
      known.add(eq.id);
      if (!firstLoad) fresh.set(eq.id, Date.now() + FRESH_MS);

      const { meetsMagnitude } = evaluate(eq);
      const ageMin = (Date.now() - eq.time) / 60000;
      // Avisa si supera la magnitud mínima, o si (aunque sea pequeño) puede sentirse donde estás
      const reachesYou = impactOf(eq).mmi >= ALERT_FELT_MMI;
      if ((meetsMagnitude || reachesYou) && ageMin <= ALERT_MAX_AGE_MIN && !seen.has(eq.id)) {
        // Un fallo al avisar (sonido, notificación...) no debe impedir que se carguen los sismos
        try { addAlert(eq); } catch (err) { console.error('[alerta]', err); }
      }
      seen.add(eq.id);
    }
    saveJSON(KEY_SEEN, [...seen].slice(-1000));

    earthquakes = events.sort((a, b) => b.time - a.time).slice(0, MAX_ITEMS);
    firstLoad = false;
    ok = true;
    try { window.QuakeGlobe?.update(earthquakes, settings); } catch (err) { console.error('[globo]', err); }
    setApiStatus('ok');
  } catch (err) {
    setApiStatus('error', err.message);
    console.error('[poll]', err);
  } finally {
    polling = false;
    nextPollAt = Date.now() + (ok ? POLL_MS : RETRY_MS);
  }

  renderList();
  if (regionFilter) updateRegionStatus(false);
  updateCountdown();
}

/* ---------- Alertas ---------- */
function addAlert(eq) {
  const { distanceKm, isAlert } = evaluate(eq);
  const country = QuakeGeo.countryOfPlace(eq.place);
  const enriched = {
    ...eq,
    distanceKm,
    inZone: isAlert,
    country: country ? country.label : null,
    sameCountry: QuakeGeo.sameCountry(eq.place, settings.locationName),
    impact: impactOf(eq),
  };
  alerts = [enriched, ...alerts.filter((a) => a.id !== eq.id)].slice(0, MAX_ALERTS_ON_SCREEN);
  renderAlerts();
  renderLocal();
  warnUser(enriched);
  // Con el globo abierto, la cámara viaja al sismo; con el globo cerrado, solo avisa el banner
  window.QuakeGlobe?.pushAlert(enriched);
}

function renderAlerts() {
  const box = $('alerts');
  box.replaceChildren();

  for (const a of alerts) {
    const banner = el('article', 'alert-banner');
    banner.appendChild(el('div', 'alert-banner__mag', `M ${a.magnitude.toFixed(1)}`));

    const body = el('div', 'alert-banner__body');
    const title = el('h2', null, a.simulated ? 'Alerta simulada' : 'Alerta sísmica');
    if (a.simulated) title.appendChild(el('span', 'tag', 'PRUEBA'));
    if (a.inZone) title.appendChild(el('span', 'tag', 'EN TU ZONA'));
    body.appendChild(title);
    body.appendChild(el('p', 'alert-banner__place', a.place));

    const ul = el('ul');
    ul.appendChild(
      el('li', null, `A ${a.distanceKm} km de ${settings.locationName}${a.country ? ` · ${a.country}` : ''}`)
    );
    ul.appendChild(el('li', null, `Profundidad: ${a.depthKm === null ? 'N/D' : a.depthKm.toFixed(1) + ' km'}`));
    const timeLi = el('li', null, `Hora: ${formatDate(a.time)} · `);
    timeLi.appendChild(relSpan(a.time));
    ul.appendChild(timeLi);
    ul.appendChild(el('li', null, `Coordenadas: ${a.latitude.toFixed(3)}, ${a.longitude.toFixed(3)}`));
    if (a.tsunami) ul.appendChild(el('li', null, 'La fuente indica posible alerta de tsunami'));
    if (a.impact) {
      ul.appendChild(
        el(
          'li',
          a.impact.canReach ? 'alert-banner__warn' : null,
          a.impact.canReach
            ? `Puede sentirse en tu ubicación: intensidad estimada ${a.impact.level.label} (${a.impact.roman}).`
            : `En tu ubicación: ${a.impact.level.felt.toLowerCase()}.`
        )
      );
    }
    if (a.sameCountry) {
      ul.appendChild(el('li', 'alert-banner__warn', 'Ocurre en tu país: es posible que puedas sentirlo.'));
    }
    body.appendChild(ul);
    banner.appendChild(body);

    const close = el('button', 'alert-banner__close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar alerta');
    close.addEventListener('click', () => {
      alerts = alerts.filter((x) => x.id !== a.id);
      renderAlerts();
    });
    banner.appendChild(close);

    box.appendChild(banner);
  }

  // La pestaña avisa aunque estés en otra ventana
  document.title = alerts.length ? `🚨 M${alerts[0].magnitude.toFixed(1)} · ${BASE_TITLE}` : BASE_TITLE;
}

function simulateAlert() {
  const distance = Math.min(settings.radiusKm / 2, 50);
  const home = QuakeGeo.countryOfUser(settings.locationName);
  const lat = settings.latitude + distance / 111.19;
  addAlert({
    id: `simulado-${Date.now()}`,
    magnitude: Math.min(10, Math.max(settings.minMagnitude + 0.5, 5)),
    place: `SIMULACIÓN: evento de prueba${home ? `, ${home.label}` : ''}`,
    depthKm: 10,
    latitude: lat > 90 ? settings.latitude - distance / 111.19 : lat,
    longitude: settings.longitude,
    time: Date.now(),
    tsunami: false,
    simulated: true,
  });
  closeSettings();
  showFormMessage('Alerta simulada generada (no es un evento real): suena la alarma, llega la notificación y aparece en "Sismo registrado en tu ubicación".', 'ok');
}

/* ---------- Lista de terremotos ---------- */
function magnitudeLevel(m) {
  if (m >= 6) return 'severe';
  if (m >= 5) return 'high';
  if (m >= 3) return 'mid';
  return 'low';
}

function magnitudeClass(m) {
  if (m < 2) return 'Micro';
  if (m < 4) return 'Menor';
  if (m < 5) return 'Ligero';
  if (m < 6) return 'Moderado';
  if (m < 7) return 'Fuerte';
  if (m < 8) return 'Mayor';
  return 'Gran terremoto';
}

function depthClass(d) {
  if (d === null) return 'N/D';
  if (d < 70) return 'Superficial';
  if (d <= 300) return 'Intermedio';
  return 'Profundo';
}

const EVENT_TYPES = {
  earthquake: 'Sismo',
  explosion: 'Explosión',
  'quarry blast': 'Explosión de cantera',
  'ice quake': 'Sismo de hielo',
  'nuclear explosion': 'Explosión nuclear',
  'other event': 'Otro evento',
};

const STATUS_LABELS = {
  automatic: 'Automático (puede ser corregido)',
  reviewed: 'Revisado por un analista',
};

const PAGER_LABELS = {
  green: 'Verde (impacto bajo)',
  yellow: 'Amarilla (impacto moderado)',
  orange: 'Naranja (impacto alto)',
  red: 'Roja (impacto muy alto)',
};

function detail(label, value) {
  const wrap = el('div');
  wrap.appendChild(el('dt', null, label));
  const dd = el('dd');
  dd.append(value); // acepta texto o un nodo
  wrap.appendChild(dd);
  return wrap;
}

// Sección desplegable con más información del sismo, dentro de la misma tarjeta
function buildMore(eq) {
  const more = el('details', 'card__more');
  if (expanded.has(eq.id)) more.open = true;
  more.addEventListener('toggle', () => {
    if (more.open) expanded.add(eq.id);
    else expanded.delete(eq.id);
  });

  const summary = el('summary');
  summary.append(el('span', 'when-closed', 'Ver más detalles'), el('span', 'when-open', 'Ocultar detalles'));
  more.appendChild(summary);

  const fill = () => {
    if (more.dataset.filled) return;
    more.dataset.filled = '1';
    const dir = directionFrom(settings.latitude, settings.longitude, eq.latitude, eq.longitude);
    const stations = [eq.net ? eq.net.toUpperCase() : null, eq.nst !== null ? `${eq.nst} estaciones` : null]
      .filter(Boolean)
      .join(' · ');

    const updatedValue = document.createDocumentFragment();
    if (eq.updated !== null) updatedValue.append(formatDate(eq.updated), relSpan(eq.updated));
    else updatedValue.append('N/D');

    const grid = el('dl', 'card__details card__extra');
    grid.appendChild(detail('Clasificación', magnitudeClass(eq.magnitude)));
    grid.appendChild(detail('Tipo de profundidad', depthClass(eq.depthKm)));
    grid.appendChild(detail('Ubicación respecto a ti', `Al ${dir} de ${settings.locationName}`));
    grid.appendChild(detail('Tipo de evento', eq.eventType ? EVENT_TYPES[eq.eventType] || eq.eventType : 'N/D'));
    grid.appendChild(
      detail('Método de magnitud', eq.magType ? eq.magType.charAt(0).toUpperCase() + eq.magType.slice(1) : 'N/D')
    );
    grid.appendChild(detail('Estado', eq.status ? STATUS_LABELS[eq.status] || eq.status : 'N/D'));
    grid.appendChild(detail('Reportes "¿Lo sentiste?"', eq.felt === null ? 'Sin reportes' : `${eq.felt} personas`));
    grid.appendChild(detail('Intensidad instrumental (MMI)', orNA(eq.mmi !== null ? eq.mmi.toFixed(1) : null)));
    grid.appendChild(detail('Intensidad reportada (CDI)', orNA(eq.cdi !== null ? eq.cdi.toFixed(1) : null)));
    grid.appendChild(detail('Alerta PAGER', eq.pager ? PAGER_LABELS[eq.pager] || eq.pager : 'Sin evaluar'));
    grid.appendChild(detail('Significancia', orNA(eq.sig)));
    grid.appendChild(detail('Red sísmica', stations || 'N/D'));
    grid.appendChild(detail('Brecha azimutal', orNA(eq.gap, '°')));
    grid.appendChild(detail('Última actualización', updatedValue));
    grid.appendChild(detail('Hora UTC', new Date(eq.time).toUTCString()));
    grid.appendChild(detail('ID del evento', eq.id));
    more.appendChild(grid);

  };
  if (more.open) fill();
  more.addEventListener('toggle', () => { if (more.open) fill(); });

  return more;
}

function buildCard(eq, info) {
  const isFresh = (fresh.get(eq.id) || 0) > Date.now();
  const card = el('article', `card${info.isAlert ? ' card--alert' : ''}${isFresh ? ' card--new' : ''}`);
  if (isFresh) card.dataset.fresh = String(fresh.get(eq.id));

  const mag = el('div', `card__mag card__mag--${magnitudeLevel(eq.magnitude)}`);
  mag.appendChild(el('span', 'card__mag-value', eq.magnitude.toFixed(1)));
  mag.appendChild(el('span', 'card__mag-label', 'Magnitud'));
  card.appendChild(mag);

  const body = el('div', 'card__body');
  body.appendChild(el('h3', 'card__place', eq.place));

  const badges = el('div', 'card__badges');
  if (isFresh) badges.appendChild(el('span', 'badge badge--new', 'Nuevo'));
  if (info.isAlert) badges.appendChild(el('span', 'badge badge--alert', 'Zona de alerta'));
  if (eq.tsunami) {
    const t = el('span', 'badge badge--tsunami', 'Posible alerta de tsunami');
    t.title = 'La fuente marcó este evento con posible alerta de tsunami. Consulta los boletines oficiales.';
    badges.appendChild(t);
  }
  body.appendChild(badges);

  const timeValue = document.createDocumentFragment();
  timeValue.append(formatDate(eq.time), relSpan(eq.time));

  const dl = el('dl', 'card__details');
  dl.appendChild(detail('Profundidad', eq.depthKm === null ? 'N/D' : `${eq.depthKm.toFixed(1)} km`));
  dl.appendChild(detail('Fecha y hora', timeValue));
  dl.appendChild(detail('Coordenadas', `${eq.latitude.toFixed(3)}, ${eq.longitude.toFixed(3)}`));
  dl.appendChild(detail('Distancia', `${info.distanceKm} km`));
  body.appendChild(dl);

  body.appendChild(buildMore(eq));

  card.appendChild(body);
  return card;
}

let lastListSig = null;

function renderList() {
  const minRaw = $('filterMag').value;
  const min = minRaw === '' ? null : Number(minRaw);
  const onlyAlerts = $('filterAlerts').checked;

  const rows = earthquakes
    .map((eq) => ({ eq, info: evaluate(eq) }))
    .filter(
      ({ eq, info }) =>
        (min === null || eq.magnitude >= min) &&
        (!onlyAlerts || info.isAlert) &&
        (!regionFilter || QuakeRegions.matches(eq, regionFilter))
    );

  // Si nada cambió desde la última vez (pasa en casi todas las consultas), no se reconstruyen las tarjetas
  const sig =
    `${settings.latitude},${settings.longitude},${settings.locationName},${settings.radiusKm},${settings.minMagnitude}|` +
    rows.map(({ eq, info }) => `${eq.id}:${eq.magnitude}:${eq.updated}:${info.isAlert}`).join(',');
  if (sig !== lastListSig) {
    lastListSig = sig;
    $('list').replaceChildren(...rows.map(({ eq, info }) => buildCard(eq, info)));
  }
  renderLocal();
  $('count').textContent = `${rows.length} de ${earthquakes.length}`;

  const msg = $('listMessage');
  if (earthquakes.length === 0) {
    msg.hidden = false;
    msg.className = 'message message--loading';
    msg.replaceChildren(el('span', 'spinner'), document.createTextNode(' Cargando terremotos…'));
  } else if (rows.length === 0) {
    msg.hidden = false;
    msg.className = 'message';
    msg.textContent = regionFilter
      ? `No hay sismos en ${regionFilter.label} en las últimas 24 h con los filtros actuales.`
      : 'Ningún evento cumple los filtros actuales.';
  } else {
    msg.hidden = true;
  }
}

/* ---------- Filtro de país o territorio ---------- */
function updateRegionStatus(typed) {
  const status = $('regionStatus');
  $('regionClear').hidden = !regionFilter && !typed;
  if (regionFilter) {
    const n = earthquakes.filter((eq) => QuakeRegions.matches(eq, regionFilter)).length;
    status.textContent = n
      ? `Mostrando ${n} ${n === 1 ? 'sismo' : 'sismos'} en ${regionFilter.label}.`
      : `Sin sismos en ${regionFilter.label} en las últimas 24 h.`;
  } else if (typed) {
    status.textContent = 'No encontré ese lugar. Elige uno de la lista.';
  } else {
    status.textContent = 'Mostrando todo el mundo.';
  }
}

function setRegion(entry, { fromInput = false } = {}) {
  regionFilter = entry;
  if (!fromInput) $('regionInput').value = entry ? entry.label : '';
  saveJSON(KEY_REGION, entry ? entry.label : null);
  updateRegionStatus(false);
  renderList();
  window.QuakeGlobe?.setRegion(entry);
}

function onRegionInput() {
  const text = $('regionInput').value;
  if (!text.trim()) return setRegion(null, { fromInput: true });
  const entry = QuakeRegions.find(text);
  if (entry && entry !== regionFilter) setRegion(entry, { fromInput: true });
  else if (!entry && regionFilter) {
    // seguía mostrando el lugar anterior mientras se escribe otro
    regionFilter = null;
    renderList();
    window.QuakeGlobe?.setRegion(null);
    updateRegionStatus(true);
  }
}

function initRegionFilter() {
  const options = document.createDocumentFragment();
  for (const e of QuakeRegions.list) {
    const o = el('option');
    o.value = e.label;
    options.appendChild(o);
  }
  $('regionList').appendChild(options);

  $('regionInput').addEventListener('input', onRegionInput);
  $('regionInput').addEventListener('change', () => {
    const entry = QuakeRegions.find($('regionInput').value);
    if (entry) {
      $('regionInput').value = entry.label; // deja escrito el nombre completo
      if (entry !== regionFilter) setRegion(entry, { fromInput: true });
      else updateRegionStatus(false);
    } else {
      updateRegionStatus(Boolean($('regionInput').value.trim()));
    }
  });
  $('regionClear').addEventListener('click', () => {
    setRegion(null);
    $('regionInput').focus();
  });
  // El globo tiene su propio botón para quitar el filtro
  document.addEventListener('quake:clear-region', () => setRegion(null));

  const saved = loadJSON(KEY_REGION, null);
  const entry = typeof saved === 'string' ? QuakeRegions.find(saved) : null;
  if (entry) setRegion(entry);
}

/* ---------- Reloj en vivo (cada segundo) ---------- */
function tick() {
  if (!polling && Date.now() >= nextPollAt) poll();
  updateCountdown();

  document.querySelectorAll('.rel[data-time]').forEach((node) => {
    node.textContent = timeAgo(Number(node.dataset.time));
  });
  document.querySelectorAll('[data-arrival]').forEach((node) => {
    node.textContent = arrivalText(Number(node.dataset.arrival));
  });

  // Quita el resaltado de "nuevo" cuando termina su tiempo
  document.querySelectorAll('[data-fresh]').forEach((card) => {
    if (Date.now() > Number(card.dataset.fresh)) {
      card.classList.remove('card--new');
      card.removeAttribute('data-fresh');
      card.querySelector('.badge--new')?.remove();
    }
  });
}

/* ---------- Configuración ---------- */
function fillForm() {
  $('minMagnitude').value = settings.minMagnitude;
  $('radiusKm').value = settings.radiusKm;
  $('locationName').value = settings.locationName;
  $('latitude').value = settings.latitude;
  $('longitude').value = settings.longitude;
}

function showFormMessage(text, type) {
  const box = $('formMessage');
  box.hidden = false;
  box.className = `message message--${type}`;
  box.textContent = text;
}

function onSubmit(ev) {
  ev.preventDefault();
  const candidate = {
    minMagnitude: Number($('minMagnitude').value),
    radiusKm: Number($('radiusKm').value),
    latitude: Number($('latitude').value),
    longitude: Number($('longitude').value),
    locationName: $('locationName').value.trim(),
  };
  const clean = sanitizeSettings(candidate);
  const valid = Object.keys(candidate).every((k) => clean[k] === candidate[k]);
  if (!valid) {
    showFormMessage('Revisa los valores: magnitud entre -2 y 10, radio entre 1 y 20000 km y coordenadas válidas.', 'error');
    return;
  }
  const moved = clean.latitude !== settings.latitude || clean.longitude !== settings.longitude;
  settings = clean;
  saveJSON(KEY_SETTINGS, settings);
  if (moved) {
    gpsInfo = null; // las coordenadas ya no vienen del GPS
    renderGpsStatus();
  }
  showFormMessage('Configuración guardada.', 'ok');
  scheduleBgSync();
  renderList();
  window.QuakeGlobe?.update(earthquakes, settings);
}

/* ---------- Avisos al usuario: sirena y notificación ---------- */
const formatClock = (ms) => new Date(ms).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function arrivalText(ms) {
  const s = Math.ceil((ms - Date.now()) / 1000);
  if (s > 0) return `Las ondas llegarían a tu ubicación en ~${s} s`;
  return `Las ondas habrían llegado a tu ubicación a las ${formatClock(ms)}`;
}

function warnUser(a) {
  const reach = a.impact.canReach;
  const ageMin = (Date.now() - a.time) / 60000;

  if (prefs.sound && (prefs.soundMode === 'all' || reach) && (a.simulated || ageMin <= SOUND_MAX_AGE_MIN)) {
    QuakeSafety.siren.play({ seconds: a.impact.mmi >= 4.5 ? 20 : 12, volume: prefs.volume, urgent: a.impact.mmi >= 3.5 });
  }

  if (prefs.notify && (prefs.notifMode === 'all' || reach) && !(bgOn && !a.simulated)) {
    const dir = directionFrom(settings.latitude, settings.longitude, a.latitude, a.longitude);
    const title = `${a.simulated ? '[PRUEBA] ' : ''}Sismo M${a.magnitude.toFixed(1)} · ${
      reach ? 'puede sentirse en tu ubicación' : 'lejos de tu ubicación'
    }`;
    const lines = [
      a.place,
      `${Math.round(a.distanceKm)} km al ${dir} de ${settings.locationName}`,
      `Hora: ${formatClock(a.time)} (${timeAgo(a.time)})`,
      `Intensidad estimada aquí: ${a.impact.level.label} (${a.impact.roman})`,
      `Profundidad: ${a.depthKm === null ? 'N/D' : a.depthKm.toFixed(0) + ' km'}`,
    ];
    if (a.tsunami) lines.push('Posible alerta de tsunami: consulta fuentes oficiales');
    if (reach && a.impact.mmi >= 3.5) lines.push('Agáchate, cúbrete y sujétate si sientes movimiento');
    QuakeSafety.notifications.show(title, {
      body: lines.join('\n'),
      tag: a.id,
      requireInteraction: reach && a.impact.mmi >= 4.5,
      vibrate: reach ? [500, 200, 500, 200, 800] : [200],
      data: { id: a.id },
    });
  }
}

/* ---------- Sismo registrado en tu ubicación + zona de aviso ---------- */
function localCandidate() {
  const pool = [...alerts.filter((a) => a.simulated), ...earthquakes];
  let best = null;
  for (const eq of pool) {
    const impact = impactOf(eq);
    if (!impact.canReach) continue;
    if (!best || eq.time > best.eq.time) best = { eq, impact };
  }
  return best;
}

function renderLocal() {
  const box = $('localQuake');
  if (!box) return;
  $('localWhere').textContent = settings.locationName;
  const found = localCandidate();
  box.replaceChildren();

  if (!found) {
    const empty = el('div', 'local__empty');
    empty.appendChild(el('strong', null, 'Sin sismos que puedan sentirse en tu ubicación (últimas 24 h).'));
    empty.appendChild(
      el('p', null, 'Cuando un sismo pueda llegar hasta donde estás, aparecerá aquí con su intensidad estimada.')
    );
    box.appendChild(empty);
    renderAdvice(null);
    return;
  }

  const { eq, impact } = found;
  const card = el('article', `local__card local__card--${impact.level.key}`);
  const mag = el('div', 'local__mag');
  mag.appendChild(el('span', 'local__mag-value', eq.magnitude.toFixed(1)));
  mag.appendChild(el('span', 'local__mag-label', 'Magnitud'));
  card.appendChild(mag);

  const body = el('div', 'local__body');
  const head = el('div', 'local__head');
  head.appendChild(el('span', `local__level local__level--${impact.level.key}`, `${impact.level.label} · ${impact.roman}`));
  if (eq.simulated) head.appendChild(el('span', 'badge badge--new', 'Simulación'));
  if (eq.tsunami) head.appendChild(el('span', 'badge badge--tsunami', 'Posible tsunami'));
  body.appendChild(head);
  body.appendChild(el('h3', 'local__place', eq.place));
  body.appendChild(el('p', 'local__felt', impact.level.felt + '.'));

  const dir = directionFrom(settings.latitude, settings.longitude, eq.latitude, eq.longitude);
  const dist = Math.round(haversineKm(settings.latitude, settings.longitude, eq.latitude, eq.longitude));
  const timeValue = document.createDocumentFragment();
  timeValue.append(formatDate(eq.time), relSpan(eq.time));

  const dl = el('dl', 'card__details');
  dl.appendChild(detail('Hora', timeValue));
  dl.appendChild(detail('Distancia', `${dist} km al ${dir}`));
  dl.appendChild(detail('Profundidad', eq.depthKm === null ? 'N/D' : `${eq.depthKm.toFixed(1)} km`));
  dl.appendChild(detail('Intensidad estimada', `${impact.level.label} (Mercalli ${impact.roman})`));
  body.appendChild(dl);

  const arrival = el('p', 'local__arrival', arrivalText(impact.arrivalMs));
  arrival.dataset.arrival = String(impact.arrivalMs);
  body.appendChild(arrival);

  card.appendChild(body);
  box.appendChild(card);
  renderAdvice(found);
}

function renderAdvice(found) {
  const level = $('adviceLevel');
  const key = found ? found.impact.level.key : 'none';
  const ageMin = found ? (Date.now() - found.eq.time) / 60000 : Infinity;
  let cls = 'calm';
  let title = 'Sin peligro ahora';
  let text = 'Repasa qué hacer según dónde estés: estar preparado es la mejor protección.';

  if (found && ['moderate', 'strong', 'vstrong', 'severe'].includes(key) && ageMin < 30) {
    cls = 'danger';
    title = '¡AGÁCHATE, CÚBRETE Y SUJÉTATE!';
    text = 'Si sientes movimiento, protégete ahora y no salgas corriendo. Cuando pare, revisa "Después del sismo".';
  } else if (found && ageMin < 30) {
    cls = 'warn';
    title = 'Sismo que puede sentirse en tu zona';
    text = 'Si lo sientes, protégete hasta que pare. Es probable que no cause daños, pero revisa tu entorno.';
  } else if (found) {
    cls = 'info';
    title = 'Después del sismo';
    text = 'Revisa daños y prepárate para posibles réplicas.';
  }
  if (found?.eq.tsunami) text += ' La fuente indica posible tsunami: si estás en la costa, ve a zona alta.';

  level.className = `advice__level advice__level--${cls}`;
  level.replaceChildren(el('strong', null, title), el('p', null, text));

  const tabs = $('adviceTabs');
  if (!tabs.childElementCount) {
    for (const g of QuakeSafety.GUIDE) {
      const b = el('button', 'advice__tab', g.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.dataset.key = g.key;
      b.addEventListener('click', () => {
        prefs.situation = g.key;
        savePrefs();
        renderAdviceBody();
      });
      tabs.appendChild(b);
    }
  }
  renderAdviceBody();
}

function renderAdviceBody() {
  const guide = QuakeSafety.GUIDE.find((g) => g.key === prefs.situation) || QuakeSafety.GUIDE[0];
  $('adviceTabs').querySelectorAll('.advice__tab').forEach((b) => {
    const on = b.dataset.key === guide.key;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', String(on));
  });
  const body = $('adviceBody');
  const col = (heading, items) => {
    const wrap = el('div', 'advice__col');
    wrap.appendChild(el('h4', null, heading));
    const ul = el('ul');
    items.forEach((t) => ul.appendChild(el('li', null, t)));
    wrap.appendChild(ul);
    return wrap;
  };
  body.replaceChildren(col('Durante el sismo', guide.during), col('Después del sismo', guide.after));
}

/* ---------- Panel de sonido y notificaciones ---------- */
function renderNotifStatus() {
  const N = QuakeSafety.notifications;
  const status = $('notifStatus');
  const btn = $('notifBtn');
  const perm = N.permission();
  btn.disabled = false;
  $('notifTest').hidden = perm !== 'granted' || !prefs.notify;

  if (perm === 'unsupported') {
    status.textContent =
      'Este navegador no permite notificaciones. En iPhone: comparte → "Agregar a pantalla de inicio" y abre la app desde ahí.';
    btn.hidden = true;
  } else if (perm === 'denied') {
    status.textContent = 'Bloqueadas. Actívalas desde el candado 🔒 junto a la dirección del sitio → Notificaciones → Permitir.';
    btn.disabled = true;
    btn.textContent = 'Notificaciones bloqueadas';
  } else if (perm === 'granted' && prefs.notify) {
    status.textContent = '✅ Activadas mientras la app esté abierta. Para recibirlas con la app cerrada, activa "Alertas con la app cerrada".';
    btn.textContent = 'Desactivar notificaciones';
    btn.className = 'btn btn--outline';
  } else {
    status.textContent = perm === 'granted' ? 'Desactivadas en esta app.' : 'Aún no activadas.';
    btn.textContent = 'Activar notificaciones';
    btn.className = 'btn';
  }
}

async function onNotifBtn() {
  const N = QuakeSafety.notifications;
  if (N.permission() === 'granted' && prefs.notify) {
    prefs.notify = false;
  } else {
    const perm = N.permission() === 'granted' ? 'granted' : await N.request();
    prefs.notify = perm === 'granted';
    if (prefs.notify) {
      N.show('Notificaciones de sismos activadas', {
        body: `Te avisaremos de la magnitud, hora, distancia e intensidad estimada en ${settings.locationName}.`,
        tag: 'activadas',
      });
    }
  }
  savePrefs();
  renderNotifStatus();
}

function testNotification() {
  const fake = {
    id: `prueba-${Date.now()}`,
    magnitude: 5.4,
    place: 'PRUEBA: evento de ejemplo',
    depthKm: 15,
    latitude: Math.min(90, settings.latitude + 0.6),
    longitude: settings.longitude,
    time: Date.now(),
    tsunami: false,
    simulated: true,
  };
  const enriched = {
    ...fake,
    distanceKm: evaluate(fake).distanceKm,
    impact: impactOf(fake),
  };
  const soundWas = prefs.sound;
  prefs.sound = false; // solo la notificación
  const modeWas = prefs.notifMode;
  prefs.notifMode = 'all';
  warnUser(enriched);
  prefs.sound = soundWas;
  prefs.notifMode = modeWas;
}

function syncSirenButtons(playing) {
  $('soundStop').hidden = !playing;
  $('sirenFloat').hidden = !playing;
}

/* ---------- Ubicación exacta (GPS) ---------- */
let gpsInfo = null; // { accuracy, at }
let gpsWatch = null;
let lastGeocode = null; // { lat, lon } de la última búsqueda del nombre del lugar

function renderGpsStatus(error) {
  const status = $('gpsStatus');
  if (error) {
    status.className = 'status-line status-line--error';
    status.textContent = error;
    return;
  }
  status.className = 'status-line';
  if (!('geolocation' in navigator)) {
    status.textContent = 'Este navegador no permite acceder a la ubicación.';
    $('gpsBtn').disabled = true;
    return;
  }
  status.textContent = gpsInfo
    ? `✅ ${settings.locationName} · ${settings.latitude.toFixed(5)}, ${settings.longitude.toFixed(5)} · precisión ±${Math.round(
        gpsInfo.accuracy
      )} m · ${formatClock(gpsInfo.at)}`
    : `Usando la ubicación escrita: ${settings.locationName}.`;
}

async function placeName(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=${lat}&lon=${lon}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('geocode');
  const data = await res.json();
  const a = data && data.address ? data.address : {};
  const city = a.city || a.town || a.village || a.municipality || a.county;
  const parts = [city, a.state, a.country].filter((v, i, arr) => typeof v === 'string' && v && arr.indexOf(v) === i);
  return parts.length ? parts.join(', ').slice(0, 100) : null;
}

function applyPosition(pos, { force = false } = {}) {
  const lat = Math.round(pos.coords.latitude * 1e5) / 1e5;
  const lon = Math.round(pos.coords.longitude * 1e5) / 1e5;
  const movedKm = haversineKm(settings.latitude, settings.longitude, lat, lon);
  gpsInfo = { accuracy: pos.coords.accuracy, at: Date.now() };
  if (!force && movedKm < 0.2) return renderGpsStatus(); // mismo sitio

  settings = { ...settings, latitude: lat, longitude: lon };
  saveJSON(KEY_SETTINGS, settings);
  scheduleBgSync();
  fillForm();
  renderGpsStatus();
  renderList();
  window.QuakeGlobe?.update(earthquakes, settings);

  // Busca el nombre del lugar solo si te moviste lo suficiente
  if (force || !lastGeocode || haversineKm(lastGeocode.lat, lastGeocode.lon, lat, lon) > 2) {
    lastGeocode = { lat, lon };
    placeName(lat, lon)
      .then((name) => {
        if (!name) return;
        settings = { ...settings, locationName: name };
        saveJSON(KEY_SETTINGS, settings);
        scheduleBgSync();
        fillForm();
        renderGpsStatus();
        renderList();
        renderAlerts();
      })
      .catch(() => { /* se queda con el nombre anterior */ });
  }
}

function gpsError(err) {
  const msg =
    err.code === 1
      ? 'Permiso de ubicación denegado. Actívalo desde el candado 🔒 junto a la dirección del sitio → Ubicación → Permitir.'
      : err.code === 3
        ? 'El GPS tardó demasiado. Intenta de nuevo, idealmente cerca de una ventana o al aire libre.'
        : 'No se pudo obtener tu ubicación. Revisa que el GPS / servicios de ubicación estén encendidos.';
  renderGpsStatus(msg);
  $('gpsBtn').disabled = false;
  $('gpsBtn').textContent = '📍 Usar mi ubicación exacta';
}

const GPS_OPTS = { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 };

function locateOnce() {
  if (!('geolocation' in navigator)) return renderGpsStatus();
  $('gpsBtn').disabled = true;
  $('gpsBtn').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $('gpsBtn').disabled = false;
      $('gpsBtn').textContent = '📍 Actualizar mi ubicación exacta';
      applyPosition(pos, { force: true });
      showFormMessage('Ubicación exacta aplicada.', 'ok');
    },
    gpsError,
    GPS_OPTS
  );
}

function setFollow(on) {
  prefs.follow = on;
  savePrefs();
  if (gpsWatch !== null) {
    navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null;
  }
  if (on && 'geolocation' in navigator) {
    gpsWatch = navigator.geolocation.watchPosition((pos) => applyPosition(pos), gpsError, {
      ...GPS_OPTS,
      maximumAge: 30000,
      timeout: 60000,
    });
  }
}

function initSafety() {
  $('soundOn').checked = prefs.sound;
  $('soundMode').value = prefs.soundMode;
  $('soundVolume').value = prefs.volume;
  $('notifMode').value = prefs.notifMode;
  $('gpsFollow').checked = prefs.follow;

  $('soundOn').addEventListener('change', (e) => {
    prefs.sound = e.target.checked;
    savePrefs();
    if (!prefs.sound) QuakeSafety.siren.stop();
  });
  $('soundMode').addEventListener('change', (e) => {
    prefs.soundMode = e.target.value;
    savePrefs();
  });
  $('soundVolume').addEventListener('change', (e) => {
    prefs.volume = Number(e.target.value);
    savePrefs();
  });
  $('soundTest').addEventListener('click', () => {
    if (!QuakeSafety.siren.play({ seconds: 4, volume: prefs.volume })) {
      showFormMessage('Este navegador no puede reproducir la alarma.', 'error');
    }
  });
  const stop = () => QuakeSafety.siren.stop();
  $('soundStop').addEventListener('click', stop);
  $('sirenFloat').addEventListener('click', stop);
  QuakeSafety.siren.onChange(syncSirenButtons);

  $('notifBtn').addEventListener('click', onNotifBtn);
  $('notifTest').addEventListener('click', testNotification);
  $('notifMode').addEventListener('change', (e) => {
    prefs.notifMode = e.target.value;
    savePrefs();
    scheduleBgSync();
  });

  $('gpsBtn').addEventListener('click', locateOnce);
  $('gpsFollow').addEventListener('change', (e) => setFollow(e.target.checked));

  renderNotifStatus();
  QuakeSafety.notifications.refresh?.().then(renderNotifStatus);
  renderGpsStatus();
  if (prefs.follow) setFollow(true);
}

/* ---------- Alertas con la app cerrada (servicio nativo de Android) ----------
   La app de Android (APK) lanza un servicio en primer plano que revisa el USGS cada minuto
   y avisa con sirena y notificación aunque la app esté cerrada. No usa ningún servidor propio:
   guarda en el teléfono tu última ubicación y tus ajustes (se actualizan cada vez que abres la app). */
const NATIVE = window.QuakeNative && window.QuakeNative.available ? window.QuakeNative : null;
const bgSupported = Boolean(NATIVE);
let bgOn = false; // servicio activado
let bgBatteryOk = true; // Android no restringe la batería de esta app
let bgBusy = false;
let bgSyncTimer = null;
let bgLastSync = null;
let bgError = null;

function bgConfig() {
  return {
    latitude: settings.latitude,
    longitude: settings.longitude,
    locationName: settings.locationName,
    minMagnitude: settings.minMagnitude,
    radiusKm: settings.radiusKm,
    notify: prefs.notify,
    notifMode: prefs.notifMode,
    sound: prefs.sound,
    soundMode: prefs.soundMode,
    volume: prefs.volume,
  };
}

function renderBgStatus() {
  const status = $('bgStatus');
  const btn = $('bgBtn');
  status.className = 'status-line';
  btn.disabled = bgBusy;
  $('bgTest').hidden = !bgSupported || !bgOn;
  $('bgBattery').hidden = !bgSupported || !bgOn || bgBatteryOk;

  if (!bgSupported) {
    status.textContent = 'Esta función solo está en la app de Android (APK). Instálala en tu teléfono para recibir alertas con la app cerrada.';
    btn.hidden = true;
    return;
  }
  if (bgError) {
    status.className = 'status-line status-line--error';
    status.textContent = bgError;
  } else if (bgOn) {
    status.textContent = `✅ Activadas: el teléfono revisa los sismos cada minuto. Última ubicación guardada: ${settings.locationName}${
      bgLastSync ? ` · ${formatClock(bgLastSync)}` : ''
    }. Puedes cerrar la app.${bgBatteryOk ? '' : ' ⚠ Android puede detener el servicio para ahorrar batería: toca "Evitar que Android detenga las alertas".'}`;
  } else {
    status.textContent = 'Desactivadas: solo recibes avisos mientras la app está abierta.';
  }
  btn.textContent = bgBusy ? 'Un momento…' : bgOn ? 'Desactivar alertas en segundo plano' : 'Activar alertas en segundo plano';
  btn.className = bgOn ? 'btn btn--outline' : 'btn';
}

async function enableBackground() {
  const perm = await QuakeSafety.notifications.request();
  if (perm !== 'granted') {
    throw new Error('Necesitas permitir las notificaciones (Ajustes de Android → Apps → Alerta Sísmica → Notificaciones) para recibir alertas con la app cerrada.');
  }
  await NATIVE.call('start', bgConfig());
  bgOn = true;
  bgLastSync = Date.now();
  const st = await NATIVE.call('getState');
  bgBatteryOk = Boolean(st.batteryIgnored);
  if (!bgBatteryOk) NATIVE.call('requestBatteryExemption').catch(() => {});
  if (!prefs.follow && 'geolocation' in navigator) {
    // Para que la ubicación guardada esté al día cada vez que abras la app
    $('gpsFollow').checked = true;
    setFollow(true);
  }
}

async function disableBackground() {
  await NATIVE.call('stop');
  bgOn = false;
}

async function onBgBtn() {
  bgBusy = true;
  bgError = null;
  renderBgStatus();
  try {
    if (bgOn) await disableBackground();
    else await enableBackground();
  } catch (err) {
    bgError = err && err.message ? err.message : 'No se pudieron activar las alertas. Intenta de nuevo.';
    console.error('[bg]', err);
  } finally {
    bgBusy = false;
    renderBgStatus();
  }
}

async function onBgTest() {
  const btn = $('bgTest');
  btn.disabled = true;
  try {
    await NATIVE.call('updateConfig', bgConfig());
    await NATIVE.call('testAlert');
    showFormMessage('En 10 segundos el servicio enviará una alerta de prueba. Cierra la app ahora (deslízala fuera de recientes) para comprobar que llega con la app cerrada.', 'ok');
  } catch {
    showFormMessage('No se pudo enviar la prueba. Desactiva y vuelve a activar las alertas en segundo plano.', 'error');
  } finally {
    btn.disabled = false;
  }
}

async function onBgBattery() {
  try {
    await NATIVE.call('requestBatteryExemption');
    setTimeout(async () => {
      try {
        bgBatteryOk = Boolean((await NATIVE.call('getState')).batteryIgnored);
      } catch { /* se mantiene el estado */ }
      renderBgStatus();
    }, 1500);
  } catch { /* el usuario cerró el diálogo */ }
}

// Envía la ubicación y los ajustes actuales al servicio (agrupa cambios seguidos)
function scheduleBgSync() {
  if (!bgSupported || !bgOn) return;
  clearTimeout(bgSyncTimer);
  bgSyncTimer = setTimeout(async () => {
    try {
      await NATIVE.call('updateConfig', bgConfig());
      bgLastSync = Date.now();
      bgError = null;
    } catch (err) {
      console.error('[bg sync]', err);
    }
    renderBgStatus();
  }, 1500);
}

async function initBackground() {
  $('bgBtn').addEventListener('click', onBgBtn);
  $('bgTest').addEventListener('click', onBgTest);
  $('bgBattery').addEventListener('click', onBgBattery);
  renderBgStatus();
  if (!bgSupported) return;
  try {
    const st = await NATIVE.call('getState');
    bgOn = Boolean(st.enabled);
    bgBatteryOk = Boolean(st.batteryIgnored);
  } catch {
    bgOn = false;
  }
  renderBgStatus();
  scheduleBgSync(); // al abrir la app, actualiza la última ubicación conocida
}

/* ---------- Panel de configuración (ruedita) ---------- */
let drawerReturnFocus = null;

function openSettings() {
  const drawer = $('settingsDrawer');
  drawerReturnFocus = document.activeElement;
  drawer.classList.add('is-open');
  drawer.removeAttribute('inert');
  drawer.setAttribute('aria-hidden', 'false');
  $('drawerBackdrop').hidden = false;
  $('settingsBtn').setAttribute('aria-expanded', 'true');
  document.body.classList.add('drawer-open');
  $('settingsClose').focus();
}

function closeSettings() {
  const drawer = $('settingsDrawer');
  if (!drawer.classList.contains('is-open')) return;
  drawer.classList.remove('is-open');
  drawer.setAttribute('inert', '');
  drawer.setAttribute('aria-hidden', 'true');
  $('drawerBackdrop').hidden = true;
  $('settingsBtn').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('drawer-open');
  if (drawerReturnFocus && drawerReturnFocus.focus) drawerReturnFocus.focus();
}

function initDrawer() {
  $('settingsBtn').addEventListener('click', () =>
    $('settingsDrawer').classList.contains('is-open') ? closeSettings() : openSettings()
  );
  $('settingsClose').addEventListener('click', closeSettings);
  $('drawerBackdrop').addEventListener('click', closeSettings);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSettings();
  });
  // Al abrir el globo desde el panel, se cierra la configuración
  $('settingsDrawer').querySelectorAll('[data-open-globe]').forEach((b) => b.addEventListener('click', closeSettings));
}

/* ---------- Inicio ---------- */
// Si globe/globe.js no se cargó, el planeta avisa en vez de quedarse mudo
document.addEventListener('click', (ev) => {
  if (window.QuakeGlobe || !ev.target.closest || !ev.target.closest('[data-open-globe], #planetBtn')) return;
  alert('No se pudo cargar el módulo del globo.' + (window.__failedScripts && window.__failedScripts.length ? ' No se encontró: ' + window.__failedScripts.join(', ') + '.' : ' El archivo globe.js se cargó pero falló: abre la consola (F12) para ver el error.'));
});
$('settingsForm').addEventListener('submit', onSubmit);
$('testBtn').addEventListener('click', simulateAlert);
$('filterMag').addEventListener('input', renderList);
$('filterAlerts').addEventListener('change', renderList);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick(); // al volver a la pestaña, se pone al día de inmediato
});

fillForm();
initDrawer();
initSafety();
initBackground();
window.QuakeGlobe?.update(earthquakes, settings);
initRegionFilter();
renderList();
renderAlerts();
poll();
setInterval(tick, 1000);