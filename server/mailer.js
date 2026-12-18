// Envío de correos. Con RESEND_API_KEY usa Resend (https://resend.com);
// sin clave, escribe el correo en el log (útil en local).
async function sendMail({ to, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[correo] Para: ${to}\nAsunto: ${subject}\n${text}\n`);
    return { logged: true };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || 'PacerPro <onboarding@resend.dev>', to, subject, text }),
  });
  if (!res.ok) throw new Error(`No se pudo enviar el correo (${res.status})`);
  return { sent: true };
}

module.exports = { sendMail };
