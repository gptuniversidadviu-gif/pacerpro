// Carreras y ofertas de prueba. Se crean al arrancar el servidor si faltan; con DEMO_DATA=off se borran.
// Son inventadas y llevan "(prueba)" en el nombre para que nadie las confunda con carreras reales.
const db = require('./db');
const auth = require('./auth');
const R = require('./rules');

// El dominio .invalid no puede existir, así que ninguna cuenta real coincide con estos correos.
const email = (key) => `${key}@demo.pacerpro.invalid`;
const NOTE = 'Oferta de prueba: la carrera no es real.';

// weeks: semanas que faltan para la carrera (cae en domingo).
const RACES = [
  {
    key: 'faro', name: 'Diez del Faro (prueba)', city: 'Santander', weeks: 6, modality: 'ruta', distances: ['5K', '10K'],
    offers: [
      { distance: '10K', target: '35:00', spots: 1, nights: 1, eur: 120, extras: 'Dorsal y camiseta' },
      { distance: '10K', target: '40:00', spots: 2, nights: 1, eur: 80, extras: 'Dorsal y camiseta' },
      { distance: '5K', target: '25:00', spots: 2, eur: 30, extras: 'Dorsal' },
    ],
  },
  {
    key: 'azahar', name: 'Media del Azahar (prueba)', city: 'Valencia', weeks: 10, modality: 'ruta', distances: ['10K', 'HM'],
    offers: [
      { distance: 'HM', target: '1:25:00', margin: 60, spots: 1, nights: 2, eur: 150, extras: 'Dorsal, cena de la pasta y camiseta' },
      { distance: 'HM', target: '1:45:00', spots: 3, nights: 1, eur: 80, extras: 'Dorsal y camiseta' },
      { distance: '10K', target: '50:00', spots: 2, eur: 40 },
    ],
  },
  {
    key: 'olivos', name: 'Maratón de los Olivos (prueba)', city: 'Jaén', weeks: 16, modality: 'ruta', distances: ['HM', 'M'],
    offers: [
      { distance: 'M', target: '3:00:00', margin: 120, spots: 2, nights: 2, eur: 250, extras: 'Dorsal, comida y ropa técnica' },
      { distance: 'M', target: '3:30:00', spots: 2, nights: 2, eur: 180, extras: 'Dorsal y comida' },
    ],
  },
  {
    key: 'milla', name: 'Noche de la Pista Azul (prueba)', city: 'Madrid', weeks: 20, modality: 'pista', distances: ['P1500', 'P5000'],
    offers: [
      { distance: 'P1500', target: '4:00', spots: 1, eur: 100 },
      { distance: 'P5000', target: '15:30', spots: 1, nights: 1, eur: 140, extras: 'Cena' },
    ],
  },
  {
    key: 'hayedo', name: 'Trail del Hayedo (prueba)', city: 'Burguete', weeks: 24, modality: 'trail', distances: [],
    offers: [
      { distance: 'trail', km: 21, dplus: 1000, target: '2:30:00', spots: 2, nights: 1, eur: 90, extras: 'Dorsal y comida' },
      { distance: 'trail', km: 42, dplus: 2400, target: '6:00:00', spots: 1, nights: 2, eur: 160, extras: 'Dorsal, comida y frontal' },
    ],
  },
];

function sundayIn(weeks, now = new Date()) {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() + weeks * 7 + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

async function createRace(client, r) {
  // Contraseña aleatoria que no se guarda en ningún sitio: nadie puede entrar en estas cuentas.
  const { rows: [user] } = await client.query(
    `INSERT INTO users (role, name, username, email, password_hash, email_verified)
     VALUES ('race', 'Organización de prueba', $1, $2, $3, TRUE) ON CONFLICT DO NOTHING RETURNING id`,
    [`demo_${r.key}`, email(r.key), await auth.hashPassword(auth.randomToken())]);
  if (!user) return; // ya existe: no se repite ni se recuperan las ofertas retiradas
  const { rows: [race] } = await client.query(
    `INSERT INTO races (user_id, name, city, race_date, modality, distances, organizer, tax_id, website, web_token, web_verified, status, review_note, verified_at)
     VALUES ($1,$2,$3,$4,$5,$6,'Organización de prueba','PRUEBA',$7,$8,TRUE,'verificada','Carrera de prueba.',now()) RETURNING id`,
    [user.id, r.name, r.city, sundayIn(r.weeks), r.modality, r.distances, `https://${r.key}.demo.pacerpro.invalid/`, 'pp-' + auth.randomToken(12)]);
  for (const o of r.offers) {
    await client.query(
      `INSERT INTO offers (race_id, distance, km, dplus, target_s, margin_s, spots, nights, eur, extras, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [race.id, o.distance, o.km || R.DISTANCES[o.distance].km, o.dplus || 0, R.parseTime(o.target), o.margin || 0,
        o.spots, o.nights || 0, o.eur || 0, o.extras || null, NOTE]);
  }
}

async function syncDemo() {
  const emails = RACES.map((r) => email(r.key));
  if (process.env.DEMO_DATA === 'off') {
    await db.q('DELETE FROM users WHERE email = ANY($1)', [emails]); // arrastra sus carreras, ofertas y solicitudes
    return;
  }
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    for (const r of RACES) await createRace(client, r);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

module.exports = { syncDemo, RACES };
