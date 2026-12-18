// Comprueba que la carrera controla su web: debe publicar el código de PacerPro
// en una etiqueta <meta name="pacerpro-verificacion" content="CÓDIGO"> de la portada
// o en el archivo /pacerpro-verificacion.txt.
const dns = require('dns').promises;
const net = require('net');

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
}

async function safeFetch(url, hops = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('La web debe empezar por http o https.');
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('No encontramos ese dominio.');
  if (addrs.some((a) => privateIp(a.address))) throw new Error('Esa dirección no es una web pública.');
  const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'PacerPro-verificacion/1.0' } });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location') && hops < 3) {
    return safeFetch(new URL(res.headers.get('location'), u).toString(), hops + 1);
  }
  const text = (await res.text()).slice(0, 1_000_000);
  return { ok: res.ok, text };
}

function hasMeta(html, token) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  return tags.some((t) => /name\s*=\s*["']?pacerpro-verificacion["']?/i.test(t) && t.includes(token));
}

async function checkWebsite(website, token) {
  const home = await safeFetch(website).catch((e) => ({ ok: false, error: e.message, text: '' }));
  if (home.ok && hasMeta(home.text, token)) return { ok: true, how: 'meta' };
  const file = await safeFetch(new URL('/pacerpro-verificacion.txt', website).toString()).catch(() => ({ ok: false, text: '' }));
  if (file.ok && file.text.includes(token)) return { ok: true, how: 'archivo' };
  return { ok: false, error: home.error || 'No hemos encontrado el código en tu web.' };
}

module.exports = { checkWebsite, hasMeta, privateIp };
