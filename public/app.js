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
const para = (o) => o.distance === 'trail' ? `${nf(o.km)}&nbsp;km de trail` : esc(dname(o).replace(/^M/, 'm').replace(/ (?=km|m$)/, '\u00a0'));

// Liebre del cartel. x, y y escala dentro del SVG que la contiene.
const hare = (x, y, k, fill, tail, turn = '') => `<g transform="translate(${x} ${y}) ${turn} scale(${k})" fill="${fill}" stroke="${fill}" stroke-linecap="round" stroke-linejoin="round"><path d="M-62 6C-60-26-20-36 14-26 34-20 46-22 58-34 66-46 86-48 98-36 108-28 112-20 104-14 92-8 80-6 70 2 58 20 34 26 8 24-10 24-20 34-38 32-56 30-64 20-62 6Z" stroke="none"/><path d="M72-40C54-58 30-76 8-80 14-64 40-44 64-34ZM82-42C72-64 54-88 34-98 34-80 54-54 72-38Z" stroke="none"/><path d="M-40 22C-58 30-74 40-104 38M-30 26C-44 44-60 54-88 58M44 14C66 22 84 22 108 10M34 18C54 34 76 38 100 32" fill="none" stroke-width="11"/><circle cx="-64" cy="-4" r="10" fill="${tail}" stroke="none"/><circle cx="86" cy="-32" r="3.6" fill="${tail}" stroke="none"/></g>`;

// Ilustración de cada modalidad: ciudad, pista o monte. Va pegada a la derecha del cartel.
const ART = {
  ruta: `<circle cx="112" cy="62" r="46" fill="#f2541b"/><path d="M16 160V88h22V68h28v24h16V48l13-15 13 15v44h16V62h22v40h40v58z" fill="#b8402a"/><path d="M-900 138Q-200 92 200 130V160H-900z" fill="#0e5140"/>${hare(96, 122, 0.46, '#5b2a1e', '#fff')}`,
  pista: `<g fill="none" stroke="#fff" stroke-width="3.5">${[0, 1, 2, 3].map((i) => `<rect x="${20 + i * 17}" y="${14 + i * 17}" width="300" height="${132 - i * 34}" rx="${66 - i * 17}"/>`).join('')}</g>${hare(118, 24, 0.24, '#ffd23f', '#8f2815', 'scale(-1 1)')}`,
  trail: '<path d="M0 160L92 34l30 42 22-18 90 102z" fill="#0e5140"/><path d="M92 34L74 59l13-6 11 11 10-7z" fill="#fff"/>',
};
const poster = (o, tag = 'h2') => `<div class="poster ${modOf(o)}"><svg viewBox="0 0 200 160" aria-hidden="true">${ART[modOf(o)]}</svg><${tag}><b>${ft(o.target_s)}</b><span>${o.distance === 'trail' ? `${nf(o.km)} km de trail` : esc(dname(o))}</span></${tag}></div>`;

// Logo de la carrera, o sus iniciales si aún no lo ha subido.
const initials = (n) => String(n).split(/\s+/).filter((w) => !/^(de|del|la|las|el|los|y|e|i)$/i.test(w)).slice(0, 2).map((w) => (/^\d/.test(w) ? w.slice(0, 3) : w[0])).join(' ').replace(/^(\D) (\D)$/, '$1$2').split(' ')[0].toUpperCase();
const logo = (name, url, mod) => url ? `<img class="logo" src="${esc(url)}" alt="" width="58" height="58" loading="lazy">` : `<span class="logo ${mod}" aria-hidden="true">${esc(initials(name))}</span>`;

const COIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.8a4.3 4.3 0 1 0 0 6.4M7.5 11h5M7.5 13.5h5"/></svg>';
const BED = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5v14M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11.5" r="1.8"/></svg>';
const perks = (o) => o.eur || o.nights ? `<span class="perks">${o.eur ? `<span>${COIN}<span class="sr">Pago: </span>${euros(o.eur)}</span>` : ''}${o.nights ? `<span>${BED}<span class="sr">Hotel: </span>${pl(o.nights, 'noche', 'noches')}</span>` : ''}</span>` : '';

// Fila de la lista de ofertas: logo, carrera, para qué se busca la liebre, y símbolos de pago y hotel.
const rowBody = (o) => `${logo(o.race_name, o.logoUrl, modOf(o))}<span class="txt"><strong>${esc(o.race_name)}</strong><span>Liebre de <b>${ft(o.target_s)}</b> en ${para(o)}</span><span class="meta">${esc(o.city)}, ${fdate(o.race_date)}</span>${perks(o)}</span>`;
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
  cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10.5h16M9 3v4M15 3v4"/>',
  flag: '<path d="M5 21V3c9 0 14 4 14 11H5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  sent: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-6 8-6s8 2 8 6"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};
