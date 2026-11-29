'use strict';

/* =========================================================
   Países y territorios para el filtro
   - Lista en español (se muestra) con los nombres en inglés que usa el USGS
   - find(texto): encuentra una entrada escribiendo (sin tildes, mayúsculas ni nombre exacto)
   - matches(sismo, entrada): ¿el sismo ocurrió en ese país o territorio?
   Formato de cada línea:  Español|Inglés;otro nombre;otro nombre
   ========================================================= */
(function () {
  const COUNTRIES = `
Afganistán|Afghanistan
Albania|Albania
Alemania|Germany
Andorra|Andorra
Angola|Angola
Antigua y Barbuda|Antigua and Barbuda
Arabia Saudita|Saudi Arabia
Argelia|Algeria
Argentina|Argentina
Armenia|Armenia
Australia|Australia
Austria|Austria
Azerbaiyán|Azerbaijan
Bahamas|Bahamas
Bangladés|Bangladesh
Barbados|Barbados
Baréin|Bahrain
Bélgica|Belgium
Belice|Belize
Benín|Benin
Bielorrusia|Belarus
Birmania|Myanmar;Burma
Bolivia|Bolivia
Bosnia y Herzegovina|Bosnia and Herzegovina
Botsuana|Botswana
Brasil|Brazil
Brunéi|Brunei
Bulgaria|Bulgaria
Burkina Faso|Burkina Faso
Burundi|Burundi
Bután|Bhutan
Cabo Verde|Cape Verde;Cabo Verde
Camboya|Cambodia
Camerún|Cameroon
Canadá|Canada
Catar|Qatar
Chad|Chad
Chile|Chile
China|China
Chipre|Cyprus
Colombia|Colombia
Comoras|Comoros
Corea del Norte|North Korea
Corea del Sur|South Korea
Costa de Marfil|Ivory Coast;Cote d'Ivoire
Costa Rica|Costa Rica
Croacia|Croatia
Cuba|Cuba
Dinamarca|Denmark
Dominica|Dominica
Ecuador|Ecuador
Egipto|Egypt
El Salvador|El Salvador
Emiratos Árabes Unidos|United Arab Emirates
Eritrea|Eritrea
Eslovaquia|Slovakia
Eslovenia|Slovenia
España|Spain
Estonia|Estonia
Esuatini|Eswatini;Swaziland
Etiopía|Ethiopia
Filipinas|Philippines
Finlandia|Finland
Fiyi|Fiji
Francia|France
Gabón|Gabon
Gambia|Gambia
Georgia|Georgia
Ghana|Ghana
Granada|Grenada
Grecia|Greece
Guatemala|Guatemala
Guinea|Guinea
Guinea Ecuatorial|Equatorial Guinea
Guinea-Bisáu|Guinea-Bissau
Guyana|Guyana
Haití|Haiti
Honduras|Honduras
Hungría|Hungary
India|India
Indonesia|Indonesia
Irak|Iraq
Irán|Iran
Irlanda|Ireland
Islandia|Iceland
Islas Marshall|Marshall Islands
Islas Salomón|Solomon Islands
Israel|Israel
Italia|Italy
Jamaica|Jamaica
Japón|Japan
Jordania|Jordan
Kazajistán|Kazakhstan
Kenia|Kenya
Kirguistán|Kyrgyzstan
Kiribati|Kiribati
Kosovo|Kosovo
Kuwait|Kuwait
Laos|Laos
Lesoto|Lesotho
Letonia|Latvia
Líbano|Lebanon
Liberia|Liberia
Libia|Libya
Liechtenstein|Liechtenstein
Lituania|Lithuania
Luxemburgo|Luxembourg
Macedonia del Norte|North Macedonia;Macedonia
Madagascar|Madagascar
Malasia|Malaysia
Malaui|Malawi
Maldivas|Maldives
Malí|Mali
Malta|Malta
Marruecos|Morocco
Mauricio|Mauritius
Mauritania|Mauritania
México|Mexico
Micronesia|Micronesia;Federated States of Micronesia
Moldavia|Moldova
Mónaco|Monaco
Mongolia|Mongolia
Montenegro|Montenegro
Mozambique|Mozambique
Namibia|Namibia
Nauru|Nauru
Nepal|Nepal
Nicaragua|Nicaragua
Níger|Niger
Nigeria|Nigeria
Noruega|Norway
Nueva Zelanda|New Zealand
Omán|Oman
Países Bajos|Netherlands
Pakistán|Pakistan
Palaos|Palau
Palestina|Palestine;West Bank
Panamá|Panama
Papúa Nueva Guinea|Papua New Guinea
Paraguay|Paraguay
Perú|Peru
Polonia|Poland
Portugal|Portugal
Reino Unido|United Kingdom
República Centroafricana|Central African Republic
República Checa|Czech Republic;Czechia
República del Congo|Republic of the Congo
República Democrática del Congo|Democratic Republic of the Congo;DR Congo
República Dominicana|Dominican Republic
Ruanda|Rwanda
Rumania|Romania
Rusia|Russia
Samoa|Samoa
San Cristóbal y Nieves|Saint Kitts and Nevis
San Marino|San Marino
San Vicente y las Granadinas|Saint Vincent and the Grenadines
Santa Lucía|Saint Lucia
Santo Tomé y Príncipe|Sao Tome and Principe
Senegal|Senegal
Serbia|Serbia
Seychelles|Seychelles
Sierra Leona|Sierra Leone
Singapur|Singapore
Siria|Syria
Somalia|Somalia
Sri Lanka|Sri Lanka
Sudáfrica|South Africa
Sudán|Sudan
Sudán del Sur|South Sudan
Suecia|Sweden
Suiza|Switzerland
Surinam|Suriname
Tailandia|Thailand
Taiwán|Taiwan
Tanzania|Tanzania
Tayikistán|Tajikistan
Timor Oriental|East Timor;Timor-Leste
Togo|Togo
Tonga|Tonga
Trinidad y Tobago|Trinidad and Tobago
Túnez|Tunisia
Turkmenistán|Turkmenistan
Turquía|Turkey;Turkiye
Tuvalu|Tuvalu
Ucrania|Ukraine
Uganda|Uganda
Uruguay|Uruguay
Uzbekistán|Uzbekistan
Vanuatu|Vanuatu
Vaticano|Vatican City
Venezuela|Venezuela
Vietnam|Vietnam
Yemen|Yemen
Yibuti|Djibouti
Zambia|Zambia
Zimbabue|Zimbabwe
`;

  // Territorios, islas y regiones que el USGS nombra por separado
  const TERRITORIES = `
Antártida|Antarctica
Anguila|Anguilla
Aruba|Aruba
Azores|Azores
Bermudas|Bermuda
Curazao|Curacao
Georgia del Sur|South Georgia
Gibraltar|Gibraltar
Groenlandia|Greenland
Guadalupe|Guadeloupe
Guam|Guam
Hong Kong|Hong Kong
Isla de Pascua|Easter Island
Islas Aleutianas|Aleutian Islands
Islas Andamán|Andaman Islands
Islas Canarias|Canary Islands
Islas Caimán|Cayman Islands
Islas Cook|Cook Islands
Islas Feroe|Faroe Islands
Islas Galápagos|Galapagos
Islas Kermadec|Kermadec Islands
Islas Kuriles|Kuril Islands;Kuril'skiye Ostrova
Islas Malvinas|Falkland Islands
Islas Marianas del Norte|Northern Mariana Islands;Mariana Islands
Islas Ryukyu|Ryukyu Islands
Islas Santa Cruz|Santa Cruz Islands
Islas Vírgenes Británicas|British Virgin Islands
Islas Vírgenes de EE. UU.|U.S. Virgin Islands;Virgin Islands
Macao|Macao;Macau
Madeira|Madeira
Martinica|Martinique
Mayotte|Mayotte
Montserrat|Montserrat
Niue|Niue
Nueva Caledonia|New Caledonia
Polinesia Francesa|French Polynesia
Puerto Rico|Puerto Rico
Reunión|Reunion
Samoa Americana|American Samoa
San Martín|Saint Martin;Sint Maarten
Sicilia|Sicily
Svalbard|Svalbard
Wallis y Futuna|Wallis and Futuna
`;

  // Estados de EE. UU. (Español|Inglés|sigla). Georgia se omite porque se confunde con el país.
  const STATES = `
Alabama|Alabama|AL
Alaska|Alaska|AK
Arizona|Arizona|AZ
Arkansas|Arkansas|AR
California|California|CA
Carolina del Norte|North Carolina|NC
Carolina del Sur|South Carolina|SC
Colorado|Colorado|CO
Connecticut|Connecticut|CT
Dakota del Norte|North Dakota|ND
Dakota del Sur|South Dakota|SD
Delaware|Delaware|DE
Florida|Florida|FL
Hawái|Hawaii|HI
Idaho|Idaho|ID
Illinois|Illinois|IL
Indiana|Indiana|IN
Iowa|Iowa|IA
Kansas|Kansas|KS
Kentucky|Kentucky|KY
Luisiana|Louisiana|LA
Maine|Maine|ME
Maryland|Maryland|MD
Massachusetts|Massachusetts|MA
Míchigan|Michigan|MI
Minnesota|Minnesota|MN
Misisipi|Mississippi|MS
Misuri|Missouri|MO
Montana|Montana|MT
Nebraska|Nebraska|NE
Nevada|Nevada|NV
Nueva Jersey|New Jersey|NJ
Nueva York|New York|NY
Nuevo Hampshire|New Hampshire|NH
Nuevo México|New Mexico|NM
Ohio|Ohio|OH
Oklahoma|Oklahoma|OK
Oregón|Oregon|OR
Pensilvania|Pennsylvania|PA
Rhode Island|Rhode Island|RI
Tennessee|Tennessee|TN
Texas|Texas|TX
Utah|Utah|UT
Vermont|Vermont|VT
Virginia|Virginia|VA
Virginia Occidental|West Virginia|WV
Washington|Washington|WA
Wisconsin|Wisconsin|WI
Wyoming|Wyoming|WY
`;

  const strip = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\./g, '')
      .toLowerCase()
      .trim();

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = (key) => new RegExp(`(^|[^a-z0-9])${escapeRe(key)}($|[^a-z0-9])`);
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

  const list = [];

  function add(label, kind, names, abbr, extra) {
    const keys = [...new Set(names.map(strip).filter(Boolean))];
    list.push({
      label,
      kind, // 'pais' | 'territorio' | 'estado'
      keys,
      abbr: abbr || null,
      res: keys.map(wordRe),
      us: false,
      shadowedBy: null,
      ...extra,
    });
  }

  list.push({
    label: 'Estados Unidos', kind: 'pais', keys: ['united states'], abbr: null, res: [], us: true, shadowedBy: [],
  });
  for (const l of lines(COUNTRIES)) {
    const [es, en] = l.split('|');
    add(es, 'pais', [es, ...en.split(';')]);
  }
  for (const l of lines(TERRITORIES)) {
    const [es, en] = l.split('|');
    add(es, 'territorio', [es, ...en.split(';')]);
  }
  for (const l of lines(STATES)) {
    const [es, en, abbr] = l.split('|');
    add(`${es} (EE. UU.)`, 'estado', [es, en], abbr);
  }

  // Un nombre contenido en otro más largo ("guinea" en "papua new guinea") queda "eclipsado" por el largo.
  // Se calcula solo para el lugar elegido (antes se calculaba para los ~290 al abrir la página y bloqueaba la carga).
  function shadowsOf(e) {
    if (e.shadowedBy) return e.shadowedBy;
    const out = [];
    if (!e.us) {
      for (const f of list) {
        if (e === f || f.us) continue;
        const shadows = f.keys.some((kf) =>
          e.keys.some((ke) => kf !== ke && kf.length > ke.length && kf.includes(ke) && wordRe(ke).test(kf))
        );
        if (shadows) out.push(f);
      }
    }
    e.shadowedBy = out;
    return out;
  }

  /* ---------- Análisis de cada sismo (se guarda para no repetir) ---------- */
  const cache = new Map();

  function analyze(eq) {
    let info = cache.get(eq.id);
    if (info) return info;
    const parts = String(eq.place || '').split(',');
    const lastRaw = parts[parts.length - 1].trim();
    info = {
      place: strip(eq.place),
      last: strip(lastRaw),
      lastRaw,
      hasComma: parts.length > 1,
      countryKey: window.QuakeGeo?.countryOfPlace(eq.place)?.key || null,
    };
    cache.set(eq.id, info);
    if (cache.size > 3000) cache.delete(cache.keys().next().value);
    return info;
  }

  function rawHit(info, entry) {
    if (entry.us) return info.countryKey === 'united states';
    if (entry.abbr && info.lastRaw === entry.abbr) return true;
    for (let i = 0; i < entry.keys.length; i++) {
      if (info.last === entry.keys[i]) return true;
      // Regiones sin país ("Southern Alaska", "Fiji region") o territorios nombrados antes de la coma
      if ((!info.hasComma || entry.kind === 'territorio') && entry.res[i].test(info.place)) return true;
    }
    return false;
  }

  function matches(eq, entry) {
    if (!entry) return true;
    const info = analyze(eq);
    if (!rawHit(info, entry)) return false;
    return !shadowsOf(entry).some((f) => rawHit(info, f));
  }

  /* ---------- Búsqueda escrita ---------- */
  const withoutParens = (label) => strip(label.replace(/\s*\(.*\)\s*$/, ''));

  function find(text) {
    const q = strip(text);
    if (!q) return null;
    const exact = list.find((e) => strip(e.label) === q);
    if (exact) return exact;
    const byName = list.filter((e) => e.keys.includes(q) || withoutParens(e.label) === q);
    // "Georgia", "Washington"... existen como país/estado: prefiere el país o territorio
    if (byName.length) return byName.find((e) => e.kind !== 'estado') || byName[0];
    const starts = list.filter((e) => strip(e.label).startsWith(q));
    return starts.length === 1 ? starts[0] : null;
  }

  window.QuakeRegions = { list, find, matches };
})();
