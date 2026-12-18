const test = require('node:test');
const assert = require('node:assert');
const R = require('../server/rules');

test('CIF, NIF y NIE', () => {
  for (const ok of ['A28017895', 'P2807900B', 'Q2818002D', '12345678Z', 'X1234567L', 'b-28017895'.replace('b', 'A')]) assert.ok(R.validTaxId(ok), ok);
  for (const bad of ['A28017894', '12345678A', 'G12345678', 'HOLA', '', 'P28079002']) assert.ok(!R.validTaxId(bad), bad);
});

test('enlace de Strava', () => {
  assert.equal(R.parseStravaUrl('https://www.strava.com/athletes/12345678'), 12345678);
  assert.equal(R.parseStravaUrl('strava.com/athletes/42/?utm=x'), 42);
  assert.equal(R.parseStravaUrl('https://strava.app.link/abc'), null);
  assert.equal(R.parseStravaUrl('https://evil.com/strava.com/athletes/1'), null);
});

test('correo del mismo dominio que la web', () => {
  assert.ok(R.emailMatchesWebsite('info@10kribera.es', 'https://www.10kribera.es/'));
  assert.ok(!R.emailMatchesWebsite('pepe@gmail.com', 'https://www.10kribera.es/'));
});

const day = 864e5, now = new Date('2026-12-18T12:00:00Z');
const at = (d) => new Date(now - d * day).toISOString();
const results = [
  { name: '10K A', sport_type: 'Run', start_date: at(30), distance_m: 10080, elapsed_s: 38 * 60, elevation_m: 20 },
  { name: '10K viejo', sport_type: 'Run', start_date: at(400), distance_m: 10000, elapsed_s: 35 * 60, elevation_m: 20 },
  { name: 'Trail', sport_type: 'TrailRun', start_date: at(60), distance_m: 21000, elapsed_s: 3 * 3600, elevation_m: 1000 },
];

test('ruta: cumple con la mejor marca del último año', () => {
  assert.ok(R.eligibility(results, { distance: '10K', km: 10, target_s: 40 * 60, margin_s: 0 }, now).ok);
  const e = R.eligibility(results, { distance: '10K', km: 10, target_s: 37 * 60, margin_s: 0 }, now);
  assert.ok(!e.ok); assert.match(e.why, /38:00/); // la de 35:00 tiene más de un año
  assert.ok(!R.eligibility(results, { distance: '10K', km: 10, target_s: 38 * 60 + 30, margin_s: 60 }, now).ok);
  assert.ok(!R.eligibility(results, { distance: 'HM', km: 21.0975, target_s: 2 * 3600, margin_s: 0 }, now).ok);
});

test('trail: ritmo por km esfuerzo', () => {
  // 3 h en 21 km + 1000 m D+ = 31 km esfuerzo -> 5:48/km esfuerzo
  assert.ok(R.eligibility(results, { distance: 'trail', km: 25, dplus: 1500, target_s: 4 * 3600, margin_s: 0 }, now).ok); // 40 km esf. -> 6:00
  assert.ok(!R.eligibility(results, { distance: 'trail', km: 25, dplus: 1500, target_s: 3.5 * 3600, margin_s: 0 }, now).ok);
  assert.ok(!R.eligibility(results, { distance: 'trail', km: 50, dplus: 2000, target_s: 8 * 3600, margin_s: 0 }, now).ok); // demasiado corto
});

test('solo cuentan actividades marcadas como carrera', () => {
  assert.ok(R.isRaceActivity({ sport_type: 'Run', workout_type: 1 }));
  assert.ok(!R.isRaceActivity({ sport_type: 'Run', workout_type: 0 }));
  assert.ok(!R.isRaceActivity({ sport_type: 'Ride', workout_type: 1 }));
});

test('etiqueta meta de verificación de la web', () => {
  const { hasMeta, privateIp } = require('../server/sitecheck');
  assert.ok(hasMeta('<head><meta name="pacerpro-verificacion" content="pp-abc"></head>', 'pp-abc'));
  assert.ok(!hasMeta('<head><meta name="description" content="pp-abc"></head>', 'pp-abc'));
  assert.ok(privateIp('127.0.0.1') && privateIp('192.168.1.4') && !privateIp('8.8.8.8'));
});