const TABS = {
  race: [['verificacion', 'Verificación', 'check'], ['ofertas', 'Ofertas', 'flag'], ['calendario', 'Calendario', 'cal'], ['publicar', 'Publicar', 'plus'], ['suscripcion', 'Suscripción', 'card']],
  runner: [['ofertas', 'Ofertas', 'flag'], ['calendario', 'Calendario', 'cal'], ['solicitudes', 'Solicitudes', 'sent'], ['perfil', 'Perfil', 'user'], ['suscripcion', 'Suscripción', 'card']],
  admin: [['admin', 'Revisar', 'list']],
};

let shown = null; // pantalla visible: al cambiar de pantalla se sube arriba; al refrescar la misma, no
function show(key, html) {
  const focused = shown === key && document.activeElement?.id; // al refrescar, el foco vuelve al mismo control
  $('view').innerHTML = html;
  const h = $('view').querySelector('h1');
  document.title = h ? `${h.textContent} | PacerPro` : 'PacerPro';
  if (shown !== null && shown !== key) scrollTo(0, 0);
  if (shown !== null) ((focused && $(focused)) || $('view')).focus({ preventScroll: true });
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
  const detail = r === 'oferta' && user.role === 'runner'; // ficha dentro de «Ofertas»
  const tab = detail ? 'ofertas' : tabs.some((t) => t[0] === r) ? r : tabs[0][0];
  const key = detail ? `oferta-${q.get('id')}` : tab;
  $('who').innerHTML = `<span>${esc(user.name)}</span><button class="quiet" data-logout>Salir</button>`;
  $('nav').innerHTML = tabs.map(([k, n, i]) => `<a href="#${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[i]}</svg>${n}</a>`).join('');
  if (shown !== key) $('view').innerHTML = '<p class="meta">Cargando…</p>';
  let html;
  try { html = await (detail ? offerView(q.get('id')) : VIEWS[tab](q)); } catch (e) { html = `<div class="st no">${esc(e.message)}</div>`; }
  show(key, html);
  if (tab === 'publicar') pubPreview();
  if (tab === 'calendario' && q.get('dia')) { // en el móvil las carreras del día quedan debajo del calendario
    const ag = document.querySelector('.agenda');
    if (ag && ag.getBoundingClientRect().top > innerHeight * 0.7) ag.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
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
    <div id="dists">${raceDistances(mods[0][0])}</div>
    <div class="f"><label for="logo">Logo (opcional)</label><input id="logo" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="logoN"><p class="note" id="logoN">Saldrá junto a tus ofertas. Puedes añadirlo después.</p></div></div></fieldset>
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
  let n = 0;
  const step = (ok, title, body) => `<li class="${ok ? 'ok' : ''}"><span class="ic" role="img" aria-label="${ok ? 'Hecho' : 'Pendiente'}">${(n++, ok ? TICK : n)}</span><h2>${title}</h2>${body ? `<div>${body}</div>` : ''}</li>`;
  const status = { verificada: ['ok', 'Carrera verificada. Ya puedes publicar ofertas.'], pendiente: ['', 'Completa los pasos pendientes para publicar ofertas.'], rechazada: ['no', 'Verificación rechazada.'] }[r.status];
  const dists = r.distances.map((d) => esc(D()[d]?.name || d)).join(', ');
  return `<div class="split"><section><h1>${esc(r.name)}</h1>
   <div class="logoedit">${logo(r.name, r.logoUrl, r.modality)}<div class="row"><label class="btn ghost">${r.logoUrl ? 'Cambiar logo' : 'Subir logo'}<input class="sr" type="file" accept="image/png,image/jpeg,image/webp" data-logo></label>${r.logoUrl ? '<button class="quiet" data-nologo>Quitar</button>' : ''}</div></div>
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
    : '<details><summary>Por qué pedimos estos datos</summary><p>Los corredores van a viajar y a correr para ti. Así saben que la carrera existe y que quien la registra la organiza.</p></details>'}</section></div>
   <svg class="hill" viewBox="0 0 390 130" aria-hidden="true"><path d="M0 96Q150 30 390 92V130H0z" fill="#0e5140"/>${hare(285, 52, 0.6, '#8a3a22', '#fff')}</svg>`;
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
  return `<h1>Mis ofertas</h1>${warn}<div class="cards">${offers.map((o) => `<article class="card">
   ${poster({ ...o, modality: ME.race.modality })}
   <div class="in"><p class="lead">${o.filled} de ${pl(o.spots, 'plaza cubierta', 'plazas cubiertas')}</p>
    ${perks(o)}${o.extras ? `<p class="meta">Incluye: ${esc(o.extras)}</p>` : ''}
   ${o.applicants.length ? `<ul class="cands">${o.applicants.map((a) => candidate(a, o)).join('')}</ul>` : '<p class="meta">Aún no hay solicitudes.</p>'}
   <button class="quiet out" data-del="${o.id}" aria-label="Retirar oferta de ${ft(o.target_s)}">Retirar oferta</button></div></article>`).join('')}</div>`;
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
  const o = { modality: r.modality, distance: f.km ? 'trail' : f.distance.value, km: f.km ? Number(f.km.value) : 0, dplus: f.dplus ? Number(f.dplus.value || 0) : 0, target_s: t, eur: Number(f.eur.value) || 0, nights: Number(f.nights.value) || 0, extras: f.extras.value, notes: f.notes.value, spots: Number(f.spots.value) || 1, race_name: r.name, city: r.city, race_date: r.date, logoUrl: r.logoUrl };
  $('card').innerHTML = `<div class="rows"><div class="item">${rowBody(o)}</div></div>`;
  const km = f.km ? o.km + o.dplus / 100 : D()[o.distance].km;
  const lim = t - (Number(f.margin.value) || 0), s = Math.round(lim / km);
  p.textContent = lim > 0 && km > 0 ? `Pides una marca de ${ft(lim)} o menos, a ${ft(s)} por km${f.km ? ' esfuerzo' : ''}.` : 'El margen no puede ser mayor que el tiempo objetivo.';
}
function parseTime(v) { const p = String(v).trim().split(':'); if (!p.length || p.length > 3 || p.some((x) => !/^\d+$/.test(x))) return null; const n = p.map(Number); return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 60; }

// ---------------- Vistas de corredor ----------------

const APP_ST = { elegida: ['ok', '¡Te han elegido!'], 'no seleccionada': ['', 'No seleccionada esta vez'], pendiente: ['', 'Solicitud enviada, pendiente de respuesta'] };
const appStatus = (st) => { const [c, t] = APP_ST[st] || ['', esc(st)]; return `<div class="st ${c}">${t}</div>`; };

async function runnerOffers() {
  const { offers } = await api('/offers');
  const on = ME.runner.connected;
  const warn = on ? subBanner('solicitar puestos') : `<div class="banner">Conecta tu Strava para saber qué ofertas puedes solicitar. <a href="#perfil">Conectar Strava</a></div>`;
  if (!offers.length) return `<h1>Se busca liebre</h1>${warn}${empty('Ahora mismo no hay ofertas abiertas. Vuelve en unos días.')}`;
  const groups = [['Puedes solicitar', []], [on ? 'Te falta marca' : 'Ofertas abiertas', []], ['Ya solicitadas', []], ['Plazas cubiertas', []]];
  for (const o of offers) groups[o.application ? 2 : o.filled >= o.spots ? 3 : o.eligible ? 0 : 1][1].push(o);
  return `<h1 class="sr">Se busca liebre</h1>${warn}${groups.filter((g) => g[1].length).map(([t, os]) => `<section class="group"><h2>${t}</h2><ul class="rows">${os.map((o) => `<li><a class="item" href="#oferta?id=${o.id}">${rowBody(o)}</a></li>`).join('')}</ul></section>`).join('')}`;
}

async function offerView(id) {
  const o = (await api('/offers')).offers.find((x) => String(x.id) === id);
  if (!o) return `<h1>Oferta no disponible</h1>${empty('La carrera la ha retirado o ya ha pasado.', '#ofertas', 'Ver ofertas')}`;
  let act;
  if (o.application) act = `${appStatus(o.application.status)}<a class="btn ghost" href="#solicitudes">Ver mis solicitudes</a>`;
  else if (o.filled >= o.spots) act = '<div class="st">Las plazas ya están cubiertas.</div>';
  else if (!ME.runner.connected) act = '<div class="st">Conecta tu Strava para saber si puedes solicitarla.</div><a class="btn" href="#perfil">Conectar Strava</a>';
  else if (!o.eligible) act = `<div class="st no">${esc(o.why)}</div>`;
  else if (!subOn()) act = `<div class="st ok">${esc(o.why)}</div>${subBanner('solicitar puestos')}`;
  else act = `<div class="st ok">${esc(o.why)}</div><div><label for="m${o.id}">Mensaje para la organización (opcional)</label><textarea id="m${o.id}" rows="3" maxlength="500"></textarea></div><button data-apply="${o.id}">Solicitar puesto</button>`;
  return `<a class="back" href="#ofertas">Volver a las ofertas</a><article class="card one">${poster(o, 'p')}
   <div class="in"><div class="who2">${logo(o.race_name, o.logoUrl, o.modality)}<div><h1>${esc(o.race_name)}</h1><p class="meta">${esc(MOD()[o.modality].name)}, ${esc(o.city)}, ${fdate(o.race_date)}</p></div></div>
   ${perks(o)}
   <p>${pl(o.spots, 'plaza', 'plazas')}, ${o.applied ? pl(o.applied, 'solicitud', 'solicitudes') : 'sin solicitudes todavía'}${o.distance === 'trail' ? `. ${nf(o.dplus)} m de desnivel positivo` : ''}</p>
   ${o.extras ? `<p>Incluye: ${esc(o.extras)}</p>` : ''}${o.notes ? `<p>${esc(o.notes)}</p>` : ''}
   ${act}</div></article>`;
}

VIEWS.solicitudes = async () => {
  const { applications } = await api('/applications');
  if (!applications.length) return `<h1>Mis solicitudes</h1>${empty('Cuando solicites un puesto, verás aquí la respuesta de la carrera.', '#ofertas', 'Ver ofertas')}`;
  return `<h1>Mis solicitudes</h1><ul class="rows">${applications.map((a) => `<li><div class="item">${rowBody(a)}</div><div class="act">${appStatus(a.status)}
   ${a.status === 'pendiente' ? `<button class="ghost" data-withdraw="${a.id}" aria-label="Retirar solicitud a ${esc(a.race_name)}">Retirar solicitud</button>` : ''}</div></li>`).join('')}</ul>`;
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

// ---------------- Calendario ----------------

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (s) => new Date(s + 'T12:00:00');
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const addMonths = (m, n) => iso(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1, 12)).slice(0, 7);
const monthName = (m) => day(m + '-01').toLocaleDateString('es-ES', { month: 'long' });

// Ilustración de cada mes, con las mismas piezas de los carteles. El título va a la izquierda, sobre el cielo.
const hill = (y, c, k = 40) => `<path d="M-300 ${y + k}Q180 ${y - k} 460 ${y + 6}T1000 ${y - 8}V260H-300z" fill="${c}"/>`;
const sun = (x, y, rad, c = '#f2541b') => `<circle cx="${x}" cy="${y}" r="${rad}" fill="${c}"/>`;
const peaks = (c, snow) => `<path d="M330 250L470 70l52 66 62-92 170 206z" fill="${c}"/>${snow ? '<path d="M470 70l-31 40 19-7 17 15 15-16 13 6zM584 44l-36 54 22-9 18 18 17-20 21 9z" fill="#fff"/>' : ''}`;
const tree = (x, y, c, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-4 0V-34H4V0z" fill="#5b2a1e"/><circle cy="-50" r="27" fill="${c}"/></g>`;
const pine = (x, y, c, k = 1) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0-86L25-46H14L34-10H-34L-14-46H-25z" fill="${c}"/>`;
const stars = '<g fill="#ffe9b0"><circle cx="390" cy="40" r="2.5"/><circle cx="450" cy="84" r="2"/><circle cx="505" cy="28" r="3"/><circle cx="560" cy="70" r="2"/><circle cx="668" cy="34" r="2.5"/><circle cx="345" cy="92" r="2"/></g>';
const town = (c, lit) => `<g transform="translate(70 0)"><path d="M380 250v-84h40v-26h36v34h26v-70l19-22 19 22v70h30v-48h42v32h38v-20h80v112z" fill="${c}"/>${lit ? '<g fill="#ffd23f"><path d="M392 178h9v12h-9zM430 154h9v12h-9zM496 116h10v14h-10zM562 142h9v12h-9zM578 164h9v12h-9zM650 168h9v12h-9z"/></g>' : ''}</g>`;
const sea = (y, c, c2) => `<path d="M-300 ${y}H1000V260H-300z" fill="${c}"/><path d="M390 ${y + 20}h70M500 ${y + 13}h110M560 ${y + 30}h80" stroke="${c2}" stroke-width="4" stroke-linecap="round"/>`;
const dots = (c, y) => [350, 384, 412, 446, 476, 640, 668, 694].map((x, i) => `<circle cx="${x}" cy="${y + (i % 3) * 9}" r="6" fill="${c}"/>`).join('');
const run = (fill = '#5b2a1e', tail = '#fff', y = 194) => hare(570, y, 0.52, fill, tail);
const MONTH_ART = [
  ['#f9c9bd', 0, () => sun(640, 80, 46, '#d5402a') + peaks('#54708a', 1) + hill(206, '#fff') + pine(420, 214, '#0e5140', 0.7) + pine(686, 222, '#0e5140', 0.9) + run('#5b2a1e', '#f9c9bd', 202)],
  ['#cfe6ea', 0, () => sun(640, 66, 36, '#ffd23f') + hill(170, '#8dbb8f') + tree(410, 196, '#f59ab5', 1.1) + tree(480, 190, '#f7b3c8', 0.85) + tree(676, 200, '#f59ab5', 1.25) + hill(214, '#2f7a55') + run()],
  ['#f7a99b', 0, () => sun(610, 84, 52) + hill(150, '#c9573d') + hill(180, '#2f7a55') + hill(218, '#0e5140') + run('#fdeae6', '#0e5140', 200)],
  ['#b9d5dc', 0, () => sun(672, 52, 32, '#ffd23f') + `<g transform="translate(124 0)"><g fill="#fff"><circle cx="452" cy="62" r="26"/><circle cx="486" cy="50" r="33"/><circle cx="522" cy="64" r="25"/><path d="M452 60h70v28h-70z"/></g><path d="M456 104l-7 18M482 104l-7 18M508 104l-7 18M534 104l-7 18" stroke="#3f7f96" stroke-width="4" stroke-linecap="round"/></g>` + hill(168, '#6fae7b') + hill(212, '#1f6b4a') + run()],
  ['#ffd9a0', 0, () => sun(612, 72, 42) + hill(160, '#9cc06a') + tree(680, 184, '#2f7a55', 1.2) + hill(208, '#2f7a55') + dots('#d5402a', 218) + run()],
  ['#ffc46b', 0, () => sun(610, 134, 74) + sea(140, '#1f7f93', '#ffe0a8') + hill(222, '#f3d9a2', 14) + run('#5b2a1e', '#fff', 200)],
  ['#9fdbe0', 0, () => sun(612, 52, 34, '#ffd23f') + sea(134, '#2089a5', '#d9f4f2') + hill(204, '#f6dda6', 16) + '<g transform="translate(330 48) scale(.78)"><path d="M440 214L426 112" stroke="#5b2a1e" stroke-width="6"/><path d="M362 128a66 66 0 0 1 128-18z" fill="#d5402a"/><path d="M404 122a66 66 0 0 1 20-60 66 66 0 0 1 24 54z" fill="#fff"/></g>' + run('#5b2a1e', '#fff', 200)],
  ['#2a2458', 1, () => stars + sun(640, 74, 34, '#ffe9b0') + '<path d="M420 50l54-24M486 108l66-30" stroke="#ffe9b0" stroke-width="3" stroke-linecap="round"/>' + peaks('#443b82') + hill(206, '#171338') + run('#ffd23f', '#171338', 198)],
  ['#f8c48e', 0, () => sun(636, 70, 42, '#d5402a') + hill(156, '#b9803f') + hill(194, '#6b2f4e') + '<g fill="none" stroke="#8fb25c" stroke-width="7" stroke-linecap="round" stroke-dasharray="1 15"><path d="M330 208Q520 170 710 184M330 226Q520 190 710 204"/></g>' + run('#fdeae6', '#6b2f4e', 176)],
  ['#f6d7b0', 0, () => sun(626, 62, 34, '#d5402a') + hill(166, '#c98a3c') + tree(420, 200, '#d5602a', 1.25) + tree(490, 190, '#e39a2c', 0.95) + tree(680, 200, '#b8361e', 1.3) + hill(214, '#7a4a24') + run('#fdeae6', '#7a4a24')],
  ['#c5cbd0', 0, () => sun(596, 58, 32, '#f0e2c4') + town('#7f8f98') + hill(196, '#4c6760') + run('#fdeae6', '#4c6760', 184)],
  ['#1c3350', 1, () => stars + sun(672, 52, 26, '#ffe9b0') + town('#33537a', 1) + hill(208, '#eef3f6', 24) + run('#d5402a', '#fff', 196)],
];

// Una nota por carrera. Su color dice en qué punto está el corredor.
const NOTE = { elegida: 'Te han elegido', pendiente: 'Solicitud enviada', puedes: 'Puedes solicitar', falta: 'Te falta marca', cerrada: 'No disponible', propia: 'Tu carrera' };
const RANK = Object.keys(NOTE);

async function calendarEvents() {
  const races = new Map();
  const add = (raceId, o, state, href) => {
    const date = String(o.race_date).slice(0, 10);
    const e = races.get(raceId) || { name: o.race_name, logoUrl: o.logoUrl, mod: modOf(o), date, state, items: [] };
    if (RANK.indexOf(state) < RANK.indexOf(e.state)) e.state = state;
    e.items.push({ o, state, href });
    races.set(raceId, e);
  };
  if (ME.user.role === 'race') {
    const r = ME.race, { offers } = await api('/race/offers');
    const base = { race_name: r.name, city: r.city, race_date: r.date, modality: r.modality, logoUrl: r.logoUrl };
    offers.forEach((o) => add(r.id, { ...o, ...base }, 'propia', '#ofertas'));
    if (!offers.length) races.set(r.id, { name: r.name, logoUrl: r.logoUrl, mod: r.modality, date: r.date, state: 'propia', items: [] });
  } else {
    const [{ offers }, { applications }] = await Promise.all([api('/offers'), api('/applications')]);
    const seen = new Set();
    for (const o of offers) {
      const st = o.application?.status;
      if (o.application) seen.add(o.application.id);
      add(o.race_id, o, st === 'elegida' || st === 'pendiente' ? st : st || o.filled >= o.spots ? 'cerrada' : o.eligible ? 'puedes' : 'falta', `#oferta?id=${o.id}`);
    }
    // Las solicitudes a carreras pasadas ya no salen entre las ofertas, pero siguen en el calendario.
    for (const a of applications) if (!seen.has(a.id)) add(a.race_id, a, NOTE[a.status] ? a.status : 'cerrada', '#solicitudes');
  }
  return [...races.values()].sort((a, b) => a.date.localeCompare(b.date));
}

let calEvents = [], calMonth = null;

VIEWS.calendario = async (q) => {
  if (shown !== 'calendario') { calEvents = await calendarEvents(); calMonth = null; }
  const today = iso(new Date()), next = calEvents.find((e) => e.date >= today);
  const okDay = /^\d{4}-\d{2}-\d{2}$/.test(q.get('dia') || '') && q.get('dia');
  const month = okDay ? okDay.slice(0, 7) : /^\d{4}-(0[1-9]|1[0-2])$/.test(q.get('mes') || '') ? q.get('mes') : (next || { date: today }).date.slice(0, 7);
  const inMonth = calEvents.filter((e) => e.date.startsWith(month));
  const sel = okDay || (inMonth.find((e) => e.date >= today) || inMonth[0])?.date;
  const flip = calMonth && calMonth !== month; calMonth = month;

  const [y, m] = month.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const cell = (i) => {
    const n = i - lead + 1;
    if (n < 1 || n > days) return `<td class="out"><span>${new Date(y, m - 1, n, 12).getDate()}</span></td>`;
    const d = `${month}-${String(n).padStart(2, '0')}`, ev = inMonth.filter((e) => e.date === d);
    const cls = `${d === today ? 'today' : ''} ${d === sel ? 'sel' : ''}`;
    const num = `<span>${n}${d === today ? '<span class="sr"> (hoy)</span>' : ''}</span>`;
    if (!ev.length) return `<td class="${cls}">${num}</td>`;
    return `<td class="${cls}"><a id="d${d}" href="#calendario?dia=${d}" ${d === sel ? 'aria-current="date"' : ''}>${num}${ev.slice(0, 2).reverse().map((e) => `<span class="pin n-${e.state}">${logo(e.name, e.logoUrl, e.mod)}<em>${esc(e.name)}</em></span>`).join('')}${ev.length > 2 ? `<span class="more">+${ev.length - 2}</span>` : ''}<span class="sr">${NOTE[ev[0].state]}</span></a></td>`;
  };
  const weeks = Array.from({ length: Math.ceil((lead + days) / 7) }, (_, w) => `<tr>${Array.from({ length: 7 }, (_, d) => cell(w * 7 + d)).join('')}</tr>`).join('');
  const [sky, night, art] = MONTH_ART[m - 1];
  const nav = (n, id, label, path) => { const t = addMonths(month, n); return `<a class="mv" id="${id}" href="#calendario?mes=${t}" aria-label="${label}, ${monthName(t)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></a>`; };
  const used = RANK.filter((k) => inMonth.some((e) => e.state === k));

  return `<div class="cal"><section class="sheet ${flip ? 'flip' : ''}"><div class="rings" aria-hidden="true"></div>
   <header class="${night ? 'night' : ''}" style="background:${sky}"><svg viewBox="0 0 700 250" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">${art()}</svg>
    <h1><small>${y}</small> ${cap(monthName(month))}</h1>
    <div class="mvs">${nav(-1, 'cal-prev', 'Mes anterior', 'M15 5l-7 7 7 7')}<a class="mv" id="cal-today" href="#calendario?mes=${today.slice(0, 7)}">Hoy</a>${nav(1, 'cal-next', 'Mes siguiente', 'M9 5l7 7-7 7')}</div></header>
   <table><caption class="sr">Carreras de ${monthName(month)} de ${y}</caption><thead><tr>${['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'].map((d) => `<th scope="col" abbr="${d}">${cap(d.slice(0, 3))}</th>`).join('')}</tr></thead><tbody>${weeks}</tbody></table>
   ${used.length > 1 ? `<ul class="key">${used.map((k) => `<li class="n-${k}">${NOTE[k]}</li>`).join('')}</ul>` : ''}</section>
   <section class="agenda" aria-label="Día elegido">${dayPanel(sel, inMonth, next)}</section></div>`;
};

function dayPanel(sel, inMonth, next) {
  const ev = inMonth.filter((e) => e.date === sel);
  const jump = next && next.date !== sel ? `<p>La próxima es ${esc(next.name)}, el ${fdate(next.date)}.</p><a class="btn ghost" href="#calendario?dia=${next.date}">Ver próxima carrera</a>` : '';
  if (!ev.length) return `<h2>${sel ? cap(day(sel).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })) : 'Mes sin carreras'}</h2><div class="empty">${jump || `<p>${next ? 'No hay carreras este día.' : 'Cuando haya carreras con ofertas abiertas, aparecerán aquí en su fecha.'}</p>`}</div>`;
  const d = day(sel);
  return `<h2 class="date"><b>${d.getDate()}</b><span>${cap(d.toLocaleDateString('es-ES', { weekday: 'long' }))}<small>${d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</small></span></h2>
   <ul class="rows">${ev.flatMap((e) => e.items.length ? e.items.map(({ o, state, href }) => `<li><a class="item" href="${href}">${rowBody(o)}<span class="tag n-${state}">${state === 'propia' ? `${o.filled} de ${pl(o.spots, 'plaza cubierta', 'plazas cubiertas')}` : NOTE[state]}</span></a></li>`)
    : [`<li><div class="item">${logo(e.name, e.logoUrl, e.mod)}<span class="txt"><strong>${esc(e.name)}</strong><span class="meta">Aún no has publicado ofertas.</span></span></div></li>`]).join('')}</ul>`;
}

// ---------------- Suscripción ----------------

const trialText = (d) => !d ? '' : d === 365 ? ' El primer año es gratis.' : d % 365 === 0 ? ` Los primeros ${d / 365} años son gratis.` : d === 1 ? ' El primer día es gratis.' : ` Los primeros ${d} días son gratis.`;

VIEWS.suscripcion = async () => {
  const s = ME.subscription, race = ME.user.role === 'race', demo = !ME.config.billingConfigured;
  const incl = race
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
   <section class="side"><h2>Qué incluye</h2><ul class="incl">${incl.map((p) => `<li>${p}</li>`).join('')}</ul></section></div>`;
};

// ---------------- Administración ----------------

VIEWS.admin = async () => {
  const { races } = await api('/admin/races');
  const ST = { verificada: ['ok', 'Verificada'], rechazada: ['no', 'Rechazada'], pendiente: ['', 'Pendiente de revisar'] };
  const check = (ok, yes, no) => `<p class="fit ${ok ? 'ok' : 'no'}">${ok ? yes : no}</p>`;
  return `<h1>Carreras registradas</h1>${races.length ? `<div class="cards">${races.map((r) => `<article class="card"><div class="in"><div class="who2">${logo(r.name, r.logoUrl, r.modality)}<h2>${esc(r.name)}</h2></div>
   <p class="meta">${esc(MOD()[r.modality].name)}, ${esc(r.city)}, ${fdate(r.date)}</p>
   <p>${esc(r.organizer)}, ${esc(r.taxId)}<br>${esc(r.contact)}, ${esc(r.email)}<br><a href="${esc(r.website)}" target="_blank" rel="noopener">${esc(r.website)}</a></p>
   ${check(r.emailVerified, 'Correo confirmado', 'Correo sin confirmar')}${check(r.emailMatchesWebsite, 'El correo es del dominio de la web', 'El correo no es del dominio de la web')}${check(r.webVerified, 'Web comprobada', 'Web sin comprobar')}
   <div class="st ${ST[r.status][0]}">${ST[r.status][1]}${r.reviewNote ? `. ${esc(r.reviewNote)}` : ''}</div>
   <div class="row">${r.status === 'verificada' ? '' : `<button data-review="${r.id}" data-status="verificada">Verificar</button>`}${r.status === 'rechazada' ? '' : `<button class="ghost" data-review="${r.id}" data-status="rechazada">Rechazar</button>`}</div></div></article>`).join('')}</div>` : empty('No hay carreras registradas.')}`;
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

// Encaja el logo en un cuadrado blanco de 256 px antes de enviarlo.
async function sendLogo(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen. Usa un archivo JPG, PNG o WebP.'); });
  const n = 256, c = document.createElement('canvas'), x = c.getContext('2d'), k = Math.min(n / img.width, n / img.height);
  c.width = c.height = n;
  x.fillStyle = '#fff'; x.fillRect(0, 0, n, n);
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (n - img.width * k) / 2, (n - img.height * k) / 2, img.width * k, img.height * k);
  await api('/race/logo', { method: 'PUT', body: { data: c.toDataURL('image/jpeg', 0.9).split(',')[1] } });
}

const SUBMIT = {
  async login(f) { await api('/login', { body: formData(f) }); await refresh(); go('#'); },
  async 'race-signup'(f) {
    const d = formData(f);
    await api('/register/race', { body: { ...d, race: { name: d.rname, city: d.city, date: d.date, modality: d.modality, distances: [...f.querySelectorAll('[name=dist]:checked')].map((x) => x.value), organizer: d.organizer, taxId: d.taxId, website: d.website } } });
    let msg = 'Cuenta creada. Te hemos enviado un código al correo.';
    const file = f.querySelector('#logo').files[0];
    if (file) await sendLogo(file).catch(() => { msg = 'Cuenta creada, pero no se pudo subir el logo. Prueba otra vez desde aquí.'; });
    await refresh(); go('#verificacion'); toast(msg);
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
document.addEventListener('change', async (e) => {
  if (e.target.name === 'modality') $('dists').innerHTML = raceDistances(e.target.value);
  if (e.target.matches('[data-logo]') && e.target.files[0]) {
    try { await sendLogo(e.target.files[0]); await refresh(); render(); toast('Logo guardado.'); } catch (err) { toast(err.message); }
  }
});

const CLICK = {
  skip() { $('view').focus(); },
  async copy(el) { await navigator.clipboard.writeText(el.dataset.copy); toast('Etiqueta copiada.'); },
  async nologo() {
    if (!await ask('¿Quitar el logo?', 'En tus ofertas saldrán las iniciales de la carrera.', 'Quitar logo')) return;
    await api('/race/logo', { method: 'DELETE' }); await refresh(); render(); toast('Logo quitado.');
  },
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

{
  const cx = 250, cy = 210, rs = [110, 140, 170, 200, 230];
  const half = (r) => `M640 ${cy - r}H${cx}A${r} ${r} 0 0 0 ${cx} ${cy + r}H640`;
  let s = `<path d="${half(236)}Z" fill="#a52f19"/><path d="${half(rs[0])}Z" fill="#2f7d4a"/>`;
  s += rs.map((r) => `<path d="${half(r)}" fill="none" stroke="#fff" stroke-width="3" stroke-opacity=".9"/>`).join('');
  s += [1, 2, 3, 4].map((i) => `<text x="606" y="${cy + rs[i - 1] + 22}" fill="#fff" font-size="19" text-anchor="middle" font-family="Bowlby One">${i}</text>`).join('');
  const fx = 480;
  for (let y = cy - rs[4]; y < cy - rs[0]; y += 10) for (let c = 0; c < 2; c++) s += `<rect x="${fx + c * 10}" y="${y}" width="10" height="10" fill="${((y / 10 | 0) + c) % 2 ? '#1a1412' : '#fff'}"/>`;
  s += `<text x="${fx + 10}" y="${cy - rs[0] + 26}" fill="#fff" font-size="15" text-anchor="middle" font-family="Bowlby One">META</text>`;
  // Las liebres van en el sentido de la carrera: hacia la izquierda arriba y hacia la derecha abajo.
  s += hare(405, cy - rs[2] + 17, 0.2, '#ffd23f', '#8f2815', 'scale(-1 1)') + hare(300, cy - rs[1] + 17, 0.2, '#fff', '#8f2815', 'scale(-1 1)')
    + hare(cx - 186, cy + 6, 0.2, '#ffd23f', '#8f2815', 'rotate(90)') + hare(330, cy + rs[2] + 14, 0.2, '#fff', '#8f2815');
  $('trackG').innerHTML = s;
}

refresh().then(render).catch((e) => { document.body.innerHTML = `<p style="padding:24px">No se pudo conectar con el servidor: ${esc(e.message)}</p>`; });
