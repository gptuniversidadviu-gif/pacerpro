// Prueba de extremo a extremo contra una base de datos real.
// TEST_DATABASE_URL=postgresql://... npm test
const test = require('node:test');
const assert = require('node:assert');

const url = process.env.TEST_DATABASE_URL;
test('flujo completo carrera + corredor', { skip: !url && 'Define TEST_DATABASE_URL para probar la API' }, async (t) => {
  process.env.DATABASE_URL = url;
  delete process.env.STRAVA_CLIENT_ID;
  const db = require('../server/db');
  const auth = require('../server/auth');
  await db.q('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.migrate();
  const app = require('../server/app');
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  t.after(async () => { server.close(); await db.pool.end(); });

  const client = () => {
    let cookie = '';
    return async (path, body, method) => {
      const res = await fetch(base + path, {
        method: method || (body ? 'POST' : 'GET'),
        headers: { 'Content-Type': 'application/json', cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie'); if (set && set.includes('pp_session=')) cookie = set.split(';')[0];
      return { status: res.status, body: await res.json() };
    };
  };

  const race = client(), runner = client(), other = client();
  const raceBody = (over = {}) => ({
    name: 'Ana Organiza', username: 'ribera10k', email: 'info@10kribera.es', password: 'contraseña-segura',
    race: { name: '10K Ribera', city: 'Zaragoza', date: '2027-03-01', modality: 'ruta', distances: ['10K', 'P1500'], organizer: 'CA Ribera', taxId: 'A28017895', website: 'www.10kribera.es', ...over },
  });

  let r = await race('/register/race', raceBody({ taxId: 'A28017894' }));
  assert.equal(r.status, 400); assert.match(r.body.error, /CIF/);
  r = await race('/register/race', raceBody());
  assert.equal(r.status, 201);
  r = await race('/me');
  assert.equal(r.body.race.status, 'pendiente');
  assert.deepEqual(r.body.race.distances, ['10K']); // las de pista no valen en una carrera de ruta
  assert.ok(r.body.race.emailMatchesWebsite);

  r = await race('/race/offers', { distance: '10K', target: '40:00', spots: 1 });
  assert.equal(r.status, 403);

  // Código de correo: lo fijamos a mano (el real va por email).
  await db.q('UPDATE users SET email_code_hash = $1, email_code_expires = now() + interval \'5 min\' WHERE username = $2', [auth.sha('123456'), 'ribera10k']);
  assert.equal((await race('/email/verify', { code: '000000' })).status, 400);
  assert.equal((await race('/email/verify', { code: '123456' })).status, 200);
  // Web: simulamos que ya está comprobada y relanzamos la verificación automática al confirmar el correo otra vez.
  await db.q("UPDATE races SET web_verified = TRUE, status = 'verificada'");

  r = await race('/race/offers', { distance: '10K', target: '40:00', spots: 1, eur: 80 });
  assert.equal(r.status, 201);

  r = await runner('/register/runner', { name: 'Lucía', username: 'lucia', email: 'lucia@example.com', password: 'otra-contraseña', city: 'Zaragoza', stravaUrl: 'https://www.strava.com/athletes/999' });
  assert.equal(r.status, 201);
  r = await other('/register/runner', { name: 'Copia', username: 'copia', email: 'copia@example.com', password: 'otra-contraseña', city: 'Zaragoza', stravaUrl: 'https://www.strava.com/athletes/999' });
  assert.equal(r.status, 201); // aún no conectado: se puede reclamar, pero solo uno podrá autorizarlo
  const slow = client();
  assert.equal((await slow('/register/runner', { name: 'Lento', username: 'lento', email: 'lento@example.com', password: 'otra-contraseña', city: 'Huesca', stravaUrl: 'strava.com/athletes/1000' })).status, 201);

  r = await runner('/offers');
  assert.equal(r.body.offers.length, 1);
  assert.equal(r.body.offers[0].eligible, false);
  assert.equal((await runner(`/offers/${r.body.offers[0].id}/apply`, {})).status, 400);

  await runner('/strava/demo', { level: 38 });
  r = await runner('/offers');
  assert.equal(r.body.offers[0].eligible, true, r.body.offers[0].why);
  const offerId = r.body.offers[0].id;
  assert.equal((await runner(`/offers/${offerId}/apply`, { message: 'Hola' })).status, 201);

  // Quien no da la marca no puede solicitar.
  assert.equal((await other('/strava/demo', { level: 48 })).status, 409); // misma cuenta de Strava que Lucía
  assert.equal((await slow('/strava/demo', { level: 48 })).status, 200);
  r = await slow(`/offers/${offerId}/apply`, {});
  assert.equal(r.status, 400); assert.match(r.body.error, /se pide/);

  // La carrera ve el candidato pero no sus tiempos.
  r = await race('/race/offers');
  const apl = r.body.offers[0].applicants[0];
  assert.equal(apl.name, 'Lucía');
  assert.ok(!JSON.stringify(r.body).includes('elapsed'));
  assert.equal((await race(`/race/applications/${apl.id}/pick`, {})).status, 200);
  r = await runner('/applications');
  assert.equal(r.body.applications[0].status, 'elegida');

  // Un corredor no puede tocar las rutas de carrera.
  assert.equal((await runner('/race/offers')).status, 403);
  // Login
  const again = client();
  assert.equal((await again('/login', { login: 'lucia', password: 'mal' })).status, 401);
  assert.equal((await again('/login', { login: 'LUCIA@example.com', password: 'otra-contraseña' })).status, 200);
  // Sin JSON se rechaza (CSRF)
  const raw = await fetch(base + '/logout', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(raw.status, 415);
});
