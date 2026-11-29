'use strict';

/* =========================================================
   Seguridad: alarma sonora, notificaciones del sistema,
   intensidad estimada en tu ubicación y guía de qué hacer.
   Expone window.QuakeSafety (lo usa app.js).
   ========================================================= */
(function () {
  const rad = (d) => (d * Math.PI) / 180;
  const S_WAVE_KMS = 3.5; // velocidad aproximada de las ondas S (las que más se sienten)

  function haversineKm(lat1, lon1, lat2, lon2) {
    const a =
      Math.sin(rad(lat2 - lat1) / 2) ** 2 +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ---------- Intensidad estimada en tu ubicación ----------
     Aproximación simple de la escala de Mercalli (MMI) a partir de magnitud y
     distancia hipocentral. Es orientativa: el suelo, el edificio y la geología
     cambian mucho lo que se siente. */
  const LEVELS = [
    { min: 7.5, key: 'severe', label: 'Severo', felt: 'Sacudida violenta: posibles daños graves' },
    { min: 6.5, key: 'vstrong', label: 'Muy fuerte', felt: 'Difícil mantenerse en pie; posibles daños' },
    { min: 5.5, key: 'strong', label: 'Fuerte', felt: 'Lo siente todo el mundo; caen objetos' },
    { min: 4.5, key: 'moderate', label: 'Moderado', felt: 'Lo siente casi todo el mundo; se mueven objetos' },
    { min: 3.5, key: 'light', label: 'Leve', felt: 'Lo sienten muchas personas en interiores' },
    { min: 2.5, key: 'weak', label: 'Débil', felt: 'Lo sienten pocas personas, sobre todo en pisos altos' },
    { min: -Infinity, key: 'none', label: 'No perceptible', felt: 'No se espera que se sienta en tu ubicación' },
  ];
  const ROMAN = ['I', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  function impactAt(eq, lat, lon) {
    const surfaceKm = haversineKm(lat, lon, eq.latitude, eq.longitude);
    const depth = typeof eq.depthKm === 'number' && eq.depthKm > 0 ? eq.depthKm : 10;
    const hypoKm = Math.max(5, Math.sqrt(surfaceKm ** 2 + depth ** 2));
    const mmi = Math.min(12, Math.max(1, 1.5 * eq.magnitude - 3.5 * Math.log10(hypoKm) + 2.5));
    const level = LEVELS.find((l) => mmi >= l.min);
    return {
      mmi,
      roman: ROMAN[Math.min(12, Math.max(1, Math.round(mmi)))],
      level,
      canReach: mmi >= 2.5, // la sacudida puede llegar a sentirse donde estás
      hypoKm,
      arrivalMs: eq.time + (hypoKm / S_WAVE_KMS) * 1000,
    };
  }

  /* ---------- Alarma sonora (Web Audio, sin archivos) ---------- */
  let ctx = null;
  let master = null;
  let stopTimer = null;
  let sirenNodes = [];
  let playing = false;
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn(playing));

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  // Los navegadores solo dejan sonar audio después de un toque o tecla: se "desbloquea" en la primera interacción
  function unlock() {
    const c = audio();
    if (!c) return;
    const buf = c.createBuffer(1, 1, 22050);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    src.start(0);
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
    window.addEventListener(ev, unlock, { once: true, passive: true })
  );

  function stopSiren() {
    clearTimeout(stopTimer);
    if (master && ctx) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + 0.15);
    }
    const nodes = sirenNodes;
    sirenNodes = [];
    setTimeout(() => nodes.forEach((n) => { try { n.stop(); } catch { /* ya detenido */ } }), 200);
    try { navigator.vibrate?.(0); } catch { /* sin vibración */ }
    if (playing) {
      playing = false;
      emit();
    }
  }

  // Sirena de aviso: tono que sube y baja (como una alarma de emergencia) + pitidos
  function playSiren({ seconds = 12, volume = 0.8, urgent = true } = {}) {
    const c = audio();
    if (!c) return false;
    stopSiren();
    playing = true;
    emit();

    const t0 = c.currentTime + 0.05;
    const end = t0 + seconds;
    master = c.createGain();
    master.gain.setValueAtTime(0, t0);
    master.gain.linearRampToValueAtTime(Math.max(0.05, Math.min(1, volume)) * 0.5, t0 + 0.1);
    master.gain.setValueAtTime(Math.max(0.05, Math.min(1, volume)) * 0.5, end - 0.2);
    master.gain.linearRampToValueAtTime(0, end);
    master.connect(c.destination);

    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    const lowpass = c.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 2600;
    const period = urgent ? 0.9 : 1.6;
    for (let t = t0; t < end; t += period) {
      osc.frequency.setValueAtTime(620, t);
      osc.frequency.linearRampToValueAtTime(1350, t + period / 2);
      osc.frequency.linearRampToValueAtTime(620, t + period);
    }
    osc.connect(lowpass).connect(master);
    osc.start(t0);
    osc.stop(end + 0.05);

    // Pitido agudo intermitente encima de la sirena para que se distinga de cualquier otro sonido
    const beep = c.createOscillator();
    beep.type = 'square';
    beep.frequency.value = 2100;
    const beepGain = c.createGain();
    beepGain.gain.setValueAtTime(0, t0);
    for (let t = t0; t < end; t += 1.8) {
      beepGain.gain.setValueAtTime(0.18, t);
      beepGain.gain.setValueAtTime(0, t + 0.12);
      beepGain.gain.setValueAtTime(0.18, t + 0.24);
      beepGain.gain.setValueAtTime(0, t + 0.36);
    }
    beep.connect(beepGain).connect(master);
    beep.start(t0);
    beep.stop(end + 0.05);

    sirenNodes = [osc, beep];
    try { navigator.vibrate?.([600, 200, 600, 200, 600, 200, 1200]); } catch { /* sin vibración */ }
    stopTimer = setTimeout(stopSiren, seconds * 1000 + 100);
    return true;
  }

  /* ---------- Notificaciones del sistema ---------- */
  // En la app de Android (APK) se usa el plugin nativo; en el navegador, la API web
  const NATIVE = window.QuakeNative && window.QuakeNative.available ? window.QuakeNative : null;
  const notifSupported = Boolean(NATIVE) || 'Notification' in window;
  let nativePerm = 'default';
  let swReg = null;
  if (!NATIVE && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker
      .register('sw.js')
      .then((reg) => { swReg = reg; })
      .catch(() => { /* sin service worker: se usa Notification directamente */ });
  }

  const notifPermission = () =>
    NATIVE ? nativePerm : notifSupported ? Notification.permission : 'unsupported';

  async function refreshNotifications() {
    if (!NATIVE) return notifPermission();
    try {
      const st = await NATIVE.call('getState');
      nativePerm = st.notifications || 'default';
    } catch { /* se deja el último estado conocido */ }
    return nativePerm;
  }
  if (NATIVE) refreshNotifications();

  async function requestNotifications() {
    if (NATIVE) {
      try {
        const r = await NATIVE.call('requestNotifications');
        nativePerm = r.state || 'denied';
      } catch {
        nativePerm = 'denied';
      }
      return nativePerm;
    }
    if (!notifSupported) return 'unsupported';
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }

  async function notify(title, options) {
    if (notifPermission() !== 'granted') return false;
    if (NATIVE) {
      try {
        await NATIVE.call('notify', { id: String((options && options.tag) || Date.now()), title, body: (options && options.body) || '' });
        return true;
      } catch {
        return false;
      }
    }
    const opts = {
      icon: 'icon.svg',
      badge: 'icon.svg',
      lang: 'es',
      ...options,
    };
    try {
      const reg = swReg || (await navigator.serviceWorker?.getRegistration?.());
      if (reg && reg.showNotification) {
        await reg.showNotification(title, opts);
        return true;
      }
    } catch { /* se intenta con el constructor */ }
    try {
      const n = new Notification(title, opts);
      n.onclick = () => { window.focus(); n.close(); };
      return true;
    } catch {
      return false;
    }
  }

  /* ---------- Qué hacer según dónde estés ---------- */
  const GUIDE = [
    {
      key: 'high',
      label: 'Piso alto / edificio',
      during: [
        'Agáchate, cúbrete y sujétate: bajo una mesa o escritorio resistente, protegiendo cabeza y cuello.',
        'Aléjate de ventanas, vidrios, espejos, estanterías y muebles altos que puedan caer.',
        'NO uses el ascensor y no corras hacia las escaleras mientras se mueve el edificio.',
        'En pisos altos el movimiento se siente más largo y fuerte (balanceo): es normal, mantén la posición.',
        'Si no hay mesa, agáchate junto a una pared interior y cubre tu cabeza con los brazos.',
        'Pueden sonar alarmas o activarse rociadores: no te asustes, quédate donde estás hasta que pare.',
      ],
      after: [
        'Cuando pare, evacúa por las escaleras con calma si hay daños, olor a gas o lo indica el edificio.',
        'No uses ascensores después del sismo y cuidado con vidrios rotos en el suelo.',
        'Espera réplicas: vuelve a protegerte cada vez que se sienta movimiento.',
      ],
    },
    {
      key: 'home',
      label: 'En casa / piso bajo',
      during: [
        'Agáchate, cúbrete y sujétate bajo una mesa resistente o junto a una pared interior.',
        'Si estás en la cama, quédate ahí y cúbrete la cabeza con la almohada.',
        'No salgas corriendo: la mayoría de heridas ocurren por objetos que caen al intentar salir.',
        'Aléjate de la cocina, ventanas, lámparas colgantes y muebles sin anclar.',
      ],
      after: [
        'Revisa si hay heridos y aplica primeros auxilios.',
        'Si hueles a gas, cierra la llave de paso, abre ventanas y sal. No enciendas fósforos ni interruptores.',
        'Revisa daños en paredes y techos antes de quedarte dentro.',
      ],
    },
    {
      key: 'street',
      label: 'En la calle',
      during: [
        'Busca un espacio abierto lejos de edificios, fachadas, postes, cables eléctricos y árboles.',
        'Agáchate y protege tu cabeza hasta que pare el movimiento.',
        'No entres a edificios durante el sismo.',
      ],
      after: [
        'Aléjate de estructuras dañadas y cables caídos.',
        'Sigue las indicaciones de las autoridades y no bloquees las vías de emergencia.',
      ],
    },
    {
      key: 'car',
      label: 'Conduciendo',
      during: [
        'Reduce la velocidad y detente en un lugar seguro, con el freno de mano.',
        'Evita detenerte bajo puentes, pasos elevados, cables o junto a edificios.',
        'Quédate dentro del vehículo con el cinturón puesto hasta que pare.',
      ],
      after: [
        'Continúa con precaución: puede haber grietas, derrumbes o semáforos apagados.',
        'Evita cruzar puentes o túneles que puedan estar dañados.',
      ],
    },
    {
      key: 'coast',
      label: 'Cerca de la costa',
      during: [
        'Protégete primero mientras dure la sacudida.',
        'Si el sismo fue fuerte, largo (más de 20 s) o te costó mantenerte en pie: aléjate de la playa y sube a una zona alta YA, sin esperar alerta oficial.',
      ],
      after: [
        'Ve caminando a terreno alto o al interior (30 m de altura o 3 km tierra adentro si puedes).',
        'Si el mar se retira de forma anormal, es señal de tsunami: aléjate de inmediato.',
        'No regreses hasta que las autoridades lo indiquen; puede haber varias olas durante horas.',
      ],
    },
  ];

  window.QuakeSafety = {
    impactAt,
    LEVELS,
    GUIDE,
    siren: {
      play: playSiren,
      stop: stopSiren,
      isPlaying: () => playing,
      onChange: (fn) => listeners.add(fn),
      supported: Boolean(window.AudioContext || window.webkitAudioContext),
    },
    notifications: {
      supported: notifSupported,
      permission: notifPermission,
      request: requestNotifications,
      refresh: refreshNotifications,
      show: notify,
    },
  };
})();
