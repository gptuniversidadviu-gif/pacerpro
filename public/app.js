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
const nf = (n) => Number(n).toLocaleString('es-ES');
const euros = (n) => `${nf(n)}&nbsp;€`;
const dname = (o) => o.distance === 'trail' ? `Trail de ${nf(o.km)} km y ${nf(o.dplus)} m de desnivel` : (D()[o.distance]?.name || o.distance);
const modOf = (o) => o.modality || (o.distance === 'trail' ? 'trail' : String(o.distance).startsWith('P') ? 'pista' : 'ruta');
const flag = (o) => `<div class="flag ${modOf(o)}${o.target_s >= 3600 ? ' long' : ''}"><b>${ft(o.target_s)}</b><span>${o.distance === 'trail' ? `${nf(o.km)} km` : esc(dname(o))}</span></div>`;
const pay = (o) => `<div class="pay">${o.eur ? `<b>${euros(o.eur)}</b>` : ''}${o.nights ? `<span>${pl(o.nights, 'noche', 'noches')} de hotel</span>` : ''}${!o.eur && !o.nights ? '<span>Sin pago</span>' : ''}</div>`;
const empty = (text, href, label) => `<div class="empty"><p>${text}</p>${href ? `<a class="btn" href="${href}">${label}</a>` : ''}</div>`;

// Confirmación antes de una acción que no se puede deshacer. Devuelve false, o { note } si se confirma.
function ask(title, text, ok, withNote = false) {
  const d = $('ask');
  $('askT').textContent = title; $('askP').textContent = text; $('askP').hidden = !text;
  $('askOk').textContent = ok; $('askF').hidden = !withNote; $('askI').value = '';
  d.returnValue = 'no';
  d.showModal();
  return new Promise((done) => d.addEventListener('close', () => done(d.returnValue === 'si' && { note: $('askI').value }), { once: true }));
}

async function refresh() { ME = await api('/me'); }

// ---------------- Router ----------------

const route = () => { const [r, q] = location.hash.slice(1).split('?'); return { r: r || '', q: new URLSearchParams(q || '') }; };

