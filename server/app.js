const path = require('path');
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const auth = require('./auth');
const strava = require('./strava');
const billing = require('./billing');
const mailer = require('./mailer');
const { notify } = require('./notify');
const { checkWebsite } = require('./sitecheck');
const R = require('./rules');

const app = express();
app.set('trust proxy', 1);

// Webhook de Stripe: necesita el cuerpo sin procesar para comprobar la firma, así que va antes de express.json.
app.post('/api/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const raw = req.body.toString('utf8');
  if (!secret || !billing.verifyWebhook(raw, req.headers['stripe-signature'], secret)) return res.status(400).json({ error: 'Firma no válida.' });
  try { await billing.handleEvent(JSON.parse(raw)); res.json({ received: true }); }
  catch (e) { console.error('[stripe] webhook', e); res.status(500).json({ error: 'Error procesando el evento.' }); }
});

app.use('/api/race/logo', express.json({ limit: '400kb' })); // el logo viaja en base64
app.use(express.json({ limit: '50kb' }));
app.use(auth.loadUser);

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const need = (cond, msg) => { if (!cond) throw new Bad(msg); };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };

// Protección CSRF básica: las peticiones que cambian datos deben ser JSON y del mismo origen.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.is('application/json')) return res.status(415).json({ error: 'Formato no admitido.' });
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Origen no permitido.' });
  next();
});

// ---------------- Cuentas ----------------

function validAccount(b) {
  const a = {
    name: str(b.name, 100), username: str(b.username, 30).toLowerCase(),
    email: str(b.email, 200).toLowerCase(), password: String(b.password || ''),
  };
  need(a.name.length >= 2, 'Escribe tu nombre.');
  need(/^[a-z0-9_.]{3,30}$/.test(a.username), 'El usuario debe tener de 3 a 30 letras, números, puntos o guiones bajos.');
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email), 'El correo no es válido.');
  need(a.password.length >= 8, 'La contraseña debe tener al menos 8 caracteres.');
  need(a.password.length <= 200, 'La contraseña es demasiado larga.');
  return a;
}

async function createUser(client, role, a) {
  const dupe = await client.query('SELECT username, email FROM users WHERE username = $1 OR email = $2', [a.username, a.email]);
  if (dupe.rows.length) throw new Bad(dupe.rows[0].username === a.username ? 'Ese usuario ya existe.' : 'Ya hay una cuenta con ese correo.', 409);
  const { rows } = await client.query(
    'INSERT INTO users (role, name, username, email, password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [role, a.name, a.username, a.email, await auth.hashPassword(a.password)]);
  return rows[0];
}

async function inTx(fn) {
  const client = await db.pool.connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}

const signupLimit = auth.rateLimit({ windowMs: 15 * 60e3, max: 20 });

const validDate = (s) => { const d = new Date(s); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d) && d.toISOString().startsWith(s); };

// Datos de la carrera, comunes al registro y a «Mi cuenta».
function raceFromBody(r) {
  const race = {
    name: str(r.name, 120), city: str(r.city, 80), date: str(r.date, 10), modality: str(r.modality, 10),
    organizer: str(r.organizer, 120), taxId: str(r.taxId, 15).toUpperCase().replace(/[\s.-]/g, ''),
    website: R.normalizeWebsite(str(r.website, 300)),
  };
  need(race.name.length >= 3, 'Escribe el nombre de la carrera.');
  need(race.city.length >= 2, 'Escribe la ciudad.');
  need(validDate(race.date), 'La fecha no es válida.');
  need(R.MODALITIES[race.modality], 'Elige la modalidad: ruta, pista o trail.');
  const allowed = R.MODALITIES[race.modality].distances;
  race.distances = [...new Set((Array.isArray(r.distances) ? r.distances : []).map(String))].filter((d) => allowed.includes(d));
  need(race.modality === 'trail' || race.distances.length, 'Marca al menos una distancia.');
  need(race.organizer.length >= 2, 'Escribe la entidad organizadora.');
  need(R.validTaxId(race.taxId), 'El CIF o NIF del organizador no es válido. Revisa la letra de control.');
  need(race.website, 'Escribe la web oficial de la carrera.');
  return race;
}

