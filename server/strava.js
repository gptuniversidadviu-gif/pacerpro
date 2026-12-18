// Conexión con Strava (OAuth 2) e importación de carreras.
// Docs: https://developers.strava.com/docs/authentication/
const db = require('./db');
const { isRaceActivity, WINDOW_DAYS } = require('./rules');

const API = 'https://www.strava.com/api/v3';
const configured = () => Boolean(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET);
const baseUrl = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

function authorizeUrl(state) {
  const p = new URLSearchParams({
    client_id: process.env.STRAVA_CLIENT_ID,
    redirect_uri: `${baseUrl()}/api/strava/callback`,
    response_type: 'code',
    approval_prompt: 'auto',
    // activity:read_all para ver también carreras guardadas como privadas.
    scope: 'read,activity:read_all',
    state,
  });
  return `https://www.strava.com/oauth/authorize?${p}`;
}

async function tokenRequest(params) {
  const res = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.STRAVA_CLIENT_ID, client_secret: process.env.STRAVA_CLIENT_SECRET, ...params }),
  });
  if (!res.ok) throw new Error(`Strava rechazó la autorización (${res.status}).`);
  return res.json();
}

const exchangeCode = (code) => tokenRequest({ code, grant_type: 'authorization_code' });

async function accessTokenFor(runner) {
  if (runner.token_expires_at && new Date(runner.token_expires_at) - Date.now() > 120e3) return runner.access_token;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: runner.refresh_token });
  await db.q('UPDATE runners SET access_token=$1, refresh_token=$2, token_expires_at=to_timestamp($3) WHERE user_id=$4',
    [t.access_token, t.refresh_token, t.expires_at, runner.user_id]);
  return t.access_token;
}

// Descarga las actividades del último año y guarda solo las marcadas como carrera.
async function syncResults(runner) {
  const token = await accessTokenFor(runner);
  const after = Math.floor(Date.now() / 1000) - WINDOW_DAYS * 86400;
  const races = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${API}/athlete/activities?after=${after}&per_page=200&page=${page}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 429) throw new Error('Strava está limitando las peticiones. Prueba en unos minutos.');
    if (!res.ok) throw new Error(`No se pudieron leer tus actividades de Strava (${res.status}).`);
    const acts = await res.json();
    races.push(...acts.filter(isRaceActivity));
    if (acts.length < 200) break;
  }
  await saveResults(runner.user_id, races.map((a) => ({
    activity_id: a.id, name: a.name, sport_type: a.sport_type || a.type, start_date: a.start_date,
    distance_m: a.distance, elapsed_s: a.elapsed_time, elevation_m: a.total_elevation_gain || 0,
  })));
  return races.length;
}

async function saveResults(userId, rows) {
  await db.q('DELETE FROM results WHERE user_id = $1', [userId]);
  for (const r of rows) {
    await db.q(`INSERT INTO results (user_id, activity_id, name, sport_type, start_date, distance_m, elapsed_s, elevation_m)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    [userId, r.activity_id, r.name, r.sport_type, r.start_date, r.distance_m, r.elapsed_s, r.elevation_m]);
  }
  await db.q('UPDATE runners SET last_sync = now() WHERE user_id = $1', [userId]);
}

async function deauthorize(runner) {
  if (!runner.access_token || runner.demo) return;
  try {
    await fetch('https://www.strava.com/oauth/deauthorize', {
      method: 'POST', headers: { Authorization: `Bearer ${await accessTokenFor(runner)}` },
    });
  } catch { /* si falla, igualmente borramos nuestros datos */ }
}

// Modo demostración (sin credenciales de Strava): genera un historial ficticio.
function demoResults(level) {
  const day = 864e5, now = Date.now();
  const at = (d) => new Date(now - d * day).toISOString();
  if (!level) return [{ activity_id: 1, name: '10K de hace dos años', sport_type: 'Run', start_date: at(420), distance_m: 10050, elapsed_s: 2760, elevation_m: 20 }];
  const b = level * 60;
  return [
    { activity_id: 1, name: '10K popular', sport_type: 'Run', start_date: at(40), distance_m: 10080, elapsed_s: b, elevation_m: 25 },
    { activity_id: 2, name: '5K nocturno', sport_type: 'Run', start_date: at(110), distance_m: 5030, elapsed_s: Math.round(b * 0.48), elevation_m: 10 },
    { activity_id: 3, name: 'Media maratón de otoño', sport_type: 'Run', start_date: at(160), distance_m: 21200, elapsed_s: Math.round(b * 2.22), elevation_m: 60 },
    { activity_id: 4, name: 'Maratón de primavera', sport_type: 'Run', start_date: at(260), distance_m: 42400, elapsed_s: Math.round(b * 4.7), elevation_m: 120 },
    { activity_id: 5, name: 'Trail de la sierra', sport_type: 'TrailRun', start_date: at(90), distance_m: 21500, elapsed_s: Math.round(b * 2.22 * 1.9), elevation_m: 1100 },
  ];
}

module.exports = { configured, authorizeUrl, exchangeCode, syncResults, saveResults, deauthorize, demoResults, baseUrl };
