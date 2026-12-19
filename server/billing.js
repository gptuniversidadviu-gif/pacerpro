// Suscripciones mensuales con Stripe (Checkout + portal de cliente + webhooks).
// Sin STRIPE_SECRET_KEY funciona en modo demostración: la suscripción se activa sin cobrar.
// Docs: https://docs.stripe.com/billing/subscriptions/build-subscriptions?ui=stripe-hosted
const crypto = require('crypto');
const db = require('./db');

const API = 'https://api.stripe.com/v1';
const configured = () => Boolean(process.env.STRIPE_SECRET_KEY);
const baseUrl = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const cents = (v, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 50 ? n : def; };

// Precio mensual por tipo de cuenta, en céntimos: carreras 10 €, corredores 2 €.
const PLANS = {
  race: { name: 'PacerPro Carreras', desc: 'Publica ofertas de liebre y recibe solicitudes de corredores verificados.' },
  runner: { name: 'PacerPro Corredores', desc: 'Solicita puestos de liebre en carreras populares.' },
};
const priceCents = (role) => (role === 'race'
  ? cents(process.env.RACE_MONTHLY_CENTS, 1000)
  : cents(process.env.RUNNER_MONTHLY_CENTS, 200));
const prices = () => ({ race: priceCents('race'), runner: priceCents('runner') });

// Días gratis desde que se crea la cuenta, sin pedir tarjeta. Carreras: 1 año; corredores: ninguno.
const days = (v, def) => { const n = Math.round(Number(v)); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.min(n, 3650) : def; };
const trialDays = (role) => (role === 'race' ? days(process.env.RACE_TRIAL_DAYS, 365) : days(process.env.RUNNER_TRIAL_DAYS, 0));
const trialEnd = (user) => new Date(new Date(user.created_at).getTime() + trialDays(user.role) * 86400e3);
const inTrial = (user) => trialEnd(user) > new Date();

const ACTIVE = ['active', 'trialing'];
const isActive = (s) => Boolean(s && ACTIVE.includes(s.status) && (!s.current_period_end || new Date(s.current_period_end) > new Date()));

const getSub = (userId) => db.one('SELECT * FROM subscriptions WHERE user_id = $1', [userId]);
const hasActive = async (user) => inTrial(user) || isActive(await getSub(user.id));

const subView = (s, user) => ({
  active: isActive(s) || inTrial(user),
  paid: isActive(s),
  trialEndsAt: inTrial(user) ? trialEnd(user).toISOString() : null,
  trialDays: trialDays(user.role),
  status: s?.status || 'none',
  demo: Boolean(s?.demo),
  cancelAtPeriodEnd: Boolean(s?.cancel_at_period_end),
  currentPeriodEnd: s?.current_period_end || null,
  priceCents: priceCents(user.role),
});

// Codifica objetos anidados como application/x-www-form-urlencoded al estilo de Stripe (a[b][0][c]=x).
function form(obj, prefix, out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out); else out.append(key, String(v));
  }
  return out;
}

async function stripe(method, path, params) {
  const res = await fetch(API + path + (method === 'GET' && params ? '?' + form(params) : ''), {
    method,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : form(params || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe: ${data.error?.message || res.status}`);
  return data;
}

async function checkoutUrl(user) {
  const sub = await getSub(user.id);
  const plan = PLANS[user.role];
  const session = await stripe('POST', '/checkout/sessions', {
    mode: 'subscription',
    client_reference_id: user.id,
    ...(sub?.stripe_customer_id ? { customer: sub.stripe_customer_id } : { customer_email: user.email }),
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'eur',
        unit_amount: priceCents(user.role),
        recurring: { interval: 'month' },
        product_data: { name: plan.name, description: plan.desc },
      },
    }],
    // Si aún le quedan más de 2 días gratis, no se cobra hasta que acaben (Stripe exige al menos 48 h).
    subscription_data: {
      metadata: { user_id: user.id, role: user.role },
      trial_end: trialEnd(user) - Date.now() > 50 * 3600e3 ? Math.floor(trialEnd(user) / 1000) : undefined,
    },
    metadata: { user_id: user.id },
    allow_promotion_codes: true,
    success_url: `${baseUrl()}/api/billing/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl()}/#suscripcion?pago=cancelado`,
  });
  return session.url;
}