const ICONS = {
  check: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  flag: '<path d="M5 21V3c9 0 14 4 14 11H5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  sent: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-6 8-6s8 2 8 6"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};
const TABS = {
  race: [['verificacion', 'Verificación', 'check'], ['ofertas', 'Ofertas', 'flag'], ['publicar', 'Publicar', 'plus'], ['suscripcion', 'Suscripción', 'card']],
  runner: [['ofertas', 'Ofertas', 'flag'], ['solicitudes', 'Solicitudes', 'sent'], ['perfil', 'Perfil', 'user'], ['suscripcion', 'Suscripción', 'card']],
  admin: [['admin', 'Revisar', 'list']],
};

let shown = null; // pantalla visible: al cambiar de pantalla se sube arriba; al refrescar la misma, no
function show(key, html) {
  $('view').innerHTML = html;
  const h = $('view').querySelector('h1');
  document.title = h ? `${h.textContent} | PacerPro` : 'PacerPro';
  if (shown !== null && shown !== key) scrollTo(0, 0);
  if (shown !== null) $('view').focus({ preventScroll: true });
  shown = key;
}

async function render() {
  const { r, q } = route();
  const user = ME.user;
  const publicViews = { entrar: loginView, 'registro-carrera': raceSignupView, 'registro-corredor': runnerSignupView };
  if (!user && !publicViews[r]) {
    $('landing').hidden = false; $('app').hidden = true; document.title = 'PacerPro';
    if (shown !== null) scrollTo(0, 0);
    shown = '';
    return;
  }
  $('landing').hidden = true; $('app').hidden = false;
  if (!user) {
    $('who').innerHTML = r === 'entrar' ? '' : '<a class="btn quiet" href="#entrar">Iniciar sesión</a>';
    $('nav').innerHTML = '';
    show(r, publicViews[r]());
    return;
  }
  const tabs = [...(TABS[user.role] || [])];
  if (user.admin && user.role !== 'admin') tabs.push(...TABS.admin);
  const tab = tabs.some((t) => t[0] === r) ? r : tabs[0][0];
  $('who').innerHTML = `<span>${esc(user.name)}</span><button class="quiet" data-logout>Salir</button>`;
  $('nav').innerHTML = tabs.map(([k, n, i]) => `<a href="#${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[i]}</svg>${n}</a>`).join('');
  if (shown !== tab) $('view').innerHTML = '<p class="meta">Cargando…</p>';
  let html;
  try { html = await VIEWS[tab](q); } catch (e) { html = `<div class="st no">${esc(e.message)}</div>`; }
  show(tab, html);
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
  'sync-error': 'Strava conectado, pero no pudimos importar tus carreras. Prueba con «Actualizar desde Strava».',
};

// ---------------- Formularios públicos ----------------

const field = (id, label, attrs = '', extra = '') => `<div class="f"><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attrs}>${extra}</div>`;
const PLAIN = 'autocapitalize="none" spellcheck="false"';
const errBox = '<p class="err" id="err" role="alert"></p>';
const accountFields = () => `
  ${field('name', 'Nombre y apellidos', 'required autocomplete="name"')}
  <div class="grid2">${field('username', 'Usuario', `required autocomplete="username" ${PLAIN} pattern="[A-Za-z0-9_.]{3,30}" title="De 3 a 30 letras, números, puntos o guiones bajos"`)}
  ${field('email', 'Correo electrónico', `type="email" required autocomplete="email" ${PLAIN}`)}</div>
  ${field('password', 'Contraseña', 'type="password" required minlength="8" autocomplete="new-password" aria-describedby="passN"', '<p class="note" id="passN">Mínimo 8 caracteres.</p>')}`;

function loginView() {
  return `<div class="auth"><h1>Iniciar sesión</h1>
  <form data-form="login">
   ${field('login', 'Usuario o correo', `required autocomplete="username" ${PLAIN}`)}
   ${field('password', 'Contraseña', 'type="password" required autocomplete="current-password"')}
   ${errBox}<button type="submit">Iniciar sesión</button></form>
  <p class="meta" style="margin-top:24px">¿Aún no tienes cuenta? <a href="#registro-corredor">Regístrate como corredor</a> o <a href="#registro-carrera">registra tu carrera</a>.</p></div>`;
}

function raceDistances(mod) {
  const ds = MOD()[mod].distances;
  if (!ds.length) return '<p class="note">En trail cada oferta indica sus kilómetros y su desnivel.</p>';
  return `<fieldset class="f"><legend>Distancias</legend><div class="pick">${ds.map((d, i) => `<label><input type="checkbox" name="dist" value="${d}" ${i === 1 ? 'checked' : ''}>${D()[d].name}</label>`).join('')}</div></fieldset>`;
}

function raceSignupView() {
  const mods = Object.entries(MOD());
  return `<div class="auth"><h1>Registrar mi carrera</h1>
  <p class="meta">Comprobaremos los datos del organizador antes de que puedas publicar ofertas.</p>
  <form data-form="race-signup">
   <fieldset><legend>Tu cuenta</legend><div>${accountFields()}</div></fieldset>
   <fieldset><legend>La carrera</legend><div>
    ${field('rname', 'Nombre de la carrera', 'required autocomplete="off"')}
    <div class="grid2">${field('city', 'Ciudad', 'required autocomplete="address-level2"')}${field('date', 'Fecha', 'type="date" required')}</div>
    <div class="f" role="radiogroup" aria-labelledby="modL"><label id="modL">Modalidad</label><div class="pick">${mods.map(([k, m], i) => `<label class="${k}"><input type="radio" name="modality" value="${k}" ${i ? '' : 'checked'}>${m.name}</label>`).join('')}</div></div>
    <div id="dists">${raceDistances(mods[0][0])}</div></div></fieldset>
   <fieldset><legend>Organizador</legend><div>
    ${field('organizer', 'Entidad organizadora', 'required autocomplete="organization" placeholder="Club, ayuntamiento, empresa…"')}
    <div class="grid2">${field('taxId', 'CIF o NIF', `required autocomplete="off" ${PLAIN} placeholder="G12345678…"`)}${field('website', 'Web oficial de la carrera', `required inputmode="url" autocomplete="url" ${PLAIN} placeholder="www.micarrera.es…"`)}</div>
    <p class="note f">Si tu correo es del mismo dominio que la web, por ejemplo info@micarrera.es, la verificación puede ser automática.</p></div></fieldset>
   ${errBox}<button type="submit">Registrar mi carrera</button></form></div>`;
}

function runnerSignupView() {
  return `<div class="auth"><h1>Registrarme como corredor</h1>
  <form data-form="runner-signup">${accountFields()}
   <div class="grid2">${field('city', 'Ciudad', 'required autocomplete="address-level2"')}${field('club', 'Club (opcional)', 'autocomplete="off"')}</div>
   ${field('stravaUrl', 'Enlace a tu perfil de Strava', `required inputmode="url" autocomplete="off" ${PLAIN} aria-describedby="strN" placeholder="https://www.strava.com/athletes/12345678…"`,
    '<p class="note" id="strN">En Strava, abre tu perfil y pulsa Compartir y Copiar enlace. Después conectarás esa misma cuenta.</p>')}
   ${errBox}<button type="submit">Registrarme como corredor</button></form></div>`;
}

// ---------------- Vistas de carrera ----------------

const VIEWS = {};

const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l5 5 9-11"/></svg>';

VIEWS.verificacion = async () => {
  const r = ME.race, u = ME.user;
  const step = (ok, title, body) => `<li class="${ok ? 'ok' : ''}"><span class="ic" role="img" aria-label="${ok ? 'Hecho' : 'Pendiente'}">${ok ? TICK : ''}</span><h2>${title}</h2>${body ? `<div>${body}</div>` : ''}</li>`;
  const status = { verificada: ['ok', 'Carrera verificada. Ya puedes publicar ofertas.'], pendiente: ['', 'Completa los pasos pendientes para publicar ofertas.'], rechazada: ['no', 'Verificación rechazada.'] }[r.status];
  const dists = r.distances.map((d) => esc(D()[d]?.name || d)).join(', ');
  return `<div class="split"><section><h1>${esc(r.name)}</h1>
   <p class="meta">${esc(MOD()[r.modality].name)}${dists ? `, ${dists}` : ''}<br>${esc(r.city)}, ${fdate(r.date)}</p>
   <div class="st ${status[0]}" style="margin-top:18px">${status[1]}${r.reviewNote ? ' ' + esc(r.reviewNote) : ''}</div>
   <ol class="steps">
    ${step(true, 'CIF o NIF válido', `<p class="meta">${esc(r.organizer)}, ${esc(r.taxId)}</p>`)}
    ${step(u.emailVerified, u.emailVerified ? 'Correo confirmado' : 'Confirma tu correo', u.emailVerified ? `<p class="meta">${esc(u.email)}</p>` : `<p>Te hemos enviado un código a ${esc(u.email)}.</p>
      <form data-form="email-code"><div class="code"><div class="f"><label for="code">Código de 6 cifras</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div><button type="submit">Confirmar</button><button type="button" class="quiet" data-resend>Reenviar código</button></div>${errBox}</form>`)}
    ${step(r.webVerified, r.webVerified ? 'Web oficial comprobada' : 'Demuestra que la web es tuya', r.webVerified ? `<p class="meta">${esc(r.website)}</p>` : `<p>Añade esta etiqueta en la portada de ${esc(r.website)}, dentro de &lt;head&gt;:</p>
      <code class="tok">&lt;meta name="pacerpro-verificacion" content="${esc(r.webToken)}"&gt;</code>
      <div class="row"><button type="button" data-checkweb>Comprobar mi web</button><button type="button" class="ghost" data-copy="${esc(`<meta name="pacerpro-verificacion" content="${r.webToken}">`)}">Copiar etiqueta</button></div>
      <details><summary>Prefiero subir un archivo</summary><p>Sube /pacerpro-verificacion.txt a tu web con este texto dentro:</p><code class="tok" style="margin-top:8px">${esc(r.webToken)}</code></details>`)}
    ${step(r.status === 'verificada', r.status === 'verificada' ? 'Revisión terminada' : 'Revisión', r.status === 'verificada' ? '' : `<p class="meta">${r.emailMatchesWebsite
    ? 'Será automática, porque tu correo es del dominio de la web.'
    : 'El equipo de PacerPro la hará a mano en 1 o 2 días, porque tu correo no es del dominio de la web.'}</p>`)}
   </ol></section>
   <section class="side">${r.status === 'verificada' ? '<h2>Todo listo</h2><p>Publica el ritmo que necesitas.</p><div><a class="btn" href="#publicar">Publicar oferta</a></div>'
    : '<details><summary>Por qué pedimos estos datos</summary><p>Los corredores van a viajar y a correr para ti. Así saben que la carrera existe y que quien la registra la organiza.</p></details>'}</section></div>`;
};

VIEWS.ofertas = async () => (ME.user.role === 'race' ? raceOffers() : runnerOffers());

function candidate(a, o) {
  const action = a.status === 'elegida' ? `<span class="chosen">Elegida</span><button class="ghost" data-unpick="${a.id}" aria-label="Deshacer la elección de ${esc(a.name)}">Deshacer</button>`
    : a.status === 'pendiente' && o.filled < o.spots ? `<button data-pick="${a.id}" aria-label="Elegir a ${esc(a.name)}">Elegir</button>`
      : `<span class="meta">${a.status === 'no seleccionada' ? 'No seleccionada' : 'Pendiente'}</span>`;
  return `<li><div><b>${esc(a.name)}</b><p class="meta">${esc(a.city)}${a.club ? `, ${esc(a.club)}` : ''}</p>
     <p class="fit ok">Cumple la marca, comprobado el ${fdate(a.checked_at)}</p>
     ${a.message ? `<p>«${esc(a.message)}»</p>` : ''}</div><div class="do">${action}</div></li>`;
}

async function raceOffers() {
  const { offers } = await api('/race/offers');
  const warn = subOn() ? '' : `<div class="banner">Tu suscripción no está activa y los corredores no ven tus ofertas. <a href="#suscripcion">Activar suscripción</a></div>`;
  if (!offers.length) return `<h1>Mis ofertas</h1>${warn}${ME.race.status === 'verificada' ? empty('Publica tu primera oferta y verás aquí quién se apunta.', '#publicar', 'Publicar oferta') : empty('Podrás publicar ofertas cuando tu carrera esté verificada.', '#verificacion', 'Ver verificación')}`;
  return `<h1>Mis ofertas</h1>${warn}<div class="list">${offers.map((o) => `<article class="offer">
   ${flag(o)}
   <div class="body"><h2>Liebre de ${ft(o.target_s)}</h2><p class="meta">${esc(dname(o))}</p>
    <p><span class="pips" aria-hidden="true">${Array.from({ length: o.spots }, (_, i) => `<i class="${i < o.filled ? 'on' : ''}"></i>`).join('')}</span>${o.filled} de ${pl(o.spots, 'plaza cubierta', 'plazas cubiertas')}</p>
    ${o.extras ? `<p class="meta">Incluye: ${esc(o.extras)}</p>` : ''}</div>
   ${pay(o)}
   ${o.applicants.length ? `<ul class="cands">${o.applicants.map((a) => candidate(a, o)).join('')}</ul>` : '<p class="meta act">Aún no hay solicitudes.</p>'}
   <div class="foot"><button class="quiet" data-del="${o.id}">Retirar oferta</button></div></article>`).join('')}</div>`;
}

VIEWS.publicar = async () => {
  const r = ME.race;
  if (r.status !== 'verificada') return `<h1>Publicar oferta</h1>${empty('Podrás publicar ofertas cuando tu carrera esté verificada.', '#verificacion', 'Ver verificación')}`;
  const trail = r.modality === 'trail';
  const num = (id, label, attrs) => field(id, label, `type="number" inputmode="numeric" autocomplete="off" ${attrs}`);
  const dist = trail
    ? `${field('km', 'Distancia (km)', 'type="number" inputmode="decimal" min="3" max="200" step="0.1" value="21" required')}${num('dplus', 'Desnivel positivo (m)', 'min="0" step="10" value="1000"')}`
    : `<div class="f"><label for="distance">Distancia</label><select id="distance" name="distance">${r.distances.map((d) => `<option value="${d}">${esc(D()[d].name)}</option>`).join('')}</select></div>`;
  return `<h1>Publicar oferta</h1>${subBanner('publicar ofertas')}<div class="split"><form data-form="offer">
    <div class="grid2">${dist}
    ${field('target', 'Tiempo objetivo', 'autocomplete="off" placeholder="40:00 o 1:30:00…" value="' + (trail ? '2:30:00' : '40:00') + '" required')}
    ${num('margin', 'Margen extra exigido (segundos)', 'min="0" step="15" value="0"')}
    ${num('spots', 'Plazas', 'min="1" max="20" value="2"')}
    ${num('eur', 'Pago (€)', 'min="0" step="10" value="60"')}
    ${num('nights', 'Noches de hotel', 'min="0" max="5" value="1"')}</div>
    ${field('extras', 'Extras (opcional)', 'autocomplete="off" placeholder="Dorsal, camiseta, comida…"')}
    <div class="f"><label for="notes">Notas (opcional)</label><textarea id="notes" name="notes" rows="2"></textarea></div>
    ${errBox}<button type="submit">Publicar oferta</button></form>
   <section class="side stick"><h2>Así la verán los corredores</h2><div id="card"></div><p id="preview" class="st"></p>
    <details><summary>Quién podrá solicitarla</summary>
    <p>${trail
    ? 'Corredores con una carrera de trail en los últimos 12 meses, de al menos el 70 % de esta distancia y con un ritmo por km esfuerzo (km + desnivel/100) igual o mejor que el de tu objetivo.'
    : 'Corredores con una carrera de esta distancia en los últimos 12 meses y un tiempo igual o mejor que el objetivo menos el margen.'}</p>
    <p>Por las condiciones de Strava, verás quién cumple, pero no sus tiempos.</p></details></section></div>`;
};

function pubPreview() {
  const p = $('preview'), f = document.querySelector('[data-form=offer]');
  if (!p || !f) return;
  const t = parseTime(f.target.value), r = ME.race;
  if (!t) { $('card').innerHTML = ''; p.textContent = 'Escribe un tiempo como 40:00 o 1:30:00.'; return; }
  const o = { modality: r.modality, distance: f.km ? 'trail' : f.distance.value, km: f.km ? Number(f.km.value) : 0, dplus: f.dplus ? Number(f.dplus.value || 0) : 0, target_s: t, eur: Number(f.eur.value) || 0, nights: Number(f.nights.value) || 0, extras: f.extras.value, notes: f.notes.value, spots: Number(f.spots.value) || 1, race_name: r.name, city: r.city, race_date: r.date };
  $('card').innerHTML = `<article class="offer">${offerHead(o)}</article>`;
  const km = f.km ? o.km + o.dplus / 100 : D()[o.distance].km;
  const lim = t - (Number(f.margin.value) || 0), s = Math.round(lim / km);
  p.textContent = lim > 0 && km > 0 ? `Pides una marca de ${ft(lim)} o menos, a ${ft(s)} por km${f.km ? ' esfuerzo' : ''}.` : 'El margen no puede ser mayor que el tiempo objetivo.';
}
function parseTime(v) { const p = String(v).trim().split(':'); if (!p.length || p.length > 3 || p.some((x) => !/^\d+$/.test(x))) return null; const n = p.map(Number); return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 60; }

// ---------------- Vistas de corredor ----------------

const offerHead = (o) => `${flag(o)}
   <div class="body"><h3>${esc(o.race_name)}</h3><p class="meta">${esc(o.city)}, ${fdate(o.race_date)}</p>
    <p class="meta">${esc(dname(o))}, ${pl(o.spots, 'plaza', 'plazas')}</p>
    ${o.extras ? `<p class="meta">Incluye: ${esc(o.extras)}</p>` : ''}${o.notes ? `<p>${esc(o.notes)}</p>` : ''}</div>${pay(o)}`;

const APP_ST = { elegida: ['ok', '¡Te han elegido!'], 'no seleccionada': ['', 'No seleccionada esta vez'], pendiente: ['', 'Solicitud enviada, pendiente de respuesta'] };
const appStatus = (st) => { const [c, t] = APP_ST[st] || ['', esc(st)]; return `<div class="st ${c}">${t}</div>`; };

async function runnerOffers() {
  const { offers } = await api('/offers');
  const on = ME.runner.connected;
  const warn = on ? subBanner('solicitar puestos') : `<div class="banner">Conecta tu Strava para saber qué ofertas puedes solicitar. <a href="#perfil">Conectar Strava</a></div>`;
  if (!offers.length) return `<h1>Se busca liebre</h1>${warn}${empty('Ahora mismo no hay ofertas abiertas. Vuelve en unos días.')}`;
  const act = (o) => {
    if (o.application) return appStatus(o.application.status);
    if (o.filled >= o.spots || !on) return '';
    if (!o.eligible) return `<p class="fit no">${esc(o.why)}</p>`;
    return `<p class="fit ok">${esc(o.why)}</p>${subOn() ? `<details><summary>Añadir un mensaje</summary><label for="m${o.id}">Mensaje para la organización</label><textarea id="m${o.id}" rows="2" maxlength="500"></textarea></details>
      <button data-apply="${o.id}" aria-label="Solicitar puesto en ${esc(o.race_name)}, ${ft(o.target_s)}">Solicitar puesto</button>` : ''}`;
  };
  const groups = [['Puedes solicitar', []], [on ? 'Te falta marca' : 'Ofertas abiertas', []], ['Ya solicitadas', []], ['Plazas cubiertas', []]];
  for (const o of offers) groups[o.application ? 2 : o.filled >= o.spots ? 3 : o.eligible ? 0 : 1][1].push(o);
  return `<h1>Se busca liebre</h1>${warn}${groups.filter((g) => g[1].length).map(([t, os]) => `<section class="group"><h2>${t}</h2><div class="list">${os.map((o) => {
    const a = act(o);
    return `<article class="offer">${offerHead(o)}${a ? `<div class="act">${a}</div>` : ''}</article>`;
  }).join('')}</div></section>`).join('')}`;
}

VIEWS.solicitudes = async () => {
  const { applications } = await api('/applications');
  if (!applications.length) return `<h1>Mis solicitudes</h1>${empty('Cuando solicites un puesto, verás aquí la respuesta de la carrera.', '#ofertas', 'Ver ofertas')}`;
  return `<h1>Mis solicitudes</h1><div class="list">${applications.map((a) => `<article class="offer">${flag(a)}
   <div class="body"><h2>${esc(a.race_name)}</h2><p class="meta">${esc(a.city)}, ${fdate(a.race_date)}</p><p class="meta">${esc(dname(a))}</p><p class="meta">Enviada el ${fdate(a.created_at)}</p></div>
   <div class="act">${appStatus(a.status)}
   ${a.status === 'pendiente' ? `<button class="ghost" data-withdraw="${a.id}" aria-label="Retirar solicitud a ${esc(a.race_name)}">Retirar solicitud</button>` : ''}</div></article>`).join('')}</div>`;
};

VIEWS.perfil = async () => {
  const rn = ME.runner, rs = ME.results || [];
  const strava = !rn.connected ? (ME.config.stravaConfigured
    ? `<div class="box"><h2>Conecta tu Strava</h2><p>Leeremos solo tus actividades de tipo Carrera del último año, también las privadas. Usa la misma cuenta que <a href="${esc(rn.stravaUrl)}" target="_blank" rel="noopener">tu enlace</a>.</p>
       <a class="btn strava" href="/api/strava/connect">Conectar con Strava</a></div>`
    : `<div class="box"><h2>Conecta tu Strava</h2><p>Modo demostración: faltan las claves de Strava, así que simulamos tu historial.</p>
       <div style="width:100%"><label for="lvl">Historial a simular</label><select id="lvl"><option value="33">Élite (10 km en 33:00)</option><option value="38" selected>Avanzado (10 km en 38:00)</option><option value="42">Popular rápido (10 km en 42:00)</option><option value="48">Popular (10 km en 48:00)</option><option value="0">Sin carreras en el último año</option></select></div>
       <button class="strava" data-demo>Simular conexión</button></div>`)
    : `<div class="st ok" style="margin-top:18px">Strava conectado${rn.demo ? ' (demostración)' : ''}${rn.lastSync ? `, actualizado el ${fdate(rn.lastSync)}` : ''}</div>
     <h2 style="margin-top:32px">Tus carreras del último año</h2>
     ${rs.length ? `<ul class="results">${rs.map((r) => `<li><div>${esc(r.name)}<p class="meta">${r.sport_type === 'TrailRun' ? 'Trail, ' : ''}${(r.distance_m / 1000).toLocaleString('es-ES', { maximumFractionDigits: 2 })} km${r.elevation_m > 100 ? ` con ${nf(Math.round(r.elevation_m))} m de desnivel` : ''}, ${fdate(r.start_date)}</p></div><b>${ft(r.elapsed_s)}</b></li>`).join('')}</ul>` : '<p style="margin:12px 0">No hay actividades de tipo Carrera en el último año. En Strava, edita la actividad y pon «Carrera» en el tipo de entrenamiento.</p>'}
     <p class="note">Solo tú ves estos tiempos. A las carreras les decimos si cumples.</p>
     <div class="row" style="margin-top:18px">${rn.demo ? '' : '<button class="ghost" data-sync>Actualizar desde Strava</button>'}<button class="ghost" data-disc>Desconectar Strava</button></div>`;
  return `<div class="split"><section><h1>${esc(ME.user.name)}</h1><p class="meta">@${esc(ME.user.username)}<br>${esc(rn.city)}${rn.club ? `, ${esc(rn.club)}` : ''}<br><a href="${esc(rn.stravaUrl)}" target="_blank" rel="noopener">Perfil de Strava</a></p>${strava}</section>
   <section class="side"><details><summary>Cómo comprobamos tu marca</summary>
    <p>Miramos tus actividades de tipo Carrera del último año. Si tu mejor marca es igual o mejor que la que pide la oferta, puedes solicitarla.</p>
    <p>En ruta y pista comparamos la misma distancia, de −2 % a +5 % por el GPS. En trail comparamos el ritmo por km esfuerzo, que suma el desnivel.</p></details></section></div>`;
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
     <div class="row"><button class="ghost" data-subscribe>${demo ? 'Activar ya (demostración)' : 'Dejarla activada ya'}</button></div>
     <p class="note">${demo ? 'El servidor aún no tiene las claves de Stripe.' : `Si la activas ahora, Stripe guarda tu tarjeta y el primer cobro de ${eur(s.priceCents)} será al terminar el periodo gratis. Puedes cancelar antes sin pagar nada.`}</p>`;
  } else if (s.active) {
    const until = s.currentPeriodEnd ? fdate(s.currentPeriodEnd) : '';
    box = `<div class="st ok">Suscripción activa${s.demo ? ' (demostración, sin cobro)' : ''}.${until ? (s.cancelAtPeriodEnd ? ` Se cancela el ${until}.` : ` Próxima renovación: ${until}.`) : ''}</div>
     <div class="row"><button class="ghost" data-portal>${demo ? 'Cancelar suscripción (demostración)' : 'Gestionar pago o cancelar'}</button></div>`;
  } else {
    box = `${s.status !== 'none' ? `<div class="st no">Estado: ${esc(STATUS[s.status] || s.status)}</div>` : ''}
     <div class="row"><button data-subscribe>${demo ? 'Activar (demostración)' : `Suscribirme por ${eur(s.priceCents)} al mes`}</button>
     ${s.status !== 'none' && !s.demo && !demo ? '<button class="ghost" data-portal>Ver mis pagos</button>' : ''}</div>
     ${demo ? '<p class="note">El servidor aún no tiene las claves de Stripe, así que la suscripción se activa sin cobrar para poder probar.</p>' : '<p class="note">El pago se hace en Stripe. Puedes cancelar cuando quieras desde aquí.</p>'}`;
  }
  return `<div class="split"><section><h1>Suscripción ${race ? 'para carreras' : 'para corredores'}</h1>
   <p class="price">${eur(s.priceCents)} <small>al mes</small></p><p class="meta">Pago mensual, sin permanencia.${trialText(s.trialDays)}</p>
   <div class="box">${box}</div></section>
   <section class="side"><h2>Qué incluye</h2><ul class="perks">${perks.map((p) => `<li>${p}</li>`).join('')}</ul></section></div>`;
};

// ---------------- Administración ----------------

VIEWS.admin = async () => {
  const { races } = await api('/admin/races');
  const ST = { verificada: ['ok', 'Verificada'], rechazada: ['no', 'Rechazada'], pendiente: ['', 'Pendiente de revisar'] };
  const check = (ok, yes, no) => `<p class="fit ${ok ? 'ok' : 'no'}">${ok ? yes : no}</p>`;
  return `<h1>Carreras registradas</h1>${races.length ? `<div class="list">${races.map((r) => `<article class="offer" style="grid-template-columns:minmax(0,1fr)"><div class="body"><h2>${esc(r.name)}</h2>
   <p class="meta">${esc(MOD()[r.modality].name)}, ${esc(r.city)}, ${fdate(r.date)}</p>
   <p>${esc(r.organizer)}, ${esc(r.taxId)}<br>${esc(r.contact)}, ${esc(r.email)}<br><a href="${esc(r.website)}" target="_blank" rel="noopener">${esc(r.website)}</a></p>
   ${check(r.emailVerified, 'Correo confirmado', 'Correo sin confirmar')}${check(r.emailMatchesWebsite, 'El correo es del dominio de la web', 'El correo no es del dominio de la web')}${check(r.webVerified, 'Web comprobada', 'Web sin comprobar')}</div>
   <div class="st ${ST[r.status][0]}">${ST[r.status][1]}${r.reviewNote ? `. ${esc(r.reviewNote)}` : ''}</div>
   <div class="row">${r.status === 'verificada' ? '' : `<button data-review="${r.id}" data-status="verificada">Verificar</button>`}${r.status === 'rechazada' ? '' : `<button class="ghost" data-review="${r.id}" data-status="rechazada">Rechazar</button>`}</div></article>`).join('')}</div>` : empty('No hay carreras registradas.')}`;
};

// ---------------- Eventos ----------------

const formData = (f) => Object.fromEntries(new FormData(f).entries());
// Lleva el foco al campo del que habla el error del servidor.
const ERR_FIELD = [[/usuario/i, 'username'], [/correo/i, 'email'], [/contraseña/i, 'password'], [/tu nombre/i, 'name'], [/nombre de la carrera/i, 'rname'], [/ciudad/i, 'city'], [/fecha/i, 'date'], [/CIF/, 'taxId'], [/entidad/i, 'organizer'], [/web oficial/i, 'website'], [/strava/i, 'stravaUrl'], [/código/i, 'code'], [/margen/i, 'margin'], [/tiempo/i, 'target'], [/distancia del trail/i, 'km']];
function showErr(f, e) {
  const el = f.querySelector('.err'); if (!el) return toast(e.message);
  el.textContent = e.message;
  const input = ERR_FIELD.filter(([re]) => re.test(e.message)).map(([, n]) => f.querySelector(`#${n}`)).find(Boolean);
  if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); } else el.scrollIntoView({ block: 'center' });
}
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
  f.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  const er = f.querySelector('.err'); if (er) er.textContent = '';
  const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try { await SUBMIT[f.dataset.form](f); } catch (err) { showErr(f, err); } finally { if (btn) btn.disabled = false; }
});

