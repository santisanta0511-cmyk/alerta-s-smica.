'use strict';

/* =========================================================
   Utilidades geográficas (sin dependencias)
   - Distancia entre dos puntos
   - País de un sismo a partir del texto "place" del USGS
   - Comparación con el país del usuario (para avisar
     "puedes sentirlo" cuando ocurre en el mismo país)
   ========================================================= */
(function () {
  const strip = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\./g, '')
      .toLowerCase()
      .trim();

  // El USGS escribe los lugares de EE. UU. con la sigla o el nombre del estado
  const US_STATES = [
    'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware',
    'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky',
    'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi',
    'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico',
    'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania',
    'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont',
    'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'puerto rico',
  ];

  const US_ABBR = new Set(
    ('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY ' +
      'NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR').split(' ')
  );

  // Nombre en español (como lo escribe el usuario) -> nombre en inglés (como lo escribe el USGS)
  const ES_TO_EN = {
    'estados unidos': 'united states',
    'eeuu': 'united states',
    'usa': 'united states',
    'us': 'united states',
    'mexico': 'mexico',
    'peru': 'peru',
    'brasil': 'brazil',
    'espana': 'spain',
    'italia': 'italy',
    'grecia': 'greece',
    'turquia': 'turkey',
    'japon': 'japan',
    'filipinas': 'philippines',
    'nueva zelanda': 'new zealand',
    'nueva zelandia': 'new zealand',
    'papua nueva guinea': 'papua new guinea',
    'rusia': 'russia',
    'alemania': 'germany',
    'francia': 'france',
    'reino unido': 'united kingdom',
    'canada': 'canada',
    'panama': 'panama',
    'haiti': 'haiti',
    'republica dominicana': 'dominican republic',
    'corea del sur': 'south korea',
    'corea del norte': 'north korea',
    'tailandia': 'thailand',
    'birmania': 'myanmar',
    'myanmar (birmania)': 'myanmar',
    'china': 'china',
    'india': 'india',
    'iran': 'iran',
    'irak': 'iraq',
    'egipto': 'egypt',
    'marruecos': 'morocco',
    'argelia': 'algeria',
    'sudafrica': 'south africa',
    'etiopia': 'ethiopia',
    'islandia': 'iceland',
    'noruega': 'norway',
    'suiza': 'switzerland',
    'austria': 'austria',
    'rumania': 'romania',
    'croacia': 'croatia',
    'albania': 'albania',
    'afganistan': 'afghanistan',
    'pakistan': 'pakistan',
    'nepal': 'nepal',
    'taiwan': 'taiwan',
    'vietnam': 'vietnam',
    'malasia': 'malaysia',
    'chile': 'chile',
    'argentina': 'argentina',
    'bolivia': 'bolivia',
    'ecuador': 'ecuador',
    'colombia': 'colombia',
    'venezuela': 'venezuela',
    'uruguay': 'uruguay',
    'paraguay': 'paraguay',
    'costa rica': 'costa rica',
    'nicaragua': 'nicaragua',
    'honduras': 'honduras',
    'guatemala': 'guatemala',
    'el salvador': 'el salvador',
    'cuba': 'cuba',
    'jamaica': 'jamaica',
    'trinidad y tobago': 'trinidad and tobago',
    'indonesia': 'indonesia',
    'australia': 'australia',
    'fiyi': 'fiji',
    'tonga': 'tonga',
    'vanuatu': 'vanuatu',
    'islas salomon': 'solomon islands',
  };

  function lastSegment(text) {
    const parts = String(text || '').split(',');
    return parts[parts.length - 1].trim();
  }

  const US = { key: 'united states', label: 'Estados Unidos' };

  // Regiones del USGS sin coma, como "Southern Alaska" o "northern California"
  function looksLikeUsRegion(s) {
    if (/baja|gulf of/.test(s)) return false; // Baja California y el Golfo de California son de México
    return US_STATES.some((st) => st !== 'georgia' && new RegExp(`(^|\\s)${st}($|\\s)`).test(s));
  }

  // Devuelve { key, label } del país de un texto, o null si no se puede saber
  function resolve(segment, isPlace, hasComma) {
    if (!segment) return null;
    const raw = segment.trim();

    if (isPlace) {
      if (US_ABBR.has(raw)) return US;
      const s = strip(raw);
      if (US_STATES.includes(s) && (hasComma || s !== 'georgia')) return US; // sin coma, Georgia es el país
      if (!hasComma && looksLikeUsRegion(s)) return US;
    }

    const s = strip(raw);
    if (!s) return null;
    const key = ES_TO_EN[s] || s;
    if (key === 'united states') return { key, label: 'Estados Unidos' };
    return { key, label: raw };
  }

  // "4 km SW of Anza, CA" -> Estados Unidos · "10 km N of Cali, Colombia" -> Colombia
  function countryOfPlace(place) {
    return resolve(lastSegment(place), true, String(place || '').includes(','));
  }

  // "Medellín, Colombia" -> Colombia
  function countryOfUser(locationName) {
    return resolve(lastSegment(locationName), false, false);
  }

  function sameCountry(place, locationName) {
    const a = countryOfPlace(place);
    const b = countryOfUser(locationName);
    return Boolean(a && b && a.key === b.key);
  }

  const rad = (d) => (d * Math.PI) / 180;

  function haversineKm(lat1, lon1, lat2, lon2) {
    const a =
      Math.sin(rad(lat2 - lat1) / 2) ** 2 +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  window.QuakeGeo = { countryOfPlace, countryOfUser, sameCountry, haversineKm };
})();
