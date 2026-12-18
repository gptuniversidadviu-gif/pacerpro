const crypto = require('crypto');
const { promisify } = require('util');
const db = require('./db');

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
const COOKIE = 'pp_session';

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(pw, stored) {
  const [alg, salt, key] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length);
  return crypto.timingSafeEqual(want, got);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const secureCookie = () => process.env.NODE_ENV === 'production';

async function startSession(res, userId) {
  const token = randomToken();
  await db.q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3::interval)',
    [sha(token), userId, `${SESSION_DAYS} days`]);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secureCookie(), maxAge: SESSION_DAYS * 864e5, path: '/' });
}

async function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await db.q('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

// Carga req.user si hay sesión válida.
async function loadUser(req, _res, next) {
  try {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    req.user = token
      ? await db.one(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                      WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha(token)])
      : null;
    next();
  } catch (e) { next(e); }
}

const isAdmin = (u) => Boolean(u && (u.role === 'admin' ||
  String(process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean).includes(u.email)));

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    if (roles.length && !roles.includes(req.user.role) && !(roles.includes('admin') && isAdmin(req.user))) {
      return res.status(403).json({ error: 'Tu cuenta no tiene acceso a esto.' });
    }
    next();
  };
}

// Límite sencillo de intentos por IP (en memoria) para login y registro.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now(), k = req.ip;
    const h = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (h.length >= max) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    h.push(now); hits.set(k, h); next();
  };
}

module.exports = { hashPassword, checkPassword, sha, randomToken, startSession, endSession, loadUser, requireRole, isAdmin, rateLimit, parseCookies };
