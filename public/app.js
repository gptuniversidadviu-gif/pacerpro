'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pl = (n, a, b) => `${n} ${n == 1 ? a : b}`;
const ft = (t) => { t = Math.round(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60, p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`; };
const fdate = (s) => new Date(String(s).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const toast = (m) => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.k); toast.k = setTimeout(() => t.classList.remove('on'), 3200); };

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body || opts.method ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : (opts.method && opts.method !== 'GET' ? '{}' : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo ha fallado.');
  return data;
}

let ME = null; // { user, config, race?, runner?, results? }
const D = () => ME.config.distances;
const MOD = () => ME.config.modalities;
const dname = (o) => o.distance === 'trail' ? `Trail ${o.km} km · ${o.dplus} m D+` : (D()[o.distance]?.name || o.distance);

async function refresh() { ME = await api('/me'); }

// ---------------- Router ----------------

const route = () => { const [r, q] = location.hash.slice(1).split('?'); return { r: r || '', q: new URLSearchParams(q || '') }; };

const TABS = {
  race: [['verificacion', 'Verificación'], ['ofertas', 'Mis ofertas'], ['publicar', 'Publicar oferta'], ['suscripcion', 'Suscripción']],
  runner: [['ofertas', 'Ofertas de liebre'], ['solicitudes', 'Mis solicitudes'], ['perfil', 'Mi perfil y Strava'], ['suscripcion', 'Suscripción']],
  admin: [['admin', 'Carreras por revisar']],
};

async function render() {
  const { r, q } = route();
  const user = ME.user;
  const publicViews = { entrar: loginView, 'registro-carrera': raceSignupView, 'registro-corredor': runnerSignupView };
  if (!user && !publicViews[r]) { $('landing').hidden = false; $('app').hidden = true; return; }
  $('landing').hidden = true; $('app').hidden = false;
  if (!user) {
    $('who').innerHTML = '';
    $('nav').innerHTML = '';
    $('view').innerHTML = publicViews[r]();
    return;
  }
  let tabs = [...(TABS[user.role] || [])];
  if (user.admin && user.role !== 'admin') tabs.push(...TABS.admin);
  const tab = tabs.some((t) => t[0] === r) ? r : tabs[0][0];
  $('who').innerHTML = `<span style="font-weight:700">${esc(user.name)}</span><button data-logout>Cerrar sesión</button>`;
  $('nav').innerHTML = tabs.map(([k, n]) => `<button data-href="#${k}" class="${k === tab ? 'on' : ''}">${n}</button>`).join('');
  $('view').innerHTML = '<p class="meta">Cargando…</p>';
  try { $('view').innerHTML = await VIEWS[tab](q); } catch (e) { $('view').innerHTML = `<div class="st no">${esc(e.message)}</div>`; }
  if (tab === 'publicar') pubPreview();
  const s = q.get('strava');
  if (s) { toast(STRAVA_MSG[s] || 'Strava: ' + s); history.replaceState(null, '', '#' + tab); }
  const p = q.get('pago');
  if (p) { toast(PAGO_MSG[p] || p); history.replaceState(null, '', '#' + tab); }
}

const PAGO_MSG = {
  ok: '¡Suscripción activada! Gracias.',
  cancelado: 'Has cancelado el pago. Tu suscripción no se ha activado.',
  pendiente: 'Estamos confirmando el pago con Stripe. Recarga en unos segundos.',
};
const eur = (c) => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: c % 100 ? 2 : 0 });
const subOn = () => Boolean(ME.subscription?.active);
const subBanner = (what) => subOn() ? '' : `<div class="banner">Para ${what} necesitas la suscripción de ${eur(ME.subscription.priceCents)} al mes. <a href="#suscripcion">Activar suscripción</a></div>`;

const STRAVA_MSG = {
  ok: 'Strava conectado y carreras importadas.',
  cancelado: 'Has cancelado la conexión con Strava.',
  error: 'No se pudo completar la conexión. Inténtalo de nuevo.',
  'sin-permiso': 'Necesitamos permiso para leer tus actividades. Vuelve a conectar y deja marcada esa casilla.',
  'otra-cuenta': 'La cuenta de Strava que has autorizado no es la del enlace que diste al registrarte.',
  'ya-vinculada': 'Esa cuenta de Strava ya está vinculada a otro usuario de PacerPro.',
  'sync-error': 'Strava conectado, pero no pudimos importar tus carreras. Prueba con "Actualizar".',
};

// ---------------- Formularios públicos ----------------

const field = (id, label, attrs = '', extra = '') => `<div class="f"><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attrs}>${extra}</div>`;
const accountFields = () => `
  ${field('name', 'Nombre y apellidos', 'required autocomplete="name"')}
  <div class="grid2">${field('username', 'Usuario', 'required autocomplete="username" pattern="[A-Za-z0-9_.]{3,30}"')}
  ${field('email', 'Correo electrónico', 'type="email" required autocomplete="email"')}</div>
  ${field('password', 'Contraseña', 'type="password" required minlength="8" autocomplete="new-password"', '<p class="note">Mínimo 8 caracteres.</p>')}`;

function loginView() {
  return `<div class="auth"><h2>Iniciar sesión</h2>
  <form data-form="login">
   ${field('login', 'Usuario o correo', 'required autocomplete="username"')}
   ${field('password', 'Contraseña', 'type="password" required autocomplete="current-password"')}
   <p class="err" id="err"></p><button type="submit">Entrar</button></form>
  <p class="meta" style="margin-top:20px">¿Aún no tienes cuenta? <a href="#registro-corredor">Regístrate como corredor</a> o <a href="#registro-carrera">registra tu carrera</a>.</p></div>`;
}

function raceDistances(mod) {
  const ds = MOD()[mod].distances;
  if (!ds.length) return '<p class="note">En trail cada oferta indica sus kilómetros y su desnivel.</p>';
  return `<div class="row">${ds.map((d, i) => `<label class="chk"><input type="checkbox" name="dist" value="${d}" ${i === 1 ? 'checked' : ''}>${D()[d].name}</label>`).join('')}</div>`;
}

function raceSignupView() {
  const mods = Object.entries(MOD());
  return `<div class="auth"><h2>Registrar una carrera</h2>
  <p class="meta">Pedimos los datos del organizador para comprobar que la carrera es real antes de que pueda publicar ofertas.</p>
  <form data-form="race-signup">
   <h3 style="margin:18px 0 10px">Tu cuenta</h3>${accountFields()}
   <h3 style="margin:18px 0 10px">La carrera</h3>
   ${field('rname', 'Nombre de la carrera', 'required')}
   <div class="grid2">${field('city', 'Ciudad', 'required')}${field('date', 'Fecha', 'type="date" required')}</div>
   <div class="f"><label>Modalidad</label><div class="seg" id="mods">${mods.map(([k, m], i) => `<button type="button" data-mod="${k}" class="${i ? '' : 'on'}">${m.name}</button>`).join('')}</div>
    <input type="hidden" name="modality" id="modality" value="${mods[0][0]}"></div>
   <div class="f"><label>Distancias</label><div id="dists">${raceDistances(mods[0][0])}</div></div>
   <h3 style="margin:18px 0 10px">Organizador</h3>
   ${field('organizer', 'Entidad organizadora', 'required placeholder="Club, ayuntamiento, empresa…"')}
   <div class="grid2">${field('taxId', 'CIF o NIF', 'required placeholder="G12345678"')}${field('website', 'Web oficial de la carrera', 'required placeholder="www.micarrera.es"')}</div>
   <p class="note">Si usas un correo del mismo dominio que la web (por ejemplo info@micarrera.es) la verificación puede ser automática.</p>
   <p class="err" id="err"></p><button type="submit">Crear cuenta de carrera</button></form></div>`;
}

function runnerSignupView() {
  return `<div class="auth"><h2>Registrarme como corredor</h2>
  <form data-form="runner-signup">${accountFields()}
   <div class="grid2">${field('city', 'Ciudad', 'required')}${field('club', 'Club (opcional)')}</div>
   ${field('stravaUrl', 'Enlace a tu perfil de Strava', 'required placeholder="https://www.strava.com/athletes/12345678"',
    '<p class="note">En Strava: tu perfil, Compartir, Copiar enlace. Después te pediremos que conectes esa misma cuenta para comprobar tus marcas.</p>')}
   <p class="err" id="err"></p><button type="submit">Crear cuenta</button></form></div>`;
}

// ---------------- Vistas de carrera ----------------

const VIEWS = {};

VIEWS.verificacion = async () => {
  const r = ME.race, u = ME.user;
  const step = (ok, title, body) => `<li class="${ok ? 'ok' : ''}"><span class="ic">${ok ? '✓' : '·'}</span><div><b>${title}</b>${body ? `<div class="meta">${body}</div>` : ''}</div></li>`;
  const status = { verificada: ['ok', 'Carrera verificada. Ya puedes publicar ofertas.'], pendiente: ['', 'Pendiente de verificación. Aún no puedes publicar ofertas.'], rechazada: ['no', 'Verificación rechazada.'] }[r.status];
  return `<div class="split"><section><h2>${esc(r.name)}</h2>
   <p class="meta">${esc(MOD()[r.modality].name)} · ${esc(r.city)} · ${fdate(r.date)}</p>
   <div class="pay" style="margin-bottom:14px">${r.distances.map((d) => `<span class="tag">${esc(D()[d]?.name || d)}</span>`).join('')}</div>
   <div class="st ${status[0]}">${status[1]}${r.reviewNote ? ' ' + esc(r.reviewNote) : ''}</div>
   <h3 style="margin:20px 0 10px">Pasos</h3><ol class="steps">
    ${step(true, 'CIF o NIF válido', `${esc(r.organizer)} · ${esc(r.taxId)}`)}
    ${step(u.emailVerified, 'Correo confirmado', u.emailVerified ? esc(u.email) : `Te hemos enviado un código a ${esc(u.email)}.
      <form data-form="email-code" class="row" style="margin-top:8px"><input name="code" inputmode="numeric" placeholder="Código de 6 cifras" style="max-width:200px" required><button type="submit">Confirmar</button><button type="button" class="ghost" data-resend>Reenviar</button></form>`)}
    ${step(r.webVerified, 'Web oficial comprobada', r.webVerified ? esc(r.website) : `Añade esta etiqueta en la portada de <b>${esc(r.website)}</b> (dentro de &lt;head&gt;):
      <code class="tok">&lt;meta name="pacerpro-verificacion" content="${esc(r.webToken)}"&gt;</code>
      o sube un archivo <b>/pacerpro-verificacion.txt</b> que contenga <b>${esc(r.webToken)}</b>.
      <div style="margin-top:8px"><button type="button" data-checkweb>Ya lo he puesto, comprobar</button></div>`)}
    ${step(r.status === 'verificada', 'Revisión', r.status === 'verificada' ? '' : r.emailMatchesWebsite
    ? 'Al completar los pasos anteriores la carrera se verifica sola, porque tu correo es del dominio de la web.'
    : 'Tu correo no es del dominio de la web, así que el equipo de PacerPro revisará los datos a mano (normalmente en 1 o 2 días).')}
   </ol></section>
   <section class="panel"><h3>Por qué lo pedimos</h3><p>Los corredores van a viajar y a correr para ti. Comprobamos que la carrera existe y que quien la registra la organiza: el CIF del organizador, un correo que funciona y el control de la web oficial.</p></section></div>`;
};

VIEWS.ofertas = async () => (ME.user.role === 'race' ? raceOffers() : runnerOffers());

async function raceOffers() {
  const { offers } = await api('/race/offers');
  const warn = subOn() ? '' : `<div class="banner">Tu suscripción no está activa: los corredores no ven tus ofertas. <a href="#suscripcion">Activar suscripción</a></div>`;
  if (!offers.length) return `<h2>Mis ofertas</h2>${warn}<div class="empty">Todavía no has publicado ofertas.<br><br><button data-href="#publicar">Publicar oferta</button></div>`;
  return `<h2>Mis ofertas</h2>${warn}<div class="cards">${offers.map((o) => `<article class="card">
   <div class="pace"><div class="bib"><span>${esc(dname(o))}</span><b>${ft(o.target_s)}</b></div>
   <div><h3>Liebre de ${ft(o.target_s)}</h3><div class="meta">${o.filled}/${o.spots} plazas cubiertas · ${pl(o.applicants.length, 'solicitud', 'solicitudes')}</div></div></div>
   ${tags(o)}
   <div>${o.applicants.map((a) => `<div class="cand"><div><b>${esc(a.name)}</b> <span class="meta">· ${esc(a.city)}${a.club ? ' · ' + esc(a.club) : ''}</span>
     <div class="meta">Marca comprobada por PacerPro con Strava el ${fdate(a.checked_at)}</div>
     ${a.message ? `<div class="meta" style="margin-top:6px">“${esc(a.message)}”</div>` : ''}</div>
     <div>${a.status === 'pendiente' && o.filled < o.spots ? `<button data-pick="${a.id}">Elegir</button>`
    : a.status === 'elegida' ? `<span class="tag red">Elegida</span><br><button class="ghost" data-unpick="${a.id}" style="margin-top:6px">Deshacer</button>`
      : `<span class="tag">${esc(a.status)}</span>`}</div></div>`).join('') || '<p class="meta">Aún no hay solicitudes.</p>'}</div>
   <button class="ghost" data-del="${o.id}">Retirar oferta</button></article>`).join('')}</div>`;
}

const tags = (o) => `<div class="pay">${o.nights ? `<span class="tag red">${pl(o.nights, 'noche', 'noches')} de hotel</span>` : ''}${o.eur ? `<span class="tag red">${o.eur} €</span>` : ''}${o.extras ? `<span class="tag">${esc(o.extras)}</span>` : ''}</div>`;

VIEWS.publicar = async () => {
  const r = ME.race;
  if (r.status !== 'verificada') return `<h2>Publicar oferta</h2><div class="empty">Podrás publicar ofertas cuando tu carrera esté verificada.<br><br><button data-href="#verificacion">Ver verificación</button></div>`;
  const trail = r.modality === 'trail';
  const dist = trail
    ? `${field('km', 'Distancia (km)', 'type="number" min="3" max="200" step="0.1" value="21" required')}${field('dplus', 'Desnivel positivo (m)', 'type="number" min="0" step="10" value="1000"')}`
    : `<div class="f"><label for="distance">Distancia</label><select id="distance" name="distance">${r.distances.map((d) => `<option value="${d}">${esc(D()[d].name)}</option>`).join('')}</select></div>`;
  return `<div class="split"><section><h2>Publicar oferta de liebre</h2><p class="meta">${esc(r.name)} · ${fdate(r.date)}</p>${subBanner('publicar ofertas')}
   <form data-form="offer"><div class="grid2">${dist}
    ${field('target', 'Tiempo objetivo de la liebre', 'placeholder="40:00 o 1:30:00" value="' + (trail ? '2:30:00' : '40:00') + '" required')}
    ${field('margin', 'Margen extra exigido (segundos)', 'type="number" min="0" step="15" value="0"')}
    ${field('spots', 'Plazas', 'type="number" min="1" max="20" value="2"')}
    ${field('nights', 'Noches de hotel', 'type="number" min="0" max="5" value="1"')}
    ${field('eur', 'Pago en euros', 'type="number" min="0" step="10" value="60"')}</div>
    ${field('extras', 'Extras', 'placeholder="Dorsal, camiseta, comida…"')}
    <div class="f"><label for="notes">Notas</label><textarea id="notes" name="notes" rows="2"></textarea></div>
    <p class="err" id="err"></p><button type="submit">Publicar</button></form></section>
   <section class="panel"><h3>Quién podrá solicitar</h3>
    <p>${trail
    ? 'Corredores con Strava conectado y al menos una carrera de trail (de 70 % o más de esta distancia) en los últimos 12 meses, con un ritmo por km esfuerzo (km + desnivel/100) igual o mejor que el de tu objetivo.'
    : 'Corredores con Strava conectado y al menos una carrera de la misma distancia en los últimos 12 meses con un tiempo igual o mejor que el objetivo menos el margen.'}</p>
    <p id="preview" class="st"></p>
    <p class="note">Por las condiciones de Strava, verás quién cumple el requisito, pero no sus tiempos ni sus actividades.</p></section></div>`;
};

function pubPreview() {
  const p = $('preview'), f = document.querySelector('[data-form=offer]');
  if (!p || !f) return;
  const t = parseTime(f.target.value);
  if (!t) { p.textContent = 'Escribe un tiempo como 40:00 o 1:30:00.'; return; }
  const km = f.km ? Number(f.km.value) + Number(f.dplus.value || 0) / 100 : D()[f.distance.value].km;
  const lim = t - (Number(f.margin.value) || 0), s = lim / km;
  p.textContent = `Ritmo exigido: ${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}/km${f.km ? ' esfuerzo' : ''} (tiempo máximo ${ft(lim)}).`;
}
function parseTime(v) { const p = String(v).trim().split(':'); if (!p.length || p.length > 3 || p.some((x) => !/^\d+$/.test(x))) return null; const n = p.map(Number); return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 60; }

// ---------------- Vistas de corredor ----------------

async function runnerOffers() {
  const { offers } = await api('/offers');
  const warn = (ME.runner.connected ? '' : `<div class="banner">Conecta tu Strava en <a href="#perfil">Mi perfil</a> para poder solicitar.</div>`) + subBanner('solicitar puestos');
  if (!offers.length) return `<h2>Se busca liebre</h2>${warn}<div class="empty">No hay ofertas abiertas ahora mismo.</div>`;
  return `<h2>Se busca liebre</h2>${warn}<div class="cards">${offers.map((o) => {
    let foot;
    if (o.application) foot = `<div class="st ${o.application.status === 'elegida' ? 'ok' : ''}">Solicitud enviada: ${esc(o.application.status)}</div>`;
    else if (o.filled >= o.spots) foot = '<div class="st">Plazas cubiertas</div>';
    else foot = `<div class="st ${o.eligible ? 'ok' : 'no'}">${esc(o.why)}</div>${o.eligible ? `<div class="f"><label for="m${o.id}">Mensaje para la organización (opcional)</label><textarea id="m${o.id}" rows="2"></textarea></div>` : ''}<button data-apply="${o.id}" ${o.eligible && subOn() ? '' : 'disabled'}>Solicitar puesto</button>`;
    return `<article class="card"><div class="pace"><div class="bib"><span>${esc(dname(o))}</span><b>${ft(o.target_s)}</b></div>
     <div><h3>${esc(o.race_name)}</h3><div class="meta">${esc(MOD()[o.modality].name)} · ${esc(o.city)} · ${fdate(o.race_date)}</div></div></div>
     <div class="meta">${pl(o.spots, 'plaza', 'plazas')} · ${pl(o.applied, 'solicitud', 'solicitudes')}${o.margin_s ? ` · exige ${ft(o.target_s - o.margin_s)} o menos` : ''}</div>
     ${tags(o)}${o.notes ? `<p class="meta" style="margin:0">${esc(o.notes)}</p>` : ''}${foot}</article>`;
  }).join('')}</div>`;
}

VIEWS.solicitudes = async () => {
  const { applications } = await api('/applications');
  if (!applications.length) return '<h2>Mis solicitudes</h2><div class="empty">Aún no has solicitado ninguna oferta.</div>';
  return `<h2>Mis solicitudes</h2><div class="cards">${applications.map((a) => `<article class="card">
   <div class="pace"><div class="bib"><span>${esc(dname(a))}</span><b>${ft(a.target_s)}</b></div><div><h3>${esc(a.race_name)}</h3><div class="meta">${esc(a.city)} · ${fdate(a.race_date)} · enviada ${fdate(a.created_at)}</div></div></div>
   <div class="st ${a.status === 'elegida' ? 'ok' : a.status === 'no seleccionada' ? 'no' : ''}">${a.status === 'elegida' ? '¡Te han elegido!' : a.status === 'no seleccionada' ? 'No seleccionada esta vez' : 'Pendiente de respuesta'}</div>
   ${a.status === 'pendiente' ? `<button class="ghost" data-withdraw="${a.id}">Retirar solicitud</button>` : ''}</article>`).join('')}</div>`;
};

VIEWS.perfil = async () => {
  const rn = ME.runner, rs = ME.results || [];
  const strava = !rn.connected ? (ME.config.stravaConfigured
    ? `<div class="panel" style="margin-top:14px"><h3>Conecta tu Strava</h3><p class="meta">Te llevamos a Strava para que autorices a PacerPro a leer tus actividades (también las privadas). Solo miramos las que tienen el tipo <b>Carrera</b> y las del último año. Tiene que ser la misma cuenta que <a href="${esc(rn.stravaUrl)}" target="_blank" rel="noopener">tu enlace</a>.</p>
       <button class="strava" data-href="/api/strava/connect">Conectar con Strava</button></div>`
    : `<div class="panel" style="margin-top:14px"><h3>Conectar con Strava (modo demostración)</h3><p class="meta">El servidor aún no tiene las claves de la API de Strava, así que simulamos tu historial para poder probar.</p>
       <div class="f"><label for="lvl">Historial a simular</label><select id="lvl"><option value="33">Élite (10K en 33:00)</option><option value="38" selected>Avanzado (10K en 38:00)</option><option value="42">Popular rápido (10K en 42:00)</option><option value="48">Popular (10K en 48:00)</option><option value="0">Sin carreras en el último año</option></select></div>
       <button class="strava" data-demo>Simular conexión</button></div>`)
    : `<div class="st ok">Strava conectado${rn.demo ? ' (demostración)' : ''} · ${pl(rs.length, 'carrera importada', 'carreras importadas')}${rn.lastSync ? ' · actualizado ' + fdate(rn.lastSync) : ''}</div>
     <h3 style="margin:20px 0 8px">Tus carreras del último año</h3>
     ${rs.map((r) => `<div class="res"><span>${esc(r.name)}<br><span class="meta">${r.sport_type === 'TrailRun' ? 'Trail · ' : ''}${(r.distance_m / 1000).toFixed(2)} km${r.elevation_m > 100 ? ` · ${Math.round(r.elevation_m)} m D+` : ''} · ${fdate(r.start_date)}</span></span><b>${ft(r.elapsed_s)}</b><span></span></div>`).join('') || '<p class="meta">No hay actividades marcadas como Carrera en el último año. En Strava, edita la actividad y pon el tipo de entrenamiento en "Carrera".</p>'}
     <p class="note">Solo tú ves estos tiempos. A las carreras solo les decimos si cumples el requisito.</p>
     <div class="row" style="margin-top:14px">${rn.demo ? '' : '<button class="ghost" data-sync>Actualizar desde Strava</button>'}<button class="ghost" data-disc>Desconectar Strava</button></div>`;
  return `<div class="split"><section><h2>${esc(ME.user.name)}</h2><p class="meta">@${esc(ME.user.username)} · ${esc(rn.city)}${rn.club ? ' · ' + esc(rn.club) : ''} · <a href="${esc(rn.stravaUrl)}" target="_blank" rel="noopener">Perfil de Strava</a></p>${strava}</section>
   <section class="panel"><h3>Cómo comprobamos tu marca</h3>
    <div class="how"><div><h3>1. Tu cuenta</h3><p>El enlace que diste al registrarte tiene que ser la misma cuenta que autorizas en Strava.</p></div>
    <div><h3>2. Carreras válidas</h3><p>Actividades de tipo Carrera del último año. En ruta y pista, de la misma distancia (de -2 % a +5 % por el GPS). En trail, por ritmo por km esfuerzo.</p></div>
    <div><h3>3. Regla</h3><p>Si tu mejor marca es igual o mejor que la que pide la oferta, puedes solicitar.</p></div></div></section></div>`;
};

// ---------------- Suscripción ----------------

const trialText = (d) => !d ? '' : d === 365 ? ' El primer año es gratis.' : d % 365 === 0 ? ` Los primeros ${d / 365} años son gratis.` : d === 1 ? ' El primer día es gratis.' : ` Los primeros ${d} días son gratis.`;

VIEWS.suscripcion = async () => {
  const s = ME.subscription, race = ME.user.role === 'race', demo = !ME.config.billingConfigured;
  const perks = race
    ? ['Publica todas las ofertas de liebre que necesites.', 'Tus ofertas se muestran a los corredores mientras la suscripción esté activa.', 'Recibe solicitudes de corredores con la marca comprobada en Strava.']
    : ['Solicita todos los puestos de liebre que quieras.', 'Comprobamos tu marca con Strava para cada oferta.', 'Cobra lo que ofrece cada carrera (hotel, dinero, dorsal…).'];
  const STATUS = { active: 'Activa', trialing: 'En periodo de prueba', past_due: 'Pago pendiente', unpaid: 'Impagada', canceled: 'Cancelada', incomplete: 'Pago sin completar', incomplete_expired: 'Caducada', paused: 'En pausa', none: 'Sin suscripción' };
  let box;
  if (s.trialEndsAt && !s.paid) {
    box = `<div class="st ok">Periodo gratis hasta el ${fdate(s.trialEndsAt)}. No tienes que pagar nada hasta entonces.</div>
     <div class="row" style="margin-top:14px"><button class="ghost" data-subscribe>${demo ? 'Activar ya (demostración)' : 'Dejarla activada ya'}</button></div>
     <p class="note">${demo ? 'El servidor aún no tiene las claves de Stripe.' : `Si la activas ahora, Stripe guarda tu tarjeta y el primer cobro de ${eur(s.priceCents)} será al terminar el periodo gratis. Puedes cancelar antes sin pagar nada.`}</p>`;
  } else if (s.active) {
    const until = s.currentPeriodEnd ? fdate(s.currentPeriodEnd) : '';
    box = `<div class="st ok">Suscripción activa${s.demo ? ' (demostración, sin cobro)' : ''}.${until ? (s.cancelAtPeriodEnd ? ` Se cancela el ${until}.` : ` Próxima renovación: ${until}.`) : ''}</div>
     <div class="row" style="margin-top:14px"><button class="ghost" data-portal>${demo ? 'Cancelar suscripción (demostración)' : 'Gestionar pago o cancelar'}</button></div>`;
  } else {
    box = `${s.status !== 'none' ? `<div class="st no">Estado: ${esc(STATUS[s.status] || s.status)}</div>` : ''}
     <div class="row" style="margin-top:14px"><button data-subscribe>${demo ? 'Activar (demostración)' : `Suscribirme por ${eur(s.priceCents)} al mes`}</button>
     ${s.status !== 'none' && !s.demo && !demo ? '<button class="ghost" data-portal>Ver mis pagos</button>' : ''}</div>
     ${demo ? '<p class="note">El servidor aún no tiene las claves de Stripe, así que la suscripción se activa sin cobrar para poder probar.</p>' : '<p class="note">El pago se hace en Stripe. Puedes cancelar cuando quieras desde aquí.</p>'}`;
  }
  return `<div class="split"><section><h2>Suscripción ${race ? 'para carreras' : 'para corredores'}</h2>
   <div class="pace"><div class="bib"><span>al mes</span><b>${eur(s.priceCents)}</b></div><div><h3>${race ? 'PacerPro Carreras' : 'PacerPro Corredores'}</h3><div class="meta">Pago mensual, sin permanencia.${trialText(s.trialDays)}</div></div></div>
   ${box}</section>
   <section class="panel"><h3>Qué incluye</h3><ul>${perks.map((p) => `<li>${p}</li>`).join('')}</ul></section></div>`;
};

// ---------------- Administración ----------------

VIEWS.admin = async () => {
  const { races } = await api('/admin/races');
  return `<h2>Carreras</h2><div class="cards">${races.map((r) => `<article class="card"><h3>${esc(r.name)}</h3>
   <div class="meta">${esc(MOD()[r.modality].name)} · ${esc(r.city)} · ${fdate(r.date)}</div>
   <div class="meta">${esc(r.organizer)} · ${esc(r.taxId)} · <a href="${esc(r.website)}" target="_blank" rel="noopener">${esc(r.website)}</a></div>
   <div class="meta">${esc(r.contact)} · ${esc(r.email)} ${r.emailVerified ? '✓' : '(sin confirmar)'}${r.emailMatchesWebsite ? ' · mismo dominio que la web' : ''} · web ${r.webVerified ? 'comprobada ✓' : 'sin comprobar'}</div>
   <div class="st ${r.status === 'verificada' ? 'ok' : r.status === 'rechazada' ? 'no' : ''}">${esc(r.status)}${r.reviewNote ? ' · ' + esc(r.reviewNote) : ''}</div>
   <div class="row"><button data-review="${r.id}" data-status="verificada">Verificar</button><button class="ghost" data-review="${r.id}" data-status="rechazada">Rechazar</button></div></article>`).join('') || '<div class="empty">No hay carreras.</div>'}</div>`;
};

// ---------------- Eventos ----------------

const formData = (f) => Object.fromEntries(new FormData(f).entries());
const showErr = (f, e) => { const el = f.querySelector('.err'); if (el) el.textContent = e.message; else toast(e.message); };
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const SUBMIT = {
  async login(f) { await api('/login', { body: formData(f) }); await refresh(); go('#'); },
  async 'race-signup'(f) {
    const d = formData(f);
    await api('/register/race', { body: { ...d, race: { name: d.rname, city: d.city, date: d.date, modality: d.modality, distances: [...f.querySelectorAll('[name=dist]:checked')].map((x) => x.value), organizer: d.organizer, taxId: d.taxId, website: d.website } } });
    await refresh(); go('#verificacion'); toast('Cuenta creada. Te hemos enviado un código al correo.');
  },
  async 'runner-signup'(f) { await api('/register/runner', { body: formData(f) }); await refresh(); go('#perfil'); toast('Cuenta creada. Ahora conecta tu Strava.'); },
  async 'email-code'(f) { await api('/email/verify', { body: formData(f) }); await refresh(); render(); toast('Correo confirmado.'); },
  async offer(f) { await api('/race/offers', { body: formData(f) }); go('#ofertas'); toast('Oferta publicada.'); },
};

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try { await SUBMIT[f.dataset.form](f); } catch (err) { showErr(f, err); } finally { if (btn) btn.disabled = false; }
});

document.addEventListener('input', (e) => { if (e.target.closest('[data-form=offer]')) pubPreview(); });

const CLICK = {
  href: (el) => (el.dataset.href.startsWith('#') ? go(el.dataset.href) : (location.href = el.dataset.href)),
  async logout() { await api('/logout', { method: 'POST' }); await refresh(); go('#'); },
  mod(el) {
    document.querySelectorAll('[data-mod]').forEach((b) => b.classList.toggle('on', b === el));
    $('modality').value = el.dataset.mod; $('dists').innerHTML = raceDistances(el.dataset.mod);
  },
  async resend() { await api('/email/send-code', { method: 'POST' }); toast('Código reenviado.'); },
  async checkweb() { const r = await api('/race/check-website', { method: 'POST' }); await refresh(); render(); toast(r.verified ? 'Web comprobada. ¡Carrera verificada!' : 'Web comprobada.'); },
  async pick(el) { await api(`/race/applications/${el.dataset.pick}/pick`, { method: 'POST' }); render(); },
  async unpick(el) { await api(`/race/applications/${el.dataset.unpick}/unpick`, { method: 'POST' }); render(); },
  async del(el) { await api(`/race/offers/${el.dataset.del}`, { method: 'DELETE' }); render(); toast('Oferta retirada.'); },
  async demo() { await api('/strava/demo', { body: { level: Number($('lvl').value) } }); await refresh(); render(); toast('Strava simulado: carreras importadas.'); },
  async sync() { const r = await api('/strava/sync', { method: 'POST' }); await refresh(); render(); toast(`Actualizado: ${pl(r.races, 'carrera', 'carreras')}.`); },
  async disc() { await api('/strava/disconnect', { method: 'POST' }); await refresh(); render(); toast('Strava desconectado y tus carreras borradas de PacerPro.'); },
  async subscribe() {
    const r = await api('/billing/checkout', { method: 'POST' });
    if (r.url) { location.href = r.url; return; }
    await refresh(); render(); toast('Suscripción activada (demostración).');
  },
  async portal() {
    const r = await api('/billing/portal', { method: 'POST' });
    if (r.url) { location.href = r.url; return; }
    await refresh(); render(); toast('Suscripción cancelada (demostración).');
  },
  async apply(el) { const m = $('m' + el.dataset.apply); await api(`/offers/${el.dataset.apply}/apply`, { body: { message: m ? m.value : '' } }); render(); toast('Solicitud enviada.'); },
  async withdraw(el) { await api(`/applications/${el.dataset.withdraw}`, { method: 'DELETE' }); render(); },
  async review(el) {
    const note = el.dataset.status === 'rechazada' ? prompt('Motivo (lo verá la carrera):') : '';
    if (note === null) return;
    await api(`/admin/races/${el.dataset.review}`, { body: { status: el.dataset.status, note } }); render();
  },
};

document.addEventListener('click', async (e) => {
  for (const k of Object.keys(CLICK)) {
    const el = e.target.closest(`[data-${k}]`);
    if (el && !el.disabled) {
      e.preventDefault(); el.disabled = true;
      try { await CLICK[k](el); } catch (err) { toast(err.message); } finally { el.disabled = false; }
      return;
    }
  }
});

addEventListener('hashchange', () => refresh().then(render).catch((e) => toast(e.message)));

/* Pista de la portada */
{
  const cx = 250, cy = 210, rs = [110, 140, 170, 200, 230], g = $('trackG');
  const half = (r) => `M640 ${cy - r} H${cx} A${r} ${r} 0 0 0 ${cx} ${cy + r} H640`;
  let s = `<path d="${half(236)} Z" fill="#a52f19"/><path d="${half(rs[0])} Z" fill="#2f7d4a"/>`;
  s += rs.map((r) => `<path d="${half(r)}" fill="none" stroke="#fff" stroke-width="3" stroke-opacity=".9"/>`).join('');
  s += [1, 2, 3, 4].map((i) => `<text x="600" y="${cy + rs[i - 1] + 21}" fill="#fff" font-size="20" font-weight="800" text-anchor="middle" font-family="Archivo,sans-serif">${i}</text>`).join('');
  const fx = 480; for (let y = cy - rs[4]; y < cy - rs[0]; y += 10) for (let c = 0; c < 2; c++) s += `<rect x="${fx + c * 10}" y="${y}" width="10" height="10" fill="${((y / 10 | 0) + c) % 2 ? '#1a1412' : '#fff'}"/>`;
  s += `<text x="${fx + 10}" y="${cy - rs[0] + 24}" fill="#fff" font-size="15" font-weight="800" text-anchor="middle" font-family="Archivo,sans-serif">META</text>`;
  const run = (x, y, c) => `<g transform="translate(${x} ${y})"><circle r="9" fill="${c}"/><circle r="9" fill="none" stroke="#fff" stroke-width="2"/></g>`;
  s += run(395, cy - rs[2] + 15, '#ffd23f') + run(350, cy - rs[1] + 15, '#fff') + run(cx - 150, cy + 20, '#ffd23f') + run(cx - 60, cy + rs[3] - 6, '#fff');
  g.innerHTML = s;
}

refresh().then(render).catch((e) => { document.body.innerHTML = `<p style="padding:24px">No se pudo conectar con el servidor: ${esc(e.message)}</p>`; });