document.addEventListener('input', (e) => { if (e.target.closest('[data-form=offer]')) pubPreview(); });
document.addEventListener('change', (e) => { if (e.target.name === 'modality') $('dists').innerHTML = raceDistances(e.target.value); });

const CLICK = {
  skip() { $('view').focus(); },
  async copy(el) { await navigator.clipboard.writeText(el.dataset.copy); toast('Etiqueta copiada.'); },
  flag(el) { paintFlag(Number(el.dataset.flag)); },
  async logout() { await api('/logout', { method: 'POST' }); await refresh(); go('#'); },
  async resend() { await api('/email/send-code', { method: 'POST' }); toast('Código reenviado.'); },
  async checkweb() { const r = await api('/race/check-website', { method: 'POST' }); await refresh(); render(); toast(r.verified ? 'Web comprobada. ¡Carrera verificada!' : 'Web comprobada.'); },
  async pick(el) { await api(`/race/applications/${el.dataset.pick}/pick`, { method: 'POST' }); render(); },
  async unpick(el) { await api(`/race/applications/${el.dataset.unpick}/unpick`, { method: 'POST' }); render(); },
  async del(el) {
    if (!await ask('¿Retirar esta oferta?', 'Los corredores dejarán de verla y perderás sus solicitudes.', 'Retirar oferta')) return;
    await api(`/race/offers/${el.dataset.del}`, { method: 'DELETE' }); render(); toast('Oferta retirada.');
  },
  async demo() { await api('/strava/demo', { body: { level: Number($('lvl').value) } }); await refresh(); render(); toast('Strava simulado: carreras importadas.'); },
  async sync() { const r = await api('/strava/sync', { method: 'POST' }); await refresh(); render(); toast(`Actualizado: ${pl(r.races, 'carrera', 'carreras')}.`); },
  async disc() {
    if (!await ask('¿Desconectar Strava?', 'Borraremos tus carreras de PacerPro y no podrás solicitar puestos hasta que vuelvas a conectarlo.', 'Desconectar Strava')) return;
    await api('/strava/disconnect', { method: 'POST' }); await refresh(); render(); toast('Strava desconectado y tus carreras borradas de PacerPro.');
  },
  async subscribe() {
    const r = await api('/billing/checkout', { method: 'POST' });
    if (r.url) { location.href = r.url; return; }
    await refresh(); render(); toast('Suscripción activada (demostración).');
  },
  async portal() {
    if (!ME.config.billingConfigured && !await ask('¿Cancelar la suscripción?', '', 'Cancelar suscripción')) return;
    const r = await api('/billing/portal', { method: 'POST' });
    if (r.url) { location.href = r.url; return; }
    await refresh(); render(); toast('Suscripción cancelada (demostración).');
  },
  async apply(el) { const m = $('m' + el.dataset.apply); await api(`/offers/${el.dataset.apply}/apply`, { body: { message: m ? m.value : '' } }); render(); toast('Solicitud enviada.'); },
  async withdraw(el) {
    if (!await ask('¿Retirar tu solicitud?', 'La carrera dejará de verla.', 'Retirar solicitud')) return;
    await api(`/applications/${el.dataset.withdraw}`, { method: 'DELETE' }); render(); toast('Solicitud retirada.');
  },
  async review(el) {
    let note = '';
    if (el.dataset.status === 'rechazada') {
      const r = await ask('¿Rechazar esta carrera?', '', 'Rechazar carrera', true);
      if (!r) return;
      note = r.note;
    }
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

// ---------------- Portada ----------------

// Banderas de ejemplo: al elegir una, el asfalto dice a qué ritmo corre esa liebre.
const FLAGS = [
  { mod: 'ruta', t: 2400, km: 10, label: '10 km', where: 'en 10 km', h: 330 },
  { mod: 'pista', t: 960, km: 5, label: '5000 m', where: 'en 5000 m en pista', h: 270 },
  { mod: 'ruta', t: 5400, km: 21.0975, label: 'Media', where: 'en media maratón', h: 380 },
  { mod: 'trail', t: 11400, km: 24, label: '24 km', where: 'en un trail de 24 km', h: 300 },
  { mod: 'ruta', t: 3000, km: 10, label: '10 km', where: 'en 10 km', h: 350 },
];
function paintFlag(i) {
  const f = FLAGS[i];
  document.querySelectorAll('[data-flag]').forEach((b, n) => b.setAttribute('aria-pressed', n === i));
  $('paint').textContent = `Liebre de ${ft(f.t)} ${f.where}: a ${ft(f.t / f.km)} el kilómetro`.replace(/(\d) (?=km|m )/g, '$1\u00a0');
}
$('flags').innerHTML = FLAGS.map((f, i) => `<button type="button" class="flag ${f.mod}${f.t >= 3600 ? ' long' : ''}" data-flag="${i}" style="--h:${f.h};--i:${i}"><b>${ft(f.t)}</b><span>${f.label}</span></button>`).join('');
paintFlag(0);

refresh().then(render).catch((e) => { document.body.innerHTML = `<p style="padding:24px">No se pudo conectar con el servidor: ${esc(e.message)}</p>`; });