app.post('/api/register/race', signupLimit, h(async (req, res) => {
  const a = validAccount(req.body);
  const race = raceFromBody(req.body.race || {});

  const user = await inTx(async (c) => {
    const u = await createUser(c, 'race', a);
    await c.query(`INSERT INTO races (user_id, name, city, race_date, modality, distances, organizer, tax_id, website, web_token)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [u.id, race.name, race.city, race.date, race.modality, race.distances, race.organizer, race.taxId, race.website,
      'pp-' + auth.randomToken(12)]);
    return u;
  });
  await sendEmailCode(user).catch((e) => console.error(e));
  await auth.startSession(res, user.id);
  res.status(201).json({ ok: true });
}));

app.post('/api/register/runner', signupLimit, h(async (req, res) => {
  const a = validAccount(req.body);
  const city = str(req.body.city, 80), club = str(req.body.club, 80);
  const stravaUrl = str(req.body.stravaUrl, 300);
  const claimed = R.parseStravaUrl(stravaUrl);
  need(city.length >= 2, 'Escribe tu ciudad.');
  need(claimed, 'Pega el enlace a tu perfil de Strava, del tipo https://www.strava.com/athletes/12345678.');
  const taken = await db.one('SELECT 1 FROM runners WHERE strava_athlete_id = $1', [claimed]);
  if (taken) throw new Bad('Ese perfil de Strava ya está vinculado a otra cuenta.', 409);
  const user = await inTx(async (c) => {
    const u = await createUser(c, 'runner', a);
    await c.query('INSERT INTO runners (user_id, city, club, strava_url, strava_claimed_id) VALUES ($1,$2,$3,$4,$5)',
      [u.id, city, club || null, `https://www.strava.com/athletes/${claimed}`, claimed]);
    return u;
  });
  await auth.startSession(res, user.id);
  res.status(201).json({ ok: true });
}));

app.post('/api/login', auth.rateLimit({ windowMs: 15 * 60e3, max: 30 }), h(async (req, res) => {
  const login = str(req.body.login, 200).toLowerCase();
  const u = await db.one('SELECT * FROM users WHERE username = $1 OR email = $1', [login]);
  const ok = u && await auth.checkPassword(String(req.body.password || ''), u.password_hash);
  if (!ok) throw new Bad('Usuario o contraseña incorrectos.', 401);
  await auth.startSession(res, u.id);
  res.json({ ok: true });
}));

app.post('/api/logout', h(async (req, res) => { await auth.endSession(req, res); res.json({ ok: true }); }));

async function sendEmailCode(user) {
  const code = String(crypto.randomInt(100000, 1000000));
  await db.q("UPDATE users SET email_code_hash = $1, email_code_expires = now() + interval '30 minutes' WHERE id = $2",
    [auth.sha(code), user.id]);
  await mailer.sendMail({ to: user.email, subject: 'Tu código de PacerPro', text: `Tu código para verificar el correo en PacerPro es ${code}. Caduca en 30 minutos.` });
}

app.post('/api/email/send-code', auth.requireRole(), auth.rateLimit({ windowMs: 15 * 60e3, max: 5 }), h(async (req, res) => {
  if (req.user.email_verified) return res.json({ ok: true });
  await sendEmailCode(req.user);
  res.json({ ok: true });
}));

app.post('/api/email/verify', auth.requireRole(), auth.rateLimit({ windowMs: 15 * 60e3, max: 10 }), h(async (req, res) => {
  const u = req.user;
  const ok = u.email_code_hash && new Date(u.email_code_expires) > new Date() && auth.sha(str(req.body.code, 10)) === u.email_code_hash;
  need(ok, 'El código no es correcto o ha caducado.');
  await db.q('UPDATE users SET email_verified = TRUE, email_code_hash = NULL WHERE id = $1', [u.id]);
  if (u.role === 'race') await tryAutoVerify(u.id);
  res.json({ ok: true });
}));

// ---------------- Sesión actual ----------------

const LOGO_V = '(SELECT extract(epoch FROM l.updated_at)::bigint FROM race_logos l WHERE l.race_id = r.id) AS logo_v';
const logoUrl = (raceId, v) => (v ? `/api/races/${raceId}/logo?v=${v}` : null);

const raceView = (r) => r && {
  id: r.id, name: r.name, city: r.city, date: r.race_date instanceof Date ? r.race_date.toISOString().slice(0, 10) : r.race_date,
  modality: r.modality, distances: r.distances, organizer: r.organizer, taxId: r.tax_id, website: r.website, websitePending: r.website_pending,
  logoUrl: logoUrl(r.id, r.logo_v), webToken: r.web_token, webVerified: r.web_verified, status: r.status, reviewNote: r.review_note,
};

app.get('/api/me', h(async (req, res) => {
  const u = req.user;
  const config = { stravaConfigured: strava.configured(), billingConfigured: billing.configured(), prices: billing.prices(), modalities: R.MODALITIES, distances: R.DISTANCES };
  if (!u) return res.json({ user: null, config });
  const user = { id: u.id, role: u.role, name: u.name, username: u.username, email: u.email, emailVerified: u.email_verified, admin: auth.isAdmin(u) };
  const out = { user, config };
  if (u.role === 'race' || u.role === 'runner') out.subscription = billing.subView(await billing.getSub(u.id), u);
  if (u.role === 'race') {
    const race = await db.one(`SELECT r.*, ${LOGO_V} FROM races r WHERE user_id = $1`, [u.id]);
    out.race = raceView(race);
    out.race.emailMatchesWebsite = R.emailMatchesWebsite(u.email, race.website);
  }
  if (u.role === 'runner') {
    const r = await db.one('SELECT * FROM runners WHERE user_id = $1', [u.id]);
    out.runner = { city: r.city, club: r.club, stravaUrl: r.strava_url, connected: Boolean(r.strava_athlete_id), demo: r.demo, lastSync: r.last_sync };
    // El corredor ve sus propias marcas; nadie más las ve.
    out.results = await db.all('SELECT name, sport_type, start_date, distance_m::float, elapsed_s, elevation_m::float FROM results WHERE user_id = $1 ORDER BY start_date DESC', [u.id]);
  }
  res.json(out);
}));

// ---------------- Carreras ----------------

async function tryAutoVerify(userId) {
  const row = await db.one('SELECT r.*, u.email, u.email_verified FROM races r JOIN users u ON u.id = r.user_id WHERE r.user_id = $1', [userId]);
  if (row && row.status === 'pendiente' && row.web_verified && row.email_verified && R.emailMatchesWebsite(row.email, row.website)) {
    await db.q("UPDATE races SET status = 'verificada', verified_at = now(), review_note = 'Verificada automáticamente: web y correo del mismo dominio.' WHERE id = $1", [row.id]);
    return true;
  }
  return false;
}

const myRace = (u) => db.one('SELECT * FROM races WHERE user_id = $1', [u.id]);

app.post('/api/race/check-website', auth.requireRole('race'), auth.rateLimit({ windowMs: 10 * 60e3, max: 10 }), h(async (req, res) => {
  const race = await myRace(req.user);
  const website = race.website_pending || race.website;
  const r = await checkWebsite(website, race.web_token);
  if (!r.ok) return res.status(422).json({ error: r.error });
  // Solo vale para la web que se ha comprobado, por si la cambian mientras tanto.
  const done = await db.q(`UPDATE races SET website = $2, website_pending = NULL, web_verified = TRUE
                           WHERE id = $1 AND COALESCE(website_pending, website) = $2`, [race.id, website]);
  if (!done.rowCount) throw new Bad('Has cambiado la web mientras la comprobábamos. Vuelve a intentarlo.', 409);
  const auto = await tryAutoVerify(req.user.id);
  res.json({ ok: true, verified: auto });
}));

// «Mi cuenta»: la carrera cambia sus datos sin perder la verificación, salvo lo que esta demostraba:
// - Una web nueva no sustituye a la comprobada hasta que se comprueba.
// - Un CIF/NIF nuevo se revisa otra vez (solo, si correo y web coinciden; si no, un administrador).
app.put('/api/race', auth.requireRole('race'), h(async (req, res) => {
  const contact = str(req.body.contact, 100);
  need(contact.length >= 2, 'Escribe tu nombre.');
  const n = raceFromBody(req.body);
  const out = await inTx(async (c) => {
    const { rows: [race] } = await c.query('SELECT * FROM races WHERE user_id = $1 FOR UPDATE', [req.user.id]);
    const { rows: offers } = await c.query('SELECT DISTINCT distance FROM offers WHERE race_id = $1 AND active', [race.id]);
    const orphan = offers.find((o) => (o.distance === 'trail' ? n.modality !== 'trail' : !n.distances.includes(o.distance)));
    need(!orphan, `Tienes ofertas activas de ${orphan && (R.DISTANCES[orphan.distance]?.name || 'trail')}. Retíralas antes de quitar esa distancia.`);

    const newWeb = n.website !== race.website;
    const review = race.status === 'verificada' && n.taxId !== race.tax_id
      && !(race.web_verified && req.user.email_verified && R.emailMatchesWebsite(req.user.email, race.website));
    const status = review ? 'pendiente' : race.status;
    const wait = newWeb && status === 'verificada'; // sigue valiendo la web anterior
    await c.query(`UPDATE races SET name=$2, city=$3, race_date=$4, modality=$5, distances=$6, organizer=$7, tax_id=$8,
                     website=$9, website_pending=$10, web_verified=$11, status=$12, review_note=$13, verified_at=$14 WHERE id=$1`,
    [race.id, n.name, n.city, n.date, n.modality, n.distances, n.organizer, n.taxId,
      wait ? race.website : n.website, wait ? n.website : null, race.web_verified && (wait || !newWeb), status,
      review ? 'Ha cambiado el CIF o NIF del organizador.' : race.review_note, review ? null : race.verified_at]);
    await c.query('UPDATE users SET name = $1 WHERE id = $2', [contact, req.user.id]);
    return { review, websitePending: wait };
  });
  res.json({ ok: true, ...out });
}));

// Descarta la web nueva y se queda con la que ya estaba comprobada.
app.delete('/api/race/website-pending', auth.requireRole('race'), h(async (req, res) => {
  await db.q('UPDATE races SET website_pending = NULL WHERE user_id = $1', [req.user.id]);
  res.json({ ok: true });
}));

// Solo imágenes de mapa de bits, reconocidas por su contenido (un SVG podría llevar código).
function imageType(b) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

app.put('/api/race/logo', auth.requireRole('race'), auth.rateLimit({ windowMs: 15 * 60e3, max: 20 }), h(async (req, res) => {
  const data = Buffer.from(String(req.body.data || ''), 'base64');
  const type = imageType(data);
  need(type, 'El logo tiene que ser una imagen JPG, PNG o WebP.');
  need(data.length <= 250e3, 'El logo pesa demasiado. Prueba con una imagen más pequeña.');
  const race = await myRace(req.user);
  await db.q(`INSERT INTO race_logos (race_id, type, data) VALUES ($1,$2,$3)
              ON CONFLICT (race_id) DO UPDATE SET type = $2, data = $3, updated_at = now()`, [race.id, type, data]);
  res.json({ ok: true });
}));

app.delete('/api/race/logo', auth.requireRole('race'), h(async (req, res) => {
  const race = await myRace(req.user);
  await db.q('DELETE FROM race_logos WHERE race_id = $1', [race.id]);
  res.json({ ok: true });
}));

// El logo de una carrera sin verificar solo lo ven ella misma y los administradores.
app.get('/api/races/:id/logo', auth.requireRole(), h(async (req, res) => {
  const l = await db.one('SELECT l.type, l.data, r.status, r.user_id FROM race_logos l JOIN races r ON r.id = l.race_id WHERE r.id = $1', [int(req.params.id, 0, 2e9)]);
  if (!l || (l.status !== 'verificada' && l.user_id !== req.user.id && !auth.isAdmin(req.user))) throw new Bad('Logo no encontrado.', 404);
  res.set({ 'Content-Type': l.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.send(l.data);
}));

function offerFromBody(b, race) {
  const o = {
    target_s: R.parseTime(b.target), margin_s: int(b.margin, 0, 600), spots: int(b.spots, 1, 20),
    nights: int(b.nights, 0, 5), eur: int(b.eur, 0, 5000), extras: str(b.extras, 200) || null, notes: str(b.notes, 1000) || null,
  };
  need(o.target_s, 'Escribe el tiempo objetivo, por ejemplo 40:00 o 1:30:00.');
  if (race.modality === 'trail') {
    o.distance = 'trail';
    o.km = Number(b.km); o.dplus = int(b.dplus, 0, 20000);
    need(o.km >= 3 && o.km <= 200, 'La distancia del trail debe estar entre 3 y 200 km.');
  } else {
    o.distance = str(b.distance, 10);
    need(race.distances.includes(o.distance), 'Elige una de las distancias de tu carrera.');
    o.km = R.DISTANCES[o.distance].km; o.dplus = 0;
  }
  need(o.margin_s < o.target_s, 'El margen no puede ser mayor que el tiempo objetivo.');
  return o;
}

app.post('/api/race/offers', auth.requireRole('race'), h(async (req, res) => {
  const race = await myRace(req.user);
  if (race.status !== 'verificada') throw new Bad('Tu carrera tiene que estar verificada para publicar ofertas.', 403);
  await needSubscription(req.user, 'publicar ofertas');
  const o = offerFromBody(req.body, race);
  // La fecha es de la carrera: si la corrigen al publicar, cambia en todas sus ofertas.
  const date = req.body.date === undefined ? null : str(req.body.date, 10);
  if (date !== null) {
    need(validDate(date), 'La fecha no es válida.');
    need(date >= new Date().toISOString().slice(0, 10), 'La fecha de la carrera ya ha pasado. Cámbiala para publicar la oferta.');
  }
  const id = await inTx(async (c) => {
    if (date) await c.query('UPDATE races SET race_date = $1 WHERE id = $2', [date, race.id]);
    const { rows } = await c.query(`INSERT INTO offers (race_id, distance, km, dplus, target_s, margin_s, spots, nights, eur, extras, notes)
                                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [race.id, o.distance, o.km, o.dplus, o.target_s, o.margin_s, o.spots, o.nights, o.eur, o.extras, o.notes]);
    return rows[0].id;
  });
  res.status(201).json({ id });
}));

app.get('/api/race/offers', auth.requireRole('race'), h(async (req, res) => {
  const race = await myRace(req.user);
  const offers = await db.all('SELECT *, km::float, (SELECT count(*)::int FROM applications a WHERE a.offer_id = o.id AND a.status IN (\'elegida\', \'aceptada\')) AS filled FROM offers o WHERE race_id = $1 AND active ORDER BY created_at DESC', [race.id]);
  // Para la carrera solo mostramos si el corredor cumple (comprobado por PacerPro), nunca sus tiempos ni actividades de Strava.
  const apps = await db.all(`SELECT a.id, a.offer_id, a.message, a.status, a.checked_at, a.created_at, u.name, r.city, r.club
                             FROM applications a JOIN users u ON u.id = a.user_id JOIN runners r ON r.user_id = a.user_id
                             JOIN offers o ON o.id = a.offer_id WHERE o.race_id = $1 ORDER BY a.created_at`, [race.id]);
  res.json({ offers: offers.map((o) => ({ ...o, applicants: apps.filter((a) => a.offer_id === o.id) })) });
}));

app.delete('/api/race/offers/:id', auth.requireRole('race'), h(async (req, res) => {
  const race = await myRace(req.user);
  await db.q('UPDATE offers SET active = FALSE WHERE id = $1 AND race_id = $2', [int(req.params.id, 0, 2e9), race.id]);
  res.json({ ok: true });
}));

async function raceApplication(req) {
  const race = await myRace(req.user);
  const a = await db.one(`SELECT a.*, o.spots FROM applications a JOIN offers o ON o.id = a.offer_id
                          WHERE a.id = $1 AND o.race_id = $2`, [int(req.params.id, 0, 2e9), race.id]);
  if (!a) throw new Bad('Solicitud no encontrada.', 404);
  return a;
}

// Una plaza está ocupada desde que la carrera elige hasta que el corredor la rechaza.
const TAKEN = "('elegida', 'aceptada')";
// Bloquea la oferta para que dos cambios a la vez no ocupen más plazas de las que hay, y relee la solicitud.
async function lockApplication(c, a) {
  await c.query('SELECT 1 FROM offers WHERE id = $1 FOR UPDATE', [a.offer_id]);
  const { rows } = await c.query('SELECT status FROM applications WHERE id = $1', [a.id]);
  if (!rows[0]) throw new Bad('Solicitud no encontrada.', 404);
  return rows[0].status;
}
// Al quedar una plaza libre, vuelven a entrar quienes no fueron seleccionados.
const reopen = (c, offerId) => c.query("UPDATE applications SET status = 'pendiente' WHERE offer_id = $1 AND status = 'no seleccionada'", [offerId]);

app.post('/api/race/applications/:id/pick', auth.requireRole('race'), h(async (req, res) => {
  const a = await raceApplication(req);
  const discarded = await inTx(async (c) => {
    need(await lockApplication(c, a) === 'pendiente', 'Esta solicitud ya no está pendiente. Recarga la página.');
    const { rows: [{ filled }] } = await c.query(`SELECT count(*)::int AS filled FROM applications WHERE offer_id = $1 AND status IN ${TAKEN}`, [a.offer_id]);
    need(filled < a.spots, 'Ya has cubierto todas las plazas.');
    await c.query("UPDATE applications SET status = 'elegida' WHERE id = $1", [a.id]);
    if (filled + 1 < a.spots) return [];
    return (await c.query("UPDATE applications SET status = 'no seleccionada' WHERE offer_id = $1 AND status = 'pendiente' RETURNING id", [a.offer_id])).rows;
  });
  notify('elegida', [a.id]);
  if (discarded.length) notify('no seleccionada', discarded.map((x) => x.id));
  res.json({ ok: true });
}));

app.post('/api/race/applications/:id/unpick', auth.requireRole('race'), h(async (req, res) => {
  const a = await raceApplication(req);
  await inTx(async (c) => {
    need(['elegida', 'aceptada'].includes(await lockApplication(c, a)), 'Esta persona ya no tiene la plaza. Recarga la página.');
    await c.query("UPDATE applications SET status = 'pendiente' WHERE id = $1", [a.id]);
    await reopen(c, a.offer_id);
  });
  notify('deshecha', [a.id]);
  res.json({ ok: true });
}));

// ---------------- Corredores y Strava ----------------

const myRunner = (u) => db.one('SELECT * FROM runners WHERE user_id = $1', [u.id]);
const myResults = (u) => db.all('SELECT name, sport_type, start_date, distance_m::float, elapsed_s, elevation_m::float FROM results WHERE user_id = $1', [u.id]);

app.get('/api/strava/connect', auth.requireRole('runner'), (req, res) => {
  if (!strava.configured()) return res.redirect('/#perfil');
  const state = auth.randomToken(16);
  res.cookie('pp_oauth', state, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 10 * 60e3, path: '/api/strava' });
  res.redirect(strava.authorizeUrl(state));
});

app.get('/api/strava/callback', auth.requireRole('runner'), h(async (req, res) => {
  const back = (msg) => res.redirect('/#perfil?strava=' + encodeURIComponent(msg));
  const state = auth.parseCookies(req.headers.cookie).pp_oauth;
  res.clearCookie('pp_oauth', { path: '/api/strava' });
  if (req.query.error) return back('cancelado');
  if (!state || state !== req.query.state) return back('error');
  const scope = String(req.query.scope || '');
  if (!scope.includes('activity:read')) return back('sin-permiso');
  const t = await strava.exchangeCode(String(req.query.code || ''));
  const runner = await myRunner(req.user);
  if (Number(t.athlete?.id) !== Number(runner.strava_claimed_id)) return back('otra-cuenta');
  const taken = await db.one('SELECT 1 FROM runners WHERE strava_athlete_id = $1 AND user_id <> $2', [t.athlete.id, req.user.id]);
  if (taken) return back('ya-vinculada');
  await db.q(`UPDATE runners SET strava_athlete_id=$1, access_token=$2, refresh_token=$3, token_expires_at=to_timestamp($4), demo=FALSE
              WHERE user_id=$5`, [t.athlete.id, t.access_token, t.refresh_token, t.expires_at, req.user.id]);
  try { await strava.syncResults(await myRunner(req.user)); } catch (e) { console.error(e); return back('sync-error'); }
  back('ok');
}));

// Solo sin credenciales de Strava: simula la conexión para poder probar la app.
app.post('/api/strava/demo', auth.requireRole('runner'), h(async (req, res) => {
  if (strava.configured()) throw new Bad('Strava ya está configurado: conecta tu cuenta real.');
  const runner = await myRunner(req.user);
  const taken = await db.one('SELECT 1 FROM runners WHERE strava_athlete_id = $1 AND user_id <> $2', [runner.strava_claimed_id, req.user.id]);
  if (taken) throw new Bad('Esa cuenta de Strava ya está vinculada a otro usuario de PacerPro.', 409);
  await db.q('UPDATE runners SET strava_athlete_id = strava_claimed_id, demo = TRUE WHERE user_id = $1', [req.user.id]);
  await strava.saveResults(runner.user_id, strava.demoResults(int(req.body.level, 0, 90)));
  res.json({ ok: true });
}));

app.post('/api/strava/sync', auth.requireRole('runner'), auth.rateLimit({ windowMs: 15 * 60e3, max: 5 }), h(async (req, res) => {
  const runner = await myRunner(req.user);
  if (!runner.strava_athlete_id || runner.demo) throw new Bad('Conecta tu Strava primero.');
  const n = await strava.syncResults(runner);
  res.json({ ok: true, races: n });
}));

app.post('/api/strava/disconnect', auth.requireRole('runner'), h(async (req, res) => {
  const runner = await myRunner(req.user);
  await strava.deauthorize(runner);
  await db.q('UPDATE runners SET strava_athlete_id=NULL, access_token=NULL, refresh_token=NULL, token_expires_at=NULL, demo=FALSE, last_sync=NULL WHERE user_id=$1', [req.user.id]);
  await db.q('DELETE FROM results WHERE user_id = $1', [req.user.id]);
  res.json({ ok: true });
}));

// Ofertas visibles: carrera verificada, con suscripción activa o aún dentro de sus días gratis.
const publicOffers = () => `SELECT o.*, o.km::float, r.name AS race_name, r.city, r.race_date, r.modality, ${LOGO_V},
  (SELECT count(*)::int FROM applications a WHERE a.offer_id = o.id AND a.status IN ${TAKEN}) AS filled,
  (SELECT count(*)::int FROM applications a WHERE a.offer_id = o.id) AS applied
  FROM offers o JOIN races r ON r.id = o.race_id
  JOIN users ru ON ru.id = r.user_id LEFT JOIN subscriptions s ON s.user_id = r.user_id
  WHERE o.active AND r.status = 'verificada' AND r.race_date >= current_date
    AND (ru.created_at + interval '${billing.trialDays('race')} days' > now()
      OR (s.status IN ('active', 'trialing') AND (s.current_period_end IS NULL OR s.current_period_end > now())))`;

app.get('/api/offers', auth.requireRole('runner'), h(async (req, res) => {
  const runner = await myRunner(req.user);
  const results = await myResults(req.user);
  const offers = await db.all(publicOffers() + ' ORDER BY r.race_date', []);
  const mine = await db.all('SELECT * FROM applications WHERE user_id = $1', [req.user.id]);
  res.json({
    offers: offers.map((o) => {
      const e = runner.strava_athlete_id ? R.eligibility(results, o) : { ok: false, why: 'Conecta tu Strava para poder solicitar.' };
      const app = mine.find((a) => a.offer_id === o.id);
      return { ...o, race_date: o.race_date.toISOString().slice(0, 10), logoUrl: logoUrl(o.race_id, o.logo_v), eligible: e.ok, why: e.why, application: app ? { id: app.id, status: app.status } : null };
    }),
  });
}));

app.post('/api/offers/:id/apply', auth.requireRole('runner'), h(async (req, res) => {
  const runner = await myRunner(req.user);
  const o = await db.one(publicOffers() + ' AND o.id = $1', [int(req.params.id, 0, 2e9)]);
  if (!o) throw new Bad('La oferta ya no está disponible.', 404);
  need(runner.strava_athlete_id, 'Conecta tu Strava para poder solicitar.');
  await needSubscription(req.user, 'solicitar puestos');
  need(o.filled < o.spots, 'Las plazas ya están cubiertas.');
  const e = R.eligibility(await myResults(req.user), o);
  need(e.ok, e.why);
  await db.q('INSERT INTO applications (offer_id, user_id, message) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
    [o.id, req.user.id, str(req.body.message, 500) || null]);
  res.status(201).json({ ok: true });
}));

app.get('/api/applications', auth.requireRole('runner'), h(async (req, res) => {
  const rows = await db.all(`SELECT a.id, a.status, a.created_at, o.distance, o.km::float, o.dplus, o.target_s, r.id AS race_id, r.name AS race_name, r.city, r.race_date, r.modality, ${LOGO_V},
                                (o.active AND r.race_date >= current_date) AS open
                                FROM applications a JOIN offers o ON o.id = a.offer_id JOIN races r ON r.id = o.race_id
                                WHERE a.user_id = $1 ORDER BY a.created_at DESC`, [req.user.id]);
  res.json({ applications: rows.map((a) => ({ ...a, logoUrl: logoUrl(a.race_id, a.logo_v) })) });
}));

// El corredor elegido acepta o rechaza la plaza; si ya la había aceptado, todavía puede avisar de que no irá.
app.post('/api/applications/:id/respond', auth.requireRole('runner'), h(async (req, res) => {
  need(typeof req.body.accept === 'boolean', 'Indica si aceptas o rechazas la plaza.');
  const accept = req.body.accept;
  const a = await db.one(`SELECT a.id, a.offer_id, (o.active AND r.race_date >= current_date) AS open FROM applications a
                          JOIN offers o ON o.id = a.offer_id JOIN races r ON r.id = o.race_id
                          WHERE a.id = $1 AND a.user_id = $2`, [int(req.params.id, 0, 2e9), req.user.id]);
  if (!a) throw new Bad('Solicitud no encontrada.', 404);
  need(a.open, 'La carrera ha retirado la oferta o ya ha pasado.');
  const before = await inTx(async (c) => {
    const status = await lockApplication(c, a);
    need(status === 'elegida' || (status === 'aceptada' && !accept), 'Ya no puedes responder a esta plaza. Recarga la página.');
    await c.query('UPDATE applications SET status = $1 WHERE id = $2', [accept ? 'aceptada' : 'rechazada', a.id]);
    if (!accept) await reopen(c, a.offer_id);
    return status;
  });
  notify(accept ? 'aceptada' : before === 'aceptada' ? 'baja' : 'rechazada', [a.id]);
  res.json({ ok: true });
}));

app.delete('/api/applications/:id', auth.requireRole('runner'), h(async (req, res) => {
  await db.q("DELETE FROM applications WHERE id = $1 AND user_id = $2 AND status = 'pendiente'", [int(req.params.id, 0, 2e9), req.user.id]);
  res.json({ ok: true });
}));

// ---------------- Suscripción ----------------

async function needSubscription(user, what) {
  if (!(await billing.hasActive(user))) throw new Bad(`Necesitas una suscripción activa para ${what}. Actívala en "Suscripción".`, 402);
}

const subscriber = auth.requireRole('race', 'runner');

app.post('/api/billing/checkout', subscriber, auth.rateLimit({ windowMs: 15 * 60e3, max: 10 }), h(async (req, res) => {
  if (billing.isActive(await billing.getSub(req.user.id))) throw new Bad('Ya tienes una suscripción activa.');
  if (!billing.configured()) { await billing.demoSubscribe(req.user.id); return res.json({ ok: true, demo: true }); }
  res.json({ url: await billing.checkoutUrl(req.user) });
}));

app.get('/api/billing/return', subscriber, h(async (req, res) => {
  let ok = false;
  try { ok = billing.configured() && await billing.confirmCheckout(String(req.query.session_id || ''), req.user); } catch (e) { console.error(e); }
  res.redirect('/#suscripcion?pago=' + (ok ? 'ok' : 'pendiente'));
}));

app.post('/api/billing/portal', subscriber, h(async (req, res) => {
  if (!billing.configured()) { await billing.demoCancel(req.user.id); return res.json({ ok: true, demo: true }); }
  const url = await billing.portalUrl(req.user);
  if (!url) throw new Bad('Todavía no tienes una suscripción de pago.');
  res.json({ url });
}));

// ---------------- Administración ----------------

app.get('/api/admin/races', auth.requireRole('admin'), h(async (req, res) => {
  const rows = await db.all(`SELECT r.*, ${LOGO_V}, u.email, u.email_verified, u.name AS contact FROM races r JOIN users u ON u.id = r.user_id
                             ORDER BY (r.status = 'pendiente') DESC, r.created_at DESC LIMIT 200`, []);
  res.json({ races: rows.map((r) => ({ ...raceView(r), contact: r.contact, email: r.email, emailVerified: r.email_verified, emailMatchesWebsite: R.emailMatchesWebsite(r.email, r.website) })) });
}));

app.post('/api/admin/races/:id', auth.requireRole('admin'), h(async (req, res) => {
  const status = str(req.body.status, 20);
  need(['verificada', 'rechazada', 'pendiente'].includes(status), 'Estado no válido.');
  await db.q('UPDATE races SET status = $1, review_note = $2, verified_at = CASE WHEN $1 = \'verificada\' THEN now() ELSE NULL END WHERE id = $3',
    [status, str(req.body.note, 500) || null, int(req.params.id, 0, 2e9)]);
  res.json({ ok: true });
}));

// ---------------- Web ----------------

app.use('/api', (_req, res) => res.status(404).json({ error: 'No encontrado.' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '5m' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((err, _req, res, _next) => {
  if (err instanceof Bad) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Datos mal formados.' });
  console.error(err);
  res.status(500).json({ error: 'Algo ha fallado en el servidor. Inténtalo de nuevo.' });
});

module.exports = app;
