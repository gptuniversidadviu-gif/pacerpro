// Avisos por correo sobre las plazas de liebre. Si un correo falla se anota en el log y la web sigue igual.
const db = require('./db');
const mailer = require('./mailer');
const R = require('./rules');

const link = (hash) => `${(process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/+$/, '')}/#${hash}`;
const seat = (a) => `liebre de ${R.fmtTime(a.target_s)} en ${a.distance === 'trail' ? `${Number(a.km)} km de trail` : R.DISTANCES[a.distance].name}`;
const day = (d) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// to: a quién va. hash: la pantalla que abre el enlace.
const MAILS = {
  aceptada: { to: 'race', hash: 'ofertas', subject: (a) => `${a.runner} acepta la plaza en ${a.race}`,
    body: (a) => `${a.runner} ha aceptado la plaza de ${seat(a)} en ${a.race} (${day(a.race_date)}).` },
  rechazada: { to: 'race', hash: 'ofertas', subject: (a) => `${a.runner} rechaza la plaza en ${a.race}`,
    body: (a) => `${a.runner} ha rechazado la plaza de ${seat(a)} en ${a.race} (${day(a.race_date)}).\n\nLa plaza vuelve a estar libre y puedes elegir a otra persona.` },
  baja: { to: 'race', hash: 'ofertas', subject: (a) => `${a.runner} ya no puede ir a ${a.race}`,
    body: (a) => `${a.runner} había aceptado la plaza de ${seat(a)} en ${a.race} (${day(a.race_date)}), pero ha avisado de que no podrá ir.\n\nLa plaza vuelve a estar libre y puedes elegir a otra persona.` },
  elegida: { to: 'runner', hash: 'solicitudes', subject: (a) => `${a.race} te ha elegido`,
    body: (a) => `${a.race} (${a.city}, ${day(a.race_date)}) te ha elegido como ${seat(a)}.\n\nEntra en PacerPro para aceptar o rechazar la plaza.` },
  'no seleccionada': { to: 'runner', hash: 'solicitudes', subject: (a) => `${a.race} ha cubierto sus plazas`,
    body: (a) => `${a.race} ha elegido a otras personas para la plaza de ${seat(a)}.\n\nSi alguna plaza queda libre, volverán a tener en cuenta tu solicitud.` },
  deshecha: { to: 'runner', hash: 'solicitudes', subject: (a) => `${a.race} ha cambiado su elección`,
    body: (a) => `${a.race} ha deshecho tu elección como ${seat(a)}, así que ya no tienes la plaza.\n\nTu solicitud sigue pendiente por si vuelven a elegirte.` },
};

// No hay que esperarla: nunca falla hacia fuera ni retrasa la respuesta de la web.
async function notify(kind, applicationIds) {
  try {
    const rows = await db.all(`SELECT a.id, o.distance, o.km, o.target_s, r.name AS race, r.city, r.race_date,
        u.name AS runner, u.email AS runner_email, ru.name AS contact, ru.email AS race_email
      FROM applications a JOIN offers o ON o.id = a.offer_id JOIN races r ON r.id = o.race_id
      JOIN users u ON u.id = a.user_id JOIN users ru ON ru.id = r.user_id WHERE a.id = ANY($1)`, [applicationIds]);
    const m = MAILS[kind];
    for (const a of rows) {
      const race = m.to === 'race';
      await mailer.sendMail({
        to: race ? a.race_email : a.runner_email, subject: m.subject(a),
        text: `Hola, ${race ? a.contact : a.runner}:\n\n${m.body(a)}\n\n${link(m.hash)}\n\nPacerPro`,
      }).catch((e) => console.error('[correo]', kind, a.id, e.message));
    }
  } catch (e) { console.error('[correo]', kind, e.message); }
}

module.exports = { notify };
