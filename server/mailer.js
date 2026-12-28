// Envío de correos, siempre por HTTPS: el plan gratuito de Render bloquea los puertos SMTP.
// - RESEND_API_KEY: Resend (https://resend.com), con MAIL_FROM de un dominio propio. Si está, tiene prioridad.
// - GMAIL_SCRIPT_URL y GMAIL_SCRIPT_SECRET: una cuenta de Gmail, con el programa de correo/gmail.gs.
// - Sin nada de eso, el correo se escribe en el log (útil en local).
const TIMEOUT = 25e3; // Apps Script puede tardar varios segundos

async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`No se pudo enviar el correo (${res.status}): ${text.slice(0, 300)}`);
  return text;
}

// Apps Script responde 200 aunque falle: solo vale { ok: true }. Si devuelve una página, está mal publicado.
async function viaGmail({ to, subject, text }) {
  const { GMAIL_SCRIPT_URL, GMAIL_SCRIPT_SECRET } = process.env;
  const out = await post(GMAIL_SCRIPT_URL, {}, { secret: GMAIL_SCRIPT_SECRET, to, subject, text });
  let r;
  try { r = JSON.parse(out); } catch { throw new Error('Gmail: respuesta inesperada. Revisa que el programa esté publicado con acceso para «Cualquier persona» y que la URL acabe en /exec.'); }
  if (!r.ok) throw new Error(`Gmail: ${r.error}`);
}

async function sendMail({ to, subject, text }) {
  subject = subject.replace(/\s+/g, ' ');
  if (/\.invalid$/i.test(to)) return { skipped: true }; // cuentas de prueba (server/demo.js)
  const { RESEND_API_KEY, MAIL_FROM, GMAIL_SCRIPT_URL } = process.env;
  if (RESEND_API_KEY) {
    await post('https://api.resend.com/emails', { Authorization: `Bearer ${RESEND_API_KEY}` },
      { from: MAIL_FROM || 'PacerPro <onboarding@resend.dev>', to, subject, text });
  } else if (GMAIL_SCRIPT_URL) {
    await viaGmail({ to, subject, text });
  } else {
    console.log(`[correo] Para: ${to}\nAsunto: ${subject}\n${text}\n`);
    return { logged: true };
  }
  return { sent: true };
}

module.exports = { sendMail };
