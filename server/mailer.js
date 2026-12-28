// Envío de correos. Con BREVO_API_KEY usa Brevo (https://www.brevo.com); con RESEND_API_KEY, Resend (https://resend.com).
// Sin clave, escribe el correo en el log (útil en local). Siempre por HTTPS: Render gratis bloquea los puertos SMTP.
const TIMEOUT = 10e3;

// "PacerPro <hola@dominio.es>" o solo "hola@dominio.es".
function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, '') || 'PacerPro', email: m[2] } : { name: 'PacerPro', email: from.trim() };
}

async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`No se pudo enviar el correo (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { sent: true };
}

async function sendMail({ to, subject, text }) {
  subject = subject.replace(/\s+/g, ' ');
  if (/\.invalid$/i.test(to)) return { skipped: true }; // cuentas de prueba (server/demo.js)
  const { BREVO_API_KEY, RESEND_API_KEY, MAIL_FROM } = process.env;
  if (BREVO_API_KEY) {
    if (!MAIL_FROM) throw new Error('Falta MAIL_FROM: el remitente verificado en Brevo.');
    return post('https://api.brevo.com/v3/smtp/email', { 'api-key': BREVO_API_KEY },
      { sender: parseFrom(MAIL_FROM), to: [{ email: to }], subject, textContent: text });
  }
  if (RESEND_API_KEY) {
    return post('https://api.resend.com/emails', { Authorization: `Bearer ${RESEND_API_KEY}` },
      { from: MAIL_FROM || 'PacerPro <onboarding@resend.dev>', to, subject, text });
  }
  console.log(`[correo] Para: ${to}\nAsunto: ${subject}\n${text}\n`);
  return { logged: true };
}

module.exports = { sendMail, parseFrom };
