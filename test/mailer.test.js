const test = require('node:test');
const assert = require('node:assert');
const { sendMail, parseFrom } = require('../server/mailer');

test('remitente con y sin nombre', () => {
  assert.deepEqual(parseFrom('PacerPro <hola@x.es>'), { name: 'PacerPro', email: 'hola@x.es' });
  assert.deepEqual(parseFrom('hola@x.es'), { name: 'PacerPro', email: 'hola@x.es' });
});

test('con clave de Brevo se envía por su API', async (t) => {
  const calls = [];
  let status = 201;
  t.mock.method(globalThis, 'fetch', async (url, o) => { calls.push({ url, ...o }); return new Response('{}', { status }); });
  Object.assign(process.env, { BREVO_API_KEY: 'k', MAIL_FROM: 'hola@x.es' });
  t.after(() => { delete process.env.BREVO_API_KEY; delete process.env.MAIL_FROM; });
  const m = { to: 'a@b.es', subject: 'Hola\nmundo', text: 'Texto' };
  assert.deepEqual(await sendMail(m), { sent: true });
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].headers['api-key'], 'k');
  assert.deepEqual(JSON.parse(calls[0].body), { sender: { name: 'PacerPro', email: 'hola@x.es' }, to: [{ email: 'a@b.es' }], subject: 'Hola mundo', textContent: 'Texto' });
  assert.deepEqual(await sendMail({ ...m, to: 'x@demo.pacerpro.invalid' }), { skipped: true });
  status = 401;
  await assert.rejects(sendMail(m), /401/);
  assert.equal(calls.length, 2);
});
