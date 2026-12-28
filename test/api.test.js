// Prueba de extremo a extremo contra una base de datos real.
// TEST_DATABASE_URL=postgresql://... npm test
const test = require('node:test');
const assert = require('node:assert');

const url = process.env.TEST_DATABASE_URL;
test('flujo completo carrera + corredor', { skip: !url && 'Define TEST_DATABASE_URL para probar la API' }, async (t) => {
  process.env.DATABASE_URL = url;
  delete process.env.STRAVA_CLIENT_ID;
  const db = require('../server/db');
  const site = require('../server/sitecheck');
  site.checkWebsite = async (w) => (w.includes('nueva') ? { ok: true } : { ok: false, error: 'No hemos encontrado el código en tu web.' });
  const mails = [];
  require('../server/mailer').sendMail = async (m) => { mails.push(m); return { sent: true }; };
  // Los avisos salen después de responder: espera al que toca y comprueba que no hay más.
  const mail = async (to, subject) => {
    for (let i = 0; i < 100 && !mails.length; i++) await new Promise((ok) => setTimeout(ok, 10));
    const m = mails.shift();
    assert.equal(m?.to, to); assert.match(m.subject, subject);
    return m;
  };
  const auth = require('../server/auth');
  await db.q('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.migrate();
  delete process.env.RACE_TRIAL_DAYS; delete process.env.RUNNER_TRIAL_DAYS;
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

  // Carrera recién creada: año gratis por defecto.
  r = await race('/me');
  assert.equal(r.body.subscription.active, true);
  assert.equal(r.body.subscription.paid, false);
  assert.equal(r.body.subscription.trialDays, 365);
  assert.equal(r.body.subscription.priceCents, 1000);
  assert.ok(new Date(r.body.subscription.trialEndsAt) > new Date(Date.now() + 360 * 86400e3));

  // Sin periodo gratis ni suscripción no se puede publicar.
  process.env.RACE_TRIAL_DAYS = '0';
  r = await race('/race/offers', { distance: '10K', target: '40:00', spots: 1, eur: 80 });
  assert.equal(r.status, 402);
  r = await race('/me');
  assert.equal(r.body.subscription.active, false);
  r = await race('/billing/checkout', {});
  assert.equal(r.status, 200); assert.ok(r.body.demo);
  assert.equal((await race('/me')).body.subscription.active, true);
  assert.equal((await race('/billing/checkout', {})).status, 400);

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
  assert.equal((await runner(`/offers/${offerId}/apply`, { message: 'Hola' })).status, 402); // sin suscripción
  assert.equal((await runner('/billing/checkout', {})).status, 200);
  assert.equal((await runner(`/offers/${offerId}/apply`, { message: 'Hola' })).status, 201);

  // Quien no da la marca no puede solicitar.
  assert.equal((await other('/strava/demo', { level: 48 })).status, 409); // misma cuenta de Strava que Lucía
  assert.equal((await slow('/strava/demo', { level: 48 })).status, 200);
  await slow('/billing/checkout', {});
  r = await slow(`/offers/${offerId}/apply`, {});
  assert.equal(r.status, 400); assert.match(r.body.error, /se pide/);

  // La carrera ve el candidato pero no sus tiempos.
  r = await race('/race/offers');
  const apl = r.body.offers[0].applicants[0];
  assert.equal(apl.name, 'Lucía');
  assert.ok(!JSON.stringify(r.body).includes('elapsed'));
  // Otra persona que también cumple, para comprobar qué pasa con quien no es elegida.
  assert.equal((await slow('/strava/demo', { level: 38 })).status, 200);
  assert.equal((await slow(`/offers/${offerId}/apply`, {})).status, 201);
  const act = (what) => race(`/race/applications/${apl.id}/${what}`, {});
  const respond = (accept, who = runner) => who(`/applications/${apl.id}/respond`, { accept });
  const status = async (who = runner) => (await who('/applications')).body.applications[0].status;
  mails.length = 0;
  assert.equal((await respond(true)).status, 400); // aún no la han elegido
  assert.equal((await act('pick')).status, 200);
  assert.equal((await act('pick')).status, 400);
  assert.equal(await status(), 'elegida'); assert.equal(await status(slow), 'no seleccionada');
  for (let i = 0; i < 100 && mails.length < 2; i++) await new Promise((ok) => setTimeout(ok, 10));
  const got = mails.splice(0).map((m) => `${m.to}: ${m.subject}`).sort();
  assert.deepEqual(got, ['lento@example.com: 10K Ribera ha cubierto sus plazas', 'lucia@example.com: 10K Ribera te ha elegido']);
  // El corredor responde y la carrera recibe el correo.
  assert.equal((await respond(true, slow)).status, 404);
  assert.equal((await respond('no')).status, 400);
  assert.equal((await respond(true)).status, 200);
  assert.match((await mail('info@10kribera.es', /Lucía acepta la plaza/)).text, /liebre de 40:00 en 10 km/);
  assert.equal((await respond(true)).status, 400);
  assert.equal((await race('/race/offers')).body.offers[0].filled, 1);
  assert.equal((await act('unpick')).status, 200);
  await mail('lucia@example.com', /ha cambiado su elección/);
  assert.equal(await status(slow), 'pendiente');
  await act('pick'); await new Promise((ok) => setTimeout(ok, 100)); mails.length = 0;
  await respond(true); await mail('info@10kribera.es', /acepta/);
  assert.equal((await respond(false)).status, 200);
  await mail('info@10kribera.es', /Lucía ya no puede ir/);
  assert.equal(await status(), 'rechazada'); assert.equal(await status(slow), 'pendiente');
  assert.equal((await race('/race/offers')).body.offers[0].filled, 0);
  assert.equal((await act('pick')).status, 400); assert.equal((await act('unpick')).status, 400);
  await db.q("UPDATE applications SET status = 'elegida' WHERE id = $1", [apl.id]);
  assert.equal((await respond(false)).status, 200);
  await mail('info@10kribera.es', /Lucía rechaza la plaza/);
  assert.equal(mails.length, 0);

  // Logo de la carrera: solo imágenes reales, y los corredores lo reciben con la oferta.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await race('/race/logo', { data: Buffer.from('<svg onload="x">').toString('base64') }, 'PUT')).status, 400);
  assert.equal((await runner('/race/logo', { data: png }, 'PUT')).status, 403);
  assert.equal((await race('/race/logo', { data: png }, 'PUT')).status, 200);
  const logoPath = (await runner('/offers')).body.offers[0].logoUrl;
  assert.match(logoPath, /^\/api\/races\/\d+\/logo\?v=\d+$/);
  assert.equal((await runner('/applications')).body.applications[0].logoUrl, logoPath);
  assert.equal((await fetch(base.replace('/api', '') + logoPath)).status, 401);
  const { rows: [stored] } = await db.q('SELECT type, data FROM race_logos');
  assert.equal(stored.type, 'image/png'); assert.equal(stored.data.toString('base64'), png);
  assert.equal((await race('/race/logo', {}, 'DELETE')).status, 200);
  assert.equal((await race('/me')).body.race.logoUrl, null);

  // Mi cuenta: los datos se editan sin perder la verificación.
  const edit = (over) => race('/race', { ...raceBody().race, contact: 'Ana Organiza', ...over }, 'PUT');
  const me = async () => (await race('/me')).body;
  assert.equal((await runner('/race', {}, 'PUT')).status, 403);
  assert.equal((await edit({ name: '10K Ribera Nueva', contact: 'Ana Pérez' })).status, 200);
  assert.equal((await me()).race.name, '10K Ribera Nueva'); assert.equal((await me()).user.name, 'Ana Pérez');
  assert.equal((await runner('/offers')).body.offers[0].race_name, '10K Ribera Nueva');
  assert.equal((await edit({ date: '2027-02-31' })).status, 400);
  r = await edit({ distances: ['5K'] }); // hay una oferta activa de 10K
  assert.equal(r.status, 400); assert.match(r.body.error, /10 km|10K/i);
  // Una web nueva no vale hasta que se comprueba, y mientras tanto sigue la anterior.
  assert.equal((await edit({ website: 'www.otra.es' })).body.websitePending, true);
  let m = await me();
  assert.equal(m.race.status, 'verificada'); assert.match(m.race.website, /10kribera/); assert.match(m.race.websitePending, /otra/);
  assert.equal((await race('/race/check-website', {})).status, 422);
  assert.match((await me()).race.website, /10kribera/);
  await race('/race/website-pending', {}, 'DELETE');
  assert.equal((await me()).race.websitePending, null);
  // Otro CIF con correo y web del mismo dominio: sigue verificada.
  assert.equal((await edit({ taxId: 'B12345674' })).body.review, false);
  assert.equal((await me()).race.status, 'verificada');
  await edit({ website: 'www.nueva.es' });
  assert.equal((await race('/race/check-website', {})).status, 200);
  m = await me();
  assert.match(m.race.website, /nueva/); assert.equal(m.race.websitePending, null); assert.equal(m.race.status, 'verificada');
  // Ahora el correo no es del dominio de la web: otro CIF exige revisión.
  assert.equal((await edit({ website: 'www.nueva.es', taxId: 'B12345674' })).body.review, true);
  assert.equal((await me()).race.status, 'pendiente');
  assert.equal((await runner('/offers')).body.offers.length, 0);
  // Sin verificar, una web nueva se cambia al momento y hay que comprobarla.
  await edit({ website: 'www.tercera.es' });
  m = await me();
  assert.match(m.race.website, /tercera/); assert.equal(m.race.webVerified, false); assert.equal(m.race.websitePending, null);
  await db.q("UPDATE races SET web_verified = TRUE, status = 'verificada'");

  // La fecha se puede corregir al publicar y cambia en toda la carrera.
  assert.equal((await race('/race/offers', { distance: '10K', target: '45:00', date: '2020-01-01' })).status, 400);
  r = await race('/race/offers', { distance: '10K', target: '45:00', date: '2027-04-15' });
  assert.equal(r.status, 201);
  assert.equal((await me()).race.date, '2027-04-15');
  assert.deepEqual((await runner('/offers')).body.offers.map((o) => o.race_date), ['2027-04-15', '2027-04-15']);
  await race(`/race/offers/${r.body.id}`, {}, 'DELETE');

  // Si la carrera cancela la suscripción, sus ofertas dejan de verse.
  assert.equal((await race('/billing/portal', {})).status, 200);
  assert.equal((await runner('/offers')).body.offers.length, 0);
  process.env.RACE_TRIAL_DAYS = '365'; // dentro del periodo gratis vuelven a verse
  assert.equal((await runner('/offers')).body.offers.length, 1);
  process.env.RACE_TRIAL_DAYS = '0';
  await race('/billing/checkout', {});
  assert.equal((await runner('/offers')).body.offers.length, 1);

  // Webhook de Stripe: sin firma válida se rechaza.
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const hook = await fetch(base + '/billing/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 't=1,v1=00' }, body: '{}' });
  assert.equal(hook.status, 400);
  const sub = { id: 'sub_1', status: 'active', customer: 'cus_1', metadata: { user_id: String((await db.one("SELECT id FROM users WHERE username='lucia'")).id) }, items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } };
  const payload = JSON.stringify({ type: 'customer.subscription.updated', data: { object: sub } });
  const ts = Math.floor(Date.now() / 1000);
  const sig = require('crypto').createHmac('sha256', 'whsec_test').update(`${ts}.${payload}`).digest('hex');
  const ok = await fetch(base + '/billing/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${ts},v1=${sig}` }, body: payload });
  assert.equal(ok.status, 200);
  r = await runner('/me');
  assert.equal(r.body.subscription.active, true); assert.equal(r.body.subscription.demo, false); assert.ok(r.body.subscription.currentPeriodEnd);

  // Un corredor no puede tocar las rutas de carrera.
  assert.equal((await runner('/race/offers')).status, 403);
  // Login
  const again = client();
  assert.equal((await again('/login', { login: 'lucia', password: 'mal' })).status, 401);
  assert.equal((await again('/login', { login: 'LUCIA@example.com', password: 'otra-contraseña' })).status, 200);
  // Sin JSON se rechaza (CSRF)
  const raw = await fetch(base + '/logout', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(raw.status, 415);

  // Datos de prueba: se crean una sola vez, se ven como corredor y se borran sin tocar lo demás.
  const { syncDemo } = require('../server/demo');
  const count = async () => (await db.one("SELECT count(*)::int AS n FROM offers o JOIN races r ON r.id = o.race_id WHERE r.name LIKE '%(prueba)'")).n;
  const usersBefore = (await db.one('SELECT count(*)::int AS n FROM users')).n;
  process.env.RACE_TRIAL_DAYS = '365';
  await syncDemo(); await syncDemo();
  assert.equal(await count(), 12);
  r = await runner('/offers');
  assert.equal(r.body.offers.filter((o) => o.race_name.endsWith('(prueba)')).length, 12);
  process.env.DEMO_DATA = 'off';
  await syncDemo();
  delete process.env.DEMO_DATA;
  assert.equal(await count(), 0);
  assert.equal((await db.one('SELECT count(*)::int AS n FROM users')).n, usersBefore);
});
