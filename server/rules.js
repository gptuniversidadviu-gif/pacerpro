// Reglas de negocio puras (sin base de datos ni red), para poder probarlas.

const MODALITIES = {
  ruta: { name: 'Ruta (asfalto)', distances: ['5K', '10K', 'HM', 'M'] },
  pista: { name: 'Pista', distances: ['P1500', 'P3000', 'P5000', 'P10000'] },
  trail: { name: 'Trail (montaña)', distances: [] }, // en trail cada oferta indica km y desnivel
};

const DISTANCES = {
  '5K': { name: '5 km', km: 5 },
  '10K': { name: '10 km', km: 10 },
  HM: { name: 'Media maratón', km: 21.0975 },
  M: { name: 'Maratón', km: 42.195 },
  P1500: { name: '1500 m', km: 1.5 },
  P3000: { name: '3000 m', km: 3 },
  P5000: { name: '5000 m', km: 5 },
  P10000: { name: '10 000 m', km: 10 },
};

// El GPS suele medir algo de más: aceptamos de -2 % a +5 % sobre la distancia oficial.
const DIST_TOL_LOW = 0.98;
const DIST_TOL_HIGH = 1.05;
const WINDOW_DAYS = 365;
// En trail se compara el ritmo por "km esfuerzo": km + desnivel positivo / 100.
const effortKm = (km, dplus) => Number(km) + Number(dplus || 0) / 100;

const TRAIL_TYPES = new Set(['TrailRun']);
const ROAD_TYPES = new Set(['Run', 'VirtualRun']);

function fmtTime(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
}

function parseTime(str) {
  const parts = String(str ?? '').trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const n = parts.map(Number);
  const s = n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 60;
  return s > 0 ? s : null;
}

// ---------- Identificación fiscal española (DNI, NIE, CIF) ----------

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

function validTaxId(raw) {
  const v = String(raw || '').toUpperCase().replace(/[\s.-]/g, '');
  if (/^\d{8}[A-Z]$/.test(v)) return DNI_LETTERS[Number(v.slice(0, 8)) % 23] === v[8];
  if (/^[XYZ]\d{7}[A-Z]$/.test(v)) {
    const n = Number('XYZ'.indexOf(v[0]) + v.slice(1, 8));
    return DNI_LETTERS[n % 23] === v[8];
  }
  const m = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(v);
  if (!m) return false;
  const [, letter, digits, control] = m;
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    let d = Number(digits[i]);
    if (i % 2 === 0) { d *= 2; d = Math.floor(d / 10) + (d % 10); }
    sum += d;
  }
  const cd = (10 - (sum % 10)) % 10;
  const cl = 'JABCDEFGHI'[cd];
  if ('PQRSWN'.includes(letter)) return control === cl;
  if ('ABEH'.includes(letter)) return control === String(cd);
  return control === String(cd) || control === cl;
}

// ---------- Strava ----------

// Acepta https://www.strava.com/athletes/12345 (con o sin www, barra final o parámetros).
function parseStravaUrl(raw) {
  const m = /^(?:https?:\/\/)?(?:www\.)?strava\.com\/athletes\/(\d{1,15})\/?(?:[?#].*)?$/i.exec(String(raw || '').trim());
  return m ? Number(m[1]) : null;
}

// ---------- Webs y correos ----------

function hostOf(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch { return null; }
}

function normalizeWebsite(raw) {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    u.hash = '';
    return u.toString();
  } catch { return null; }
}

// ¿El correo es del mismo dominio que la web? (info@10kribera.es con www.10kribera.es)
function emailMatchesWebsite(email, website) {
  const d = String(email || '').toLowerCase().split('@')[1];
  const h = hostOf(website);
  return Boolean(d && h && (d === h || d.endsWith('.' + h) || h.endsWith('.' + d)));
}

// ---------- Elegibilidad de liebres ----------

function ageDays(date, now = new Date()) {
  return (now - new Date(date)) / 864e5;
}

// results: [{ name, sport_type, start_date, distance_m, elapsed_s, elevation_m }]
// offer: { distance, km, dplus, target_s, margin_s }
function eligibility(results, offer, now = new Date()) {
  const recent = results.filter((r) => ageDays(r.start_date, now) <= WINDOW_DAYS);
  const limit = offer.target_s - (offer.margin_s || 0);

  if (offer.distance === 'trail') {
    const ek = effortKm(offer.km, offer.dplus);
    const limitPace = limit / ek;
    const cands = recent
      .filter((r) => TRAIL_TYPES.has(r.sport_type) && Number(r.distance_m) >= Number(offer.km) * 1000 * 0.7)
      .map((r) => ({ ...r, pace: r.elapsed_s / effortKm(r.distance_m / 1000, r.elevation_m) }));
    if (!cands.length) {
      return { ok: false, why: `No tienes ninguna carrera de trail de al menos ${Math.round(offer.km * 0.7)} km en los últimos 12 meses.` };
    }
    const best = cands.reduce((a, b) => (b.pace < a.pace ? b : a));
    const ok = best.pace <= limitPace;
    const pace = (p) => `${fmtTime(p)}/km esfuerzo`;
    return {
      ok, best,
      why: ok
        ? `Cumples: en ${best.name} hiciste ${pace(best.pace)}; se pide ${pace(limitPace)} o menos.`
        : `Tu mejor trail del último año sale a ${pace(best.pace)}; se pide ${pace(limitPace)} o menos.`,
    };
  }

  const km = Number(offer.km);
  const cands = recent.filter((r) => ROAD_TYPES.has(r.sport_type)
    && r.distance_m >= km * 1000 * DIST_TOL_LOW && r.distance_m <= km * 1000 * DIST_TOL_HIGH);
  const dname = DISTANCES[offer.distance]?.name || `${km} km`;
  if (!cands.length) return { ok: false, why: `No tienes ninguna carrera de ${dname} en los últimos 12 meses.` };
  const best = cands.reduce((a, b) => (b.elapsed_s < a.elapsed_s ? b : a));
  const ok = best.elapsed_s <= limit;
  return {
    ok, best,
    why: ok
      ? `Cumples: tu mejor ${dname} del último año es ${fmtTime(best.elapsed_s)} (${best.name}).`
      : `Tu mejor ${dname} del último año es ${fmtTime(best.elapsed_s)}; se pide ${fmtTime(limit)} o menos.`,
  };
}

// Una actividad de Strava cuenta si es carrera a pie marcada como "Carrera" (workout_type 1).
function isRaceActivity(a) {
  return (ROAD_TYPES.has(a.sport_type) || TRAIL_TYPES.has(a.sport_type) || a.type === 'Run') && Number(a.workout_type) === 1;
}

module.exports = {
  MODALITIES, DISTANCES, WINDOW_DAYS, effortKm, fmtTime, parseTime, validTaxId,
  parseStravaUrl, hostOf, normalizeWebsite, emailMatchesWebsite, eligibility, isRaceActivity,
};