async function portalUrl(user) {
  const sub = await getSub(user.id);
  if (!sub?.stripe_customer_id) return null;
  const p = await stripe('POST', '/billing_portal/sessions', { customer: sub.stripe_customer_id, return_url: `${baseUrl()}/#suscripcion` });
  return p.url;
}

// Guarda el estado de una suscripción de Stripe. En versiones recientes de la API la fecha de fin
// de periodo está en los elementos de la suscripción, no en la suscripción.
async function saveStripeSub(s, fallbackUserId) {
  const userId = Number(s.metadata?.user_id || fallbackUserId);
  if (!userId) { console.warn('[stripe] suscripción sin user_id', s.id); return; }
  const end = s.current_period_end || s.items?.data?.[0]?.current_period_end || null;
  const customer = typeof s.customer === 'string' ? s.customer : s.customer?.id;
  await db.q(`INSERT INTO subscriptions (user_id, status, stripe_customer_id, stripe_subscription_id, current_period_end, cancel_at_period_end, demo, updated_at)
              VALUES ($1,$2,$3,$4,to_timestamp($5),$6,FALSE,now())
              ON CONFLICT (user_id) DO UPDATE SET status=EXCLUDED.status, stripe_customer_id=EXCLUDED.stripe_customer_id,
                stripe_subscription_id=EXCLUDED.stripe_subscription_id, current_period_end=EXCLUDED.current_period_end,
                cancel_at_period_end=EXCLUDED.cancel_at_period_end, demo=FALSE, updated_at=now()`,
  [userId, s.status, customer, s.id, end, Boolean(s.cancel_at_period_end)]);
}

// Al volver de Checkout: comprobamos la sesión con Stripe (no nos fiamos del navegador).
async function confirmCheckout(sessionId, user) {
  const s = await stripe('GET', `/checkout/sessions/${encodeURIComponent(sessionId)}`, { expand: ['subscription'] });
  if (Number(s.client_reference_id) !== Number(user.id)) return false;
  if (s.subscription && typeof s.subscription === 'object') await saveStripeSub(s.subscription, user.id);
  return s.status === 'complete';
}

// https://docs.stripe.com/webhooks#verify-manually
function verifyWebhook(raw, header, secret, toleranceS = 300) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), v]));
  const sigs = String(header || '').split(',').filter((p) => p.trim().startsWith('v1=')).map((p) => p.trim().slice(3));
  if (!parts.t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > toleranceS) return false;
  const want = crypto.createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  return sigs.some((s) => s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)));
}

async function handleEvent(event) {
  const o = event.data?.object || {};
  switch (event.type) {
    case 'checkout.session.completed':
      if (o.mode === 'subscription' && o.subscription) {
        const sub = await stripe('GET', `/subscriptions/${encodeURIComponent(o.subscription)}`);
        await saveStripeSub(sub, o.client_reference_id);
      }
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      await saveStripeSub(o);
      break;
    default:
  }
}

// Modo demostración (sin claves de Stripe).
async function demoSubscribe(userId) {
  await db.q(`INSERT INTO subscriptions (user_id, status, current_period_end, cancel_at_period_end, demo, updated_at)
              VALUES ($1,'active',NULL,FALSE,TRUE,now())
              ON CONFLICT (user_id) DO UPDATE SET status='active', current_period_end=NULL, cancel_at_period_end=FALSE, demo=TRUE, updated_at=now()`, [userId]);
}
const demoCancel = (userId) => db.q("UPDATE subscriptions SET status='canceled', updated_at=now() WHERE user_id = $1 AND demo", [userId]);

module.exports = {
  configured, prices, priceCents, trialDays, trialEnd, inTrial, isActive, hasActive, getSub, subView, checkoutUrl, portalUrl,
  confirmCheckout, verifyWebhook, handleEvent, demoSubscribe, demoCancel, form,
};
